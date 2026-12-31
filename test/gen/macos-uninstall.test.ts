// "forge": { "uninstall": true } on macOS: an item of the application menu. Apps without it are generated as before.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import type { Ir } from '../../src/ir/types.ts';
import { helloI18nIr, helloI18nOptions, helloIr, node } from './helpers.ts';

const HEADER = '#include "uninstall_macos.hpp"';
const on = (ir: Ir = helloIr()): Ir => ((ir.app.uninstall = true), ir);
const withMenu = (ir: Ir): Ir => {
  ir.root.children.push(node('menubar', 'menubar_9', { menubar: [] }));
  return ir;
};
const ui = (ir: Ir, i18n?: ReturnType<typeof helloI18nOptions>): string => generateProject(ir, 'macos', { i18n }).get('ui_macos.mm') as string;

describe('given an app without the feature', () => {
  it('when it is generated, then nothing speaks of uninstalling', () => {
    const files = generateProject(helloIr(), 'macos', {});
    assert.ok(!files.has('uninstall_macos.hpp'));
    for (const content of files.values()) if (typeof content === 'string') assert.doesNotMatch(content, /uninstall/i);
  });
});

describe('given an app with it', () => {
  for (const [name, ir] of [['its own menu bar', withMenu(helloIr())], ['only forge’s Quit', helloIr()]] as const) {
    it(`when it has ${name}, then the item is added to the application menu once it is whole`, () => {
      const source = ui(on(structuredClone(ir)));
      assert.ok(source.includes(HEADER));
      assert.match(source, /forge_uninstall::add\(appMenu, @"local\.forge\.hello", [\s\S]*?\);\n    \[appItem setSubmenu:appMenu\];/);
      assert.match(source, /@"Uninstall hello…"/);
      assert.ok(generateProject(on(structuredClone(ir)), 'macos', {}).has('uninstall_macos.hpp'));
    });
  }
  it('when it has a display name and an app id, then both are used', () => {
    const ir = on();
    ir.app.displayName = 'Hello Forge';
    const source = generateProject(ir, 'macos', { appId: 'org.example.hello' }).get('ui_macos.mm') as string;
    assert.match(source, /@"Uninstall Hello Forge…"/);
    assert.match(source, /forge_uninstall::add\(appMenu, @"org\.example\.hello",/);
  });
  it('when the app has no languages, then the box speaks only of the settings', () => {
    assert.match(ui(on()), /@"Also delete the settings", /);
  });
  it('when the app has languages, then every text follows the language and the name is put in it afterwards', () => {
    const source = ui(on(helloI18nIr()), helloI18nOptions());
    for (const words of ['Uninstall %s…', 'Remove %s?', 'Also delete the settings and the downloaded languages', 'Remove', 'Cancel', 'OK']) assert.ok(source.includes(`Text::tr("${words}")`), words);
    assert.match(source, /stringByReplacingOccurrencesOfString:@"%s" withString:@"hello"/);
  });
  it('when the app never made itself the default, then there is nothing to give back', () => {
    assert.doesNotMatch(ui(on()), /set_default/);
  });
  it('when the app can be the default, then it gives that back', () => {
    const ir = on();
    ir.app.opens = [{ scheme: 'magnet' }];
    ir.flags = [{ id: 'f0', initial: false, save: 'isDefault', associate: true }];
    assert.match(ui(ir), /\^\{ set_default\(false\); \}/);
  });
  it('when it has setup screens and other windows, then only the app’s own file has the item', () => {
    const ir = on();
    ir.setup = structuredClone(ir.root);
    ir.windows = [{ name: 'about', root: structuredClone(ir.root) }];
    const files = generateProject(ir, 'macos', {});
    assert.ok(ui(ir).includes(HEADER));
    for (const name of ['ui_setup.mm', 'ui_window_about.mm']) assert.doesNotMatch(files.get(name) as string, /uninstall/i, name);
  });
  it('when it is generated for Linux or Windows, then the files are those of an app without it', () => {
    for (const target of ['linux', 'windows']) assert.deepEqual([...generateProject(on(), target, {})], [...generateProject(helloIr(), target, {})], target);
  });
});

// The Windows window compiles only what the app uses: one function looks at the whole tree, @media included.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RUNTIME_DIR, generateProject } from '../../src/gen/index.ts';
import { FEATURES, windowsFeatures, type Feature } from '../../src/gen/windows-features.ts';
import type { I18nGenOptions } from '../../src/gen/i18n-options.ts';
import type { Ir, Style } from '../../src/ir/types.ts';
import { helloI18nIr, helloI18nOptions, helloIr, node } from './helpers.ts';
import { bareTranslatedIr, everythingIr } from './native/all-features-ir.ts';

const used = (ir: Ir, i18n?: I18nGenOptions): Feature[] => {
  const features = windowsFeatures(ir, i18n);
  return FEATURES.filter((feature) => features[feature]);
};
// The hello app with one more node.
const withNode = (extra: Parameters<typeof node>[2], kind: Parameters<typeof node>[0] = 'view'): Ir => {
  const ir = helloIr();
  ir.root.children.push(node(kind, 'more', extra));
  return ir;
};
const inMedia = (style: Style, kind: Parameters<typeof node>[0] = 'view') => withNode({ variants: [{ query: { maxWidth: 500 }, style }] }, kind);

describe('given the features of a Windows window', () => {
  it('when the app is the smallest one, then it uses none', () => {
    assert.deepEqual(used(helloIr()), []);
  });

  const cases: [string, Ir, Feature[]][] = [
    ['a progress bar', withNode({ progress: { value: 0.5 } }, 'progress'), ['progress']],
    ['steps', withNode({ children: [node('step', 'one')] }, 'steps'), ['steps', 'grow']],
    ['a background', withNode({ style: { background: '#ffffffff' } }), ['background']],
    ['a background only inside @media', inMedia({ background: '#ffffffff' }), ['variants', 'background']],
    ['a button with a color', withNode({ style: { color: '#ff0000ff' } }, 'button'), ['customButton']],
    ['a button with a radius only inside @media', inMedia({ borderRadius: 4 }, 'button'), ['customButton', 'variants']],
    ['a growing child', withNode({ style: { flex: 1 } }), ['grow']],
    ['a child that grows only inside @media', inMedia({ flex: 1 }), ['variants', 'grow']],
    ['justify-content', withNode({ style: { justifyContent: 'center' } }), ['justify']],
    ['a text that wraps', withNode({ style: { whiteSpace: 'normal' } }, 'text'), ['wrap']],
    ['a link', withNode({ link: 'https://example.com/' }, 'button'), ['customButton', 'link']],
    ['any @media rule', inMedia({ gap: 4 }), ['variants']],
  ];
  for (const [name, ir, features] of cases) {
    it(`when the app has ${name}, then it uses ${features.join(' and ')}`, () => assert.deepEqual(used(ir), features));
  }

  it('when the app has language packs, then the dropdown, the menu and the download bar are what it shows', () => {
    assert.deepEqual(used(helloI18nIr(), helloI18nOptions()), ['select', 'progress', 'menu']);
    assert.deepEqual(used(helloI18nIr(), helloI18nOptions({ menu: false })), ['select', 'progress']);
  });

  it('when the apps of the native tests are read, then one has everything and the other, with packs, nothing', () => {
    assert.deepEqual(used(everythingIr(), helloI18nOptions()), [...FEATURES]);
    assert.deepEqual(used(bareTranslatedIr(), helloI18nOptions({ menu: false })), []);
  });

  it('when the CMake project is generated, then every feature is defined on or off for the whole program', () => {
    const cmake = generateProject(helloI18nIr(), 'windows', { i18n: helloI18nOptions() }).get('CMakeLists.txt') as string;
    const defines = /target_compile_definitions\(hello PRIVATE (.*)\)/.exec(cmake)![1].split(' ').filter((define) => define.startsWith('FORGE_HAS_'));
    assert.deepEqual(defines, [
      'FORGE_HAS_SELECT=1', 'FORGE_HAS_PROGRESS=1', 'FORGE_HAS_STEPS=0', 'FORGE_HAS_MENU=1', 'FORGE_HAS_CUSTOM_BUTTON=0', 'FORGE_HAS_VARIANTS=0',
      'FORGE_HAS_BACKGROUND=0', 'FORGE_HAS_JUSTIFY=0', 'FORGE_HAS_GROW=0', 'FORGE_HAS_WRAP=0', 'FORGE_HAS_LINK=0',
    ]);
  });

  it('when a runtime file is compiled without the definitions, then every feature is on', () => {
    const sources = ['win_layout.hpp', 'win_ui.hpp', 'win_ui.cpp', 'win_surface.hpp'].map((name) => readFileSync(join(RUNTIME_DIR, name), 'utf8')).join('\n');
    const tested = new Set(sources.match(/FORGE_HAS_[A-Z_]+/g));
    assert.equal(tested.size, FEATURES.length);
    for (const name of tested) assert.ok(sources.includes(`#ifndef ${name}\n#define ${name} 1\n#endif`), name);
  });
});

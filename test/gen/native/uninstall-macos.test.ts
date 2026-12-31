// The uninstall of a macOS app, run for real against a temporary home, a made-up app and a fake Trash.
// Needs macOS with clang++; the generated app is also compiled, and opened once to read its menu (nothing is clicked).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateProject, writeProjectFiles, RUNTIME_DIR } from '../../../src/gen/index.ts';
import type { Ir } from '../../../src/ir/types.ts';
import { helloI18nIr, helloI18nOptions, helloIr, ROOT } from '../helpers.ts';

const canRun = process.platform === 'darwin' && spawnSync('clang++', ['--version']).status === 0;
const skip = !canRun && 'needs macOS with clang++';
const dir = mkdtempSync(join(tmpdir(), 'forge-uninstall-native-'));
const driver = join(dir, 'driver');
after(() => rmSync(dir, { recursive: true, force: true }));

const CLANG = ['-std=c++20', '-fobjc-arc', '-fno-exceptions', '-Wall', '-Wextra', '-Werror', '-Wno-deprecated-declarations', '-Wno-unused-parameter'];
const clang = (args: string[]): void => {
  const result = spawnSync('clang++', [...CLANG, ...args], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
};

before(() => {
  if (!canRun) return;
  clang(['-I', RUNTIME_DIR, join(ROOT, 'test/gen/fixtures/uninstall_driver.mm'), '-framework', 'Cocoa', '-o', driver]);
});

function drive(...args: string[]): string[] {
  const result = spawnSync(driver, args, { encoding: 'utf8', timeout: 30000 });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim().split('\n');
}

const ID = 'local.forge.uninstall-test';
type World = { home: string; app: string; support: string; agent: string; download: string };

// A home with everything an app leaves, and the app itself in an Applications folder of its own.
function world(): World {
  const home = mkdtempSync(join(dir, 'home-'));
  const support = join(home, 'Library/Application Support', ID);
  const agent = join(home, 'Library/LaunchAgents', `${ID}.plist`);
  const app = join(home, 'Applications/My App.app');
  const download = join(home, 'Downloads/file.iso');
  for (const folder of [join(support, 'lang'), join(home, 'Library/LaunchAgents'), join(app, 'Contents'), join(home, 'Downloads')]) mkdirSync(folder, { recursive: true });
  for (const file of [join(support, 'first-run-done'), join(support, 'lang/pt-BR.lang'), agent, download]) writeFileSync(file, 'x');
  return { home, app, support, agent, download };
}
const run = (w: World, choice: string, ...more: string[]): string[] => drive('run', w.home, w.app, ID, choice, ...more);

describe('given an app to be removed from a temporary home', { skip }, () => {
  it('when the answer is Cancel, then nothing is touched', () => {
    const w = world();
    assert.deepEqual(run(w, 'cancel'), ['end=0']);
    for (const path of [w.app, w.agent, join(w.support, 'first-run-done'), join(w.support, 'lang/pt-BR.lang')]) assert.ok(existsSync(path), path);
  });
  it('when removed with the box off, then the handlers go back first, the login item and the first-run mark go, the settings stay and the app is trashed last', () => {
    const w = world();
    assert.deepEqual(run(w, 'remove'), ['give_back agent=1 mark=1 lang=1', 'trash agent=0 mark=0 lang=1', 'end=1']);
    assert.ok(!existsSync(w.app) && existsSync(join(w.support, 'lang/pt-BR.lang')) && existsSync(w.download));
  });
  it('when removed with the box on, then the preferences and the languages go too, and the empty folder', () => {
    const w = world();
    assert.deepEqual(run(w, 'all'), ['give_back agent=1 mark=1 lang=1', `forget ${ID} agent=0 mark=0 lang=1`, 'trash agent=0 mark=0 lang=0', 'end=1']);
    assert.ok(!existsSync(w.support) && existsSync(w.download));
    assert.deepEqual(readdirSync(join(w.home, 'Library/Application Support')), []);
  });
  it('when the folder of the app holds anything else, then that and the folder stay', () => {
    const w = world();
    writeFileSync(join(w.support, 'resume.dat'), 'x');
    run(w, 'all');
    assert.deepEqual(readdirSync(w.support), ['resume.dat']);
  });
  it('when the Trash refuses, then it says so and does not end as if it had worked', () => {
    const w = world();
    assert.deepEqual(run(w, 'remove', 'trash-fails').slice(-2), ['tell failed', 'end=0']);
    assert.ok(existsSync(w.app));
  });
  it('when the folder of the app cannot be written, then it explains and removes nothing', () => {
    const w = world();
    chmodSync(join(w.home, 'Applications'), 0o555);
    try {
      assert.deepEqual(run(w, 'all'), ['tell denied', 'end=0']);
    } finally {
      chmodSync(join(w.home, 'Applications'), 0o755);
    }
    for (const path of [w.app, w.agent, join(w.support, 'first-run-done')]) assert.ok(existsSync(path), path);
  });
  it('when what runs is not an .app, then it removes nothing', () => {
    const w = world();
    assert.deepEqual(drive('run', w.home, join(w.home, 'Applications'), ID, 'all'), ['tell denied', 'end=0']);
    assert.ok(existsSync(w.app) && existsSync(w.agent));
  });
  it('when the program is not in its own bundle (no path to remove), then it explains and removes nothing', () => {
    const w = world();
    assert.deepEqual(drive('run', w.home, '', ID, 'all'), ['tell denied', 'end=0']);
    assert.ok(existsSync(w.app) && existsSync(w.agent));
  });
  it('when the app id is empty or a path, then it removes nothing', () => {
    for (const id of ['', '..', 'a/b']) {
      const w = world();
      assert.deepEqual(drive('run', w.home, w.app, id, 'all'), ['tell denied', 'end=0'], id);
      assert.ok(existsSync(w.app) && existsSync(w.support), id);
    }
  });
  it('when the app is on a read-only volume or translocated, then it is taken for a disk image', () => {
    // Only asked about, never removed: the sealed system volume is read-only, as a mounted .dmg is.
    assert.deepEqual(drive('blocked', '/System/Applications/Calculator.app'), ['disk']);
    const translocated = join(dir, 'AppTranslocation/x/d/My.app');
    mkdirSync(translocated, { recursive: true });
    assert.deepEqual(drive('blocked', translocated), ['disk']);
  });
});

describe('given the window and the menu item', { skip }, () => {
  it('when the question is made, then the box is off, Escape cancels and Return removes nothing', () => {
    assert.deepEqual(drive('question'), ['Remove X?', 'button Remove []', 'button Cancel [escape]', 'box 1 Also delete 0']);
  });
  it('when the menu has other items, then it goes before Quit, between separators, and follows the language', () => {
    assert.deepEqual(drive('menu', 'about'), ['About', '-', 'Uninstall X…', '-', 'Quit', 'About', '-', 'Desinstalar o X…', '-', 'Quit']);
  });
  it('when the menu has only Quit, then there is no separator on top', () => {
    assert.deepEqual(drive('menu', 'quit').slice(0, 3), ['Uninstall X…', '-', 'Quit']);
  });
});

// Every variation of the generated file the item is added to.
const variations = (): [string, Ir, ReturnType<typeof helloI18nOptions> | undefined][] => {
  const feature = (ir: Ir): Ir => {
    ir.app.uninstall = true;
    ir.app.opens = [{ scheme: 'magnet' }];
    ir.flags = [{ id: 'f0', initial: false, save: 'isDefault', associate: true }, { id: 'f1', initial: false, save: 'atLogin', autostart: true }];
    return ir;
  };
  const bare = helloIr();
  bare.app.uninstall = true;
  return [['plain', bare, undefined], ['with flags', feature(helloIr()), undefined], ['translated', feature(helloI18nIr()), helloI18nOptions()]];
};

describe('given the generated sources of an app with the feature', { skip }, () => {
  for (const [name, ir, i18n] of variations()) {
    it(`when the ${name} one is compiled, then the compiler accepts it without warnings`, () => {
      const sub = mkdtempSync(join(dir, 'src-'));
      writeProjectFiles(generateProject(ir, 'macos', { i18n }), sub);
      clang(['-fsyntax-only', '-I', sub, '-I', RUNTIME_DIR, join(sub, 'ui_macos.mm')]);
    });
  }
  it('when the app opens, then its menu has the item before Quit', () => {
    const ir = helloIr();
    ir.app.uninstall = true;
    const sub = mkdtempSync(join(dir, 'app-'));
    writeProjectFiles(generateProject(ir, 'macos', {}), sub);
    const probe = join(sub, 'probe.mm');
    writeFileSync(probe, `#import <Cocoa/Cocoa.h>
#include <cstdio>
#include <cstdlib>
__attribute__((constructor)) static void forge_probe() {
  dispatch_async(dispatch_get_main_queue(), ^{
    for (NSMenuItem* item in [[[[NSApp mainMenu] itemAtIndex:0] submenu] itemArray]) std::printf("%s\\n", item.separatorItem ? "-" : item.title.UTF8String);
    std::fflush(stdout);
    std::_Exit(0);
  });
}
`);
    clang(['-I', sub, '-I', RUNTIME_DIR, probe, join(sub, 'ui_macos.mm'), join(sub, 'actions.cpp'), join(sub, 'cli_router.cpp'), '-x', 'objective-c++', join(RUNTIME_DIR, 'main.cpp'), '-framework', 'Cocoa', '-o', join(sub, 'app')]);
    const result = spawnSync(join(sub, 'app'), [], { encoding: 'utf8', timeout: 30000 });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.stdout.trim().split('\n'), ['Uninstall hello…', '-', 'Quit hello']);
  });
});

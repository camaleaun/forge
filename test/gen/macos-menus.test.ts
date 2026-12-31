// macOS: <menubar>, contextMenu={…}, <input lines> and overflow: scroll.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateProject, runtimeFilesFor, RUNTIME_DIR, writeProjectFiles } from '../../src/gen/index.ts';
import { helloI18nOptions } from './helpers.ts';
import { APP, CSS, menusIr } from './macos-menus-app.ts';

const files = menusIr().then((ir) => generateProject(ir, 'macos'));
const source = async (file = 'ui_macos.mm'): Promise<string> => (await files).get(file) as string;

describe('given a menu bar', () => {
  it('when it is generated, then the roles are in the application menu, in its order, with its shortcuts', async () => {
    const code = await source();
    const made = [...code.matchAll(/\[appMenu addItemWithTitle:@"" action:@selector\(invoke:\) keyEquivalent:(@"[^"]*")\];\n {4}\[\w+ setTitle:@"(\w+)"\];/g)];
    assert.deepEqual(made.map((item) => `${item[2]} ${item[1]}`), ['About @""', 'Preferences @","', 'Exit @"q"']);
    // The app gives the Quit: forge's own is not added.
    assert.doesNotMatch(code, /action:@selector\(terminate:\)/);
  });
  it('when the app gives no role="quit", then forge keeps its own Quit', async () => {
    const code = generateProject(await menusIr(APP.replace("<item role=\"quit\" onClick={quit}>{__('E&xit')}</item>", ''), CSS), 'macos').get('ui_macos.mm') as string;
    assert.match(code, /\[appMenu addItemWithTitle:@"Quit [^"]*" action:@selector\(terminate:\) keyEquivalent:@"q"\];/);
  });
  it('when it has menus of its own, then they come after the application menu, and a submenu is in its item', async () => {
    const code = await source();
    const titles = [...code.matchAll(/NSMenuItem\* holder_\w+ = \[(\w+) addItemWithTitle[\s\S]*?\[holder_\w+ setTitle:@"(\w+)"\];/g)];
    assert.deepEqual(titles.map((menu) => `${menu[2]} in ${menu[1].replace(/(_menu)?_\d+$/, '')}`), ['File in menubar', 'Options in menubar', 'Mode in menu', 'Help in menubar']);
    for (const made of code.matchAll(/NSMenu\* (\w+) = \[\[NSMenu alloc\] init\];/g)) {
      if (made[1] !== 'menubar' && made[1] !== 'appMenu') assert.match(code, new RegExp(`\\[${made[1]} setAutoenablesItems:NO\\];`));
    }
  });
  it('when items have shortcuts, then Ctrl is Command and an F key has no modifier', async () => {
    const code = await source();
    assert.match(code, /keyEquivalent:@"o"\];[\s\S]{0,120}setKeyEquivalentModifierMask:NSEventModifierFlagCommand\];/);
    assert.match(code, /keyEquivalent:@"1"\];[\s\S]{0,120}setKeyEquivalentModifierMask:NSEventModifierFlagCommand \| NSEventModifierFlagShift\];/);
    assert.match(code, /keyEquivalent:@"\\b"\];[\s\S]{0,120}setKeyEquivalentModifierMask:0\];/);
    assert.match(code, /NSF6FunctionKey/);
    // Delete could be typing: the menu bar lets a field have it.
    assert.match(code, /ForgeMenuBar_\w+\* menubar|NSMenu\* menubar = \[\[ForgeMenuBar_\w+ alloc\] init\];/);
  });
  it('when no shortcut could be typed, then the menu bar is a plain one', async () => {
    const code = generateProject(await menusIr(APP.replace('shortcut="Delete" ', ''), CSS), 'macos').get('ui_macos.mm') as string;
    assert.doesNotMatch(code, /ForgeMenuBar/);
  });
  it('when items show states, then they are marked, round for a value of a choice, and greyed with their state', async () => {
    const code = await source();
    assert.match(code, /action:@selector\(mark:\)/);
    assert.equal([...code.matchAll(/setOnStateImage:forge_dot\(\)\]/g)].length, 2);
    assert.match(code, /for \(const auto& item : g_marks\) \[item\.first setState:/);
    assert.match(code, /for \(const auto& item : g_greyed\) \[item\.first setEnabled:g_flags\[item\.second\]\];/);
    assert.match(code, /- \(void\)mark:\(NSMenuItem\*\)sender \{\n {2}g_flags\[sender\.tag\] = !g_flags\[sender\.tag\];\n {2}sync_flags\(\);\n {2}save_/);
  });
});

describe('given context menus', () => {
  it('when they are generated, then each is the menu of its view: the box of a group, and every window its own', async () => {
    const code = await source();
    assert.match(code, /\[w_text_\d+ setMenu:context_\w+\];/);
    assert.match(code, /\[box_group_\d+ setMenu:context_\w+\];/);
    assert.match(await source('ui_window_prefs.mm'), /\[scroll_view_\d+ setMenu:context_\w+\];/);
    assert.match(await source('ui_setup.mm'), /\[w_text_\d+ setMenu:context_\w+\];/);
    assert.match(code, /\[event keyCode\] != 110/);
  });
});

describe('given a field of several lines', () => {
  it('when it is generated, then it is a text view as high as its lines, bound like a field', async () => {
    const code = await source();
    assert.match(code, /ForgeArea_\w+\* text_input_\d+ = /);
    assert.match(code, /g_surface\.add_field\(StateId::s\d+, \(NSTextField\*\)\(id\)text_input_\d+\);/);
    assert.match(code, /defaultLineHeightForFont:\[text_input_\d+ font\]\]\) \* 3 \+ 8/);
    assert.match(code, /- \(void\)insertTab:/);
    assert.match(await source('ui_setup.mm'), /g_enabled\.push_back\(\{\(NSControl\*\)\(id\)text_input_\d+, \d+\}\);/);
    // Two files of one program cannot have a class of the same name.
    const classes = await Promise.all(['ui_macos.mm', 'ui_window_prefs.mm', 'ui_setup.mm'].map(async (file) => /@implementation (ForgeArea_\w+)/.exec(await source(file))![1]));
    assert.equal(new Set(classes).size, 3);
  });
  it('when CSS gives it a height, then the lines do not count', async () => {
    const code = generateProject(await menusIr(APP, `${CSS}input { height: 40px; }`), 'macos').get('ui_macos.mm') as string;
    assert.doesNotMatch(code, /defaultLineHeightForFont/);
  });
});

describe('given a view that scrolls', () => {
  it('when it is generated, then its stack is the document of a scroll view that takes the room', async () => {
    const code = await source();
    assert.match(code, /\[scroll_view_\d+ setDocumentView:w_view_\d+\];/);
    assert.match(code, /addArrangedSubview:scroll_view_\d+\];/);
    assert.match(code, /\[scroll_view_\d+ setContentHuggingPriority:1 /);
    assert.doesNotMatch(code, /\[scroll_view_\d+ setHuggingPriority/);
    assert.match(code, /- \(BOOL\)isFlipped \{\n {2}return YES;/);
  });
});

const sdk = process.platform === 'darwin' ? spawnSync('xcrun', ['--find', 'clang++']) : undefined;
describe('given the generated macOS sources of menus, lines and scrolling', { skip: sdk?.status === 0 ? false : 'needs the macOS compiler' }, () => {
  const dirs: string[] = [];
  after(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
  const arabic = { tag: 'ar', file: 'hello-0.1.0-ar.lang', sha256: 'ab'.repeat(32), size: 9 };
  const cases = [['', undefined], [' with a language pack', helloI18nOptions()], [' with a right-to-left language', helloI18nOptions({ packs: [arabic] })]] as const;
  for (const [how, i18n] of cases) {
    it(`when they are compiled${how}, then the compiler accepts them without warnings`, async () => {
      // Menu texts to translate, and sizes that follow the window.
      const app = APP.replaceAll('>Act<', ">{__('Act')}<").replace('title="Options"', "title={__('Options')}");
      const ir = await menusIr(app, `${CSS}@media (max-width: 400px) { .page { gap: 2px; } input { height: 50px; flex: 1; } }`, true);
      const out = mkdtempSync(join(tmpdir(), 'forge-macos-menus-src-'));
      dirs.push(out);
      writeProjectFiles(generateProject(ir, 'macos', { i18n }), out);
      for (const name of runtimeFilesFor(i18n, 'macos', ir)) cpSync(join(RUNTIME_DIR, name), join(out, name));
      for (const name of ['ui_macos.mm', 'ui_window_prefs.mm', 'ui_setup.mm']) {
        const result = spawnSync('xcrun', ['clang++', '-std=c++20', '-fobjc-arc', '-Wall', '-Wextra', '-Werror', '-Wno-unused-parameter', '-Wno-unused-function', '-fsyntax-only', ...(how.includes('right-to-left') ? ['-DFORGE_RTL'] : []), '-I', out, join(out, name)], { encoding: 'utf8' });
        assert.equal(result.status, 0, result.stderr);
      }
    });
  }
});

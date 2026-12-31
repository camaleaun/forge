// macOS: <radio row>, <select group> and the states computed from others (not(), enabled inside enabled groups).
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProjectIr } from '../../src/project/build.ts';
import { generateProject, runtimeFilesFor, RUNTIME_DIR, writeProjectFiles } from '../../src/gen/index.ts';
import { PIECES } from '../../src/gen/pieces.ts';
import { helloI18nOptions } from './helpers.ts';

const fixture = fileURLToPath(new URL('../fixtures/hello-app', import.meta.url));
const APP = `import gear from './gear.svg';
const page = choice('general');
const proxy = choice('none', { save: 'proxy' });
const on = state(false, { save: 'on' });
const auth = state(false, { save: 'auth' });
const found = state('3');
function Prefs() {
  return (<window title="Prefs">
    <radio row group={page} value="general" icon={gear}>General</radio>
    <radio row group={page} value="network" count={found}>Network</radio>
    <view visible={is(page, 'network')}>
      <select group={proxy}><option value="none">None</option><option value="http">Same</option><option value="socks">Same</option></select>
      <checkbox checked={on}>On</checkbox>
      <group title="Sign in" enabled={not(is(proxy, 'none'))}>
        <checkbox checked={auth} enabled={on}>Auth</checkbox>
      </group>
    </view>
    <button enabled={unsaved()} onClick={saveSettings}>Apply</button>
  </window>);
}
export const windows = { prefs: Prefs };
const side = choice('all');
export default function App() {
  return (<window title="Main">
    <radio row group={side} value="all" count={0}>All</radio>
    <radio row group={side} value="done" count={__('none')}>Done</radio>
    <button onClick={() => openWindow('prefs')}>Preferences</button>
  </window>);
}
`;

const dirs: string[] = [];
after(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
const temp = (name: string): string => {
  const dir = mkdtempSync(join(tmpdir(), `forge-macos-nav-${name}-`));
  dirs.push(dir);
  return dir;
};

async function project(app = APP, translated = false) {
  const dir = temp('app');
  cpSync(fixture, dir, { recursive: true });
  if (translated) mkdirSync(join(dir, 'languages'), { recursive: true });
  writeFileSync(join(dir, 'gear.svg'), '<svg viewBox="0 0 2 2"><path fill="currentColor" d="M0 0h2v2H0z"/></svg>');
  writeFileSync(join(dir, 'App.tsx'), app);
  writeFileSync(join(dir, 'App.css'), '');
  const { ir, errors } = await buildProjectIr(dir, 'macos');
  assert.deepEqual(errors, []);
  return ir!;
}
const generated = async (translated = false) => generateProject(await project(APP, translated), 'macos', translated ? { i18n: helloI18nOptions() } : {});
const files = generated();
const source = async (file: string): Promise<string> => (await files).get(file) as string;

describe('given the macOS generator', () => {
  it('then it has every piece of navigation so far', () => {
    assert.deepEqual([...PIECES.macos].sort(), ['choose-path', 'context-menu', 'derived-state', 'menubar', 'multiline-input', 'program-rows', 'program-values', 'radio-row', 'saved-text', 'scroll', 'select-group', 'table', 'tray', 'when']);
  });
});

describe('given states computed from others', () => {
  it('when they are generated, then they are computed first, in their order, whenever the controls are set', async () => {
    const code = await source('ui_window_prefs.mm');
    const body = code.slice(code.indexOf('void sync_flags() {\n'));
    const lines = body.split('\n').slice(1);
    // unsaved() is read first: nothing is computed from it here.
    assert.match(lines[0], /^ {2}g_flags\[\d+\] = differs\(\);$/);
    assert.match(lines[1], /^ {2}g_flags\[\d+\] = !g_flags\[\d+\];$/);
    assert.match(lines[2], /^ {2}g_flags\[\d+\] = g_flags\[\d+\] && g_flags\[\d+\];$/);
    assert.match(lines[3], /g_checks/);
  });
  it('when the app has none, then nothing is computed', async () => {
    const plain = generateProject(await project(`const on = state(true);
export default function App() { return (<window title="P"><checkbox checked={on}>x</checkbox><button enabled={on}>y</button></window>); }
`), 'macos').get('ui_macos.mm') as string;
    assert.match(plain, /void sync_flags\(\) \{\n {2}for/);
  });
});

describe('given a list of a choice', () => {
  it('when it is generated, then it is a pop-up with an item per value, tagged with its state', async () => {
    const code = await source('ui_window_prefs.mm');
    assert.match(code, /NSPopUpButton\* w_select_\d+ = /);
    // Added to the menu: the pop-up's own addItemWithTitle: would drop the first of two equal titles.
    assert.equal([...code.matchAll(/\[\[w_select_\d+ menu\] addItemWithTitle:@"" action:nil keyEquivalent:@""\]/g)].length, 3);
    assert.match(code, /\[item setTag:\d+\];/);
    assert.match(code, /g_lists\.push_back\(w_select_\d+\);/);
    assert.match(code, /if \(g_flags\[item\.tag\]\) \[list selectItem:item\];/);
    assert.doesNotMatch(code, /add_language_item\(\[w_select/);
  });
  it('when a value is picked in a window that saves, then it is held until saveSettings()', async () => {
    const code = await source('ui_window_prefs.mm');
    assert.match(code, /- \(void\)pick:\(NSPopUpButton\*\)sender \{\n {2}choose_flag\(static_cast<int>\(sender\.selectedTag\)\);\n {2}sync_flags\(\);\n\}/);
  });
});

describe('given rows', () => {
  it('when they are generated, then each is still a radio of its choice, drawn by a class of its file', async () => {
    const [main, prefs] = [await source('ui_macos.mm'), await source('ui_window_prefs.mm')];
    const classOf = (code: string) => /@implementation (ForgeRow_\w+)/.exec(code)![1];
    // Two files of one program cannot have a class of the same name.
    assert.notEqual(classOf(main), classOf(prefs));
    for (const code of [main, prefs]) {
      assert.equal([...code.matchAll(new RegExp(`\\[${classOf(code)} radioButtonWithTitle:@"" target:target action:@selector\\(choose1:\\)\\]`, 'g'))].length, 2);
      assert.match(code, /\[NSColor separatorColor\]/);
      assert.match(code, /- \(void\)drawFocusRingMask/);
      assert.match(code, /- \(void\)keyDown:/);
    }
  });
  it('when a row has a drawing and a count, then it shows them', async () => {
    const code = await source('ui_window_prefs.mm');
    assert.match(code, /w_radio_\d+\.icon = \^\(NSColor\* color\) \{ return forge_icons::image\(forge_icons::icon_0, 16, 16, color\); \};/);
    assert.match(code, /NSTextField\* count_radio_\d+ = \[ForgeCount_\w+ labelWithString:@""\];/);
    assert.match(code, /g_surface\.bind\(StateId::s0, count_radio_\d+, false\);/);
    assert.match(await source('ui_macos.mm'), /\[count_radio_\d+ setStringValue:@"0"\];/);
  });
  it('when a row is clicked anywhere, then it is picked: AppKit alone takes only clicks on the title of a radio', async () => {
    assert.match(await source('ui_window_prefs.mm'), /- \(void\)mouseDown:\(NSEvent\*\)event \{[\s\S]*?NSPointInRect\(\[self convertPoint:\[next locationInWindow\] fromView:nil\], \[self bounds\]\)\) \[self performClick:nil\];/);
  });
  it('when a row has a count, then it is as wide as its cell needs, and a screen reader says it with the title', async () => {
    const code = await source('ui_window_prefs.mm');
    assert.match(code, /\[\[_count cell\] cellSize\]/);
    assert.doesNotMatch(code, /\[_count intrinsicContentSize\]/);
    assert.match(code, /\[\[self cell\] setAccessibilityTitle:/);
  });
  it('when a row is off, then its drawing is dimmed once, like its title', async () => {
    const code = await source('ui_window_prefs.mm');
    const drawing = code.indexOf('[_icon(ink) drawInRect:');
    assert.ok(drawing > 0 && code.indexOf('CGContextSetAlpha(') > drawing);
  });
  it('when the direction of the window changes, then the count changes sides', async () => {
    assert.match(await source('ui_window_prefs.mm'), /- \(void\)setUserInterfaceLayoutDirection:[\s\S]*?\[self setNeedsLayout:YES\];/);
  });
  it('when an app has no rows, then it carries nothing for them', async () => {
    const plain = generateProject(await project(`const size = choice('a');
export default function App() { return (<window title="P"><radio group={size} value="a">A</radio></window>); }
`), 'macos').get('ui_macos.mm') as string;
    assert.doesNotMatch(plain, /ForgeRow|ForgeCount|g_lists|pick:/);
  });
});

const sdk = process.platform === 'darwin' ? spawnSync('xcrun', ['--find', 'clang++']) : undefined;
describe('given the generated macOS sources of rows and lists', { skip: sdk?.status === 0 ? false : 'needs the macOS compiler' }, () => {
  const SETUP = `const choiceOfSetup = choice('a');
const listOfSetup = choice('a');
function Setup() {
  return (<window title="Setup"><steps><step id="first"><radio row group={choiceOfSetup} value="a">A</radio><select group={listOfSetup}><option value="a">A</option></select></step></steps></window>);
}
export const setup = Setup;
`;
  const arabic = { tag: 'ar', file: 'hello-0.1.0-ar.lang', sha256: 'ab'.repeat(32), size: 9 };
  const cases = [
    ['', undefined],
    [' with a language pack', helloI18nOptions()],
    [' with a right-to-left language', helloI18nOptions({ packs: [arabic] })],
  ] as const;
  for (const [how, i18n] of cases) {
    it(`when they are compiled${how}, then the compiler accepts them without warnings`, async () => {
      const ir = await project(APP.replace('export default', `${SETUP}export default`), i18n !== undefined);
      const out = temp('src');
      writeProjectFiles(generateProject(ir, 'macos', { i18n }), out);
      for (const name of runtimeFilesFor(i18n, 'macos', ir)) cpSync(join(RUNTIME_DIR, name), join(out, name));
      for (const name of ['ui_macos.mm', 'ui_window_prefs.mm', 'ui_setup.mm']) {
        const result = spawnSync('xcrun', ['clang++', '-std=c++20', '-fobjc-arc', '-Wall', '-Wextra', '-Werror', '-Wno-unused-parameter', '-Wno-unused-function', '-fsyntax-only', ...(how.includes('right-to-left') ? ['-DFORGE_RTL'] : []), '-I', out, join(out, name)], { encoding: 'utf8' });
        assert.equal(result.status, 0, result.stderr);
      }
    });
  }
});

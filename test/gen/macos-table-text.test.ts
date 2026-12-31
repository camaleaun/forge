// macOS: <table>, state(…, { save }) of a text, chooseFile()/chooseFolder() and the Edit menu of an app with fields.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProjectIr } from '../../src/project/build.ts';
import { generateProject, runtimeFilesFor, RUNTIME_DIR, writeProjectFiles } from '../../src/gen/index.ts';
import type { I18nGenOptions } from '../../src/gen/i18n-options.ts';
import { helloI18nOptions } from './helpers.ts';

const fixture = fileURLToPath(new URL('../fixtures/hello-app', import.meta.url));

const APP = `const item = choice('none');
const other = choice('b');
const silent = choice('x');
const dir = state('start $& "q"', { save: 'dir' });
const notes = state('', { save: 'notes' });
const path = state('-');
const big = state(false, { save: 'big' });
function Prefs() {
  return (<window title="Prefs">
    <table group={other}><column width={80}>N</column><row value="a" cells={['A']} /><row value="b" cells={['B']} /></table>
    <input value={dir} />
    <button onClick={chooseFolder(dir)}>Browse</button>
    <button enabled={unsaved()} onClick={saveSettings}>Apply</button>
    <button enabled={not(is(other, 'a'))}>x</button>
    <button cancel onClick={closeWindow}>Close</button>
  </window>);
}
function Setup() {
  return (<window title="Setup"><steps><step id="one">
    <input value={dir} />
    <button onClick={chooseFolder(dir)}>Browse</button>
    <button onClick={finish}>Ok</button>
  </step></steps></window>);
}
export const windows = { prefs: Prefs };
export const setup = Setup;
export default function App() {
  return (<window title="Main">
    <table group={item} contextMenu={<menu><item enabled={not(is(item, 'none'))}>Remove</item></menu>}>
      <column width={200}>{__('Name')}</column>
      <column width={60} align="end">{__('Size')}</column>
      <row value="a" cells={[__('First'), 1]} />
      <row value="b" cells={['Second $&', 2]} />
    </table>
    <table><column width={50}></column><row cells={['only']} /></table>
    <table group={silent}><column width={50}>E</column></table>
    <button enabled={not(is(item, 'none'))} onClick={() => openWindow('prefs')}>Prefs</button>
    <input value={notes} lines={2} />
    <text>{path}</text>
    <button onClick={chooseFile(path, { name: __('Torrent files'), extensions: ['torrent'] })}>Open</button>
    <button onClick={() => dir.set('set')}>Set</button>
    <checkbox checked={big}>Big</checkbox>
  </window>);
}
`;
// Nothing but a stored text: no flag at all.
const TEXT_ONLY = `const dir = state('', { save: 'dir' });
export default function App() { return (<window title="M"><input value={dir} /></window>); }
`;
const TABLE_ONLY = `const t = choice('none');
export default function App() { return (<window title="M"><table group={t}><column width={9}>A</column><row value="a" cells={['1']} /></table></window>); }
`;

async function irOf(app: string) {
  const dir = mkdtempSync(join(tmpdir(), 'forge-mactable-'));
  try {
    cpSync(fixture, dir, { recursive: true });
    writeFileSync(join(dir, 'App.tsx'), app);
    writeFileSync(join(dir, 'App.css'), '');
    const { ir, errors } = await buildProjectIr(dir, 'macos');
    assert.deepEqual(errors, []);
    return ir!;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const files = async (app = APP, i18n?: I18nGenOptions) => generateProject(await irOf(app), 'macos', { i18n });
const file = async (name = 'ui_macos.mm', app = APP, i18n?: I18nGenOptions) => (await files(app, i18n)).get(name) as string;

describe('given a table', () => {
  it('when it is generated, then it is a table view in a scroll view, filled by one block of data', async () => {
    const code = await file();
    assert.match(code, /NSScrollView\* w_table_\d+ = \[\[NSScrollView alloc\] init\];/);
    assert.match(code, /ForgeTable_\w+\* table_table_\d+ = /);
    assert.match(code, /@\[ @"First", @"1", @"Second \$&", @"2" \]/);
    assert.equal([...code.matchAll(/viewForTableColumn/g)].length, 1);
    assert.match(code, /setHeaderView:nil/);
  });
  it('when a row is picked, then the flags of the values asked about follow it, and nothing is saved', async () => {
    const code = await file();
    const picked = [...code.matchAll(/table_table_\d+\.picked = \^\(NSInteger row\) \{\n([\s\S]*?)\n {4}\};/g)];
    assert.equal(picked.length, 1);
    assert.match(picked[0][1], /g_flags\[\d+\] = row == -1;/);
    assert.match(picked[0][1], /sync_flags\(\);/);
    assert.doesNotMatch(picked[0][1], /save_/);
  });
  it('when it is right clicked, then the row is picked before the menu, which is of the table', async () => {
    const code = await file();
    assert.match(code, /- \(NSMenu\*\)menuForEvent:\(NSEvent\*\)event \{[\s\S]*?selectRowIndexes:[\s\S]*?\[super menuForEvent:event\]/);
    assert.match(code, /\[table_table_\d+ setMenu:context_table_\d+\];/);
  });
  it('when its window is opened again, then the selection is read again', async () => {
    const second = await file('ui_window_prefs.mm');
    assert.match(second, /void reset_tables\(\)/);
    assert.match(second, /reset_tables\(\);\n {6}sync_flags\(\);/);
  });
  it('when the app has no flag for it, then a window still has reset_tables', async () => {
    const code = await file('ui_macos.mm', TABLE_ONLY);
    assert.doesNotMatch(code, /g_flags/);
  });
});

describe('given a stored text', () => {
  it('when it is generated, then it is loaded, saved and put in what shows it', async () => {
    const code = await file();
    assert.match(code, /std::string g_text\[2\] = \{/);
    assert.match(code, /\[defaults objectForKey:@"dir"\]/);
    assert.match(code, /\[defaults setObject:[^\n]*g_text\[\d\][^\n]*forKey:@"notes"\];/);
    assert.match(code, /g_surface\.show_state\(StateId::s0, g_text\[\d\]/);
  });
  it('when the app has no flag at all, then it is stored the same', async () => {
    const code = await file('ui_macos.mm', TEXT_ONLY);
    assert.doesNotMatch(code, /g_flags/);
    assert.match(code, /load_flags\(\);\n {4}sync_flags\(\);/);
    assert.match(code, /sync_flags\(\);\n {2}save_flags\(\);/);
  });
  it('when the app has language packs, then starting does not write over what is stored', async () => {
    const code = await file('ui_macos.mm', APP, helloI18nOptions());
    assert.doesNotMatch(code, /g_surface\.set_state\(StateId::s[01],/);
  });
  it('when there are two and language packs, then the screen is drawn once, after both are held', async () => {
    const code = await file('ui_macos.mm', APP, helloI18nOptions());
    assert.match(code, /g_surface\.hold_text\(0, [^\n]*\n {2}g_surface\.hold_text\(1, [^\n]*\n {2}g_surface\.refresh_all\(\);/);
    // Drawn after each one, the other field would get its old text back for a moment.
    assert.doesNotMatch(code, /void hold_text\([^}]*(show_state|refresh_all)/);
  });
  it('when it is typed in a second window, then it is held until saved', async () => {
    const second = await file('ui_window_prefs.mm');
    assert.match(second, /g_text\[0\] != g_base_text\[0\]/);
    assert.doesNotMatch(second, /sync_flags\(\);\n {2}save_(flags|and_tell)\(\);/);
  });
  it('when the setup screens show it, then it is stored only when they are finished', async () => {
    const setup = await file('ui_setup.mm');
    assert.doesNotMatch(setup, /sync_flags\(\);\n {2}save_flags\(\);/);
    assert.match(setup, /if \(g_answer != SetupAnswer::Cancel\) save_flags\(\);/);
  });
  it('when another window stores something, then the header declares the hooks', async () => {
    const app = `const dir = state('', { save: 'dir' });
function W() { return (<window title="W"><input value={dir} /><button onClick={saveSettings}>s</button></window>); }
export const windows = { w: W };
export default function App() { return (<window title="M"><button onClick={() => openWindow('w')}>O</button></window>); }
`;
    assert.match(await file('forge_app.hpp', app), /void saved_changed\(\);/);
  });
});

describe('given a button that chooses a path', () => {
  it('when it is clicked, then the system dialog puts what is picked in the state', async () => {
    const code = await file();
    assert.match(code, /choose_path\(\[sender window\], NO, StateId::s2, @\[ @"torrent" \]\);/);
    assert.match(await file('ui_window_prefs.mm'), /choose_path\(\[sender window\], YES, StateId::s0, nil\);/);
    assert.match(code, /NSOpenPanel/);
    assert.match(code, /g_surface\.set_state\(/);
  });
});

describe('given the Edit menu', () => {
  it('when a window has a field, then the main window can cut, copy, paste, select all and undo', async () => {
    const code = await file();
    for (const selector of ['undo:', 'redo:', 'cut:', 'copy:', 'paste:', 'selectAll:']) assert.match(code, new RegExp(`@selector\\(${selector}\\)`));
    assert.doesNotMatch(await file('ui_window_prefs.mm'), /@selector\(paste:\)/);
  });
  it('when only a second window has a field, then the menu is there too', async () => {
    const app = `const v = state('');
function W() { return (<window title="W"><input value={v} /></window>); }
export const windows = { w: W };
export default function App() { return (<window title="M"><button onClick={() => openWindow('w')}>O</button></window>); }
`;
    assert.match(await file('ui_macos.mm', app), /@selector\(paste:\)/);
  });
  it('when the app has no field, then there is none', async () => {
    assert.doesNotMatch(await file('ui_macos.mm', TABLE_ONLY), /@selector\(paste:\)/);
  });
});

const sdk = process.platform === 'darwin' ? spawnSync('xcrun', ['--find', 'clang++']) : undefined;
describe('given the generated macOS sources of tables and stored texts', { skip: sdk?.status === 0 ? false : 'needs the macOS compiler' }, () => {
  const dirs: string[] = [];
  after(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
  const arabic = { tag: 'ar', file: 'hello-0.1.0-ar.lang', sha256: 'ab'.repeat(32), size: 9 };
  const cases = [['', undefined], [' with a language pack', helloI18nOptions()], [' with a right-to-left language', helloI18nOptions({ packs: [arabic] })]] as const;
  const apps = [['all', APP, ['ui_macos.mm', 'ui_window_prefs.mm', 'ui_setup.mm']], ['a text alone', TEXT_ONLY, ['ui_macos.mm']], ['a table alone', TABLE_ONLY, ['ui_macos.mm']]] as const;
  for (const [how, i18n] of cases) {
    for (const [what, app, names] of apps) {
      it(`when ${what} is compiled${how}, then the compiler accepts it without warnings`, async () => {
        const ir = await irOf(app);
        const out = mkdtempSync(join(tmpdir(), 'forge-mactable-src-'));
        dirs.push(out);
        writeProjectFiles(generateProject(ir, 'macos', { i18n }), out);
        for (const name of runtimeFilesFor(i18n, 'macos', ir)) cpSync(join(RUNTIME_DIR, name), join(out, name));
        for (const name of names) {
          const result = spawnSync('xcrun', ['clang++', '-std=c++20', '-fobjc-arc', '-Wall', '-Wextra', '-Werror', '-Wno-unused-parameter', '-Wno-unused-function', '-fsyntax-only', ...(how.includes('right-to-left') ? ['-DFORGE_RTL'] : []), '-I', out, join(out, name)], { encoding: 'utf8' });
          assert.equal(result.status, 0, result.stderr);
        }
      });
    }
  }
});

describe('given a table beside a group with a translated title', () => {
  it('when it is generated for an app with languages, then the group is still a kind the language can rename', async () => {
    const app = `const t = choice('none');
export default function App() { return (<window title="M"><group title={__('Box')}><table group={t}><column width={9}>{__('A')}</column><row value="a" cells={['1']} /></table></group></window>); }
`;
    const code = await file('ui_macos.mm', app, helloI18nOptions());
    assert.match(code, /enum class Kind \{[^}]*\bGroup\b[^}]*\};/);
  });
});

// The program behind the screens on Windows: rows, values and conditions, and the hook that brings a window up to date.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { PIECES } from '../../src/gen/pieces.ts';
import { app } from '../ir/menu-app.ts';
import { helloI18nOptions } from './helpers.ts';
import { programIr } from './program-app.ts';
import { tableIr, ROWS } from './windows-data-app.ts';

const gen = async (source: string, options = {}) => generateProject(await app(source, 'windows'), 'windows', options);
const window = (body: string, head = '') => `const f = programFlag('f'); const t = programText('t'); const s = state(true); const k = state(true, { save: 'k' });
${head}export default function App() { return (<window title="M">${body}</window>); }\n`;
const main = (files: Awaited<ReturnType<typeof gen>>) => files.get('ui_windows.cpp') as string;
const body = (code: string, name: string): string => new RegExp(`\\n(?:\\w+ )+${name}\\([^\\n]*\\) \\{\\n([\\s\\S]*?)\\n\\}\\n`).exec(code)?.[1] ?? '';

describe('given a condition in a Windows window', () => {
  it('when Windows is asked for it, then it has it', () => {
    assert.ok(PIECES.windows.includes('when'));
  });
  it('when nothing else in the window has a flag, then it still has them, reads the stored one and answers', async () => {
    const code = main(await gen(window('<button onClick={when(k, quit)}>b</button>')));
    assert.match(code, /bool g_flags\[\d\]/);
    assert.match(code, /load_flags\(\);\n\s+sync_flags\(\);/);
    assert.match(code, /\[\[maybe_unused\]\] void save_flags\(\)/, 'nothing here changes it');
    assert.match(code, /Surface g_surface = \{\.set_state = set_state, \.is_on = \[\]\(FlagId id\) \{ return id == FlagId::f\d && g_flags\[\d\]; \}, /);
  });
  it('when the condition is on an item of a menu, then it does too', async () => {
    const code = main(await gen(window('<text contextMenu={<menu><item onClick={when(s, quit)}>x</item></menu>}>t</text>')));
    assert.match(code, /\.is_on = /);
  });
  it('when only another window has conditions, then this one has nothing of them', async () => {
    const code = main(await gen(`const s = state(true); function W() { return (<window title="W"><button onClick={when(s, closeWindow)}>b</button></window>); }
export const windows = { w: W }; export default function App() { return (<window title="M"><button onClick={() => openWindow('w')}>o</button></window>); }`));
    assert.doesNotMatch(code, /is_on|g_flags/);
  });
});

describe('given the values of the program in a Windows window', () => {
  it('when Windows is asked for them, then it has them', () => {
    assert.ok(PIECES.windows.includes('program-values'));
  });
  for (const options of [{}, { windowsTables: true }]) {
    it(`when a flag enables something ${JSON.stringify(options)}, then the hook reads it before what is computed from it`, async () => {
      const code = main(await gen(window('<button enabled={not(f)}>b</button>'), options));
      const sync = body(code, 'sync_flags');
      assert.match(sync, /^ {2}g_flags\[(\d)\] = forge_app::program_flag\(forge_app::FlagId::f\d\);\n {2}g_flags\[\d\] = !g_flags\[\1\];/);
      assert.equal(body(code, 'program_changed'), '  sync_flags();');
      assert.match(code, /sync_flags\(\);\n\s+forge::add_hook\(program_changed\);\n\s+layout\(\);\n\s+ShowWindow/);
    });
    it(`when a flag shows something ${JSON.stringify(options)}, then the window is laid out only when one changed`, async () => {
      const code = main(await gen(window('<text visible={f}>x</text>'), options));
      assert.match(body(code, 'program_changed'), /bool before\[\d\];\n {2}memcpy\(before, g_flags, sizeof\(before\)\);\n {2}sync_flags\(\);\n {2}if \(memcmp\(before, g_flags, sizeof\(before\)\) != 0\) layout\(\);/);
    });
  }
  for (const [how, options] of [['', {}], [', with languages', { i18n: helloI18nOptions() }], [', as tables', { i18n: helloI18nOptions(), windowsTables: true }]] as const) {
    it(`when it shows a text${how}, then only the hook writes it, however long it is`, async () => {
      const code = main(await gen(window('<text>{t}</text><radio row group={c} value="a" count={t}>A</radio>', "const c = choice('a');\n"), options));
      assert.match(code, /constexpr ProgramText kProgramTexts\[\] = \{\{0, StateId::s\d, kProgramLabel\}, \{1, StateId::s\d, kProgramCount\}\};/);
      assert.match(body(code, 'program_changed'), /if \(show_program_texts\(h, kProgramTexts, 2\)\) layout\(\);/);
      assert.doesNotMatch(code, /wchar_t text_s\d|kTextState/);
      assert.doesNotMatch(body(code, 'refresh_all'), /g_states/);
    });
  }
  it('when a window has nothing of the program, then it has no hook', async () => {
    const files = generateProject(await programIr('windows'), 'windows');
    assert.match(files.get('ui_window_confirm.cpp') as string, /add_hook/, 'it shows a text');
    const code = main(await gen(window("<button onClick={call('go')}>b</button>")));
    assert.doesNotMatch(code, /add_hook|program_changed|g_flags/);
  });
});

describe('given the rows of the program in a Windows window', () => {
  const TABLE = "<table rows={programRows('r', { onPick: 'p' })}><column width={90} align=\"end\" texts={{ on: __('On') }}>{__('Name')}</column></table>";
  it('when Windows is asked for them, then it has them', () => {
    assert.ok(PIECES.windows.includes('program-rows'));
  });
  it('when they are shown, then the list asks for what it shows, and one call follows a change', async () => {
    const code = main(await gen(window(TABLE)));
    assert.match(code, /LVS_REPORT \| LVS_SINGLESEL \| LVS_SHOWSELALWAYS \| LVS_NOSORTHEADER \| LVS_OWNERDATA/);
    assert.match(code, /Table table_(\w+) = \{columns_\1, nullptr, 1, 0, 0, -1, true, &forge_app::rows_\1\};/);
    assert.match(code, /make_list\(h\[0\], table_\w+, nullptr, nullptr, titles_\w+, nullptr\);/);
    assert.match(body(code, 'program_changed'), /^ {2}show_rows\(h\[0\], forge_app::rows_\w+\);/);
    assert.match(code, /forge::add_hook\(program_changed\);/);
    assert.doesNotMatch(code, /cells_table/);
  });
  it('when the app has languages, then the header follows them, and the program says the rows', async () => {
    const code = main(await gen(window(TABLE), { i18n: helloI18nOptions() }));
    assert.match(code, /fill_list<Text>\(h\[0\], table_\w+, titles_\w+, nullptr\);/);
  });
  for (const options of [{}, { windowsTables: false }]) {
    it(`when its window is shown again ${JSON.stringify(options)}, then the program still says what is selected`, async () => {
      const files = await gen(`const s = state(false); function W() { return (<window title="W">${TABLE}<checkbox checked={s}>s</checkbox></window>); }
export const windows = { w: W }; export default function App() { return (<window title="M"><button onClick={() => openWindow('w')}>o</button></window>); }`, options);
      const code = files.get('ui_window_w.cpp') as string;
      assert.doesNotMatch(code, /select_row/);
      assert.match(code, /forge::add_hook\(program_changed\);\n\s+layout\(\);\n\s+ShowWindow/);
    });
  }
});

describe('given an app without a program', () => {
  it('when it has a table, then nothing of a program is in its window', async () => {
    for (const options of [{}, { windowsTables: true }]) {
      const code = main(generateProject(await tableIr(`<table group={picked}>${ROWS}</table><text visible={is(picked, 'a')}>x</text>`), 'windows', options));
      assert.doesNotMatch(code, /program|is_on|add_hook|OWNERDATA|win_program/i);
    }
  });
});

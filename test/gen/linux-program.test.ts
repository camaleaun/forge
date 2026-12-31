// The GTK side of an app fed by its program: rows, flags and texts that its C++ gives, and actions with a condition.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { app } from '../ir/menu-app.ts';
import { helloI18nOptions } from './helpers.ts';
import { PROGRAM_APP, programIr } from './program-app.ts';

const made = async (source: string, i18n = false) => generateProject(await app(source, 'linux'), 'linux', i18n ? { i18n: helloI18nOptions() } : {});
const DECLARED: [RegExp, string][] = [
  [/\bf\b/, "const f = programFlag('f');"], [/\{t\}/, "const t = programText('t');"], [/\{u\}/, "const u = programText('u');"],
  [/when\(s/, 'const s = state(true);'], [/\{r\}/, "const r = programRows('r');"], [/\bg\b/, "const g = choice('none');"],
];
const states = (body: string): string => DECLARED.filter(([used]) => used.test(body)).map(([, line]) => `${line}\n`).join('');
const main = async (body: string, i18n = false): Promise<string> => (await made(`${states(body)}export default function App() { return (<window title="M">${body}</window>); }\n`, i18n)).get('ui_linux.cpp') as string;
const TABLE = '<table id="list" rows={r}><column width={20}>N</column></table>';
const hookOf = (source: string): string => /void from_program\(\) \{\n([\s\S]*?)\n\}\n/.exec(source)![1];

describe('given a GTK window with rows of the program', () => {
  it('when it is built, then its table has no rows of its own, one can be selected, and the hook refreshes it', async () => {
    const source = await main(TABLE);
    assert.match(source, /static Table table_list = \{columns_list, 1, nullptr, 0\};\n +table_list\.listing = &rows_list;\n +GtkWidget\* w_list = make_table\(&table_list, true\);/);
    assert.match(source, /if \(table->listing\) g_signal_connect\(one, "notify::selected", G_CALLBACK\(on_listed\), table\);/);
    assert.equal(hookOf(source), '  refresh_listings();');
    assert.match(source, / {2}forge::add_hook\(from_program\);\n {2}gtk_window_present\(GTK_WINDOW\(window\)\);/);
  });
  it('when the window has a table with a group too, then showing it again leaves the rows of the program alone', async () => {
    const source = await main(`${TABLE}<table group={g}><column width={9}>N</column><row value="a" cells={['A']} /></table><text visible={is(g, 'a')}>a</text>`);
    assert.match(source, /if \(!table->listing && GTK_IS_SINGLE_SELECTION\(table->rows\)\) select_row\(table\);/);
  });
});

describe('given a GTK window with values of the program', () => {
  it('when the flags are worked out, then the ones of the program are read first', async () => {
    const source = await main('<button enabled={not(f)}>b</button>');
    assert.match(source, /void sync_flags\(\) \{\n {2}g_flags\[(\d)\] = forge_app::program_flag\(forge_app::FlagId::f0\);\n {2}g_flags\[\d\] = !g_flags\[\1\];/);
    assert.equal(hookOf(source), '  sync_flags();');
  });
  it('when it shows texts, then the hook sets them, and with languages it draws once', async () => {
    const plain = hookOf(await main('<text>{t}</text><text>{u}</text>'));
    assert.equal(plain, '  g_surface.set_state(StateId::s0, program_text(StateId::s0));\n  g_surface.set_state(StateId::s1, program_text(StateId::s1));');
    const translated = hookOf(await main('<text>{t}</text><text>{u}</text>', true));
    assert.equal(translated, '  g_surface.keep(StateId::s0, Text(program_text(StateId::s0)));\n  g_surface.keep(StateId::s1, Text(program_text(StateId::s1)));\n  g_surface.refresh_all();');
  });
});

describe('given an action with a condition in a GTK window', () => {
  it('when it is asked, then the window answers with its flags, and has no hook without anything of the program', async () => {
    const source = await main('<button onClick={when(s, quit)}>b</button>');
    assert.match(source, / {2}bool is_on\(FlagId id\) override;\n/);
    assert.match(source, /\nbool GtkSurface::is_on\(FlagId id\) \{ return id == FlagId::f0 && g_flags\[0\]; \}\n/);
    assert.ok(source.indexOf('bool g_flags[') < source.indexOf('GtkSurface::is_on'));
    assert.doesNotMatch(source, /add_hook\(from_program\)/);
  });
});

describe('given an app fed by its program with two GTK windows', () => {
  it('when it is generated, then each window hears of what it shows', async () => {
    const files = generateProject(await programIr('linux'), 'linux');
    assert.match(files.get('ui_linux.cpp') as string, /forge::add_hook\(from_program\);/);
    const confirm = files.get('ui_window_confirm.cpp') as string;
    assert.match(confirm, /forge::add_hook\(from_program\);/);
    assert.match(hookOf(confirm), /program_text\(StateId::s1\)/);
    assert.doesNotMatch(hookOf(confirm), /StateId::s0|refresh_listings/);
    assert.doesNotMatch([...files.values()].join(''), /Made-up/);
    assert.ok(PROGRAM_APP.includes('Made-up'));
  });
});

describe('given the setup screens of a GTK app fed by its program', () => {
  it('when they are generated, then they do not listen to it: their window is gone when the app opens', async () => {
    const files = await made(`const f = programFlag('f'); const s = state(true);
function Setup() { return (<window title="S"><steps><step id="one"><button onClick={when(s, finish)}>b</button></step></steps></window>); }
export const setup = Setup;
export default function App() { return (<window title="M"><button enabled={f}>b</button></window>); }\n`);
    const setup = files.get('ui_setup.cpp') as string;
    assert.match(setup, /bool GtkSurface::is_on/);
    assert.doesNotMatch(setup, /from_program|program_flag/);
    assert.match(files.get('ui_linux.cpp') as string, /from_program/);
  });
});

describe('given a GTK app without a program', () => {
  it('when it is generated, then its windows have nothing of it', async () => {
    const source = await main(`<table group={g}><column width={9}>N</column><row value="a" cells={['A']} /></table><text visible={is(g, 'a')}>a</text>`);
    assert.doesNotMatch(source, /listing|from_program|is_on/);
  });
});

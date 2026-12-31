// <radio row>, <select group> and states computed from others on Windows.
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generateProject, RUNTIME_DIR } from '../../src/gen/index.ts';
import type { I18nGenOptions } from '../../src/gen/i18n-options.ts';
import { irOf, navIr, prefsIr } from './windows-nav-app.ts';
import { helloI18nOptions } from './helpers.ts';

const kit = readFileSync(`${RUNTIME_DIR}win_kit.hpp`, 'utf8');
const windowsOf = async (source: string, options: { i18n?: I18nGenOptions } = {}, css = ''): Promise<string> =>
  generateProject(await irOf(source, css), 'windows', options).get('ui_windows.cpp') as string;
const app = (body: string, head = ''): string => `${head}export default function App() { return (<window title="M">${body}</window>); }\n`;

describe('given a state computed from others', () => {
  const head = 'const a = state(false);\nconst b = state(true);\n';
  it('when a box changes, then the computed states are set in order, before the controls follow them', async () => {
    const code = await windowsOf(app('<checkbox checked={a}>A</checkbox><group title="G" enabled={not(a)}><checkbox checked={b} enabled={b}>B</checkbox></group>', head));
    const sync = code.slice(code.indexOf('void sync_flags() {'), code.indexOf('void flags_changed()'));
    assert.match(sync, /^void sync_flags\(\) \{\n  g_flags\[2\] = !g_flags\[0\];\n  g_flags\[3\] = g_flags\[2\] && g_flags\[1\];\n  SendMessageW/);
  });
  it('when it follows unsaved(), then unsaved() is read first', async () => {
    const ir = await irOf(`const a = state(false, { save: 'a' });
function W() { return (<window title="W"><checkbox checked={a}>A</checkbox><button enabled={not(unsaved())} onClick={() => saveSettings()}>S</button></window>); }
export const windows = { w: W };
export default function App() { return (<window title="M"><button onClick={() => openWindow('w')}>O</button></window>); }
`);
    const code = generateProject(ir, 'windows').get('ui_window_w.cpp') as string;
    assert.match(code, /void sync_flags\(\) \{\n  g_flags\[(\d)\] = differs\(\);\n  g_flags\[\d\] = !g_flags\[\1\];/);
  });
});

describe('given a list of a choice', () => {
  const head = "const p = choice('b');\n";
  const body = '<select group={p}><option value="a">Alpha</option><option value="b">Beta</option></select>';
  let code = '';
  before(async () => {
    code = await windowsOf(app(body, head));
  });
  it('when it is the only control, then it is a dropdown filled when it is made', () => {
    assert.match(code, /L"COMBOBOX"/);
    assert.match(code, /static constexpr const wchar_t\* names_select_1\[\] = \{L"Alpha", L"Beta"\};/);
    assert.match(code, /add_options\(h\[0\], names_select_1, 2\);/);
  });
  it('when the choice changes, then the list shows it', () => {
    assert.match(code, /constexpr unsigned short of_select_1\[\] = \{0, 1\};/);
    assert.match(code, /show_option\(h\[0\], g_flags, of_select_1, 2\);/);
  });
  it('when one is picked, then its value is chosen', () => {
    assert.match(code, /CBN_SELCHANGE \|\| HIWORD\(wparam\) == CBN_CLOSEUP\) \{ const int flag = picked_flag\(h\[0\], of_select_1, 2\); if \(flag >= 0 && !g_flags\[flag\]\) \{ choose_flag\(flag\); flags_changed\(\); \} \}/);
    assert.match(code, /void choose_flag\(int flag\)/);
  });
  it('when the app has language packs, then its options are rendered again in each language', async () => {
    const translated = await windowsOf(app(body, head), { i18n: helloI18nOptions() });
    const refresh = translated.slice(translated.indexOf('void refresh_all() {'), translated.indexOf('\n}', translated.indexOf('void refresh_all() {')));
    assert.match(refresh, /render\(/);
    assert.match(refresh, /set_choices\(h\[0\], shown, 2, 0\);\n +show_option\(h\[0\], g_flags, of_select_1, 2\);/);
    assert.doesNotMatch(translated, /add_options|values_select|choose_select/);
  });
});

describe('given a list in a window that keeps its changes', () => {
  it('when the choice is saved, then picking another value waits for saving', async () => {
    const code = generateProject(await prefsIr(), 'windows').get('ui_window_prefs.cpp') as string;
    assert.match(code, /bool differs\(\) \{\n  for \(const unsigned short i : kHeld\)\n    if \(g_flags\[i\] != g_base\[i\]\) return true;/);
    assert.match(code, /CBN_SELCHANGE/);
    assert.match(code, /show_option\(h\[0\], g_flags, of_select_/);
  });
});

describe('given rows', () => {
  let code = '';
  let window = '';
  before(async () => {
    const ir = await navIr();
    const files = generateProject(ir, 'windows');
    code = files.get('ui_windows.cpp') as string;
    window = files.get('ui_window_extra.cpp') as string;
  });
  it('when they are made, then they are radios that receiving the focus does not choose', () => {
    assert.match(code, /WS_TABSTOP \| BS_AUTORADIOBUTTON/);
    assert.match(code, /SendMessageW\(h\[0\], BM_SETDONTCLICK, TRUE, 0\);/);
    assert.match(code, /SendMessageW\(h\[1\], BM_SETDONTCLICK, TRUE, 0\);/);
  });
  it('when they paint, then forge draws them in light and in dark, with their icon', () => {
    assert.match(code, /case 100:\n +return draw_row\(draw, &forge_icons::icon_0, DT_NOPREFIX, g_dpi, false\);/);
    assert.match(code, /case 101:\n +return draw_row\(draw, nullptr, DT_NOPREFIX, g_dpi, false\);/);
    assert.match(window, /WM_NOTIFY/);
    assert.doesNotMatch(window, /theme::dark\(\)\) return draw_check/);
  });
  it('when they lie on a background, then each is told that color', () => {
    assert.match(code, /case 100:\n(?: +case \d+:\n)* +behind = theme::color\(COLOR_WINDOW\);/);
  });
  it('when they are measured, then they have their own size', () => {
    assert.match(code, /row_size\(h\[0\], fonts\[\d\], DT_NOPREFIX, true, g_dpi\)/);
  });
  it('when the count is a state, then setting it changes the count and keeps the text', () => {
    assert.match(code, /L"Network\\t3"/);
    assert.match(code, /put_row\(h\[1\], text_\w+, true\);/);
  });
  it('when the app has language packs, then the text and the count are rendered apart', async () => {
    const translated = await windowsOf(app('<radio row group={p} value="a" count={n}>Alpha</radio>', "const p = choice('a');\nconst n = state('1');\n"), { i18n: helloI18nOptions() });
    assert.match(translated, /put_row\(h\[0\], render\(g_states\[[^\n]*\]\)\.c_str\(\), true\)/);
  });
  it('when an app has no dark mode, then rows are still drawn', async () => {
    const ir = await navIr();
    ir.app.darkMode = false;
    const light = generateProject(ir, 'windows').get('ui_windows.cpp') as string;
    assert.match(light, /return draw_row\(/);
    assert.doesNotMatch(light, /theme::dark\(\)\) return draw_check/);
  });
  it('when a row is drawn, then the chosen one is filled with the line color and the keyboard focus shows', () => {
    const body = kit.slice(kit.indexOf(' draw_row('), kit.indexOf('\n}', kit.indexOf(' draw_row(')));
    assert.match(body, /behind_brush\(row, dc\)/);
    assert.match(body, /COLOR_BTNSHADOW/);
    assert.match(body, /DrawFocusRect/);
  });
});

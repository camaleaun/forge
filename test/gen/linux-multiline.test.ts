// The GTK side of <input lines>.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { helloI18nOptions } from './helpers.ts';
import { NAVIGATION_STATES, navigationIr } from './navigation-app.ts';

const app = (body: string, css = '') => navigationIr(body, { css, states: `import './App.css';\n${NAVIGATION_STATES}` });
const main = async (body: string, css = ''): Promise<string> => generateProject(await app(body, css), 'linux').get('ui_linux.cpp') as string;
const AREA = '<input value={count} lines={4} />';

describe('given a field of several lines in a GTK app', () => {
  it('when it is built, then it is a wrapping text view in a framed scroller, where Tab still moves the focus', async () => {
    const source = await main(AREA);
    assert.match(source, /GtkWidget\* (text_input_\d+) = gtk_text_view_new\(\);\n  gtk_text_view_set_wrap_mode\(GTK_TEXT_VIEW\(\1\), GTK_WRAP_WORD_CHAR\);\n  gtk_text_view_set_accepts_tab\(GTK_TEXT_VIEW\(\1\), FALSE\);/);
    assert.match(source, /GtkWidget\* (w_input_\d+) = gtk_scrolled_window_new\(\);[\s\S]*gtk_scrolled_window_set_has_frame\(GTK_SCROLLED_WINDOW\(\1\), TRUE\);\n  gtk_scrolled_window_set_child\(GTK_SCROLLED_WINDOW\(\1\), text_input_\d+\);/);
  });
  it('when CSS sets no height, then it is as high as its lines of text', async () => {
    assert.match(await main(AREA), /set_lines\(w_input_\d+, text_input_\d+, 4\);/);
  });
  it('when CSS sets a height, then that is its height', async () => {
    const source = await main(AREA, 'input { height: 90px; }');
    assert.match(source, /gtk_widget_set_size_request\(w_input_\d+, -1, 90\);/);
    assert.doesNotMatch(source, /set_lines\(w_/);
  });
  it('when CSS colors it, then the text and the field behind it take the colors', async () => {
    assert.match(await main(AREA, 'input { color: #ff0000; background: #00ff00; }'), /#w_input_\d+ textview, #w_input_\d+ textview text \{ background-color: rgba\(0, 255, 0, 1\); color: rgba\(255, 0, 0, 1\); \}/);
  });
  it('when it shows a state, then both follow each other', async () => {
    const source = await main(AREA);
    assert.match(source, /set_area\(text_input_\d+, "3"\);\n[\s\S]*g_surface\.add_area\(StateId::s0, text_input_\d+\);\n  g_signal_connect\(gtk_text_view_get_buffer\(GTK_TEXT_VIEW\(text_input_\d+\)\), "changed", G_CALLBACK\(on_area_typed\), GINT_TO_POINTER\(static_cast<int>\(StateId::s0\)\)\);/);
    assert.match(source, /void set_state\(StateId id, const char\* text\) override \{\n    for \(const auto& area : areas_\)/);
  });
  it('when the app has languages, then the fields are written again with the texts and typing is kept', async () => {
    const source = generateProject(await app(AREA), 'linux', { i18n: helloI18nOptions() }).get('ui_linux.cpp') as string;
    assert.match(source, /for \(const auto& area : areas_\)[\s\S]*--refreshing_;/);
    assert.match(source, /void on_area_typed\([^)]*\) \{\n  if \(g_writing \|\| g_surface\.refreshing\(\)\) return;/);
  });
  it('when it is enabled and visible by a state, then the whole field follows it', async () => {
    const source = await main('<input value={count} lines={2} enabled={on} visible={auth} /><checkbox checked={on}>On</checkbox><checkbox checked={auth}>A</checkbox>');
    assert.match(source, /g_visible\.push_back\(\{w_input_\d+, \d\}\);/);
    assert.match(source, /g_enabled\.push_back\(\{w_input_\d+, \d\}\);/);
  });
  it('when an app has none, then it carries nothing of them', async () => {
    assert.doesNotMatch(await main('<input value={count} />'), /text_view|set_area|add_area/);
  });
});

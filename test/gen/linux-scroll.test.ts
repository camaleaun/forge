// The GTK side of overflow: scroll.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { NAVIGATION_STATES, navigationIr } from './navigation-app.ts';

const main = async (body: string, css: string): Promise<string> => generateProject(await navigationIr(body, { css, states: `import './App.css';\n${NAVIGATION_STATES}` }), 'linux').get('ui_linux.cpp') as string;
const PAGE = '<view class="page"><text>A</text><checkbox checked={on}>On</checkbox></view>';
const CSS = '.page { flex: 1; overflow: scroll; padding: 8px; }';

describe('given a view that scrolls in a GTK app', () => {
  it('when it is built, then its box sits in a scroller that only goes up and down', async () => {
    const source = await main(PAGE, CSS);
    assert.match(source, /GtkWidget\* (w_view_\d+) = gtk_box_new/);
    assert.match(source, /GtkWidget\* (scroll_view_\d+) = gtk_scrolled_window_new\(\);\n  gtk_scrolled_window_set_policy\(GTK_SCROLLED_WINDOW\(\1\), GTK_POLICY_NEVER, GTK_POLICY_AUTOMATIC\);\n  gtk_scrolled_window_set_child\(GTK_SCROLLED_WINDOW\(\1\), w_view_\d+\);/);
  });
  it('when it is placed, then the scroller takes the room and the box keeps the padding', async () => {
    const source = await main(PAGE, CSS);
    assert.match(source, /gtk_widget_set_vexpand\(scroll_view_\d+, TRUE\);/);
    assert.match(source, /gtk_box_append\(GTK_BOX\(w_window_0\), scroll_view_\d+\);/);
    assert.match(source, /#w_view_\d+ \{ padding: 8px 8px 8px 8px; \}/);
    assert.doesNotMatch(source, /gtk_box_append\(GTK_BOX\(w_window_0\), w_view_/);
  });
  it('when it does not grow, then what is inside does not make the scroller grow', async () => {
    const source = await main(PAGE, '.page { overflow: scroll; height: 60px; }');
    assert.match(source, /gtk_widget_set_vexpand\(scroll_view_\d+, FALSE\);/);
    assert.match(source, /gtk_widget_set_size_request\(scroll_view_\d+, -1, 60\);/);
  });
  it('when the window has space-between, then the gap goes before the scroller', async () => {
    const source = await main(`<text>T</text>${PAGE}`, `window { justify-content: space-between; gap: 6px; } ${CSS} @media (max-width: 300px) { window { gap: 2px; } }`);
    assert.match(source, /gtk_widget_set_margin_top\(scroll_view_\d+, /);
    assert.doesNotMatch(source, /gtk_widget_set_margin_top\(w_view_/);
  });
});

// The GTK side of <table>.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { helloI18nOptions } from './helpers.ts';
import { navigationIr } from './navigation-app.ts';

const STATES = "import './App.css';\nconst picked = choice('none');\nconst from = choice('b');\n";
const app = (body: string, { window = false, css = '' } = {}) => navigationIr(body, { window, css, states: STATES });
const main = async (body: string, css = ''): Promise<string> => generateProject(await app(body, { css }), 'linux').get('ui_linux.cpp') as string;
const ROWS = '<column width={200}>Name</column><column width={60} align="end">Size</column><row value="a" cells={[\'One\', 1]} /><row value="b" cells={[\'$& two\', 2]} />';
const PICKS = `<table group={picked}>${ROWS}</table><button enabled={not(is(picked, 'none'))}>Remove</button><text visible={is(picked, 'b')}>B</text>`;

describe('given a table in a GTK app', () => {
  it('when it is built, then its columns and rows are data and one loop makes a column view in a scroller', async () => {
    const source = await main(`<table>${ROWS}</table>`);
    assert.match(source, /static const TableColumn columns_table_\d+\[\] = \{\{"Name", 200, 0\.0f\}, \{"Size", 60, 1\.0f\}\};/);
    assert.match(source, /static const char\* const cells_table_\d+\[\] = \{"One", "1", "\$& two", "2"\};/);
    assert.match(source, /GtkWidget\* w_table_\d+ = make_table\(&table_table_\d+, false\);/);
    assert.match(source, /gtk_column_view_column_set_fixed_width/);
    assert.equal(source.match(/gtk_column_view_append_column/g)?.length, 1);
  });
  it('when it has no group, then nothing in it can be selected', async () => {
    const source = await main(`<table>${ROWS}</table>`);
    assert.doesNotMatch(source, /on_row_picked|reset_tables/);
  });
  it('when the app asks about its rows, then picking one turns those flags on and nothing is stored', async () => {
    const source = await main(PICKS);
    assert.match(source, /static const int flags_table_\d+\[\]\[2\] = \{\{\d, -1\}, \{\d, 1\}\};/);
    assert.match(source, /make_table\(&table_table_\d+, true\);/);
    assert.match(source, /gtk_single_selection_set_autoselect\([^)]*, FALSE\);/);
    assert.match(source, /g_flags\[table->flags\[i\]\[0\]\] = table->flags\[i\]\[1\] == row;\n  \}\n  sync_flags\(\);\n\}/);
    assert.match(source, /G_CALLBACK\(on_row_picked\)/);
  });
  it('when a row is right clicked, then it is picked before the menu of the table opens', async () => {
    const source = await main(`<table group={picked} contextMenu={<menu><item enabled={is(picked, 'a')}>Start</item></menu>}>${ROWS}</table>`);
    assert.match(source, /gtk_event_controller_set_propagation_phase\(GTK_EVENT_CONTROLLER\(press\), GTK_PHASE_CAPTURE\);/);
    assert.match(source, /add_context_menu\(window, w_table_\d+, menu_\d+\);/);
  });
  it('when its headers are all empty, then it shows none', async () => {
    const source = await main('<table><column width={50}></column><row cells={[1]} /></table>');
    assert.match(source, /\{"", 50, 0\.0f\}/);
    assert.match(source, /if \(!titled\) gtk_widget_set_visible\(gtk_widget_get_first_child\(view\), FALSE\);/);
  });
  it('when it has no rows, then it has no cells to declare', async () => {
    assert.match(await main('<table><column width={50}>N</column></table>'), /static Table table_table_\d+ = \{columns_table_\d+, 1, nullptr, 0\};/);
  });
  it('when it has no size of its own, then it is 240 by 120 where nothing else sizes it', async () => {
    const source = await main(`<view>${ROWS && `<table>${ROWS}</table>`}</view>`, 'view { align-items: start; }');
    assert.match(source, /gtk_widget_set_size_request\(w_table_\d+, 240, 120\);/);
  });
  it('when it is stretched or grows, then that side has no size of its own', async () => {
    const source = await main(`<table>${ROWS}</table>`, 'table { flex: 1; }');
    assert.doesNotMatch(source, /gtk_widget_set_size_request\(w_table_/);
  });
  it('when its window is shown again, then each table selects what it started with', async () => {
    const made = generateProject(await app(`<table group={from}>${ROWS}</table><text visible={is(from, 'a')}>A</text>`, { window: true }), 'linux');
    const source = made.get('ui_window_prefs.cpp') as string;
    assert.match(source, /static Table table_table_\d+ = \{columns_table_\d+, 2, cells_table_\d+, 2, flags_table_\d+, 1, 1\};/);
    assert.match(source, /void reset_tables\(\) \{/);
    assert.match(source, /reset_tables\(\);\n +sync_flags\(\);/);
  });
  it('when the app has languages, then headers and cells follow them', async () => {
    const body = `<table><column width={50}>{__('Name')}</column><row cells={[__('Seeding')]} /></table>`;
    const source = generateProject(await app(body), 'linux', { i18n: helloI18nOptions() }).get('ui_linux.cpp') as string;
    assert.match(source, /static const Text cells_table_\d+\[\] = \{Text::msg\(\d+\)\};/);
    assert.match(source, /retranslate_tables\(\);\n    --refreshing_;/);
  });
  it('when its columns are narrower than it is, then its sides do not glow as if scrolled past the end', async () => {
    const source = await main(`<table>${ROWS}</table>`);
    assert.match(source, /gtk_widget_add_css_class\(scroll, "forge-table-scroll"\);/);
    assert.match(source, /scrolledwindow\.forge-table-scroll > overshoot\.right \{ background: none; box-shadow: none; \}/);
  });
  it('when an app has none, then it carries nothing of them', async () => {
    assert.doesNotMatch(await main('<text>x</text>'), /column_view|TableColumn/);
  });
});

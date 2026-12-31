// The GTK side of <radio row>, <select group>, not() and enabled inside enabled groups.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { helloI18nOptions } from './helpers.ts';
import { navigationIr } from './navigation-app.ts';

const main = async (body: string): Promise<string> => generateProject(await navigationIr(body), 'linux').get('ui_linux.cpp') as string;
const inWindow = async (body: string): Promise<string> => generateProject(await navigationIr(body, { window: true }), 'linux').get('ui_window_prefs.cpp') as string;
const syncOf = (source: string): string => source.slice(source.indexOf('void sync_flags() {'), source.indexOf('\n}\n', source.indexOf('void sync_flags() {')));

describe('given states computed from others in a GTK app', () => {
  const BODY = '<checkbox checked={on}>On</checkbox><group title="G" enabled={not(on)}><group title="H" enabled={auth}><button>x</button></group></group><checkbox checked={auth}>Auth</checkbox>';
  it('when the flags are synced, then they are computed first, each after what it is made of', async () => {
    const sync = syncOf(await main(BODY));
    assert.match(sync, /^void sync_flags\(\) \{\n  g_flags\[2\] = !g_flags\[0\];\n  g_flags\[3\] = g_flags\[2\] && g_flags\[1\];\n  for /);
  });
  it('when a window keeps its changes, then unsaved() comes before them', async () => {
    const sync = syncOf(await inWindow(`${BODY}<button enabled={not(unsaved())}>a</button><button onClick={saveSettings}>Save</button>`));
    assert.match(sync, /^void sync_flags\(\) \{\n  g_flags\[(\d)\] = differs\(\);\n  g_flags\[\d\] = !g_flags\[\d\];\n/);
  });
});

const SELECT = '<select group={kind} enabled={on} visible={auth}><option value="none">{__(\'None\')}</option><option value="http">HTTP</option></select><checkbox checked={on}>On</checkbox><checkbox checked={auth}>Auth</checkbox>';

describe('given a list to pick one value from in a GTK app', () => {
  const plain = '<select group={kind}><option value="none">None</option><option value="http">HTTP</option></select>';
  it('when it is built, then it is a drop-down of its options that needs no language pack', async () => {
    const source = await main(plain);
    assert.match(source, /const char\* const items_(\w+)\[\] = \{"None", "HTTP", nullptr\};\n  GtkWidget\* w_\1 = gtk_drop_down_new_from_strings\(items_\1\);/);
    assert.doesNotMatch(source, /add_language|on_language_selected/);
  });
  it('when the flags are synced, then the list shows the chosen value', async () => {
    const source = await main(plain);
    assert.match(source, /g_picks\.push_back\(\{w_\w+, \{2, 3\}\}\);/);
    assert.match(syncOf(source), /for \(const auto& pick : g_picks\)[\s\S]*gtk_drop_down_set_selected\(GTK_DROP_DOWN\(pick\.first\), selected\);/);
  });
  it('when a value is picked, then it is chosen and stored like a radio', async () => {
    const source = await main(plain);
    assert.match(source, /g_signal_connect\(w_\w+, "notify::selected", G_CALLBACK\(on_pick\), nullptr\);/);
    assert.match(source, /choose_flag\(flag\);\n  sync_flags\(\);\n  save_flags\(\);/);
  });
  it('when the window keeps its changes, then picking stores nothing by itself', async () => {
    const source = await inWindow(`${plain}<button onClick={saveSettings}>Save</button>`);
    const picked = source.slice(source.indexOf('void on_pick('), source.indexOf('\n}\n', source.indexOf('void on_pick(')));
    assert.match(picked, /sync_flags\(\);/);
    assert.doesNotMatch(picked, /save/);
  });
  it('when it is enabled and visible by a state, then it follows it', async () => {
    const source = await main(SELECT);
    assert.match(source, /g_enabled\.push_back\(\{w_select_1, \d\}\);/);
    assert.match(source, /g_visible\.push_back\(\{w_select_1, \d\}\);/);
  });
  it('when an option is a message, then it follows the language without choosing anything while it is rewritten', async () => {
    const ir = await navigationIr(SELECT);
    const source = generateProject(ir, 'linux', { i18n: helloI18nOptions() }).get('ui_linux.cpp') as string;
    assert.match(source, /g_surface\.bind_option\(w_select_1, Text::msg\(\d+\)\);\n  g_surface\.bind_option\(w_select_1, /);
    assert.match(source, /if \(g_surface\.refreshing\(\)\) return;/);
    assert.match(source, /const guint kept = gtk_drop_down_get_selected\(/);
  });
});

const ROWS = '<radio row group={page} value="general" icon={gear} count={count}>General</radio><radio row group={page} value="more" count={0} enabled={on}>{__(\'More\')}</radio><radio row group={page} value="last" visible={on}>Last</radio><checkbox checked={on}>On</checkbox>';

describe('given rows that pick a page in a GTK app', () => {
  it('when it is built, then each is still a grouped check button, with its drawing, text and count inside', async () => {
    const source = await main(ROWS);
    assert.match(source, /GtkWidget\* w_radio_1 = gtk_check_button_new\(\);/);
    assert.match(source, /gtk_check_button_set_group\(GTK_CHECK_BUTTON\(w_radio_2\), GTK_CHECK_BUTTON\(w_radio_1\)\);/);
    assert.match(source, /image_radio_1 = forge_icons::widget\(forge_icons::icon_0\);[\s\S]*gtk_box_append\(GTK_BOX\(content_radio_1\), image_radio_1\);[\s\S]*gtk_box_append\(GTK_BOX\(content_radio_1\), text_radio_1\);[\s\S]*gtk_box_append\(GTK_BOX\(content_radio_1\), count_radio_1\);[\s\S]*set_row_child\(w_radio_1, content_radio_1\);/);
    assert.match(source, /g_surface\.bind\(StateId::s0, count_radio_1, false\);/);
    assert.match(source, /g_checks\.push_back\(\{w_radio_1, \d\}\);/);
    assert.match(source, /g_signal_connect\(w_radio_1, "toggled", G_CALLBACK\(on_toggle\)/);
  });
  it('when it is read aloud, then its name is its text and count', async () => {
    const source = await main(ROWS);
    assert.match(source, /gtk_accessible_update_relation\(GTK_ACCESSIBLE\(w_radio_1\), GTK_ACCESSIBLE_RELATION_LABELLED_BY, text_radio_1, count_radio_1, nullptr, -1\);/);
    assert.match(source, /gtk_accessible_update_relation\(GTK_ACCESSIBLE\(w_radio_3\), GTK_ACCESSIBLE_RELATION_LABELLED_BY, text_radio_3, nullptr, -1\);/);
  });
  it('when it is drawn, then it has no circle, is filled while picked and shows the keyboard focus', async () => {
    const source = await main(ROWS);
    assert.match(source, /gtk_widget_add_css_class\(w_radio_1, "forge-row"\);/);
    assert.match(source, /checkbutton\.forge-row > radio, checkbutton\.forge-row > check \{[^}]*-gtk-icon-size: 0;/);
    assert.match(source, /checkbutton\.forge-row:checked \{ background-color: alpha\(@theme_fg_color, 0\.2\); \}/);
    // The color of the text: the selection color of the theme barely shows on a filled row in dark.
    assert.match(source, /checkbutton\.forge-row:focus-visible \{ outline: 2px solid alpha\(@theme_fg_color, 0\.7\);/);
    assert.equal(source.match(/forge-row:checked/g)!.length, 1);
  });
  it('when the box around it stretches, then the count at its end does not widen the window', async () => {
    assert.match(await main(ROWS), /gtk_widget_set_hexpand\(w_radio_1, FALSE\);/);
  });
  it('when it is enabled or visible by a state, then it follows it', async () => {
    const source = await main(ROWS);
    assert.match(source, /g_enabled\.push_back\(\{w_radio_2, \d\}\);/);
    assert.match(source, /g_visible\.push_back\(\{w_radio_3, \d\}\);/);
  });
  it('when the app has languages, then its text is bound to the label inside, not to the button', async () => {
    const source = generateProject(await navigationIr(ROWS), 'linux', { i18n: helloI18nOptions() }).get('ui_linux.cpp') as string;
    assert.match(source, /g_surface\.bind_text\(Kind::Label, text_radio_2, /);
    assert.doesNotMatch(source, /bind_text\(Kind::Check, w_radio/);
  });
  it('when the app has no rows, then it carries nothing of them', async () => {
    const source = await main('<radio group={page} value="general">G</radio>');
    assert.doesNotMatch(source, /forge-row|set_row_child/);
  });
});

describe('given rows, a list and not() in the setup screens of a GTK app', () => {
  it('when something is picked, then nothing is stored before setup finishes', async () => {
    const source = generateProject(await navigationIr(`${ROWS}${SELECT}<button enabled={not(on)}>x</button><button onClick={finish}>Finish</button>`, { setup: true }), 'linux').get('ui_setup.cpp') as string;
    const picked = source.slice(source.indexOf('void on_pick('), source.indexOf('\n}\n', source.indexOf('void on_pick(')));
    assert.match(picked, /choose_flag\(flag\);\n  sync_flags\(\);/);
    assert.doesNotMatch(picked, /save_flags/);
    assert.match(source, /if \(g_answer != SetupAnswer::Cancel\) save_flags\(\);/);
  });
});

// The GTK side of <menubar> and contextMenu={…}.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { helloI18nOptions } from './helpers.ts';
import { NAVIGATION_STATES, navigationIr } from './navigation-app.ts';

const app = (body: string, options: { window?: boolean; setup?: boolean; states?: string } = {}) =>
  navigationIr(body, { ...options, states: options.states ?? NAVIGATION_STATES });
const files = async (body: string, options = {}) => generateProject(await app(body, options), 'linux');
const main = async (body: string): Promise<string> => (await files(body)).get('ui_linux.cpp') as string;
const translated = async (body: string, menu: boolean): Promise<string> => generateProject(await app(body), 'linux', { i18n: helloI18nOptions({ menu }) }).get('ui_linux.cpp') as string;
const syncOf = (source: string): string => source.slice(source.indexOf('void sync_flags() {'), source.indexOf('\n}\n', source.indexOf('void sync_flags() {')));

const bar = (items: string): string => `<menubar><menu title="&File">${items}</menu></menubar>`;

describe('given a menu bar in a GTK app', () => {
  it('when it is built, then it is the menu bar of the application, filled after GTK has read its keys', async () => {
    const source = await main(bar('<item>A_b</item><separator /><menu title="Sub"><item>C</item></menu>'));
    assert.match(source, /GMenu\* bar = g_menu_new\(\);\n  gtk_application_set_menubar\(app, G_MENU_MODEL\(bar\)\);\n  gtk_application_window_set_show_menubar\(GTK_APPLICATION_WINDOW\(window\), TRUE\);/);
    assert.match(source, /g_menu_append\(part_\d+, "A__b", "win\.bar-\d+"\);/);
    assert.match(source, /g_menu_append_submenu\(part_\d+, "Sub", G_MENU_MODEL\(menu_\d+\)\);/);
    assert.match(source, /g_menu_append_submenu\(bar, "File", G_MENU_MODEL\(menu_\d+\)\);/);
  });
  it('when an item runs a handler or opens an address, then its action does what a button does', async () => {
    const source = await main(bar('<item href="https://example.com/">B</item>'));
    assert.match(source, /g_signal_connect\(action_\d+, "activate", G_CALLBACK\(on_item\), GINT_TO_POINTER\(0\)\);/);
    assert.match(source, /case 0:\n      action_\w+\(g_surface\);/);
  });
  it('when an item has a mark, then the action follows the flag and using it changes it', async () => {
    const source = await main(`${bar('<item checked={on}>A</item><item checked={is(kind, \'http\')}>N</item><item enabled={auth}>E</item>')}<checkbox checked={auth}>x</checkbox>`);
    assert.match(source, /menu_action\(window, "bar-\d+", nullptr, true\);\n  g_marks\.push_back\(\{action_\d+, \d\}\);\n  g_signal_connect\(action_\d+, "activate", G_CALLBACK\(on_mark\)/);
    assert.match(source, /menu_action\(window, "bar-\d+", G_VARIANT_TYPE_BOOLEAN, true\);/);
    assert.match(source, /"win\.bar-\d+\(true\)"/);
    assert.match(source, /g_usable\.push_back\(\{action_\d+, \d\}\);/);
    assert.match(syncOf(source), /g_simple_action_set_state\(item\.first, g_variant_new_boolean\(g_flags\[item\.second\]\)\);[\s\S]*g_simple_action_set_enabled\(item\.first, g_flags\[item\.second\]\);/);
  });
  it('when an item has a shortcut with Ctrl or an F key, then it is a key of the application', async () => {
    const source = await main(bar('<item shortcut="Ctrl+Shift+O">A</item><item shortcut="F6">B</item><item shortcut="Ctrl+,">C</item><item shortcut="Ctrl+Enter">D</item>'));
    assert.match(source, /keys\[\] = \{"<Control><Shift>o", nullptr\};\n    gtk_application_set_accels_for_action\(app, "win\.bar-\d+", keys\);/);
    assert.match(source, /\{"F6", nullptr\}/);
    assert.match(source, /\{"<Control>comma", nullptr\}/);
    assert.match(source, /\{"<Control>Return", "<Control>KP_Enter", nullptr\}/);
    assert.doesNotMatch(source, /guard_shortcut/);
  });
  it('when a round mark has a shortcut, then the key carries the value the mark stands for', async () => {
    assert.match(await main(bar('<item shortcut="F7" checked={is(kind, \'http\')}>H</item>')), /set_accels_for_action\(app, "win\.bar-\d+\(true\)", keys\);/);
  });
  it('when a shortcut is Delete or Insert without Ctrl, then a field with the focus keeps the key', async () => {
    const source = await main(bar('<item shortcut="Delete">A</item><item shortcut="Shift+Insert">B</item>'));
    assert.match(source, /guard_shortcut\(guarded, "Delete", "win\.bar-\d+"\);/);
    assert.match(source, /g_menu_item_set_attribute\(item_\d+, "accel", "s", "<Shift>Insert"\);/);
    assert.match(source, /if \(focus && \(GTK_IS_EDITABLE\(focus\) \|\| GTK_IS_TEXT_VIEW\(focus\)\)\) return FALSE;/);
    assert.doesNotMatch(source, /set_accels_for_action\(app, "win\./);
  });
  it('when the app uses Ctrl+Q, then forge does not keep it to quit, in any of its windows', async () => {
    const states = `${NAVIGATION_STATES}function W() { return (<window title="W"><text>x</text></window>); }\nexport const windows = { w: W };\n`;
    const made = await files(`${bar('<item shortcut="Ctrl+Q">A</item>')}<button onClick={() => openWindow('w')}>O</button>`, { states });
    for (const name of ['ui_linux.cpp', 'ui_window_w.cpp']) assert.doesNotMatch(made.get(name) as string, /quit_accels/);
    assert.match(await main(bar('<item shortcut="Ctrl+W">A</item>')), /quit_accels/);
  });
  it('when an item has a role, then it gets no action of its own', async () => {
    assert.doesNotMatch(await main(bar('<item role="quit">Exit</item>')), /on_item\), GINT/);
  });
  it('when the bar takes room in the window, then the window is that much higher', async () => {
    assert.match(await main(bar('<item>A</item>')), /const int bar_height = menubar_height\(bar\);/);
  });
  it('when the app has languages, then the labels follow them, and the Language menu goes after the app\'s', async () => {
    const source = await translated(bar("<item>{__('&Open')}</item>"), true);
    assert.match(source, /g_surface\.add_menu_text\(menu_\d+, item_\d+, Text::msg\(\d+\)\);/);
    assert.match(source, /underline_mnemonic\(render_marked\(text\)\)/);
    assert.match(source, /menu_model_ = G_MENU\(gtk_application_get_menubar\(app\)\);/);
    assert.match(source, /if \(g_menu_model_get_n_items\(G_MENU_MODEL\(menu_model_\)\) > 1\) g_menu_remove\(menu_model_, 1\);/);
    assert.doesNotMatch(source, /g_menu_remove_all/);
    assert.ok(source.indexOf('GMenu* bar = g_menu_new();') < source.indexOf('g_surface.show_menu('));
  });
  it('when its texts are all literal, then the Language menu still goes after it, in the same bar', async () => {
    const source = await translated("<menubar><menu title={raw('File')}><item>{raw('Open')}</item></menu></menubar>", true);
    assert.doesNotMatch(source, /add_menu_text\(menu_/);
    assert.match(source, /menu_model_ = G_MENU\(gtk_application_get_menubar\(app\)\);/);
    assert.doesNotMatch(source, /g_menu_remove_all/);
  });
  it('when an app has languages and no Language menu, then the labels still follow them', async () => {
    const source = await translated(bar("<item>{__('Open')}</item>"), false);
    assert.match(source, /for \(MenuText& entry : menu_texts_\)/);
    assert.doesNotMatch(source, /show_menu\(app/);
  });
  it('when an app has none, then it carries nothing of them', async () => {
    assert.doesNotMatch(await main('<text>x</text>'), /g_menu_|menu_action|add_context_menu/);
  });
});

const CONTEXT = '<menu><item checked={on}>On</item><separator /><item>More</item></menu>';

describe('given a right click menu in a GTK app', () => {
  it('when an element has one, then a right click and the menu key open it', async () => {
    const source = await main(`<text contextMenu={${CONTEXT}}>t</text><group title="G" contextMenu={<menu><item>x</item></menu>}><text>y</text></group>`);
    assert.match(source, /add_context_menu\(window, w_text_\d+, menu_\d+\);/);
    assert.match(source, /add_context_menu\(window, box_group_\d+, menu_\d+\);/);
    assert.match(source, /gtk_gesture_single_set_button\(GTK_GESTURE_SINGLE\(click\), GDK_BUTTON_SECONDARY\);/);
    assert.match(source, /gtk_shortcut_trigger_parse_string\("Menu\|<Shift>F10"\)/);
    assert.doesNotMatch(source, /set_show_menubar|gtk_application_set_menubar/);
  });
  it('when it is in a window that saves or in the setup screens, then its marks are stored as the boxes are', async () => {
    const body = `<text contextMenu={${CONTEXT}}>t</text>`;
    const second = (await files(`${body}<button onClick={saveSettings}>Save</button>`, { window: true })).get('ui_window_prefs.cpp') as string;
    const mark = second.slice(second.indexOf('void on_mark('), second.indexOf('\n}\n', second.indexOf('void on_mark(')));
    assert.match(mark, /sync_flags\(\);$/);
    const setup = (await files(`${body}<button onClick={finish}>Finish</button>`, { setup: true })).get('ui_setup.cpp') as string;
    assert.match(setup, /add_context_menu\(window, /);
    assert.doesNotMatch(setup.slice(setup.indexOf('void on_mark('), setup.indexOf('\n}\n', setup.indexOf('void on_mark('))), /save_flags/);
  });
});

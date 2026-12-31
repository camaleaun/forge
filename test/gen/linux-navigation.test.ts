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

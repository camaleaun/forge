// The GTK side of stored texts and of chooseFile() and chooseFolder().
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { helloI18nOptions } from './helpers.ts';
import { navigationIr } from './navigation-app.ts';

const STATES = "const dir = state('/tmp/$&', { save: 'dir' });\nconst path = state('');\n";
const app = (body: string, options: { window?: boolean; setup?: boolean } = {}) => navigationIr(body, { ...options, states: STATES });
const files = async (body: string, options = {}) => generateProject(await app(body, options), 'linux');
const main = async (body: string): Promise<string> => (await files(body)).get('ui_linux.cpp') as string;
const translated = async (body: string): Promise<string> => generateProject(await app(body), 'linux', { i18n: helloI18nOptions() }).get('ui_linux.cpp') as string;
const functionOf = (source: string, head: string): string => source.slice(source.indexOf(head), source.indexOf('\n}\n', source.indexOf(head)));

describe('given a stored text in a GTK app', () => {
  it('when it is built, then it is read at start and written as it is typed, with no flag in the app', async () => {
    const source = await main('<input value={dir} />');
    assert.match(source, /std::string g_text\[1\] = \{"\/tmp\/\$&"\};/);
    assert.match(functionOf(source, 'void load_flags()'), /if \(g_autofree gchar\* value = g_key_file_get_string\(file, "values", "dir", nullptr\); value\) g_text\[0\] = value;/);
    assert.match(functionOf(source, 'void save_flags()'), /g_key_file_set_string\(file, "values", "dir", g_text\[0\]\.c_str\(\)\);/);
    assert.match(functionOf(source, 'void text_set(int at, const std::string& value) {'), /g_text\[at\] = value;\n  sync_flags\(\);\n  save_flags\(\);/);
    assert.match(functionOf(source, 'void sync_flags()'), /show_texts\(\);/);
    assert.match(source, /load_flags\(\);\n  sync_flags\(\);\n  gtk_window_present/);
  });
  it('when the field is written by the program, then that is not typing', async () => {
    const source = await main('<input value={dir} />');
    assert.match(source, /void on_typed\(GtkEditable\* field, gpointer data\) \{\n  if \(g_writing\) return;/);
    assert.match(source, /\{ g_writing = true; gtk_editable_set_text\(GTK_EDITABLE\(field\.second\), value\); g_writing = false; \}/);
  });
  it('when the field has several lines, then the guard of the areas serves both', async () => {
    const source = await main('<input value={dir} lines={3} />');
    assert.equal(source.match(/bool g_writing = false;/g)?.length, 1);
  });
  it('when the app has languages, then its start does not write over what is stored, and the text is kept where it lives', async () => {
    const source = await translated('<input value={dir} />');
    assert.doesNotMatch(source, /g_surface\.set_state\(StateId::s0, Text\(/);
    assert.match(functionOf(source, 'void show_texts()'), /g_held\[i\] = g_text\[i\];\n    g_surface\.hold\(kTexts\[i\], Text\(g_held\[i\]\.c_str\(\)\)\);\n  \}\n  g_surface\.refresh_all\(\);/);
  });
  it('when it is in a second window, then it waits for saveSettings and counts for unsaved', async () => {
    const source = (await files('<input value={dir} /><button enabled={unsaved()} onClick={saveSettings}>Apply</button>', { window: true })).get('ui_window_prefs.cpp') as string;
    assert.match(source, /g_text\[0\] != g_base_text\[0\]/);
    assert.match(functionOf(source, 'void text_set(int at, const std::string& value) {'), /sync_flags\(\);$/);
    assert.match(source, /g_text\[0\] = "\/tmp\/\$&";\n +load_flags\(\);/);
  });
  it('when other windows are there, then they hear of what is stored', async () => {
    const made = await files('<input value={dir} /><button onClick={saveSettings}>Save</button>', { window: true });
    assert.match(made.get('forge_app.hpp') as string, /void saved_changed\(\);/);
  });
  it('when it is in the setup screens, then it is stored only when they finish', async () => {
    const source = (await files('<input value={dir} /><button onClick={finish}>Finish</button>', { setup: true })).get('ui_setup.cpp') as string;
    assert.match(functionOf(source, 'void text_set(int at, const std::string& value) {'), /sync_flags\(\);$/);
    assert.match(source, /if \(g_answer != SetupAnswer::Cancel\) save_flags\(\);/);
  });
  it('when an app has no stored text, then it carries nothing of them', async () => {
    assert.doesNotMatch(await main('<input value={path} />'), /g_text|text_set|load_flags/);
  });
});

const CHOOSE = "<button onClick={chooseFile(path, { name: 'Torrent files', extensions: ['torrent', 'btsearch'] })}>Open</button><text>{path}</text>";

describe('given a button that chooses a file or a folder in a GTK app', () => {
  it('when it is pressed, then the system dialog of its window opens with the filter', async () => {
    const source = await main(CHOOSE);
    assert.match(source, /static const char\* const extensions_button_\d+\[\] = \{"torrent", "btsearch", nullptr\};/);
    assert.match(source, /static const Chooser chooser_button_\d+ = \{StateId::s1, false, "Torrent files", extensions_button_\d+\};/);
    assert.match(source, /g_signal_connect\(w_button_\d+, "clicked", G_CALLBACK\(on_choose\), const_cast<Chooser\*>\(&chooser_button_\d+\)\);/);
    assert.doesNotMatch(source, /G_CALLBACK\(on_click\)/);
    assert.match(source, /gtk_file_chooser_native_new/);
    assert.match(source, /gtk_file_filter_add_suffix/);
  });
  it('when a path is picked, then it goes into the state as if typed, and cancelling changes nothing', async () => {
    const source = await main(CHOOSE);
    const chosen = functionOf(source, 'void on_chosen(');
    assert.match(chosen, /if \(response == GTK_RESPONSE_ACCEPT\)/);
    assert.match(chosen, /g_surface\.set_state\(chooser->id, text\);/);
  });
  it('when it chooses a folder, then the dialog selects folders, with no filter', async () => {
    const source = await main('<button onClick={chooseFolder(dir)}>Browse</button>');
    assert.match(source, /static const Chooser chooser_button_\d+ = \{StateId::s0, true, "", nullptr\};/);
    assert.match(source, /text_set\(/);
  });
  it('when the app has languages, then the path outlives the dialog and the filter is named at the click', async () => {
    const source = await translated("<button onClick={chooseFile(path, { name: __('Torrent files'), extensions: ['torrent'] })}>Open</button>");
    assert.match(source, /static const Chooser chooser_button_\d+ = \{StateId::s1, false, Text::msg\(\d+\), extensions_button_\d+\};/);
    assert.match(source, /render\(chooser->name\)/);
    assert.match(functionOf(source, 'void on_chosen('), /g_chosen\[at\] = text;\n\s+g_surface\.set_state\(chooser->id, Text\(g_chosen\[at\]\.c_str\(\)\)\);/);
  });
  it('when an app has none, then it carries nothing of them', async () => {
    assert.doesNotMatch(await main('<text>x</text>'), /file_chooser|on_choose/);
  });
});

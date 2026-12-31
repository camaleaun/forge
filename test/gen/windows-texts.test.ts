// Stored texts on Windows: std::string g_text holds what each field holds (runtime/win_texts.hpp).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { PIECES } from '../../src/gen/pieces.ts';
import { textsIr } from './windows-data-app.ts';
import { helloI18nOptions, helloIr } from './helpers.ts';

const gen = (ir: Awaited<ReturnType<typeof textsIr>>, options = {}) => {
  const files = generateProject(ir, 'windows', options);
  return { files, main: files.get('ui_windows.cpp') as string, other: files.get('ui_window_w.cpp') as string };
};

describe('given chooseFile() and chooseFolder() in a Windows app', () => {
  it('when Windows is asked for them, then it has them', () => {
    assert.ok(PIECES.windows.includes('choose-path'));
  });
  it('when a folder is chosen for a stored text, then it goes in as if typed', async () => {
    const { files, main } = gen(await textsIr('<input value={dir} /><button onClick={chooseFolder(dir)}>...</button>'));
    assert.ok(files.has('win_texts.hpp'));
    assert.match(main, /void choose_button_\d+\(\) \{\n  std::string path;\n  if \(choose_path\(g_window, true, nullptr, nullptr, path\)\) text_set\(0, path\);\n\}/);
    assert.match(main, /case 101: choose_button_\d+\(\); break;/);
    assert.doesNotMatch(main, /action_undefined/);
  });
  it('when a file of one kind is chosen for another text, then the dialog offers it and the state takes it', async () => {
    const head = "const torrent = state('');\n";
    const body = "<text>{torrent}</text><button onClick={chooseFile(torrent, { name: __('Name'), extensions: ['torrent', 'x'] })}>...</button>";
    const plain = gen(await textsIr(body, { head })).main;
    assert.match(plain, /if \(!choose_path\(g_window, false, L"Name", L"\*\.torrent;\*\.x", path\)\) return;\n  set_state\(StateId::\w+, path\.c_str\(\)\);/);
    // A path is longer than what the app's own texts are.
    assert.match(plain, /wchar_t text_\w+\[4096\]/);
    const translated = gen(await textsIr(body, { head }), { i18n: helloI18nOptions() }).main;
    assert.match(translated, /choose_path\(g_window, false, Wide\(render\(Text::msg\(\d+\)\)\.c_str\(\)\)\.c_str\(\), /);
    assert.match(translated, /static std::string chosen;[^\n]*\n  chosen = path;\n  set_state\(StateId::\w+, Text\(chosen\.c_str\(\)\)\);/);
  });
});

describe('given a stored text in a Windows app', () => {
  it('when Windows is asked for it, then it has it', () => {
    assert.ok(PIECES.windows.includes('saved-text'));
  });
  it('when it is in the app window, then typing stores it at once', async () => {
    const { files, main } = gen(await textsIr('<input value={dir} /><text>{dir}</text>'));
    assert.ok(files.has('win_texts.hpp'));
    assert.match(main, /#include "win_texts.hpp"/);
    assert.match(main, /std::string g_text\[1\] = \{"C:\\\\Downloads"\};/);
    assert.match(main, /constexpr TextShown kShown\[\] = \{\{0, 0, kShownField\}, \{1, 0, kShownLabel\}\};/);
    assert.match(main, /if \(show_saved\(h, kShown, 2, g_text, g_typing\)\) layout\(\);/);
    assert.match(main, /void text_set\(int at, const std::string& value\) \{\n  if \(g_text\[at\] == value\) return;\n  g_text\[at\] = value;\n  sync_flags\(\);\n  save_flags\(\);\n\}/);
    assert.match(main, /case 100: if \(HIWORD\(wparam\) == EN_CHANGE && h\[0\]\) text_typed\(0, h\[0\], false\); break;/);
    assert.match(main, /load_text\(kValues, L"dataDir", g_text\[0\]\);/);
    assert.match(main, /keep_text\(kValues, L"dataDir", g_text\[0\]\);/);
    // Nothing is checked or ticked here: there is no array of flags to hold nothing.
    assert.doesNotMatch(main, /g_flags|text_state_|on_typed/);
  });
  it('when a handler sets it, then it goes the same way in', async () => {
    const { main } = gen(await textsIr(`<input value={dir} /><button onClick={() => dir.set('D:\\\\x')}>D</button>`));
    assert.match(main, /void set_state\(StateId id, const char\* text\) \{\n  if \(id == StateId::\w+\) return text_set\(0, text\);/);
  });
  it('when the app has languages, then it is apart from the translated texts', async () => {
    const { main } = gen(await textsIr(`<input value={dir} /><text>{dir}</text><button onClick={() => dir.set(__('Name'))}>D</button>`), { i18n: helloI18nOptions() });
    assert.match(main, /if \(id == StateId::\w+\) return text_set\(0, render\(text\)\);/);
    assert.doesNotMatch(main, /on_typed|g_typed|kTextState/);
  });
  it('when a large window with languages has stored texts only, then it keeps no other', async () => {
    const { main } = gen(await textsIr(`<input value={dir} /><button onClick={() => dir.set(__('Name'))}>D</button>`), { i18n: helloI18nOptions(), windowsTables: true });
    assert.doesNotMatch(main, /g_states|kHeld|= \{\};/);
  });
  it('when the window is large, then it is the same', async () => {
    const { main } = gen(await textsIr('<input value={dir} lines={2} />'), { windowsTables: true });
    assert.match(main, /\{0, 0, kShownLines\}/);
    assert.match(main, /text_typed\(0, h\[0\], true\)/);
  });
  it('when its window is another one, then Save stores it and unsaved() compares it', async () => {
    const { main, other } = gen(await textsIr(`<input value={dir} /><button enabled={unsaved()} onClick={() => saveSettings()}>Apply</button>`, { window: true }));
    assert.match(other, /void text_set\(int at, const std::string& value\) \{\n  if \(g_text\[at\] == value\) return;\n  g_text\[at\] = value;\n  sync_flags\(\);\n\}/);
    assert.match(other, /std::string g_base_text\[1\];/);
    assert.match(other, /if \(g_text\[i\] != g_base_text\[i\]\) return true;/);
    assert.match(other, /save_and_tell\(\);/);
    assert.match(other, /g_text\[0\] = "C:\\\\Downloads";/);
    // The app's own window has nothing stored of its own, but the other one tells it.
    assert.match(main, /void forge_app::saved_changed\(\)/);
  });
  it('when something shows only while it is unsaved, then typing lays the window out', async () => {
    const { other } = gen(await textsIr('<input value={dir} /><text visible={unsaved()}>Changed</text><button onClick={() => saveSettings()}>Save</button>', { window: true }));
    assert.match(other, /void text_set\(int at, const std::string& value\) \{\n  if \(g_text\[at\] == value\) return;\n  g_text\[at\] = value;\n  sync_flags\(\);\n  layout\(\);\n\}/);
  });
  it('when an app stores none, then none of this is in the program', () => {
    const plain = generateProject(helloIr(), 'windows');
    assert.equal(plain.has('win_texts.hpp'), false);
    assert.doesNotMatch(plain.get('ui_windows.cpp') as string, /g_text|win_texts/);
  });
});

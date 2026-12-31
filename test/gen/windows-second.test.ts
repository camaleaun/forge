// A second window on Windows: its own file and class, changes held until saveSettings, and unsaved().
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { windowIr } from './native/window-ir.ts';
import { helloIr } from './helpers.ts';

const files = (ir = windowIr()) => generateProject(ir, 'windows', { appId: 'dev.forge.window' });
const text = (name: string, ir = windowIr()) => files(ir).get(name) as string;

describe('given a Windows app with a second window', () => {
  it('when it is generated, then the window has its own file and class, and opens in the same program', () => {
    assert.match(text('CMakeLists.txt'), /ui_window_preferences\.cpp/);
    const second = text('ui_window_preferences.cpp');
    assert.match(second, /void forge_app::open_window_preferences\(\) \{/);
    assert.match(second, /L"forge-window-preferences"/);
    assert.doesNotMatch(second, /PostQuitMessage|GetMessageW|run_ui/);
    assert.match(text('ui_windows.cpp'), /open_window_preferences\(\)/);
  });
  it('when a box changes there, then nothing is stored until saveSettings; in the main window it is at once', () => {
    const second = text('ui_window_preferences.cpp');
    assert.doesNotMatch(second, /sync_flags\(\);\n  save_(flags|and_tell)\(\);/);
    assert.match(second, /void save_and_tell\(\) \{\n  refresh_saved\(\);\n  save_flags\(\);\n  keep_base\(\);\n  forge_app::saved_changed\(\);/);
    assert.match(text('ui_windows.cpp'), /sync_flags\(\);\n  save_and_tell\(\);/);
  });
  it('when a button waits for unsaved(), then it compares what the window has with what is stored', () => {
    const second = text('ui_window_preferences.cpp');
    assert.match(second, /bool differs\(\)/);
    assert.match(second, /g_flags\[2\] = differs\(\);/);
  });
  // Reopened after Cancel, a field still holds what was typed: compared before that, Apply would wait for nothing.
  it('when the states are shown, then each number field gets its value before what is unsaved is told', () => {
    for (const windowsTables of [false, true]) {
      const second = generateProject(windowIr(), 'windows', { windowsTables }).get('ui_window_preferences.cpp') as string;
      const sync = second.slice(second.indexOf('void sync_flags() {'));
      assert.ok(sync.indexOf('show_number(') < sync.indexOf('differs()'), sync.slice(0, sync.indexOf('\n}')));
    }
  });
  it('when an app has one window, then nothing of this is in the program', () => {
    assert.doesNotMatch(text('ui_windows.cpp', helloIr()), /saved_changed|kKeyMessage|g_main_window/);
  });
});

// Each window reads and writes what it reaches: a copy of the whole list of the app in every one is weight, and what a
// window cannot change is left as it is stored.
describe('given a saved box that only the preferences show', () => {
  const ir = () => {
    const app = windowIr();
    app.flags!.push({ id: 'f3', initial: false, save: 'quiet' });
    app.windows![0].root.children.push({ ...app.windows![0].root.children[0], id: 'checkbox_16', checked: 'f3' });
    return app;
  };
  it('when the app is generated, then the main window neither reads nor writes it, and the preferences do', () => {
    assert.doesNotMatch(text('ui_windows.cpp', ir()), /quiet/);
    assert.match(text('ui_windows.cpp', ir()), /load_flag\(kValues, L"big"/);
    assert.match(text('ui_window_preferences.cpp', ir()), /quiet/);
  });
});

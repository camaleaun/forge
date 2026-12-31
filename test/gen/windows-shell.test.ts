// What every window written as tables does alike is in runtime/win_table.hpp, once: the window has what is its own.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { windowIr } from './native/window-ir.ts';
import { helloIr } from './helpers.ts';

const files = (windowsTables?: boolean, ir = windowIr()) => generateProject(ir, 'windows', { appId: 'dev.forge.shell', windowsTables });
const window = (windowsTables?: boolean) => files(windowsTables).get('ui_window_preferences.cpp') as string;

describe('given the windows of a Windows app written as tables', () => {
  it('when one is generated, then the common messages go to the shared procedure', () => {
    const code = window(true);
    assert.match(code, /return common_message\(kParts, window, message, wparam, lparam\);/);
    for (const common of ['WM_DPICHANGED', 'WM_GETMINMAXINFO', 'WM_THEMECHANGED', 'WM_ACTIVATE', 'handle_key', 'register_window(', 'CreateWindowExW']) assert.ok(!code.includes(common), common);
    assert.match(code, /if \(shown_again\(kParts, /);
    assert.match(code, /if \(!open_window\(kParts, procedure, /);
  });
  // window-ir.ts has no window that opens another: the main one alone does, so give the preferences such a button.
  const opening = () => {
    const ir = windowIr();
    ir.handlers.push({ id: 'again', effects: [{ op: 'window', name: 'preferences' }] });
    return ir;
  };
  it('when windows open others, then one function finds them by name, kept with the main window', () => {
    const made = files(true, opening());
    assert.match(made.get('ui_windows.cpp') as string, /void forge_app::open_named_window\(const char\* name\) \{\n.*strcmp\(name, "preferences"\)/);
    assert.match(made.get('ui_window_preferences.cpp') as string, /\.open_window = forge_app::open_named_window/);
    assert.doesNotMatch(made.get('ui_window_preferences.cpp') as string, /strcmp/);
  });
  it('when the app is generated, then the shared parts come with it', () => {
    assert.match(files(true).get('win_table.hpp') as string, /common_message\(const WindowParts& parts/);
  });
  // High contrast, or another color of the system, changes what is drawn without changing from light to dark.
  it('when the colors of the system change, then the window is laid out and redrawn even if it stays light', () => {
    const header = files(true).get('win_table.hpp') as string;
    const change = header.slice(header.indexOf('case WM_THEMECHANGED:'), header.indexOf('case DM_GETDEFID:'));
    assert.match(change, /if \(theme::update\(\) \|\| \(flags & kWindowShared\)\) parts\.theme\(\);\n      parts\.layout\(\);\n      RedrawWindow/);
  });
  it('when a window is written out, then it keeps its own procedure, and a small app has none of this', () => {
    assert.match(window(false), /case WM_DPICHANGED/);
    assert.doesNotMatch(window(false), /common_message|kParts/);
    assert.ok(!files(undefined, helloIr()).has('win_table.hpp'));
  });
});

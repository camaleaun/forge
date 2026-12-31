// Windows: <tray> is a Shell_NotifyIcon (runtime/win_tray.hpp) whose menu is more rows of the menu table.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { ALWAYS, PLAIN, trayIr } from './tray-helpers.ts';

const files = generateProject(await trayIr('windows'), 'windows');
const code = files.get('ui_windows.cpp') as string;

describe('given a <tray> on Windows', () => {
  it('when the project is generated, then it carries the tray and the menu runtimes', () => {
    assert.match(code, /#include "win_menu\.hpp"\n#include "win_tray\.hpp"/);
    assert.match(files.get('win_tray.hpp') as string, /Shell_NotifyIconW\(NIM_ADD/);
    assert.ok(files.has('win_menu.hpp'));
  });
  it('when the window is built, then one call at the start of its procedure does the tray', () => {
    assert.match(code, /constexpr TrayParts kTray\{kMenu, \{0, \d+, -1, -1\}, nullptr, menu_picked, \[\] \{ return g_flags\[\d+\]; \}, L"[^"]+"\};/);
    assert.match(code, /LRESULT CALLBACK procedure\([^)]*\) \{\n  if \(tray_message\(window, message, wparam, lparam, kTray, false\)\) return 0;\n/);
  });
  it('when an item has role="show", then picking it brings the window back', () => {
    assert.match(code, /case 0: tray_show\(g_window\); return;/);
  });
  it('when closeToTray is bare or absent, then closing always or never hides', async () => {
    const always = generateProject(await trayIr('windows', ALWAYS), 'windows').get('ui_windows.cpp') as string;
    assert.match(always, /menu_picked, \[\] \{ return true; \}, L"/);
    const never = generateProject(await trayIr('windows', ALWAYS.replace('<tray closeToTray>', '<tray>')), 'windows').get('ui_windows.cpp') as string;
    assert.match(never, /menu_picked, nullptr, L"/);
  });
  it('when the app has no tray, then nothing of it is there', async () => {
    const plain = generateProject(await trayIr('windows', PLAIN), 'windows');
    assert.ok(!plain.has('win_tray.hpp'));
    assert.doesNotMatch(plain.get('ui_windows.cpp') as string, /tray/i);
  });
});

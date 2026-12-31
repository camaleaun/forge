// Linux: <tray> is a StatusNotifierItem with a D-Bus menu made of the window's actions (runtime/tray_linux.hpp).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { ALWAYS, PLAIN, trayIr } from './tray-helpers.ts';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8" fill="#ff8000"/></svg>';
const files = generateProject(await trayIr('linux'), 'linux', { appId: 'io.example.Tray' });
const code = files.get('ui_linux.cpp') as string;

describe('given a <tray> on Linux', () => {
  it('when the project is generated, then it carries the tray runtime and no library of its own', () => {
    assert.match(code, /#include "tray_linux\.hpp"/);
    assert.match(files.get('tray_linux.hpp') as string, /org\.kde\.StatusNotifierWatcher/);
    assert.doesNotMatch(files.get('CMakeLists.txt') as string, /appindicator/i);
  });
  it('when the window is built, then the menu is made of its actions and the icon is added', () => {
    assert.match(code, /menu_action\(window, "tray-\d+"/);
    assert.match(code, /G_CALLBACK\(forge_tray::on_show\)/);
    assert.match(code, /forge_tray::add\(app, window, (menu_\d+), "io\.example\.Tray", "[^"]+", kTrayPixels, kTraySize, \[\] \{ return g_flags\[\d+\]; \}\);/);
  });
  it('when the app is opened again, then the window there is comes back instead of a second one', () => {
    assert.match(code, /void activate\(GtkApplication\* app, gpointer\) \{\n  if \(forge_tray::g_tray\.window\) \{\n    forge_tray::show_window\(\);\n    return;\n  \}/);
  });
  it('when closeToTray is bare or absent, then closing always or never hides', async () => {
    const always = generateProject(await trayIr('linux', ALWAYS), 'linux').get('ui_linux.cpp') as string;
    assert.match(always, /kTraySize, \[\] \{ return true; \}\);/);
    const never = generateProject(await trayIr('linux', ALWAYS.replace('<tray closeToTray>', '<tray>')), 'linux').get('ui_linux.cpp') as string;
    assert.match(never, /kTraySize, nullptr\);/);
  });
  it('when the app has an icon, then its pixels go in the program', async () => {
    const ir = await trayIr('linux');
    const header = generateProject({ ...ir, app: { ...ir.app, icon: 'icon.icns' } }, 'linux', { iconSvg: SVG }).get('forge_tray_icon.hpp') as string;
    assert.match(header, /constexpr int kTraySize = 32;/);
    assert.match(header, /0xff,0xff,0x80,0x00,/);  // ARGB
    assert.match(files.get('forge_tray_icon.hpp') as string, /constexpr int kTraySize = 0;/);
  });
  it('when the app has no tray, then nothing of it is there', async () => {
    const plain = generateProject(await trayIr('linux', PLAIN), 'linux');
    assert.ok(![...plain.keys()].some((name) => name.includes('tray')));
    assert.doesNotMatch(plain.get('ui_linux.cpp') as string, /forge_tray/);
  });
});

// macOS: <tray> is an NSStatusItem (runtime/tray_macos.hpp) with a menu made like the others.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { ALWAYS, IN_SETTINGS, PLAIN, trayIr } from './tray-helpers.ts';

const files = generateProject(await trayIr('macos'), 'macos');
const code = files.get('ui_macos.mm') as string;

describe('given a <tray> on macOS', () => {
  it('when the project is generated, then it carries the status item and adds it to the window', () => {
    assert.match(code, /#include "tray_macos\.hpp"/);
    assert.match(files.get('tray_macos.hpp') as string, /statusItemWithLength:NSSquareStatusItemLength/);
    assert.match(code, /forge_tray::add\(window, trayMenu, @"[^"]+", \^BOOL \{ return g_flags\[\d+\]; \}\);/);
  });
  it('when its menu is built, then role="show" brings the window back and the rest works as in a menu', () => {
    assert.match(code, /\[trayMenu addItemWithTitle:@"" action:@selector\(showMain:\) keyEquivalent:@""\];/);
    assert.doesNotMatch(code, /setTag:undefined/);
    assert.match(code, /- \(void\)showMain:\(id\)sender \{\n {2}forge_tray::show\(\);\n\}/);
    assert.match(code, /g_marks\.push_back/);
  });
  it('when closing keeps the app in the tray, then the window hides and the app neither ends nor stays lost', () => {
    assert.match(code, /- \(BOOL\)windowShouldClose:\(NSWindow\*\)sender \{\n {2}return forge_tray::close\(sender\);\n\}/);
    assert.match(code, /applicationShouldTerminateAfterLastWindowClosed:\(NSApplication\*\)app \{\n {2}return !forge_tray::stays\(\);/);
    assert.match(code, /applicationShouldHandleReopen/);
    assert.match(code, /\[window setDelegate:target\];/);
    assert.match(code, /ForgeTarget : NSObject <NSApplicationDelegate, NSWindowDelegate>/);
  });
  it('when closeToTray is bare or absent, then closing always or never hides', async () => {
    const always = generateProject(await trayIr('macos', ALWAYS), 'macos').get('ui_macos.mm') as string;
    assert.match(always, /\^BOOL \{ return YES; \}\);/);
    const never = generateProject(await trayIr('macos', ALWAYS.replace('<tray closeToTray>', '<tray>')), 'macos').get('ui_macos.mm') as string;
    assert.match(never, /\^BOOL \{ return NO; \}\);/);
  });
  it('when an item of the tray opens a window, then the app comes to the front with it, and only then', async () => {
    const settings = generateProject(await trayIr('macos', IN_SETTINGS), 'macos').get('ui_macos.mm') as string;
    assert.equal(settings.match(/action:@selector\(invokeFront:\)/g)!.length, 1);
    assert.match(settings, /- \(void\)invokeFront:\(id\)sender \{\n {2}\[NSApp activateIgnoringOtherApps:YES\];/);
    assert.doesNotMatch(code, /action:@selector\(invokeFront:\)/);
  });
  it('when the app has no tray, then nothing of it is there', async () => {
    const plain = generateProject(await trayIr('macos', PLAIN), 'macos');
    assert.ok(!plain.has('tray_macos.hpp'));
    assert.doesNotMatch(plain.get('ui_macos.mm') as string, /forge_tray/);
  });
});

// closeToTray chosen in a window of settings: the app's window holds it, loads it and hears when it is saved.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { IN_SETTINGS, trayIr } from './tray-helpers.ts';

describe('given an option of the tray that only another window shows', () => {
  for (const [target, file] of [['macos', 'ui_macos.mm'], ['linux', 'ui_linux.cpp'], ['windows', 'ui_windows.cpp']]) {
    it(`when the ${target} app is generated, then the window of the tray has the state`, async () => {
      const code = generateProject(await trayIr(target, IN_SETTINGS), target).get(file) as string;
      assert.match(code, /bool g_flags\[1\]/);
      assert.match(code, /void load_flags\(\)/);
      assert.match(code, /^ +load_flags\(\);/m);
      assert.match(code, /add_saved_hook\(/);
    });
  }
});

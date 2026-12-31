// Check boxes, radios, enabled, visible and saved states on Windows.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { flagsIr } from './native/flags-ir.ts';
import { helloIr } from './helpers.ts';

const window = (ir = flagsIr()) => generateProject(ir, 'windows', { appId: 'dev.forge.flags' }).get('ui_windows.cpp') as string;

describe('given a Windows app with states that are on or off', () => {
  it('when it is generated, then boxes and radios are the system ones, set from the states', () => {
    const code = window();
    assert.match(code, /bool g_flags\[5\] = \{false, true, false, false, true\};/);
    assert.match(code, /BS_AUTOCHECKBOX/);
    assert.match(code, /BS_AUTORADIOBUTTON/);
    assert.match(code, /const int g_choice\[5\] = \{0, 1, 1, 0, 0\};/);
    assert.match(code, /void sync_flags\(\)/);
    assert.match(code, /BM_SETCHECK/);
    assert.match(code, /set_enabled\(g_window, h\[\d+\], g_flags\[\d\]/);
    assert.match(code, /ShowWindow\(h\[\d+\], g_flags\[0\] \? SW_SHOWNA : SW_HIDE\);/);
  });
  it('when a state is saved, then it is read before the window shows and written on each click', () => {
    const code = window();
    assert.match(code, /L"Software\\\\dev\.forge\.flags\\\\values"/);
    assert.match(code, /load_flags\(\);\n  sync_flags\(\);\n  layout\(\);/);
    assert.match(code, /sync_flags\(\);\n  save_flags\(\);/);
  });
  it('when Enter is pressed on a box, then the default button answers, in apps with boxes only', () => {
    assert.match(window(), /handle_key<true>\(/);
    assert.doesNotMatch(window(helloIr()), /handle_key<true>/);
  });
  it('when an app has none, then nothing of it is in the program', () => {
    assert.doesNotMatch(window(helloIr()), /g_flags|sync_flags|BS_CHECKBOX|draw_check/);
  });
});

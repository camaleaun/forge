// Starting with Windows, and opening files and links: the app offers itself, the person makes it the default.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject, runtimeFilesFor } from '../../src/gen/index.ts';
import { systemIr } from './native/system-ir.ts';
import { helloIr } from './helpers.ts';

const files = (ir = systemIr()) => generateProject(ir, 'windows', { appId: 'dev.forge.system' });
const text = (name: string, ir = systemIr()) => files(ir).get(name) as string;

describe('given a Windows app that starts with the system and opens files', () => {
  it('when the box is saved, then the app is in the Run key or out of it', () => {
    assert.match(text('ui_windows.cpp'), /set_autostart\(L"dev\.forge\.system", g_flags\[0\]\);/);
  });
  // Windows keeps the choice of the default app for the person: no program can make itself it.
  it('when the box would make it the default, then Windows gets a button that offers the app and opens the settings', () => {
    const code = text('ui_windows.cpp');
    assert.doesNotMatch(code, /BS_AUTOCHECKBOX.*Make default|Make default.*BS_AUTOCHECKBOX/);
    assert.match(code, /choose_default\(/);
    assert.match(code, /\{L"magnet", nullptr, true\}, \{L"torrent", L"BitTorrent file", false\}/);
  });
  it('when it is built, then an argument that is a file or link opens the app', () => {
    assert.match(text('CMakeLists.txt'), /FORGE_OPENS/);
    assert.ok(files().has('opens.hpp'));
  });
  it('when an app does neither, then nothing of this is in the program', () => {
    assert.doesNotMatch(text('ui_windows.cpp', helloIr()), /autostart|choose_default|win_system/);
    assert.doesNotMatch(text('CMakeLists.txt', helloIr()), /FORGE_OPENS/);
  });
});

describe('given the runtime files of a Windows app', () => {
  it('when it starts with the system or opens files, then it gets the file that tells Windows so', () => {
    assert.ok(runtimeFilesFor(undefined, 'windows', systemIr()).includes('win_system.hpp'));
    assert.ok(!runtimeFilesFor(undefined, 'windows', helloIr()).includes('win_system.hpp'));
  });
});

describe('given the button that offers the app as default, in a column that stretches its children', () => {
  it('when it is laid out, then it is as wide as its text', () => {
    const ir = systemIr();
    ir.root.align = 'stretch';
    const code = text('ui_windows.cpp', ir);
    assert.doesNotMatch(code, /const int ac_checkbox_2 = iw_window_0;/);
    assert.match(code, /const int ac_checkbox_2 = [^\n]*(t_checkbox_2\.cx|w_checkbox_2)[^\n]*;/);
  });
});

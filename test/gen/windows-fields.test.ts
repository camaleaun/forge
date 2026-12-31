// Groups and fields, of numbers and of text, on Windows.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { fieldsIr } from './native/fields-ir.ts';
import { helloIr } from './helpers.ts';

const window = (ir = fieldsIr()) => generateProject(ir, 'windows', { appId: 'dev.forge.fields' }).get('ui_windows.cpp') as string;

describe('given a Windows app with a group and fields', () => {
  it('when it is generated, then the group is a group box around its controls and the fields are edits', () => {
    const code = window();
    assert.match(code, /BS_GROUPBOX/);
    assert.match(code, /frame_group\(h\[0\]\);/);
    assert.match(code, /L"EDIT"/);
    assert.match(code, /MoveWindow\(h\[0\], /);
  });
  // A group box above what is inside it keeps it from painting: it goes under all, inner groups before outer ones.
  it('when it is generated, then a group box lies under its controls and is clipped by them', () => {
    assert.match(window(), /WS_VISIBLE \| BS_GROUPBOX \| WS_CLIPSIBLINGS/);
  });
  it('when a number is typed, then only one in the range is taken, on leaving the field or on Enter, and kept', () => {
    const code = window();
    assert.match(code, /long g_number\[2\] = \{8999, 0\};/);
    assert.match(code, /EN_KILLFOCUS\) take_number\(0, /);
    assert.match(code, /VK_RETURN\) take_focused_number\(\);/);
    assert.match(code, /load_number\(kValues, L"port", g_min\[0\], g_max\[0\], g_number\[0\]\);/);
    assert.match(code, /keep_number\(kValues, L"port", g_number\[0\]\);/);
  });
  // A field says it changed while it is still being made: what it holds then is not what was typed.
  it('when text is typed, then the state follows it, not what a field says while being made', () => {
    assert.match(window(), /EN_CHANGE && h\[(\d+)\]\) on_typed\(StateId::s1, h\[\1\]\);/);
  });
  it('when an app has neither, then nothing of it is in the program', () => {
    assert.doesNotMatch(window(helloIr()), /EDIT|GROUPBOX|take_number|on_typed|frame_group/);
  });
});

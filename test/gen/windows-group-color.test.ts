// A group box lies on whatever its window has there: it is painted in that color, not in the window's gray.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generateProject, RUNTIME_DIR } from '../../src/gen/index.ts';
import { helloIr, node } from './helpers.ts';

const kit = readFileSync(`${RUNTIME_DIR}win_kit.hpp`, 'utf8');
const body = (name: string): string => kit.slice(kit.indexOf(` ${name}(`), kit.indexOf('\n}', kit.indexOf(` ${name}(`)));

describe('given a group box inside a box with a background', () => {
  const ir = helloIr();
  const group = node('group', 'group_9', { title: { kind: 'literal', value: 'System' }, children: [node('text', 'text_10', { content: { kind: 'literal', value: 'inside' } })] });
  ir.root.children.push(node('view', 'sheet_8', { style: { background: '#ffffffff' }, children: [group] }));
  const code = generateProject(ir, 'windows').get('ui_windows.cpp') as string;
  it('when the window is asked for its colors, then the group gets the ones behind it', () => {
    const id = /make_control\([^\n]*L"System"[^\n]*, (\d+)\);/.exec(code)?.[1];
    assert.ok(id, 'the group box has an id');
    assert.match(code, new RegExp(`case ${id}:\\n(?: +case \\d+:\\n)* +behind = `));
  });
  it('when it paints, then it asks the window for that color, as a check box in the dark does', () => {
    for (const name of ['group_procedure', 'draw_check']) assert.match(body(name), /behind_brush\(/, name);
    assert.match(body('behind_brush'), /WM_CTLCOLORSTATIC/);
    // The brush is the DC's own: drawing the frame changes its color, so the title asks again.
    assert.match(body('group_procedure'), /FillRect\(dc, &line, behind_brush\(group, dc\)\);/);
  });
});

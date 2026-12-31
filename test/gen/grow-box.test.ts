// A box with flex: 1 takes the room that is left, also when what is in it is smaller.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { helloIr } from './helpers.ts';

describe('given a row with a box of flex: 1 next to a fixed one, on macOS', () => {
  it('when the app is generated, then the box gives up hugging its content along the row', () => {
    const ir = helloIr();
    const box = (id: string, style: Record<string, string | number>) => ({ kind: 'view' as const, id, classes: [], style, children: [], loc: [1, 1] as [number, number] });
    const row = { ...box('row', { flexDirection: 'row' }), children: [box('side', { width: 150 }), box('rest', { flex: 1 })] };
    ir.root.children.push(row);
    const source = generateProject(ir, 'macos').get('ui_macos.mm')!;
    assert.match(source, /\[w_rest setHuggingPriority:1 forOrientation:NSLayoutConstraintOrientationHorizontal\];/);
    assert.doesNotMatch(source, /\[w_side setHuggingPriority/);
  });
});

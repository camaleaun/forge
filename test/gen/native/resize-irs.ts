// IRs for the native resize tests (macOS and Linux): the same layouts must come out of both.
import type { Ir, Node } from '../../../src/ir/types.ts';
import { helloIr, node } from '../helpers.ts';

// A window that grows from a column (gap 8, padding 10) to a row (gap 20, padding 30) at 400 px wide,
// where the second text also gets wider.
export function resizeIr(): Ir {
  const ir = helloIr();
  ir.root.style = { width: 320, height: 200, gap: 8, padding: [10, 10, 10, 10], alignItems: 'start' };
  ir.root.variants = [{ query: { minWidth: 400 }, style: { gap: 20, padding: [30, 30, 30, 30], flexDirection: 'row' } }];
  ir.root.children = [
    node('text', 't0', { content: { kind: 'literal', value: 'AAAA' }, style: { width: 60, height: 20 } }),
    node('text', 't1', { content: { kind: 'literal', value: 'BBBB' }, style: { width: 60, height: 20 }, variants: [{ query: { minWidth: 400 }, style: { width: 120 } }] }),
  ];
  return ir;
}

// A stretched column that becomes a row at 400 px: the first child gets a fixed width, the second one grows.
export function stretchIr(): Ir {
  const ir = helloIr();
  ir.root.style = { width: 320, height: 200, gap: 8, padding: [10, 10, 10, 10], alignItems: 'stretch' };
  ir.root.variants = [{ query: { minWidth: 400 }, style: { flexDirection: 'row', padding: [20, 20, 20, 20] } }];
  ir.root.children = [
    node('text', 'a', { content: { kind: 'literal', value: 'A' }, style: { height: 20 }, variants: [{ query: { minWidth: 400 }, style: { width: 80 } }] }),
    node('text', 'b', { content: { kind: 'literal', value: 'B' }, style: { height: 20 }, variants: [{ query: { minWidth: 400 }, style: { flex: 1 } }] }),
  ];
  return ir;
}

// A column whose children sit at the end (or the center) of a box with more padding on the right than on the left.
export function alignedColumnIr(alignItems: 'end' | 'center'): Ir {
  const ir = helloIr();
  ir.root.style = { width: 320, height: 200, gap: 8, padding: [10, 30, 10, 10], alignItems };
  ir.root.children = [node('text', 't0', { content: { kind: 'literal', value: 'AAAA' }, style: { width: 60, height: 20 } })];
  return ir;
}

// A narrow window with a paragraph that wraps (white-space: normal) above a second text.
export function wrapIr(align: 'start' | 'center' | 'stretch' = 'start'): Ir {
  const ir = helloIr();
  ir.root.style = { width: 320, height: 200, gap: 8, padding: [10, 10, 10, 10], alignItems: align };
  // A variant that never applies: the resize drivers expect the frame that apps with @media have around the root.
  ir.root.variants = [{ query: { minWidth: 2000 }, style: { gap: 9 } }];
  const long = 'This paragraph is much longer than the window is wide, so it has to continue on the lines below it.';
  ir.root.children = [
    node('text', 't0', { content: { kind: 'literal', value: long }, style: { whiteSpace: 'normal' } }),
    node('text', 't1', { content: { kind: 'literal', value: 'BBBB' }, style: { width: 60, height: 20 } }),
  ];
  return ir;
}

// A window with one link.
export function linkIr(): Ir {
  const ir = helloIr();
  ir.root.style = { width: 320, height: 200, padding: [10, 10, 10, 10], alignItems: 'start' };
  ir.root.variants = [{ query: { minWidth: 2000 }, style: { gap: 9 } }];
  ir.root.children = [node('button', 'link', { content: { kind: 'literal', value: 'Project page' }, link: 'https://example.com/', on: { click: 'open_0' } })];
  ir.handlers = [{ id: 'open_0', effects: [{ op: 'open', url: 'https://example.com/' }] }];
  ir.commands = [];
  return ir;
}

const literal = (value: string) => ({ kind: 'literal' as const, value });
const column = (id: string, children: Node[], style: Node['style'] = {}): Node =>
  node('box', id, { style: { gap: 0, alignItems: 'stretch', ...style }, children });

// What takes no more than its content beside a column that grows: a text, a box around a box, or a box around a table.
export function besideGrowingIr(first: 'text' | 'box' | 'table'): Ir {
  const ir = helloIr();
  const table = (id: string, style: Node['style'] = {}): Node =>
    node('table', id, { style, table: { columns: [{ title: literal('Name'), width: 80, align: 'start' }], rows: [] } });
  ir.root.style = { width: 500, height: 300, gap: 0, padding: [0, 0, 0, 0], flexDirection: 'row', alignItems: 'stretch' };
  ir.root.variants = [{ query: { minWidth: 2000 }, style: { gap: 9 } }];
  const side = node('text', 'side', { content: literal('Side') });
  ir.root.children = [
    first === 'text' ? side : column('sidebar', [first === 'box' ? column('inner', [side]) : table('small')]),
    column('pane', [
      column('bar', [node('text', 'title', { content: literal('Bar') }), column('space', [], { flex: 1 })], { flexDirection: 'row' }),
      column('content', [first === 'table' ? table('list', { flex: 1 }) : column('list', [node('text', 'note', { content: literal('Nothing') })], { flex: 1 })], { flex: 1 }),
      column('status', [node('text', 'ready', { content: literal('Ready') })]),
    ], { flex: 1 }),
  ];
  return ir;
}

// A list that grows above a box of a fixed height, in which something else grows.
export function aboveFixedIr(): Ir {
  const ir = helloIr();
  ir.root.style = { width: 500, height: 300, gap: 0, padding: [0, 0, 0, 0], alignItems: 'stretch' };
  ir.root.variants = [{ query: { minWidth: 2000 }, style: { gap: 9 } }];
  ir.root.children = [
    column('list', [node('text', 'note', { content: literal('Nothing') })], { flex: 1 }),
    column('details', [column('page', [column('fill', [node('text', 'none', { content: literal('Choose') })], { flex: 1 })], { height: 60 })]),
  ];
  return ir;
}

// A window with a check box, a choice of two, a box that another enables and a text that shows with the first one.
import type { Ir, Node } from '../../../src/ir/types.ts';
import { helloIr } from '../helpers.ts';

const node = (kind: Node['kind'], id: string, more: Partial<Node>, text?: string): Node =>
  ({ kind, id, classes: [], style: {}, children: [], loc: [1, 1], ...(text === undefined ? {} : { content: { kind: 'literal', value: text } }), ...more }) as Node;

export function flagsIr(): Ir {
  const ir = helloIr();
  ir.root = node('window', 'window_0', {
    title: { kind: 'literal', value: 'Flags' }, style: { width: 320, height: 260, padding: [12, 12, 12, 12], gap: 8 },
    children: [
      node('checkbox', 'checkbox_1', { checked: 'f0' }, 'More'),
      node('radio', 'radio_2', { checked: 'f1' }, 'Small'),
      node('radio', 'radio_3', { checked: 'f2' }, 'Big'),
      node('checkbox', 'checkbox_4', { checked: 'f3', enabledBy: 'f2' }, 'Very big'),
      node('text', 'text_5', { visibleBy: 'f0' }, 'Details'),
      node('checkbox', 'checkbox_6', { checked: 'f4' }, 'Kept'),
    ],
  });
  ir.states = [];
  ir.handlers = [];
  ir.commands = [];
  ir.messages = [];
  ir.flags = [
    { id: 'f0', initial: false },
    { id: 'f1', initial: true, save: 'size', choice: { group: 'c0', value: 'small' } },
    { id: 'f2', initial: false, save: 'size', choice: { group: 'c0', value: 'big' } },
    { id: 'f3', initial: false, save: 'veryBig' },
    { id: 'f4', initial: true, save: 'kept' },
  ];
  return ir;
}

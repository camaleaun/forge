// A group with a number field and the message of a wrong one, a text field with the text that follows it, a box and
// the default button, which greets.
import type { Ir } from '../../../src/ir/types.ts';
import { helloIr, node } from '../helpers.ts';

const literal = (value: string) => ({ kind: 'literal' as const, value });

export function fieldsIr(): Ir {
  const ir = helloIr();
  const [greeting, greet] = ir.root.children;
  ir.root.style = { width: 320, height: 300, padding: [12, 12, 12, 12], gap: 8 };
  greet.primary = true;
  ir.states.push({ id: 's1', initial: literal('folder') });
  ir.root.children = [
    node('group', 'group_5', { title: literal('Network'), style: { padding: [4, 4, 4, 4], gap: 6 }, children: [
      node('input', 'input_6', { number: 'f0' }),
      node('text', 'text_7', { content: literal('Bad port'), visibleBy: 'f0' }),
    ] }),
    node('input', 'input_8', { value: 's1' }),
    node('text', 'text_9', { content: { kind: 'state', state: 's1' } }),
    node('checkbox', 'checkbox_10', { checked: 'f1', content: literal('Box') }),
    greeting,
    greet,
  ];
  ir.flags = [
    { id: 'f0', initial: false, save: 'port', number: { initial: 8999, min: 1, max: 65535 } },
    { id: 'f1', initial: false },
  ];
  return ir;
}

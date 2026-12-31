// A main window with a saved box and a button that opens the preferences: the same box, a number, Apply, OK and Cancel.
import type { Ir, Node } from '../../../src/ir/types.ts';
import { helloIr, node } from '../helpers.ts';

const literal = (value: string) => ({ kind: 'literal' as const, value });
const button = (id: string, text: string, click: string, more: Partial<Node> = {}): Node => node('button', id, { content: literal(text), on: { click }, style: { width: 100 }, ...more });
const box = (id: string): Node => node('checkbox', id, { checked: 'f0', content: literal('Big') });

export function windowIr(): Ir {
  const ir = helloIr();
  ir.states = [];
  ir.commands = [];
  ir.root = node('window', 'window_0', { title: literal('Main'), style: { width: 320, height: 160, padding: [12, 12, 12, 12], gap: 8 }, children: [box('checkbox_1'), button('button_2', 'Preferences', 'open')] });
  ir.windows = [{ name: 'preferences', root: node('window', 'window_10', { title: literal('Preferences'), style: { width: 320, height: 240, padding: [12, 12, 12, 12], gap: 8 }, children: [
    box('checkbox_11'),
    node('input', 'input_12', { number: 'f1' }),
    button('button_13', 'Apply', 'apply', { enabledBy: 'f2' }),
    button('button_14', 'OK', 'ok', { primary: true }),
    button('button_15', 'Cancel', 'cancel', { cancel: true }),
  ] }) }];
  ir.handlers = [
    { id: 'open', effects: [{ op: 'window', name: 'preferences' }] },
    { id: 'apply', effects: [{ op: 'save' }] },
    { id: 'ok', effects: [{ op: 'save' }, { op: 'close' }] },
    { id: 'cancel', effects: [{ op: 'close' }] },
  ];
  ir.flags = [
    { id: 'f0', initial: false, save: 'big' },
    { id: 'f1', initial: false, save: 'port', number: { initial: 80, min: 1, max: 99 } },
    { id: 'f2', initial: false, unsaved: true },
  ];
  return ir;
}

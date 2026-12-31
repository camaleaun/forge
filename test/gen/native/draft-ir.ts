// The hello app with a second window that keeps its changes: a language list, Apply and Cancel.
import type { Ir } from '../../../src/ir/types.ts';
import { helloI18nIr, node } from '../helpers.ts';

const literal = (value: string) => ({ kind: 'literal' as const, value });

export function draftIr(): Ir {
  const ir = helloI18nIr();
  const root = structuredClone(ir.root);
  root.title = literal('Preferences');
  root.children = root.children.filter((child) => child.kind === 'select');
  root.children.push(
    node('button', 'apply_9', { content: literal('Apply'), on: { click: 'save' }, enabledBy: 'f1', style: { width: 100 } }),
    node('button', 'cancel_10', { content: literal('Cancel'), on: { click: 'cancel' }, cancel: true, style: { width: 100 } }),
  );
  ir.handlers.push({ id: 'save', effects: [{ op: 'save' }] }, { id: 'open', effects: [{ op: 'window', name: 'prefs' }] }, { id: 'cancel', effects: [{ op: 'close' }] });
  ir.root.children[1].on = { click: 'open' };
  ir.flags = [{ id: 'f0', initial: false, save: 'on' }, { id: 'f1', initial: false, unsaved: true }];
  ir.windows = [{ name: 'prefs', root }];
  return ir;
}

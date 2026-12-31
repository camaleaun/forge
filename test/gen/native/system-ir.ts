// An app that opens .torrent files and magnet links: a box that starts it with Windows and the one that makes it the
// default, which Windows leaves to the person.
import type { Ir } from '../../../src/ir/types.ts';
import { helloIr, node } from '../helpers.ts';

const literal = (value: string) => ({ kind: 'literal' as const, value });

export function systemIr(): Ir {
  const ir = helloIr();
  ir.app.opens = [{ scheme: 'magnet' }, { extension: 'torrent', type: 'application/x-bittorrent', name: 'BitTorrent file' }];
  ir.states = [];
  ir.commands = [];
  ir.handlers = [];
  ir.root = node('window', 'window_0', { title: literal('System'), style: { width: 320, height: 140, padding: [12, 12, 12, 12], gap: 8 }, children: [
    node('checkbox', 'checkbox_1', { checked: 'f0', content: literal('Start with Windows') }),
    node('checkbox', 'checkbox_2', { checked: 'f1', content: literal('Make default') }),
  ] });
  ir.flags = [
    { id: 'f0', initial: false, save: 'startWithSystem', autostart: true },
    { id: 'f1', initial: false, save: 'isDefault', associate: true },
  ];
  return ir;
}

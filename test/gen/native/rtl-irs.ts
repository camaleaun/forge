// The app of the right-to-left geometry tests: a column with logical padding (30px at the start, 5px at the end),
// a row, columns that align to the end and to the center, a progress bar and two screens of the same kind.
import type { Ir, Node } from '../../../src/ir/types.ts';
import type { I18nGenOptions } from '../../../src/gen/i18n-options.ts';
import { helloI18nOptions, helloIr, node } from '../helpers.ts';
import { AR_FILE, AR_PACK, sha256 } from './i18n-app.ts';

export const bundledArabic = (): I18nGenOptions =>
  helloI18nOptions({ packs: [{ tag: 'ar', file: AR_FILE, sha256: sha256(AR_PACK), size: Buffer.byteLength(AR_PACK) }], download: false, menu: true, bundle: { tag: 'ar', text: AR_PACK } });

const literal = (value: string) => ({ kind: 'literal' as const, value });
const button = (title: string, style: Node['style'] = { width: 60 }): Node => node('button', `b_${title}`, { content: literal(title), style });
const view = (id: string, style: Node['style'], children: Node[]): Node => node('view', id, { style, children });

export function rtlIr(): Ir {
  const ir = helloIr();
  ir.root.style = { width: 300, height: 320, padding: [10, 5, 10, 30], paddingRtl: [10, 30, 10, 5], gap: 8 };
  ir.root.children = [
    node('text', 't1', { content: literal('T'), style: { width: 100 } }),
    node('text', 't2', { content: literal('U'), style: { textAlign: 'end' } }),
    node('text', 't3', { content: literal('V'), style: { textAlign: 'left' } }),
    button('S', {}),
    view('row', { flexDirection: 'row', gap: 8 }, [button('A'), button('B')]),
    view('ends', { alignItems: 'end' }, [button('E')]),
    view('middle', { alignItems: 'center' }, [button('C', { width: 61 })]),
    node('progress', 'bar', { progress: { value: 0.25 }, style: { width: 200 } }),
  ];
  ir.states = [];
  ir.handlers = [];
  ir.commands = [];
  ir.messages = [];
  return ir;
}

export function rtlStepsIr(): Ir {
  const ir = helloIr();
  ir.root.style = { width: 320, height: 200 };
  const footer = (next: Node): Node => view(`f_${next.id}`, { flexDirection: 'row', justifyContent: 'end', gap: 8, padding: [10, 10, 10, 10] }, [next]);
  ir.root.children = [
    node('steps', 'steps_1', {
      children: ['one', 'two'].map((id) => node('step', id, {
        step: { width: 320, height: 200 },
        style: { padding: [0, 0, 0, 20], paddingRtl: [0, 20, 0, 0] },
        children: [view(`c_${id}`, { flex: 1 }, []), footer(id === 'one' ? node('button', 'b_Next', { content: literal('Next'), style: { width: 80 }, on: { click: 'next' } }) : button('Last', { width: 80 }))],
      })),
    }),
  ];
  ir.states = [];
  ir.handlers = [{ id: 'next', effects: [{ op: 'go', to: 'next' }] }];
  ir.commands = [];
  ir.messages = [];
  return ir;
}

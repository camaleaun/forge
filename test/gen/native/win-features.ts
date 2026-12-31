// The hello app with one more node, one for each thing a window can carry.
import type { Ir, Style } from '../../../src/ir/types.ts';
import { helloIr, node } from '../helpers.ts';

const withNode = (extra: Parameters<typeof node>[2], kind: Parameters<typeof node>[0] = 'view') => (): Ir => {
  const ir = helloIr();
  ir.root.children.push(node(kind, 'more', extra));
  return ir;
};
const inMedia = (style: Style, kind: Parameters<typeof node>[0] = 'view') => withNode({ variants: [{ query: { maxWidth: 500 }, style }] }, kind);

export const FEATURE_APPS: [name: string, ir: () => Ir, features: string[]][] = [
  ['a progress bar', withNode({ progress: { value: 0.5 } }, 'progress'), ['progress']],
  ['steps', withNode({ children: [node('step', 'one')] }, 'steps'), ['steps', 'growing']],  // a screen fills the window
  ['a background', withNode({ style: { background: '#ffffffff' } }), ['backgrounds']],
  ['a background only inside @media', inMedia({ background: '#ffffffff' }), ['@media rules', 'backgrounds']],
  ['a button with a color', withNode({ style: { color: '#ff0000ff' } }, 'button'), ['drawn buttons']],
  ['a button with a radius only inside @media', inMedia({ borderRadius: 4 }, 'button'), ['drawn buttons', '@media rules']],
  ['a growing child', withNode({ style: { flex: 1 } }), ['growing']],
  ['a child that grows only inside @media', inMedia({ flex: 1 }), ['@media rules', 'growing']],
  ['justify-content', withNode({ style: { justifyContent: 'center' }, children: [node('text', 'in', { content: { kind: 'literal', value: 'In' } })] }), ['justify']],
  ['a text that wraps', withNode({ style: { whiteSpace: 'normal' } }, 'text'), ['wrapping']],
  ['a link', withNode({ link: 'https://example.com/' }, 'button'), ['drawn buttons', 'links']],
  ['any @media rule', inMedia({ gap: 4 }), ['@media rules']],
];

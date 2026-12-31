// An app for the Windows tests with what follows the language in place: two screens with titles, a text shown only while
// the language downloads, a link and a drawn button with a shortcut letter.
import { collectMessages } from '../../../src/ir/text.ts';
import type { Ir, Node } from '../../../src/ir/types.ts';
import { helloI18nIr, node } from '../helpers.ts';

export function followingIr(): Ir {
  const ir = helloI18nIr();
  const [, greet, select] = ir.root.children;
  const message = (text: string) => ({ kind: 'message' as const, text });
  const button = (id: string, handler: string, extra: Partial<Node>): Node => node('button', id, { on: { click: handler }, ...extra });
  ir.root.style = { width: 320, height: 300, padding: [10, 10, 10, 10], gap: 8, alignItems: 'start' };
  ir.root.title = message('Hello, forge');
  ir.root.children = [
    node('steps', 'steps_1', {
      children: [
        node('step', 'first', {
          title: message('Greet'),
          style: { gap: 8, padding: [10, 10, 10, 10], alignItems: 'start' },
          children: [
            select,
            node('text', 'fetching', { when: 'language-downloading', content: { kind: 'literal', value: 'Fetching' } }),
            { ...greet, id: 'drawn', content: message('&Greet'), style: { color: '#ff0000ff', background: '#ffff00ff', width: 100 } },
            button('site', 'site', { content: { kind: 'literal', value: 'Project page' }, link: 'https://example.com/' }),
            button('next', 'next', { content: { kind: 'literal', value: 'Next' }, primary: true }),
          ],
        }),
        node('step', 'second', { title: message('Press the button'), children: [button('back', 'back', { content: { kind: 'literal', value: 'Back' }, cancel: true })] }),
      ],
    }),
  ];
  ir.handlers.push(
    { id: 'site', effects: [{ op: 'open', url: 'https://example.com/' }] },
    { id: 'next', effects: [{ op: 'go', to: 'next' }] },
    { id: 'back', effects: [{ op: 'go', to: 'back' }] },
  );
  ir.messages = collectMessages(ir);
  return ir;
}

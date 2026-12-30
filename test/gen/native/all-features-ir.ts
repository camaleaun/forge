// One app with everything the Windows window can do, and one with language packs and none of it.
import type { Ir, Node } from '../../../src/ir/types.ts';
import { iconIr } from '../icon-ir.ts';
import { helloI18nIr, node } from '../helpers.ts';

const button = (id: string, title: string, handler: string, extra: Partial<Node> = {}): Node =>
  node('button', id, { content: { kind: 'literal', value: title }, on: { click: handler }, ...extra });

export function everythingIr(): Ir {
  const ir = helloI18nIr();
  ir.icons = iconIr().icons;
  const [text, greet, select, download] = ir.root.children;
  ir.root.style = { width: 420, height: 440 };
  ir.root.children = [
    node('steps', 'steps_1', {
      children: [
        node('step', 'first', {
          title: { kind: 'message', text: 'Greet' },
          style: { gap: 8, padding: [10, 10, 10, 10] },
          children: [
            { ...text, style: { ...text.style, whiteSpace: 'normal' } },
            { ...greet, style: { color: '#ff0000ff', background: '#00ff00ff', width: 100 } },
            select,
            download,
            node('progress', 'half', { progress: { value: 0.5 } }),
            button('next', 'Next', 'next', { primary: true }),
            button('site', 'Project page', 'site', { link: 'https://example.com/' }),
          ],
        }),
        node('step', 'second', {
          children: [
            node('view', 'body', {
              style: { flex: 1, background: '#ffffffff' },
              variants: [{ query: { maxWidth: 1000 }, style: { gap: 4 } }],
              children: [node('icon', 'picture', { icon: 0, style: { width: 32 } })],
            }),
            node('view', 'footer', { style: { flexDirection: 'row', justifyContent: 'end', gap: 8, padding: [10, 10, 10, 10] }, children: [button('back', 'Back', 'back', { cancel: true, style: { width: 80 } })] }),
          ],
        }),
      ],
    }),
  ];
  ir.handlers.push({ id: 'site', effects: [{ op: 'open', url: 'https://example.com/' }] });
  ir.handlers.push({ id: 'next', effects: [{ op: 'go', to: 'next' }] }, { id: 'back', effects: [{ op: 'go', to: 'back' }] });
  return ir;
}

export function bareTranslatedIr(): Ir {
  const ir = helloI18nIr();
  ir.root.children = ir.root.children.slice(0, 2);
  return ir;
}

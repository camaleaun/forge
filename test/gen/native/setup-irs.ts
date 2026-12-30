// An app with its own first-run screens: a welcome and a last page that can finish or open without installing.
import { collectMessages } from '../../../src/ir/text.ts';
import type { Ir, Node } from '../../../src/ir/types.ts';
import { helloI18nIr, helloIr, node } from '../helpers.ts';

const button = (id: string, title: string, handler: string, extra: Partial<Node> = {}): Node => node('button', id, { content: { kind: 'literal', value: title }, on: { click: handler }, ...extra });

export function setupIr(): Ir {
  const ir = helloIr();
  const root = node('window', 'window_setup', { style: { width: 420, height: 200 }, title: { kind: 'literal', value: 'Setup' } });
  root.children = [
    node('steps', 'steps_setup', {
      children: [
        node('step', 'welcome', { children: [button('n', 'Next', 'next', { primary: true }), button('c', 'Cancel', 'quit', { cancel: true })] }),
        node('step', 'ready', { title: { kind: 'literal', value: 'Ready' }, children: [button('p', 'Back', 'back'), button('o', 'Just open', 'open_app'), button('f', 'Finish', 'finish', { primary: true })] }),
      ],
    }),
  ];
  ir.setup = root;
  ir.handlers.push(
    { id: 'next', effects: [{ op: 'go', to: 'next' }] },
    { id: 'back', effects: [{ op: 'go', to: 'back' }] },
    { id: 'quit', effects: [{ op: 'quit' }] },
    { id: 'open_app', effects: [{ op: 'open-app' }] },
    { id: 'finish', effects: [{ op: 'finish' }] },
  );
  return ir;
}

// The same in an app with language packs: the first screen chooses the language.
export function translatedSetupIr(): Ir {
  const ir = helloI18nIr();
  const screens = setupIr();
  const [welcome] = screens.setup!.children[0].children;
  const select = ir.root.children.find((child) => child.kind === 'select')!;
  welcome.children.unshift({ ...select, id: 'setup_language' }, node('text', 'fetching', { when: 'language-downloading', content: { kind: 'message', text: 'Greet' } }));
  screens.setup!.title = { kind: 'message', text: 'Greet' };
  ir.setup = screens.setup;
  ir.handlers.push(...screens.handlers.filter((handler) => !ir.handlers.some((other) => other.id === handler.id)));
  return ir;
}

// ...and that asks before the screens are left.
export function confirmSetupIr(): Ir {
  const ir = translatedSetupIr();
  const message = (text: string) => ({ kind: 'message' as const, text });
  ir.setup!.confirmClose = { text: message('Leave?'), yes: message('&Yes'), no: message('&No') };
  ir.messages = collectMessages(ir);
  return ir;
}

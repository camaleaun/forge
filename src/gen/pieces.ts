// What the IR can ask that not every generator has yet. A build for a target that lacks a piece stops here, rather
// than show something else in its place.
import type { Ir, Node } from '../ir/types.ts';

export type Piece = 'radio-row' | 'select-group' | 'derived-state' | 'menubar' | 'context-menu' | 'multiline-input' | 'scroll' | 'choose-path' | 'saved-text' | 'table' | 'tray';

// Each generator adds here what it has: one entry per target, far enough apart to be changed at the same time.
export const PIECES: Record<string, readonly Piece[]> = {
  // Cocoa, src/gen/macos.ts
  macos: ['radio-row', 'select-group', 'derived-state', 'menubar', 'context-menu', 'multiline-input', 'scroll', 'table', 'saved-text', 'choose-path', 'tray'],

  // GTK, src/gen/linux.ts
  linux: ['radio-row', 'derived-state', 'select-group', 'scroll', 'multiline-input', 'menubar', 'context-menu', 'table', 'choose-path', 'saved-text', 'tray'],

  // Win32, src/gen/windows*.ts
  windows: ['radio-row', 'select-group', 'derived-state', 'multiline-input', 'scroll', 'menubar', 'context-menu', 'tray', 'table', 'saved-text', 'choose-path'],
};

export function checkPieces(ir: Ir, target: string, have: readonly Piece[] = PIECES[target] ?? []): void {
  const derived = new Set((ir.flags ?? []).filter((flag) => flag.derived).map((flag) => flag.id));
  const saved = new Set<string | undefined>(ir.states.filter((state) => state.save !== undefined).map((state) => state.id));
  const bound = (node: Node): boolean => [node.value, node.choose?.state, ...[node.content, node.count].map((binding) => (binding?.kind === 'state' ? binding.state : undefined))].some((id) => id !== undefined && saved.has(id));
  const uses: [Piece, string, (node: Node) => boolean][] = [
    ['radio-row', '<radio row> is', (node) => node.row === true],
    ['select-group', '<select group> is', (node) => node.select !== undefined && 'group' in node.select],
    ['menubar', '<menubar> is', (node) => node.kind === 'menubar'],
    ['context-menu', 'contextMenu={…} is', (node) => node.kind !== 'menubar' && node.kind !== 'menu' && node.kind !== 'tray' && node.children.some((child) => child.kind === 'menu')],
    ['tray', '<tray> is', (node) => node.kind === 'tray'],
    ['multiline-input', '<input lines> is', (node) => node.lines !== undefined],
    ['scroll', 'overflow: scroll is', (node) => node.style.overflow === 'scroll'],
    ['table', '<table> is', (node) => node.kind === 'table'],
    ['choose-path', 'chooseFile() and chooseFolder() are', (node) => node.choose !== undefined],
    ['saved-text', 'state(…, { save }) of a text is', bound],
    ['derived-state', 'not(…) and enabled inside an enabled <group> are', (node) => derived.has(node.enabledBy!) || derived.has(node.visibleBy!)],
  ];
  const visit = (node: Node): void => {
    for (const [piece, what, used] of uses) {
      if (!have.includes(piece) && used(node)) throw new Error(`${node.loc[2] ?? 'App.tsx'}:${node.loc[0]}:${node.loc[1]}: ${what} not available on ${target} yet`);
    }
    node.children.forEach(visit);
  };
  for (const root of [ir.root, ir.setup, ...(ir.windows ?? []).map((window) => window.root)]) if (root) visit(root);
  // A stored text that nothing shows: only a handler or nothing at all uses it.
  if (saved.size > 0 && !have.includes('saved-text')) throw new Error(`App.tsx: state(…, { save }) of a text is not available on ${target} yet`);
}

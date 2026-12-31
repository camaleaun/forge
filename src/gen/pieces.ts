// What the IR can ask that not every generator has yet. A build for a target that lacks a piece stops here, rather
// than show something else in its place.
import type { Ir, Node } from '../ir/types.ts';

export type Piece = 'radio-row' | 'select-group' | 'derived-state' | 'menubar' | 'context-menu' | 'multiline-input' | 'scroll';

// Each generator adds here what it has: one entry per target, far enough apart to be changed at the same time.
export const PIECES: Record<string, readonly Piece[]> = {
  // Cocoa, src/gen/macos.ts
  macos: ['radio-row', 'select-group', 'derived-state', 'menubar', 'context-menu', 'multiline-input', 'scroll'],

  // GTK, src/gen/linux.ts
  linux: ['radio-row', 'derived-state', 'select-group', 'scroll', 'multiline-input', 'menubar', 'context-menu'],

  // Win32, src/gen/windows*.ts
  windows: ['radio-row', 'select-group', 'derived-state'],
};

export function checkPieces(ir: Ir, target: string, have: readonly Piece[] = PIECES[target] ?? []): void {
  const derived = new Set((ir.flags ?? []).filter((flag) => flag.derived).map((flag) => flag.id));
  const uses: [Piece, string, (node: Node) => boolean][] = [
    ['radio-row', '<radio row> is', (node) => node.row === true],
    ['select-group', '<select group> is', (node) => node.select !== undefined && 'group' in node.select],
    ['menubar', '<menubar> is', (node) => node.kind === 'menubar'],
    ['context-menu', 'contextMenu={…} is', (node) => node.kind !== 'menubar' && node.kind !== 'menu' && node.children.some((child) => child.kind === 'menu')],
    ['multiline-input', '<input lines> is', (node) => node.lines !== undefined],
    ['scroll', 'overflow: scroll is', (node) => node.style.overflow === 'scroll'],
    ['derived-state', 'not(…) and enabled inside an enabled <group> are', (node) => derived.has(node.enabledBy!) || derived.has(node.visibleBy!)],
  ];
  const visit = (node: Node): void => {
    for (const [piece, what, used] of uses) {
      if (!have.includes(piece) && used(node)) throw new Error(`${node.loc[2] ?? 'App.tsx'}:${node.loc[0]}:${node.loc[1]}: ${what} not available on ${target} yet`);
    }
    node.children.forEach(visit);
  };
  for (const root of [ir.root, ir.setup, ...(ir.windows ?? []).map((window) => window.root)]) if (root) visit(root);
}

// Setup screens that drive the installation: they choose how the app is installed (state roles), install or remove
// while they stay open, follow installStatus(), or have screens of an installation that is already there. Every app
// without any of it is generated exactly as if this did not exist.
import type { Ir, Node } from '../ir/types.ts';

const nodesOf = (node: Node): Node[] => [node, ...node.children.flatMap(nodesOf)];

export function drivesInstall(ir: Ir): boolean {
  if (ir.setup === undefined) return false;
  return ir.handlers.some((handler) => handler.effects.some((effect) => effect.op === 'install' || effect.op === 'uninstall'))
    || (ir.flags ?? []).some((flag) => flag.install !== undefined)
    || ir.states.some((state) => state.install !== undefined)
    || nodesOf(ir.setup).some((node) => node.for !== undefined);
}

// The order of forge_app::Situation and InstallState (runtime/win_install.hpp).
export const SITUATIONS = ['install', 'update', 'same', 'older', 'remove'] as const;
export const STATUSES = ['ready', 'installing', 'done', 'refused', 'failed'] as const;

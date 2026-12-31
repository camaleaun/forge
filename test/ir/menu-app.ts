// An app written to a temporary folder and built, so that the tests go through the real TSX.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProjectIr } from '../../src/project/build.ts';
import type { Ir, Node } from '../../src/ir/types.ts';

const fixture = fileURLToPath(new URL('../fixtures/hello-app', import.meta.url));

export async function tryApp(source: string, target = 'web', css = ''): Promise<{ ir?: Ir; errors: string[] }> {
  const dir = mkdtempSync(join(tmpdir(), 'forge-menus-'));
  try {
    cpSync(fixture, dir, { recursive: true });
    writeFileSync(join(dir, 'App.tsx'), css === '' ? source : `import './App.css';${source}`);
    writeFileSync(join(dir, 'App.css'), css);
    return await buildProjectIr(dir, target);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function app(source: string, target = 'web', css = ''): Promise<Ir> {
  const { ir, errors } = await tryApp(source, target, css);
  assert.deepEqual(errors, []);
  return ir!;
}

export const nodesOf = (node: Node): Node[] => [node, ...node.children.flatMap(nodesOf)];

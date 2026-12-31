// The IR of test/fixtures/installer-app, whose setup screens drive the installation.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { buildProjectIr } from '../../src/project/build.ts';
import type { Ir } from '../../src/ir/types.ts';

export async function installerIr(target = 'windows'): Promise<Ir> {
  const { ir, errors } = await buildProjectIr(fileURLToPath(new URL('../fixtures/installer-app', import.meta.url)), target);
  assert.deepEqual(errors, []);
  return ir!;
}

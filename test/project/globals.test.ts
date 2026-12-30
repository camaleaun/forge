import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProjectIr } from '../../src/project/build.ts';

const temporary: string[] = [];
after(() => temporary.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

const FORGE_IMPORT = /^import \{[^}]*\} from 'forge';$/m; // the line stays, empty, so error locations match

// A copy of a fixture app in which no file imports from 'forge'.
function withoutImports(fixture: string): { original: string; copy: string } {
  const original = fileURLToPath(new URL(`../fixtures/${fixture}`, import.meta.url));
  const copy = mkdtempSync(join(tmpdir(), 'forge-globals-'));
  temporary.push(copy);
  cpSync(original, copy, { recursive: true });
  for (const file of readdirSync(copy, { recursive: true, encoding: 'utf8' })) {
    if (!/\.tsx?$/.test(file)) continue;
    const path = join(copy, file);
    writeFileSync(path, readFileSync(path, 'utf8').replace(FORGE_IMPORT, ''));
  }
  return { original, copy };
}

describe("given an app that does not import from 'forge'", () => {
  for (const fixture of ['hello-app', 'steps-multifile']) {
    it(`when ${fixture} is built, then it is the same app as with the import`, async () => {
      const { original, copy } = withoutImports(fixture);
      const expected = await buildProjectIr(original, 'web');
      const actual = await buildProjectIr(copy, 'web');
      assert.deepEqual(actual.errors, []);
      assert.deepEqual(actual.ir, expected.ir);
    });
  }

  it('when a plain .ts module uses them and the app has its own "next", then both work', async () => {
    const { copy } = withoutImports('hello-app');
    writeFileSync(join(copy, 'message.ts'), "export const message = state('Press the button');\n");
    const app = readFileSync(join(copy, 'App.tsx'), 'utf8').replace("const message = state('Press the button');", "import { message } from './message.ts';\nconst next = 'Greet';").replace('>Greet<', '>{next}<');
    writeFileSync(join(copy, 'App.tsx'), app);
    const { ir, errors } = await buildProjectIr(copy, 'web');
    assert.deepEqual(errors, []);
    assert.equal(ir!.states.length, 1);
  });
});

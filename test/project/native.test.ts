// "forge": { "native": [...] }: the C++ files of the app.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { loadNative } from '../../src/project/native.ts';

const temporary: string[] = [];
after(() => temporary.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

function project(native: unknown, files: string[], version = '1.0.0') {
  const root = mkdtempSync(join(tmpdir(), 'forge-native-'));
  temporary.push(root);
  for (const file of files) {
    mkdirSync(dirname(join(root, 'app', file)), { recursive: true });
    writeFileSync(join(root, 'app', file), `// ${file}\n`);
  }
  mkdirSync(join(root, 'app'), { recursive: true });
  writeFileSync(join(root, 'app/package.json'), JSON.stringify({ name: 'a', version, forge: native === undefined ? {} : { native } }));
  return loadNative(join(root, 'app'), version);
}

describe('given the native files of an app', () => {
  it('when there are none, then nothing is loaded', () => {
    assert.deepEqual(project(undefined, []), { files: [], errors: [] });
  });
  it('when they are listed, then each keeps its place beside the others, under native/', () => {
    const { files, errors } = project(['native/a.cpp', 'native/in/b.hpp', '../core/src/c.cpp'], ['native/a.cpp', 'native/in/b.hpp', '../core/src/c.cpp']);
    assert.deepEqual(errors, []);
    assert.deepEqual(files.map(({ name }) => name), ['native/app/native/a.cpp', 'native/app/native/in/b.hpp', 'native/core/src/c.cpp']);
    assert.equal(files[0].content, '// native/a.cpp\n');
  });
  it('when there is one, then it is right under native/', () => {
    assert.deepEqual(project(['native/a.cpp'], ['native/a.cpp']).files.map(({ name }) => name), ['native/a.cpp']);
  });
  it('when one is only for prereleases, then a final version does not have it', () => {
    const native = [{ file: 'native/sim.cpp', only: 'prerelease' }];
    assert.equal(project(native, ['native/sim.cpp'], '1.0.0-rc.1').files.length, 1);
    assert.deepEqual(project(native, ['native/sim.cpp'], '1.0.0'), { files: [], errors: [] });
  });
  for (const [what, native, says] of [
    ['it is not a list', 'a.cpp', /forge\.native must be a list/],
    ['a file is not there', ['b.cpp'], /forge\.native: "b\.cpp" was not found/],
    ['a file of a prerelease is not there, in a final version', [{ file: 'b.cpp', only: 'prerelease' }], /forge\.native: "b\.cpp" was not found/],
    ['a path is absolute', ['/a.cpp'], /forge\.native: must be a path relative to the project/],
    ['it is a folder', ['native'], /forge\.native: "native" must be a file/],
    ['it is not C++', ['a.txt'], /forge\.native: "a\.txt" must end in \.cpp, \.hpp or \.h/],
    ['a file is listed twice', ['a.cpp', './a.cpp'], /forge\.native: ".\/a\.cpp" is listed twice/],
    ['the condition is unknown', [{ file: 'a.cpp', only: 'debug' }], /forge\.native: only must be "prerelease"/],
  ] as const) {
    it(`when ${what}, then the build says so`, () => {
      const { files, errors } = project(native, ['a.cpp', 'a.txt', 'native/x.cpp']);
      assert.match(errors.join('\n'), says);
      assert.deepEqual(files, []);
    });
  }
});

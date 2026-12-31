// `forge build` of an app with C++ files of its own: they are in the project, and only in the versions they are for.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const temporary: string[] = [];
after(() => temporary.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

const APP = `import './App.css';
export default function App() { return (<window title="M"><button onClick={call('start')}>Start</button></window>); }
`;

function build(target: string, version: string, native: unknown = [{ file: 'native/simulation.cpp', only: 'prerelease' }]) {
  const dir = mkdtempSync(join(tmpdir(), 'forge-native-build-'));
  temporary.push(dir);
  cpSync(join(root, 'test/fixtures/hello-app'), dir, { recursive: true });
  writeFileSync(join(dir, 'App.tsx'), APP);
  mkdirSync(join(dir, 'native'));
  writeFileSync(join(dir, 'native/simulation.cpp'), '#include "forge_program.hpp"\nstatic const char* const NAME = "Made-up";\nnamespace forge_program { void start() { (void)NAME; } }\n');
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'hello', version, forge: { native } }));
  const out = join(dir, 'out');
  const run = spawnSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', join(root, 'src/cli/forge.ts'), 'build', '--project', dir, '--target', target, '--out', out], { encoding: 'utf8' });
  const texts = existsSync(out) ? readdirSync(out, { recursive: true, encoding: 'utf8' }).filter((name) => /\.(cpp|hpp|mm|txt)$/.test(name)).map((name) => readFileSync(join(out, name), 'utf8')).join('\n') : '';
  return { run, out, texts };
}

describe('given an app with a C++ file that is only for prereleases', () => {
  for (const target of ['macos', 'linux', 'windows']) {
    it(`when a prerelease and a final version are built for ${target}, then only the first one has it`, () => {
      const first = build(target, '1.0.0-rc.1');
      assert.equal(first.run.status, 0, first.run.stderr);
      assert.ok(existsSync(join(first.out, 'native/simulation.cpp')));
      assert.match(first.texts, /\n {2}native\/simulation\.cpp/);
      assert.doesNotMatch(first.texts, /void forge_program::start\(\) \{\}/);
      for (const name of ['forge_program.hpp', 'program.cpp', 'rows.hpp', 'program_ui.hpp', 'program_ui.cpp', 'program_main.cpp']) assert.ok(existsSync(join(first.out, name)), name);

      const last = build(target, '1.0.0');
      assert.equal(last.run.status, 0, last.run.stderr);
      assert.ok(!existsSync(join(last.out, 'native')));
      assert.doesNotMatch(last.texts, /Made-up|native\//);
      assert.match(last.texts, /void forge_program::start\(\) \{\}/);
    });
  }
  it('when a file is not there, then the build says so and ends with 1', () => {
    const { run } = build('macos', '1.0.0', ['native/other.cpp']);
    assert.equal(run.status, 1);
    assert.match(run.stderr, /error: package\.json: forge\.native: "native\/other\.cpp" was not found/);
  });
});

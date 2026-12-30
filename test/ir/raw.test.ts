import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildProjectIr } from '../../src/project/build.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
const fixture = join(root, 'test/fixtures/hello-app');

async function withApp(app: string, langs: Record<string, string>, run: (dir: string) => unknown) {
  const dir = mkdtempSync(join(tmpdir(), 'forge-raw-'));
  try {
    cpSync(fixture, dir, { recursive: true });
    writeFileSync(join(dir, 'App.tsx'), app);
    writeFileSync(join(dir, 'App.css'), '');
    mkdirSync(join(dir, 'languages'));
    for (const [name, text] of Object.entries(langs)) writeFileSync(join(dir, 'languages', name), text);
    await run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const APP = `import { raw, state } from 'forge';
const unit = state(raw('kB/s'));
function change() { unit.set(raw('MB/s')); }
export default function App() {
  return (
    <window title={raw('fTorrent 2.2.1')}>
      <text>{raw('DHT')}</text>
      <text>{unit}</text>
      <button onClick={change}>{raw('OK')}</button>
      <text>Seeds</text>
    </window>
  );
}
`;

describe('given texts written with raw()', () => {
  it('when the app has languages, then they stay literal and only the other texts are translatable', () =>
    withApp(APP, {}, async (dir) => {
      const { ir, errors } = await buildProjectIr(dir);
      assert.deepEqual(errors, []);
      assert.deepEqual(ir!.root.title, { kind: 'literal', value: 'fTorrent 2.2.1' });
      assert.deepEqual(ir!.root.children[0].content, { kind: 'literal', value: 'DHT' });
      assert.deepEqual(ir!.root.children[2].content, { kind: 'literal', value: 'OK' });
      assert.deepEqual(ir!.states[0].initial, { kind: 'literal', value: 'kB/s' });
      assert.deepEqual(ir!.handlers[0].effects, [{ op: 'set', state: 's0', value: { kind: 'literal', value: 'MB/s' } }]);
      assert.deepEqual(ir!.messages.map((m) => m.text), ['Seeds']);
    }));

  it('when raw() is mixed with other content, then the build says so', () =>
    withApp(APP.replace("<text>{raw('DHT')}</text>", "<text>DHT: {raw('x')}</text>"), {}, async (dir) => {
      const { errors } = await buildProjectIr(dir);
      assert.match(errors[0], /^App\.tsx:\d+:\d+: <text> cannot mix raw\(\) with other content/);
    }));

  it('when raw() gets something that is not text, then the build says so', () =>
    withApp(APP.replace("raw('DHT')", 'raw(3)'), {}, async (dir) => {
      const { errors } = await buildProjectIr(dir);
      assert.match(errors[0], /raw\(\) expects a string/);
    }));
});

describe('given forge i18n check --missing-only', () => {
  const check = (dir: string, flag: string) =>
    spawnSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', join(root, 'src/cli/forge.ts'), 'i18n', 'check', '--project', dir, flag], { encoding: 'utf8' });

  it('when a translation is unused and none is missing, then it lists the leftover and ends with 0, while --strict fails', () =>
    withApp(APP, { 'pt-BR.lang': 'Seeds\tSeeds\nPeers\tPeers\n' }, (dir) => {
      const result = check(dir, '--missing-only');
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /orphan: Peers/);
      assert.equal(check(dir, '--strict').status, 1);
    }));

  it('when a translation is missing, then it fails', () =>
    withApp(APP, { 'pt-BR.lang': 'Peers\tPeers\n' }, (dir) => {
      const result = check(dir, '--missing-only');
      assert.equal(result.status, 1);
      assert.match(result.stdout, /missing: Seeds/);
    }));
});

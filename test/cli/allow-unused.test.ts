import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const fixture = join(root, 'test/fixtures/hello-app');

// Builds a copy of the hello app (phrases "Hello, forge" and "Greet") with the given translation and forge.i18n.
function strictBuild(lang: string, i18n?: unknown) {
  const dir = mkdtempSync(join(tmpdir(), 'forge-unused-'));
  try {
    cpSync(fixture, join(dir, 'app'), { recursive: true });
    const app = join(dir, 'app');
    const pkg = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8'));
    writeFileSync(join(app, 'package.json'), JSON.stringify({ ...pkg, repository: 'github:example/hello', ...(i18n ? { forge: { i18n } } : {}) }));
    mkdirSync(join(app, 'languages'));
    writeFileSync(join(app, 'languages', 'pt-BR.lang'), lang);
    return spawnSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', join(root, 'src/cli/forge.ts'), 'build', '--project', app, '--out', join(dir, 'out'), '--strict-i18n'], { encoding: 'utf8' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const COMPLETE = 'Greet\tCumprimentar\nHello, forge\tOlá, forge\n';

describe('given forge.i18n.allowUnused and --strict-i18n', () => {
  it('when a translation has no use yet, then the build passes and warns about it', () => {
    const result = strictBuild(`${COMPLETE}Peers\tPares\n`, { allowUnused: true });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /warning: .*orphan "Peers"/);
  });

  it('when a translation is missing, then the build still fails', () => {
    const result = strictBuild('Greet\tCumprimentar\nPeers\tPares\n', { allowUnused: true });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /error: .*missing "Hello, forge"/);
    assert.doesNotMatch(result.stderr, /error: .*orphan/);
  });

  it('when the setting is off, then an unused translation fails as before', () => {
    const result = strictBuild(`${COMPLETE}Peers\tPares\n`);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /error: .*orphan "Peers"/);
  });
});

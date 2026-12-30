import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildManifest } from '../../src/release/manifest.ts';

const rc = { version: '0.5.0-rc.1', repo: 'o/r', tag: 'v0.5.0-rc.1' };
const base = 'https://github.com/o/r/releases/download/v0.5.0-rc.1/';

describe('given a macOS release with an installer package (.pkg)', () => {
  it('when building the manifest, then the .dmg stays the platform file and the .pkg is a package', () => {
    const manifest = buildManifest(rc, [
      { name: 'hello-0.5.0-rc.1-darwin-arm64.dmg', sha256: 'a1', size: 1 },
      { name: 'hello-0.5.0-rc.1-darwin-arm64.pkg', sha256: 'a2', size: 2 },
    ]);
    assert.equal(manifest.platforms['darwin-arm64'].url, `${base}hello-0.5.0-rc.1-darwin-arm64.dmg`);
    assert.deepEqual(manifest.packages?.['darwin-arm64']?.pkg, { url: `${base}hello-0.5.0-rc.1-darwin-arm64.pkg`, sha256: 'a2', size: 2 });
  });
});

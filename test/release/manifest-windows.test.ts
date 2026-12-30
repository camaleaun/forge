import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildManifest } from '../../src/release/manifest.ts';

const rc = { version: '0.5.0-rc.1', repo: 'o/r', tag: 'v0.5.0-rc.1' };
const base = 'https://github.com/o/r/releases/download/v0.5.0-rc.1/';
const asset = (name: string, sha256 = 'aa', size = 1) => ({ name, sha256, size });

describe('given the Windows release files (.zip, .msi and .exe)', () => {
  it('when building the manifest, then the zip is the platform file and the msi and the exe are packages, on both architectures', () => {
    const manifest = buildManifest(rc, [
      asset('hello-0.5.0-rc.1-windows-x86_64.zip', 'a1', 1),
      asset('hello-0.5.0-rc.1-windows-x86_64.msi', 'a2', 2),
      asset('hello-0.5.0-rc.1-windows-x86_64.exe', 'a3', 3),
      asset('hello-0.5.0-rc.1-windows-arm64.zip', 'b1', 4),
      asset('hello-0.5.0-rc.1-windows-arm64.msi', 'b2', 5),
      asset('hello-0.5.0-rc.1-windows-arm64.exe', 'b3', 6),
    ]);
    assert.deepEqual(manifest.platforms, {
      'windows-x86_64': { url: `${base}hello-0.5.0-rc.1-windows-x86_64.zip`, sha256: 'a1', size: 1 },
      'windows-arm64': { url: `${base}hello-0.5.0-rc.1-windows-arm64.zip`, sha256: 'b1', size: 4 },
    });
    assert.deepEqual(manifest.packages, {
      'windows-x86_64': {
        msi: { url: `${base}hello-0.5.0-rc.1-windows-x86_64.msi`, sha256: 'a2', size: 2 },
        exe: { url: `${base}hello-0.5.0-rc.1-windows-x86_64.exe`, sha256: 'a3', size: 3 },
      },
      'windows-arm64': {
        msi: { url: `${base}hello-0.5.0-rc.1-windows-arm64.msi`, sha256: 'b2', size: 5 },
        exe: { url: `${base}hello-0.5.0-rc.1-windows-arm64.exe`, sha256: 'b3', size: 6 },
      },
    });
  });

  it('when there is no zip, then the exe, which runs without installing, is the platform file too', () => {
    const manifest = buildManifest(rc, [asset('hello-0.5.0-rc.1-windows-arm64.msi', 'b2', 5), asset('hello-0.5.0-rc.1-windows-arm64.exe', 'b3', 6)]);
    const exe = { url: `${base}hello-0.5.0-rc.1-windows-arm64.exe`, sha256: 'b3', size: 6 };
    assert.deepEqual(manifest.platforms, { 'windows-arm64': exe });
    assert.deepEqual(manifest.packages?.['windows-arm64'].exe, exe);
  });

  it('when they are language variants, then variants lists the zip, the msi and the exe and the defaults stay empty', () => {
    const manifest = buildManifest(rc, [
      asset('hello-0.5.0-rc.1-windows-x86_64-pt-BR.zip', 'v1', 1),
      asset('hello-0.5.0-rc.1-windows-x86_64-pt-BR.msi', 'v2', 2),
      asset('hello-0.5.0-rc.1-windows-x86_64-pt-BR.exe', 'v3', 3),
    ]);
    assert.deepEqual(manifest.platforms, {});
    assert.equal('packages' in manifest, false);
    assert.deepEqual(manifest.variants, {
      'pt-BR': {
        'windows-x86_64': {
          zip: { url: `${base}hello-0.5.0-rc.1-windows-x86_64-pt-BR.zip`, sha256: 'v1', size: 1 },
          msi: { url: `${base}hello-0.5.0-rc.1-windows-x86_64-pt-BR.msi`, sha256: 'v2', size: 2 },
          exe: { url: `${base}hello-0.5.0-rc.1-windows-x86_64-pt-BR.exe`, sha256: 'v3', size: 3 },
        },
      },
    });
  });

  it('when an installer is for another version, then it fails instead of being left out in silence', () => {
    assert.throws(
      () => buildManifest(rc, [asset('hello-0.4.0-windows-x86_64.msi')]),
      { message: 'asset "hello-0.4.0-windows-x86_64.msi": version 0.4.0 does not match release version 0.5.0-rc.1' },
    );
  });

  it('when an installer name does not follow <app>-<version>-<os>-<arch>.<ext>, then it fails naming the file', () => {
    assert.throws(
      () => buildManifest(rc, [asset('setup.exe')]),
      { message: 'asset "setup.exe": name must be <app>-<version>-<os>-<arch>.exe' },
    );
  });
});

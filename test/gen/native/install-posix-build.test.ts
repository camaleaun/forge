// The same screens build with cmake on the systems without an installer. Nothing is opened.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RUNTIME_DIR, generateProject, runtimeFilesFor, writeProjectFiles } from '../../../src/gen/index.ts';
import { installerIr } from '../installer-ir.ts';

const target = process.platform === 'darwin' ? 'macos' : 'linux';
const needs = process.platform === 'win32' ? 'the Windows test builds and runs it there'
  : spawnSync('cmake', ['--version']).status !== 0 ? 'needs cmake'
  : process.platform === 'linux' && spawnSync('pkg-config', ['--exists', 'gtk4']).status !== 0 ? 'needs GTK 4' : false;

describe(`given setup screens that drive the installation, on ${target}`, { skip: needs }, () => {
  it('then the app builds', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-install-build-'));
    try {
      const ir = await installerIr(target);
      const source = join(dir, 'source');
      writeProjectFiles(generateProject(ir, target, {}), source);
      for (const name of runtimeFilesFor(undefined, target, ir)) writeFileSync(join(source, name), readFileSync(join(RUNTIME_DIR, name)));
      for (const args of [['-S', source, '-B', join(dir, 'build')], ['--build', join(dir, 'build')]]) {
        const result = spawnSync('cmake', args, { encoding: 'utf8' });
        assert.equal(result.status, 0, result.stdout + result.stderr);
        assert.doesNotMatch(result.stderr, /ui_setup\.[a-z]+:\d+:\d+: warning:/);  // cli_router warns in any app without commands
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

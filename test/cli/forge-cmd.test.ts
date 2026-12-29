import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const fixture = join(root, 'test/fixtures/hello-app');

// Runs `work` with a copy of forge installed in a folder whose name has a space.
function withForgeCopy(work: (home: string, out: string) => void) {
  const base = mkdtempSync(join(tmpdir(), 'forge home '));
  try {
    const home = join(base, 'my forge');
    for (const part of ['bin', 'src']) cpSync(join(root, part), join(home, part), { recursive: true });
    work(home, join(base, 'my out'));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

describe('given forge installed in a folder with a space in its path', () => {
  it('when running forge build, then the runtime files are found and copied', () => withForgeCopy((home, out) => {
    const result = spawnSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', join(home, 'src/cli/forge.ts'), 'build', '--project', fixture, '--target', 'linux', '--out', out], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    for (const file of ['main.cpp', 'cli_surface.hpp', 'ui_linux.cpp']) assert.ok(readdirSync(out).includes(file), file);
  }));
});

describe('given the bin/forge.cmd shim on Windows', { skip: process.platform !== 'win32' && 'needs Windows' }, () => {
  // cmd /s strips the outer quotes and leaves the inner ones around each path.
  const cmd = (line: string) => spawnSync('cmd.exe', ['/d', '/s', '/c', `"${line}"`], { encoding: 'utf8', windowsVerbatimArguments: true });

  it('when building through it, then the project is generated and nothing is printed on stderr', () => withForgeCopy((home, out) => {
    const result = cmd(`"${join(home, 'bin', 'forge.cmd')}" build --project "${fixture}" --target linux --out "${out}"`);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(result.stderr, '');
    assert.ok(readdirSync(out).includes('ui_linux.cpp'));
  }));

  it('when forge fails, then the exit code of forge comes through', () => {
    assert.equal(cmd(`"${join(root, 'bin', 'forge.cmd')}"`).status, 2);
  });
});

describe('given a Windows checkout with core.autocrlf on', () => {
  it('when .gitattributes is read, then text files keep LF (golden files, shell scripts) and .cmd files get CRLF', () => {
    const lines = readFileSync(join(root, '.gitattributes'), 'utf8').split('\n');
    assert.ok(lines.includes('* text=auto eol=lf'));
    assert.ok(lines.includes('*.cmd text eol=crlf'));
  });
});

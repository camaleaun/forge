import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateProject, writeProjectFiles, RUNTIME_DIR } from '../../../src/gen/index.ts';
import { systemColorIr } from './i18n-app.ts';

const skip = !(process.platform === 'darwin' && spawnSync('clang++', ['--version']).status === 0) && 'needs macOS with clang++';

describe('given the macOS sources of an app with system colors', { skip }, () => {
  it('when ui_macos.mm is compiled with -fsyntax-only, then the compiler accepts it without warnings', () => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-colors-mac-'));
    try {
      writeProjectFiles(generateProject(systemColorIr(), 'macos', {}), dir);
      const result = spawnSync('clang++', ['-std=c++20', '-fobjc-arc', '-Wall', '-Wextra', '-Werror', '-Wno-unused-parameter', '-fsyntax-only', '-I', dir, '-I', RUNTIME_DIR, join(dir, 'ui_macos.mm')], { encoding: 'utf8' });
      assert.equal(result.stderr, '');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

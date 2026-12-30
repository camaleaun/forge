import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateProject, writeProjectFiles, RUNTIME_DIR } from '../../../src/gen/index.ts';
import { linkIr } from './resize-irs.ts';

const skip = !(process.platform === 'darwin' && spawnSync('clang++', ['--version']).status === 0) && 'needs macOS with clang++';

describe('given the macOS sources of an app with a link', { skip }, () => {
  it('when they are compiled with -fsyntax-only, then the compiler accepts them without warnings', () => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-link-mac-'));
    try {
      writeProjectFiles(generateProject(linkIr(), 'macos', {}), dir);
      for (const file of ['ui_macos.mm', 'actions.cpp']) {
        const result = spawnSync('clang++', ['-std=c++20', '-fobjc-arc', '-Wall', '-Wextra', '-Werror', '-Wno-unused-parameter', '-fsyntax-only', '-I', dir, '-I', RUNTIME_DIR, join(dir, file)], { encoding: 'utf8' });
        assert.equal(result.stderr, '');
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

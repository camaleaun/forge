// A wrapping text in a real window: it takes the width it has and grows downwards, pushing what comes after.
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateProject, writeProjectFiles, RUNTIME_DIR } from '../../../src/gen/index.ts';
import { ROOT } from '../helpers.ts';
import { wrapIr } from './resize-irs.ts';

const canRun = process.platform === 'darwin' && spawnSync('clang++', ['--version']).status === 0;
const dirs: string[] = [];
after(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

describe('given a macOS window with a paragraph that wraps', { skip: !canRun && 'needs macOS with clang++' }, () => {
  for (const align of ['start', 'center', 'stretch'] as const) {
    it(`when its children are aligned "${align}", then the paragraph fits the window in several lines`, () => {
      const dir = mkdtempSync(join(tmpdir(), 'forge-gen-wrap-'));
      dirs.push(dir);
      writeProjectFiles(generateProject(wrapIr(align), 'macos'), dir);
      const binary = join(dir, 'app');
      const built = spawnSync('clang++', ['-std=c++20', '-fobjc-arc', '-Wall', '-Wextra', '-Werror', '-Wno-deprecated-declarations', '-I', dir, '-I', RUNTIME_DIR,
        join(ROOT, 'test/gen/fixtures/ui_resize_driver.mm'), join(dir, 'ui_macos.mm'), join(dir, 'actions.cpp'), '-framework', 'Cocoa', '-o', binary], { encoding: 'utf8' });
      assert.equal(built.status, 0, built.stderr);
      const result = spawnSync(binary, [], { encoding: 'utf8', timeout: 30000 });
      const [window, paragraph, second] = result.stdout.trim().split(/\s+/);
      const [, , width, height] = paragraph.split(',').map(Number);
      assert.equal(window, '320x200', result.stdout);
      assert.ok(width <= 300 && width > 150, result.stdout);
      assert.ok(height >= 30, result.stdout);
      assert.equal(Number(second.split(',')[1]), 10 + height + 8, result.stdout);
    });
  }
});

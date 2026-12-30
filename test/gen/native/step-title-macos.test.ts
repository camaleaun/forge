import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateProject, writeProjectFiles, RUNTIME_DIR } from '../../../src/gen/index.ts';
import type { I18nGenOptions } from '../../../src/gen/i18n-options.ts';
import type { Ir } from '../../../src/ir/types.ts';
import { helloI18nOptions } from '../helpers.ts';
import { everythingIr } from './all-features-ir.ts';
import { titledStepsIr } from './steps-irs.ts';

const skip = !(process.platform === 'darwin' && spawnSync('clang++', ['--version']).status === 0) && 'needs macOS with clang++';

describe('given the macOS sources of an app whose screens have titles', { skip }, () => {
  const apps: [string, Ir, I18nGenOptions | undefined][] = [['one language', titledStepsIr(), undefined], ['language packs', everythingIr(), helloI18nOptions()]];
  for (const [name, ir, i18n] of apps) {
    it(`when an app with ${name} is compiled with -fsyntax-only, then the compiler accepts it without warnings`, () => {
      const dir = mkdtempSync(join(tmpdir(), 'forge-title-mac-'));
      try {
        writeProjectFiles(generateProject(ir, 'macos', { i18n }), dir);
        const result = spawnSync('clang++', ['-std=c++20', '-fobjc-arc', '-Wall', '-Wextra', '-Werror', '-Wno-unused-parameter', '-Wno-unused-function', '-fsyntax-only', '-I', dir, '-I', RUNTIME_DIR, join(dir, 'ui_macos.mm')], { encoding: 'utf8' });
        assert.equal(result.stderr, '');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  }
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateProject, runtimeFilesFor, writeProjectFiles, RUNTIME_DIR } from '../../../src/gen/index.ts';
import type { I18nGenOptions } from '../../../src/gen/i18n-options.ts';
import type { Ir } from '../../../src/ir/types.ts';
import { helloI18nOptions } from '../helpers.ts';
import { node } from '../helpers.ts';
import { confirmSetupIr, setupIr, translatedSetupIr } from './setup-irs.ts';

// The question before leaving and a text field both extend the window's delegate.
function fieldIr(): Ir {
  const ir = confirmSetupIr();
  ir.setup!.children[0].children[0].children.push(node('input', 'typed', { value: ir.states[0].id }));
  return ir;
}

const skip = !(process.platform === 'darwin' && spawnSync('cmake', ['--version']).status === 0) && 'needs macOS with cmake';

describe('given an app with setup screens on macOS', { skip }, () => {
  const apps: [string, Ir, I18nGenOptions | undefined][] = [['one language', setupIr(), undefined], ['language packs', translatedSetupIr(), helloI18nOptions()], ['a question and a field', fieldIr(), helloI18nOptions()]];
  for (const [name, ir, i18n] of apps) {
    it(`when the app with ${name} is built, then both windows are in one program without clashes or warnings`, () => {
      const dir = mkdtempSync(join(tmpdir(), 'forge-setup-mac-'));
      try {
        writeProjectFiles(generateProject(ir, 'macos', { i18n }), dir);
        for (const file of runtimeFilesFor(i18n, 'macos', ir)) writeFileSync(join(dir, file), readFileSync(join(RUNTIME_DIR, file)));
        const configured = spawnSync('cmake', ['-S', dir, '-B', join(dir, 'build')], { encoding: 'utf8' });
        assert.equal(configured.status, 0, configured.stderr);
        const built = spawnSync('cmake', ['--build', join(dir, 'build')], { encoding: 'utf8' });
        assert.equal(built.status, 0, built.stdout + built.stderr);
        assert.doesNotMatch(built.stdout + built.stderr, /warning:/);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  }
});

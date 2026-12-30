// Runs a generated macOS app with an Arabic pack for real: the layout mirrors with the active language, and back.
// Needs a macOS desktop session (a window server) and clang++.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateProject, writeProjectFiles, RUNTIME_DIR, runtimeFilesFor } from '../../../src/gen/index.ts';
import type { Ir } from '../../../src/ir/types.ts';
import { ROOT, variantsI18nIr } from '../helpers.ts';
import { bundledArabic, rtlIr, rtlStepsIr } from './rtl-irs.ts';

const canRun = process.platform === 'darwin' && spawnSync('clang++', ['--version']).status === 0;
const dir = mkdtempSync(join(tmpdir(), 'forge-gen-rtl-'));
// The chosen language is stored in the preferences of the program's name: one of its own, removed afterwards.
const NAME = `forge-rtl-test-${process.pid}`;
after(() => {
  rmSync(dir, { recursive: true, force: true });
  if (!canRun) return;
  spawnSync('defaults', ['delete', NAME]);
  rmSync(join(homedir(), 'Library/Preferences', `${NAME}.plist`), { force: true });
});

function build(ir: Ir): string {
  const sub = mkdtempSync(join(dir, 'p-'));
  const options = bundledArabic();
  writeProjectFiles(generateProject(ir, 'macos', { i18n: options }), sub);
  const binary = join(sub, NAME);
  const sources = runtimeFilesFor(options, 'macos', ir).filter((file) => /\.(cpp|mm)$/.test(file) && file !== 'main.cpp').map((file) => join(RUNTIME_DIR, file));
  const result = spawnSync('clang++', [
    '-std=c++20', '-fobjc-arc', '-Wall', '-Wextra', '-Werror', '-Wno-deprecated-declarations', '-DFORGE_RTL', '-DFORGE_BUNDLED', '-I', sub, '-I', RUNTIME_DIR,
    join(ROOT, 'test/gen/fixtures/ui_rtl_driver.mm'), join(sub, 'ui_macos.mm'), join(sub, 'actions.cpp'), join(sub, 'messages.cpp'), ...sources, '-framework', 'Cocoa', '-o', binary,
  ], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return binary;
}

function lines(binary: string, ...steps: string[]): Record<string, string>[] {
  const result = spawnSync(binary, steps, { encoding: 'utf8', timeout: 30000, env: { ...process.env, FORGE_LOCALE_PREFERENCE: 'ar' } });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim().split('\n').map((line) => Object.fromEntries(line.trim().split(' ').map((entry) => entry.split('='))));
}

// Content 300 wide; 30px of padding where the line starts and 5px where it ends.
const RTL = { T: '170,100,right', U: '5,265,left', V: '5,265,left', S: '5,265', A: '210,60', B: '142,60', E: '5,60', C: '107,61', bar: '70,200,rtl' };
const LTR = { T: '30,100,left', U: '30,265,right', V: '30,265,left', S: '30,265', A: '30,60', B: '98,60', E: '235,60', C: '132,61', bar: '30,200,ltr' };

describe('given a generated macOS app with an Arabic pack, running in a real window', { skip: !canRun && 'needs macOS with clang++' }, () => {
  let binary = '';
  before(() => {
    if (canRun) binary = build(rtlIr());
  });

  it('when it opens in Arabic, then everything starts at the right', () => {
    assert.deepEqual(lines(binary)[0], RTL);
  });
  it('when the language changes to English and back, then the layout follows each time', () => {
    const [first, english, arabic] = lines(binary, 'lang:en', 'lang:ar');
    assert.deepEqual([first, english, arabic], [RTL, LTR, RTL]);
  });
});

describe('given @media variants that set one logical side of the padding', { skip: !canRun && 'needs macOS with clang++' }, () => {
  let binary = '';
  before(() => {
    const ir = rtlIr();
    // At 400px or wider the padding where the line starts is 50.
    ir.root.variants = [{ query: { minWidth: 400 }, style: { padding: [-1, -1, -1, 50], paddingRtl: [-1, 50, -1, -1] } }];
    if (canRun) binary = build(ir);
  });

  it('when the window grows, then the variant applies on the side where the line starts, in both directions', () => {
    const [, wide, english] = lines(binary, '400x320', 'lang:en');
    assert.deepEqual([wide.S, wide.T, english.S, english.T], ['5,345', '250,100,right', '50,345', '50,100,left']);
  });
});

describe('given every kind of widget with @media variants and an Arabic pack', { skip: !canRun && 'needs macOS with clang++' }, () => {
  it('when compiled with warnings as errors, then it builds and runs', () => {
    assert.ok(lines(build(variantsI18nIr()))[0]);
  });
});

describe('given a generated macOS app with screens and an Arabic pack', { skip: !canRun && 'needs macOS with clang++' }, () => {
  let binary = '';
  before(() => {
    if (canRun) binary = build(rtlStepsIr());
  });

  // The window is 320 wide, the screen has 20px at its start and the footer 10px around its button.
  it('when the screens are walked in Arabic, then each one is mirrored, also after switching the language', () => {
    assert.deepEqual(lines(binary, 'Next', 'lang:en'), [{ Next: '10,80' }, { Last: '10,80' }, { Last: '230,80' }]);
  });
});

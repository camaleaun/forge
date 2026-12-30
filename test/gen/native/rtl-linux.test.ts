// Runs a generated GTK app with an Arabic pack for real under a virtual display: the layout mirrors with the active
// language, and back. Needs Linux with g++, GTK 4 and xvfb-run; it runs on the Linux CI.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateProject, writeProjectFiles, RUNTIME_DIR, runtimeFilesFor } from '../../../src/gen/index.ts';
import type { Ir } from '../../../src/ir/types.ts';
import { ROOT, variantsI18nIr } from '../helpers.ts';
import { bundledArabic, rtlIr, rtlStepsIr } from './rtl-irs.ts';

const has = (command: string, args: string[]): boolean => spawnSync(command, args).status === 0;
const gtk = spawnSync('pkg-config', ['--cflags', '--libs', 'gtk4'], { encoding: 'utf8' });
const canRun = process.platform === 'linux' && has('g++', ['--version']) && gtk.status === 0 && has('sh', ['-c', 'command -v xvfb-run']);
const dir = mkdtempSync(join(tmpdir(), 'forge-gen-rtl-linux-'));
after(() => rmSync(dir, { recursive: true, force: true }));

function build(ir: Ir): string {
  const sub = mkdtempSync(join(dir, 'p-'));
  const options = bundledArabic();
  writeProjectFiles(generateProject(ir, 'linux', { i18n: options }), sub);
  const binary = join(sub, 'app');
  const sources = runtimeFilesFor(options, 'linux', ir).filter((file) => file.endsWith('.cpp') && file !== 'main.cpp').map((file) => join(RUNTIME_DIR, file));
  const result = spawnSync('g++', [
    '-std=c++20', '-Wall', '-Wextra', '-Werror', '-Wno-unused-function', '-DFORGE_RTL', '-DFORGE_BUNDLED', '-I', sub, '-I', RUNTIME_DIR,
    join(ROOT, 'test/gen/fixtures/ui_rtl_driver.cpp'), join(sub, 'ui_linux.cpp'), join(sub, 'actions.cpp'), join(sub, 'messages.cpp'), ...sources, ...gtk.stdout.trim().split(/\s+/), '-o', binary,
  ], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return binary;
}

function lines(binary: string, ...steps: string[]): Record<string, string>[] {
  // The chosen language and the cache stay in a home of the test.
  const home = mkdtempSync(join(dir, 'home-'));
  const env = { PATH: process.env.PATH ?? '', HOME: home, GDK_BACKEND: 'x11', FORGE_APPEARANCE: 'light', FORGE_LOCALE_PREFERENCE: 'ar', ...(process.env.FORGE_SHOT ? { FORGE_SHOT: process.env.FORGE_SHOT } : {}) };
  const command = has('dbus-run-session', ['--version']) ? ['dbus-run-session', '--', binary, ...steps] : [binary, ...steps];
  const result = spawnSync('xvfb-run', ['-a', '-s', '-screen 0 1280x800x24', ...command], { encoding: 'utf8', env, timeout: 60000 });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  // The session bus may write to the same output: only the lines of the driver count.
  return result.stdout.trim().split('\n').filter((line) => /^\S+=\d+,\d+/.test(line)).map((line) => Object.fromEntries(line.trim().split(' ').map((entry) => entry.split('='))));
}

// Content 300 wide; 30px of padding where the line starts and 5px where it ends. The bar is a quarter full.
const RTL = { T: '170,100,right', U: '5,265,left', V: '5,265,left', S: '5,265', A: '210,60', B: '142,60', E: '5,60', C: '107,61', bar: '70,200,220' };
const LTR = { T: '30,100,left', U: '30,265,right', V: '30,265,left', S: '30,265', A: '30,60', B: '98,60', E: '235,60', C: '132,61', bar: '30,200,30' };
const skip = !canRun && 'needs Linux with g++, GTK 4 and xvfb-run';

describe('given a generated GTK app with an Arabic pack, running in a real window', { skip }, () => {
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

describe('given GTK @media variants that set one logical side of the padding', { skip }, () => {
  let binary = '';
  before(() => {
    const ir = rtlIr();
    ir.root.variants = [{ query: { minWidth: 400 }, style: { padding: [-1, -1, -1, 50], paddingRtl: [-1, 50, -1, -1] } }];
    if (canRun) binary = build(ir);
  });

  it('when the window grows, then the variant applies on the side where the line starts, in both directions', () => {
    const [, wide, english] = lines(binary, '400x320', 'lang:en');
    assert.deepEqual([wide.S, wide.T, english.S, english.T], ['5,345', '250,100,right', '50,345', '50,100,left']);
  });
});

describe('given every kind of GTK widget with @media variants and an Arabic pack', { skip }, () => {
  it('when compiled with warnings as errors, then it builds and runs', () => {
    lines(build(variantsI18nIr())); // lines() checks the exit status; the driver knows none of these widgets
  });
});

describe('given a generated GTK app with screens and an Arabic pack', { skip }, () => {
  let binary = '';
  before(() => {
    if (canRun) binary = build(rtlStepsIr());
  });

  // The window is 320 wide, the screen has 20px at its start and the footer 10px around its button.
  it('when the screens are walked in Arabic, then each one is mirrored, also after switching the language', () => {
    assert.deepEqual(lines(binary, 'Next', 'lang:en'), [{ Next: '10,80' }, { Last: '10,80' }, { Last: '230,80' }]);
  });
});

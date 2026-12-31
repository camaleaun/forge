// Runs a generated macOS app for real and resizes its window: the @media variants must follow the window size,
// in both directions. Needs a macOS desktop session (a window server) and clang++.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateProject, writeProjectFiles, RUNTIME_DIR } from '../../../src/gen/index.ts';
import type { Ir } from '../../../src/ir/types.ts';
import { ROOT } from '../helpers.ts';
import { aboveFixedIr, alignedColumnIr, besideGrowingIr, resizeIr, stretchIr } from './resize-irs.ts';

const canRun = process.platform === 'darwin' && spawnSync('clang++', ['--version']).status === 0;

function build(ir: Ir): { dir: string; binary: string } {
  const dir = mkdtempSync(join(tmpdir(), 'forge-gen-resize-'));
  writeProjectFiles(generateProject(ir, 'macos'), dir);
  const binary = join(dir, 'app');
  const result = spawnSync('clang++', [
    '-std=c++20', '-fobjc-arc', '-Wall', '-Wextra', '-Werror', '-Wno-deprecated-declarations', '-I', dir, '-I', RUNTIME_DIR,
    join(ROOT, 'test/gen/fixtures/ui_resize_driver.mm'), join(dir, 'ui_macos.mm'), join(dir, 'actions.cpp'),
    '-framework', 'Cocoa', '-o', binary,
  ], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return { dir, binary };
}

const dirs: string[] = [];
after(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

function frames(binary: string, ...sizes: string[]): string[] {
  const result = spawnSync(binary, sizes, { encoding: 'utf8', timeout: 30000 });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim().split('\n');
}

describe('given a generated macOS app with @media variants, running in a real window', { skip: !canRun && 'needs macOS with clang++' }, () => {
  let binary = '';
  before(() => {
    const built = build(resizeIr());
    dirs.push(built.dir);
    binary = built.binary;
  });

  it('when the window opens narrow, then the base layout applies (a column)', () => {
    assert.equal(frames(binary)[0], '320x200 10,10,60,20 10,38,60,20');
  });
  it('when the window is resized to 500x300, then the variants apply: a row with its own gap, padding and widths', () => {
    assert.equal(frames(binary, '500x300')[1], '500x300 30,30,60,20 110,30,120,20');
  });
  it('when the window is made narrow again, then the base layout returns', () => {
    assert.equal(frames(binary, '500x300', '320x200')[2], '320x200 10,10,60,20 10,38,60,20');
  });
});

describe('given a stretched column whose variants turn it into a row with a growing child', { skip: !canRun && 'needs macOS with clang++' }, () => {
  let binary = '';
  before(() => {
    const built = build(stretchIr());
    dirs.push(built.dir);
    binary = built.binary;
  });

  it('when the window opens narrow, then both children are stretched across the column', () => {
    assert.equal(frames(binary)[0], '320x200 10,10,300,20 10,38,300,20');
  });
  it('when the window is resized to 500x300, then the row has a fixed first child and a second one that fills the rest', () => {
    assert.equal(frames(binary, '500x300')[1], '500x300 20,20,80,20 108,20,372,20');
  });
  it('when the window is made narrow again, then the children are stretched across the column again', () => {
    assert.equal(frames(binary, '500x300', '320x200')[2], '320x200 10,10,300,20 10,38,300,20');
  });
});

describe('given a macOS column with uneven padding, running in a real window', { skip: !canRun && 'needs macOS with clang++' }, () => {
  for (const [align, x] of [['end', 230], ['center', 120]] as const) {
    it(`when its children are aligned at the ${align}, then the right padding counts, as in the preview`, () => {
      const built = build(alignedColumnIr(align));
      dirs.push(built.dir);
      assert.equal(frames(built.binary)[0], `320x200 ${x},10,60,20`);
    });
  }
});

describe('given a macOS window where only one part grows', { skip: !canRun && 'needs macOS with clang++' }, () => {
  const parts = (line: string): number[][] => line.split(' ').slice(1).map((part) => part.split(',').map(Number));
  for (const [first, least, most] of [['text', 20, 40], ['box', 20, 40], ['table', 240, 240]] as const) {
    it(`when a ${first} is beside a column that grows, then it keeps its own width and the column takes the rest`, () => {
      const built = build(besideGrowingIr(first));
      dirs.push(built.dir);
      const lines = frames(built.binary, '900x400', '500x300');
      const widths = lines.map((line) => parts(line)[0][2]);
      assert.ok(widths[0] >= least && widths[0] <= most, lines.join('\n'));
      assert.deepEqual(widths, [widths[0], widths[0], widths[0]], lines.join('\n'));
      assert.deepEqual(lines.map((line) => parts(line)[1][2]), [500, 900, 500].map((all) => all - widths[0]), lines.join('\n'));
    });
  }
  it('when a list is above a box of a fixed height, then the list takes all the rest', () => {
    const built = build(aboveFixedIr());
    dirs.push(built.dir);
    assert.deepEqual(frames(built.binary, '900x400'), ['500x300 0,0,500,240 0,240,500,60', '900x400 0,0,900,340 0,340,900,60']);
  });
});

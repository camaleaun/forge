// The layout engine of the Windows runtime is plain C++, so it is tested without a window, on any machine with a compiler.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { RUNTIME_DIR } from '../../../src/gen/index.ts';
import { ROOT } from '../helpers.ts';
import { compile, hasMsvc } from './msvc.ts';

const compiler = ['clang++', 'g++'].find((name) => spawnSync(name, ['--version']).status === 0);
const DRIVER = join(ROOT, 'test/gen/fixtures/win_layout_driver.cpp');

describe('given the layout engine of the Windows runtime', { skip: !compiler && !hasMsvc && 'no C++ compiler' }, () => {
  let dir = '';
  let binary = '';
  before(() => {
    dir = mkdtempSync(join(tmpdir(), 'forge-win-layout-'));
    if (hasMsvc) binary = compile(dir, 'layout', [DRIVER], { include: [RUNTIME_DIR] });
    else {
      binary = join(dir, 'layout');
      const built = spawnSync(compiler!, ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', RUNTIME_DIR, DRIVER, '-o', binary], { encoding: 'utf8' });
      assert.equal(built.status, 0, built.stderr);
    }
  });
  after(() => rmSync(dir, { recursive: true, force: true }));
  // Lines "name x y w h", in the order the driver prints them.
  const rects = (...args: string[]) => spawnSync(binary, args, { encoding: 'utf8' }).stdout.trim().split(/\r?\n/);

  it('when the greeting screen is 600x440, then the footer sits at the bottom with its buttons at the two ends', () => {
    assert.deepEqual(rects('greeting'), [
      'content 0 0 600 376', 'message 16 16 568 20', 'greet 16 48 120 24',
      'divider 0 376 600 1', 'footer 0 377 600 63', 'back 14 402 85 24', 'close 501 402 85 24',
    ]);
  });
  it('when the window grows, then only the content takes the room', () => {
    const lines = rects('greeting', '700', '500');
    assert.equal(lines[0], 'content 0 0 700 436');
    assert.equal(lines[6], 'close 601 462 85 24');
  });
  it('when the language screen is laid out, then the buttons are at the bottom right and a hidden bar takes no space', () => {
    assert.deepEqual(rects('language'), [
      'prompt 12 10 396 15', 'select 12 33 255 22', 'bar 0 0 0 0', 'ok 231 149 85 24', 'cancel 328 149 85 24',
      'prompt 12 10 396 15', 'select 12 33 255 22', 'bar 12 63 396 12', 'ok 231 149 85 24', 'cancel 328 149 85 24',
    ]);
  });
  it('when children are aligned across, then start, center and end keep their size and stretch fills', () => {
    assert.deepEqual(rects('align'), ['child 0 0 40 10', 'child 30 0 40 10', 'child 60 0 40 10', 'child 0 0 100 10']);
  });
  it('when children are justified, then the free space goes after, around, before or between them', () => {
    assert.deepEqual(rects('justify').map((line) => Number(line.split(' ')[1])), [0, 30, 60, 60, 90, 120, 120, 150, 180, 0, 90, 180]);
  });
  it('when two children grow, then they share the free space to the last pixel', () => {
    assert.deepEqual(rects('grow'), ['a 0 0 81 50', 'b 86 0 80 50', 'c 171 0 30 50']);
  });
  it('when the window is right to left, then lines start at the right and the paddings stay where they are written', () => {
    // Root padding: 30px on the right (where a line starts) and 5px on the left, so the caller passes {left 5, right 30}.
    assert.deepEqual(rects('rtl'), ['child 170 10 100 10', 'a 210 20 60 20', 'b 142 20 60 20', 'end 5 40 40 10', 'padding 5 30']);
  });
  it('when a text to show holds isolation marks, then they become embeddings that the system knows', () => {
    // U+2068 takes room in GDI: a number or a Latin word is embedded left to right, a Hebrew one right to left.
    assert.deepEqual(rects('isolates'), ['78 200f 202a 31 32 202c 200f 20 200f 202b 5d0 202c 200f 20 200f 202a 661 62 202c 200f']);
  });

  it('when the window is smaller than its content, then no size is negative', () => {
    assert.deepEqual(rects('small'), ['a 10 10 0 30', 'b 10 45 0 30']);
  });
  it('when a text wraps, then it takes the width there is, grows downwards and pushes what follows', () => {
    assert.deepEqual(rects('wrap'), [
      'text 10 10 100 45', 'next 10 59 40 10', 'text 10 10 100 45', 'next 10 59 100 10',
      'label 0 0 60 100', 'text 70 0 100 100', 'size 170 45',
    ]);
  });
  it('when a nested box is measured, then gaps and padding count and hidden children do not', () => {
    assert.deepEqual(rects('measure'), ['size 34 32']);
  });
});

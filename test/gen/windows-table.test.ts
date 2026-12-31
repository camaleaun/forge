// A large Windows window is laid out from a table of its nodes (windows-table.ts, runtime/win_layout.hpp) instead of
// code written for each one: both put every control in the same place.
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { RUNTIME_DIR, generateProject } from '../../src/gen/index.ts';
import type { Ir } from '../../src/ir/types.ts';
import { ROOT, helloIr } from './helpers.ts';
import { navIr } from './windows-nav-app.ts';
import { flagsIr } from './native/flags-ir.ts';
import { fieldsIr } from './native/fields-ir.ts';
import { tableTrees } from './windows-table-trees.ts';

const compiler = process.platform === 'win32' ? undefined : ['clang++', 'g++'].find((name) => spawnSync(name, ['--version']).status === 0);

describe('given the table of a Windows window', { skip: !compiler && 'no C++ compiler' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'forge-win-table-'));
  after(() => rmSync(dir, { recursive: true, force: true }));

  for (const [name, options] of [
    ['boxes, groups and controls', {}],
    ['texts that wrap', { wrap: true }],
    ['views shown only at times', { hidden: true }],
    ['a right-to-left window', { rtl: true, hidden: true, wrap: true }],
    ['long boxes', { long: true, hidden: true, wrap: true }],
  ] as const) {
    it(`when ${name} are laid out, then every control is where the written code puts it`, () => {
      const source = join(dir, `${name.replace(/\W/g, '-')}.cpp`);
      const binary = source.replace('.cpp', '');
      writeFileSync(source, tableTrees(300, options));
      const built = spawnSync(compiler!, ['-std=c++20', '-O0', '-Werror', '-Wall', '-Wno-unused-but-set-variable', '-I', join(ROOT, 'test/gen/fixtures'), '-I', RUNTIME_DIR, source, '-o', binary], { encoding: 'utf8' });
      assert.equal(built.status, 0, built.stderr.slice(0, 3000));
      const run = spawnSync(binary, [], { encoding: 'utf8' });
      assert.equal(run.status, 0, run.stdout.slice(0, 3000));
    });
  }
});

describe('given an app, when its Windows project is generated', () => {
  const files = (ir: Ir) => generateProject(ir, 'windows');

  it('then a small window keeps the code written for it', () => {
    const hello = files(helloIr());
    assert.equal(hello.has('win_layout.hpp'), false);
    assert.doesNotMatch(String(hello.get('ui_windows.cpp')), /win_layout|lay_out/);
  });

  it('then another window is laid out from a table, and the main one keeps its code', async () => {
    const ir = await navIr();
    const app = files(ir);
    assert.equal(app.has('win_layout.hpp'), true);
    const other = String(app.get([...app.keys()].find((name) => name.startsWith('ui_window_'))!));
    assert.match(other, /#include "win_layout.hpp"[\s\S]*lay_out\(window, \d+, area.right, area.bottom\);/);
    assert.doesNotMatch(other, /SIZE measure_|MoveWindow/);
  });

  it('then a window with many controls is laid out from a table', () => {
    const ir = helloIr();
    const text = ir.root.children[0];
    ir.root.children.push(...Array.from({ length: 50 }, (_, i) => ({ ...text, id: `more${i}` })));
    assert.match(String(files(ir).get('ui_windows.cpp')), /lay_out\(window/);
  });
});

describe('given a large window, when its Windows source is generated', () => {
  const source = (ir: Ir, file = 'ui_windows.cpp') => String(generateProject(ir, 'windows', { windowsTables: true }).get(file));

  it('then the controls are made, shown as they are and kept by loops over tables', () => {
    const code = source(flagsIr());
    assert.match(code, /make_controls\(window, h, rows, 6, texts, 6, 100\);/);
    assert.match(code, /for \(const Shows& check : checks\) SendMessageW/);
    assert.match(code, /load_flags_of\(kValues, L"veryBig\\0" L"kept\\0", kPlain, 2, g_flags\);/);
    assert.match(code, /load_choices_of\(kValues, L"size\\0" L"small\\0" L"size\\0" L"big\\0", kChosen, 2, choose_flag\);/);
    assert.match(code, /void toggled\(int id\)/);
    assert.doesNotMatch(code, /case 100: if \(HIWORD|keep_flag\(kValues, L"/);
  });

  it('then number fields are one table', () => {
    const code = source(fieldsIr());
    assert.match(code, /constexpr Shows kFields\[\] = \{/);
    assert.match(code, /keep_numbers_of\(kValues, L"port\\0", kNumbered, 1, g_number\);/);
  });
});

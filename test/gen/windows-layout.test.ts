// The layout that forge writes for each Windows window (windows-layout.ts) against a plain interpreter of the same
// rules (fixtures/flex_reference.hpp): many random trees, compiled and run on any machine with a C++ compiler.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { RUNTIME_DIR } from '../../src/gen/index.ts';
import { ROOT } from './helpers.ts';
import { randomTrees } from './windows-layout-trees.ts';

// Portable code, run where a Unix compiler is: what Visual C++ makes of the real windows is another suite's business.
const compiler = process.platform === 'win32' ? undefined : ['clang++', 'g++'].find((name) => spawnSync(name, ['--version']).status === 0);

describe('given the layout written for a Windows window', { skip: !compiler && 'no C++ compiler' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'forge-win-layout-'));
  after(() => rmSync(dir, { recursive: true, force: true }));

  const kit = readFileSync(join(RUNTIME_DIR, 'win_kit.hpp'), 'utf8');
  const stacking = /struct Stacked \{[\s\S]*?int stack_column\([\s\S]*?\n}\n[\s\S]*?SIZE stack_size\([\s\S]*?\n}\n/.exec(kit)?.[0] ?? '';

  for (const [name, options] of [
    ['boxes and controls', {}],
    ['texts that wrap', { wrap: true }],
    ['views shown only at times', { hidden: true }],
    ['@media rules', { variants: true, hidden: true }],
    ['a right-to-left window', { rtl: true, hidden: true, wrap: true, variants: true }],
    ['long columns of labels and buttons', { stacks: true }],
    ['long columns of a right-to-left window', { stacks: true, rtl: true }],
    ['long columns shown only at times', { stacks: true, hidden: true, rtl: true }],
  ] as const) {
    it(`when ${name} are laid out, then every control is where the rules put it`, () => {
      const source = join(dir, `${name.replace(/\W/g, '-')}.cpp`);
      const binary = source.replace('.cpp', '');
      const written = randomTrees(400, options);
      if ('stacks' in options) assert.match(written, /stack_column\(/);
      writeFileSync(source, written.replace('#include "windows_stubs.hpp"\n', `#include "windows_stubs.hpp"\n#define FORGE_ONCE inline\n${stacking}`));
      const built = spawnSync(compiler!, ['-std=c++20', '-O0', '-Werror', '-Wall', '-Wno-unused-but-set-variable', '-I', join(ROOT, 'test/gen/fixtures'), source, '-o', binary], { encoding: 'utf8' });
      assert.equal(built.status, 0, built.stderr.slice(0, 3000));
      const run = spawnSync(binary, [], { encoding: 'utf8' });
      assert.equal(run.status, 0, run.stdout.slice(0, 3000));
    });
  }
});

// What shows the text of a right-to-left app is plain C++ too (runtime/win_kit.hpp).
describe('given a text to show that holds isolation marks', { skip: !compiler && 'no C++ compiler' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'forge-win-isolates-'));
  after(() => rmSync(dir, { recursive: true, force: true }));

  it('when it is converted, then they become embeddings that the system knows', () => {
    const kit = readFileSync(join(RUNTIME_DIR, 'win_kit.hpp'), 'utf8');
    const shown = /inline std::wstring shown_isolates[\s\S]*?\n}\n/.exec(kit)![0];
    const source = join(dir, 'isolates.cpp');
    writeFileSync(source, `#include <cstddef>\n#include <cstdio>\n#include <string>\n${shown}
int main() {
  const std::wstring text = shown_isolates(L"x\\x2068" L"12\\x2069 \\x2068\\x05D0\\x2069 \\x2068\\x0661" L"b\\x2069");
  for (std::size_t i = 0; i < text.size(); ++i) std::printf("%s%x", i ? " " : "", static_cast<unsigned>(text[i]));
}\n`);
    const binary = join(dir, 'isolates');
    const built = spawnSync(compiler!, ['-std=c++20', '-Werror', '-Wall', source, '-o', binary], { encoding: 'utf8' });
    assert.equal(built.status, 0, built.stderr);
    // U+2068 takes room in GDI: a number or a Latin word is embedded left to right, a Hebrew one right to left.
    assert.equal(spawnSync(binary, [], { encoding: 'utf8' }).stdout, '78 200f 202a 31 32 202c 200f 20 200f 202b 5d0 202c 200f 20 200f 202a 661 62 202c 200f');
  });
});

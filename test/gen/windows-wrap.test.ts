// Texts that wrap inside boxes: a <group> is measured with its title and border, and a box that holds such a text takes
// only the room there is beside its siblings. Both the written layout and the table of a large window.
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { RUNTIME_DIR } from '../../src/gen/index.ts';
import { Layout } from '../../src/gen/windows-layout.ts';
import type { Widget } from '../../src/gen/windows-layout.ts';
import { tableLayout } from '../../src/gen/windows-table.ts';
import type { LayoutNode } from '../../src/gen/layout.ts';
import { ROOT } from './helpers.ts';

const compiler = process.platform === 'win32' ? undefined : ['clang++', 'g++'].find((name) => spawnSync(name, ['--version']).status === 0);

type Spec = { kind?: 'box' | 'text' | 'input' | 'button'; group?: true; wrap?: true; row?: true; grow?: true; width?: number; natural?: number; align?: 'start' | 'stretch'; kids?: Spec[] };

// The tree as the generator sees it; controls are numbered in the order of the tree, a group box before its content.
function widgetsOf(spec: Spec): { root: Widget; naturals: number[] } {
  const naturals: number[] = [];
  let at = 0;
  const visit = (from: Spec, parent: Widget | undefined): Widget => {
    const name = `n${at++}`;
    const kind = from.kind ?? 'box';
    const node = {
      id: name, kind, horizontal: from.row === true, gap: 4, padding: [0, 0, 0, 0], align: from.align ?? 'stretch', justify: 'start',
      grow: from.grow === true, paint: {}, children: [], wrap: from.wrap, width: from.width,
    } as unknown as LayoutNode;
    const widget: Widget = { node, name, parent, children: [], gone: false };
    if (kind !== 'box') widget.control = naturals.push(from.natural ?? 40) - 1;
    if (from.group) widget.frame = { node: { ...node, kind: 'frame' }, name: `${name}_frame`, parent, children: [], gone: false, control: naturals.push(30) - 1 };
    widget.children = (from.kids ?? []).map((kid) => visit(kid, widget));
    return widget;
  };
  return { root: visit(spec, undefined), naturals };
}

// The rectangles of the controls in a window of 400 by 300, as `x y width height` each.
function placedBy(spec: Spec, how: 'written' | 'table', dir: string): number[][] {
  const { root, naturals } = widgetsOf(spec);
  const context = { rtl: false, font: () => 'nullptr', flags: () => 'DT_NOPREFIX', iconOnly: () => false };
  const layout = new Layout(context);
  const body = how === 'written' ? layout.window(root, 'area.right', 'area.bottom') : tableLayout(root, context)!;
  const source = join(dir, `${how}.cpp`);
  writeFileSync(source, `#include <cstdio>
#include "flex_reference.hpp"
#include "windows_stubs.hpp"
#define FORGE_ONCE inline
#define FORGE_ICONS
#include "win_layout.hpp"
[[maybe_unused]] const UINT g_dpi = 96;
int S(int value) { return value; }
HWND h[${naturals.length}];
HFONT fonts[1];
RECT boxes[1];
${how === 'written' ? layout.functions.join('\n') : ''}
int main() {
${naturals.map((natural, i) => `  natural_widths[${i}] = ${natural}; h[${i}] = ${i};`).join('\n')}
  const RECT area = {0, 0, 400, 300};
  {
${body.join('\n')}
  }
  for (int i = 0; i < ${naturals.length}; ++i) std::printf("%d %d %d %d\\n", placed[i].x, placed[i].y, placed[i].w, placed[i].h);
}
`);
  const binary = join(dir, how);
  const built = spawnSync(compiler!, ['-std=c++20', '-O0', '-Werror', '-Wall', '-Wno-unused-but-set-variable', '-Wno-unused-variable', '-I', join(ROOT, 'test/gen/fixtures'), '-I', RUNTIME_DIR, source, '-o', binary], { encoding: 'utf8' });
  assert.equal(built.status, 0, built.stderr.slice(0, 3000));
  return spawnSync(binary, [], { encoding: 'utf8' }).stdout.trim().split('\n').map((line) => line.split(' ').map(Number));
}

// A wrapped paragraph of the stubs: as many lines of 15 as its natural width needs.
const lines = (natural: number, width: number): number => Math.ceil(natural / width) * 15;

describe('given texts that wrap inside boxes', { skip: !compiler && 'no C++ compiler' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'forge-win-wrap-'));
  after(() => rmSync(dir, { recursive: true, force: true }));

  for (const how of ['written', 'table'] as const) {
    it(`when a group holds one (${how}), then the group is as tall as its title, its border and its content`, () => {
      const [frame, text, button] = placedBy({ kids: [{ group: true, kids: [{ kind: 'text', wrap: true, natural: 900 }] }, { kind: 'button' }] }, how, dir);
      assert.equal(text[3], lines(900, text[2]));
      assert.ok(text[1] + text[3] <= frame[1] + frame[3] - 8, `text ${text} is cut by the frame ${frame}`);
      assert.ok(button[1] >= frame[1] + frame[3], `button ${button} is over the frame ${frame}`);
      assert.ok(text[0] + text[2] <= frame[0] + frame[2] - 9);
    });

    it(`when a group beside other things holds one (${how}), then it fits the window`, () => {
      const placed = placedBy({ row: true, align: 'start', kids: [{ kind: 'button', width: 100 }, { group: true, grow: true, kids: [{ kind: 'text', wrap: true, natural: 900 }] }] }, how, dir);
      for (const [x, , w] of placed) assert.ok(x + w <= 400, `${placed.join(' / ')}`);
      const [, frame, text] = placed;
      assert.ok(text[1] + text[3] <= frame[1] + frame[3] - 8, `text ${text} is cut by the frame ${frame}`);
    });

    it(`when a box beside a sidebar holds one (${how}), then nothing runs past the edge of the window`, () => {
      const page = { grow: true, kids: [{ kids: [{ kind: 'input' }, { kind: 'text', wrap: true, natural: 1200 }] }] } satisfies Spec;
      const [, input, note] = placedBy({ row: true, kids: [{ kind: 'button', width: 100 }, page] }, how, dir);
      assert.deepEqual([input[0] + input[2], note[0] + note[2]], [400, 400]);
      assert.equal(note[3], lines(1200, note[2]));
    });
  }
});

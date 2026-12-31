// overflow: scroll on Windows: the view's controls are placed as far up as it is scrolled, cut to what is seen of it
// (runtime/win_scroll.hpp), and a scroll bar beside them says where that is.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateProject, RUNTIME_DIR } from '../../src/gen/index.ts';
import { PIECES } from '../../src/gen/pieces.ts';
import { Layout } from '../../src/gen/windows-layout.ts';
import type { Widget } from '../../src/gen/windows-layout.ts';
import { tableLayout } from '../../src/gen/windows-table.ts';
import type { LayoutNode } from '../../src/gen/layout.ts';
import { irOf } from './windows-nav-app.ts';
import { ROOT, helloI18nOptions } from './helpers.ts';

const compiler = process.platform === 'win32' ? undefined : ['clang++', 'g++'].find((name) => spawnSync(name, ['--version']).status === 0);

const stacking = /struct Stacked \{[\s\S]*?int stack_column\([\s\S]*?\n}\n[\s\S]*?SIZE stack_size\([\s\S]*?\n}\n/.exec(readFileSync(join(RUNTIME_DIR, 'win_kit.hpp'), 'utf8'))![0];

// A column of 400 by 300: a view that takes the room left and holds `rows` buttons, and a button under it.
// Controls: 0 the scroll bar, 1 to `rows` the buttons of the view, then the one under it.
function tree(rows: number, wrap: boolean): Widget {
  const node = (id: string, more: Partial<LayoutNode>): LayoutNode => ({ id, kind: 'box', horizontal: false, gap: 0, padding: [0, 0, 0, 0], align: 'stretch', justify: 'start', grow: false, paint: {}, children: [], ...more });
  const widget = (n: LayoutNode, parent?: Widget, control?: number): Widget => ({ node: n, name: n.id, parent, children: [], gone: false, control });
  const root = widget(node('root', {}));
  const view = widget(node('view', { scroll: true, grow: true, gap: 2, padding: [4, 4, 4, 4] }), root);
  view.view = 0;
  view.children = Array.from({ length: rows }, (_, i) => widget(node(`b${i}`, wrap && i === 0 ? { kind: 'text', wrap: true } : { kind: 'button', height: 30 }), view, i + 1));
  root.children = [view, widget(node('under', { kind: 'button', height: 20 }), root, rows + 1)];
  return root;
}

// The rectangles as `x y width height`, then the content height the view reported, scrolled `pos` pixels down.
function placedBy(rows: number, how: 'written' | 'table', pos: number, dir: string, wrap = false): { placed: number[][]; all: number; kept: number } {
  const root = tree(rows, wrap);
  const context = { rtl: false, font: () => 'nullptr', flags: () => 'DT_NOPREFIX', iconOnly: () => false };
  const layout = new Layout(context);
  const body = how === 'written' ? layout.window(root, 'area.right', 'area.bottom') : tableLayout(root, context)!;
  const source = join(dir, `${how}-${rows}-${pos}-${wrap}.cpp`);
  writeFileSync(source, `#include <cstdio>
#include "flex_reference.hpp"
#include "windows_stubs.hpp"
#define FORGE_ONCE inline
#define FORGE_ICONS
${stacking}
#include "win_scroll.hpp"
#include "win_layout.hpp"
[[maybe_unused]] const UINT g_dpi = 96;
int S(int value) { return value; }
HWND h[${rows + 2}];
HFONT fonts[1];
RECT boxes[1];
forge::win::ScrollView views[1] = {{0, 1, ${rows}, 0, 0, -1}};
using forge::win::scroll_in;
${how === 'written' ? layout.functions.join('\n') : ''}
int main() {
  for (int i = 0; i < ${rows + 2}; ++i) natural_widths[i] = ${wrap ? 900 : 40}, h[i] = i;
  views[0].pos = ${pos};
  const RECT area = {0, 0, 400, 300};
  {
${body.join('\n')}
  }
  for (int i = 1; i < ${rows + 2}; ++i) std::printf("%d %d %d %d\\n", placed[i].x, placed[i].y, placed[i].w, placed[i].h);
  std::printf("%d %d\\n", views[0].all, views[0].pos);
}
`);
  const binary = source.replace('.cpp', '');
  const built = spawnSync(compiler!, ['-std=c++20', '-O0', '-Werror', '-Wall', '-Wno-unused-but-set-variable', '-Wno-unused-variable', '-I', join(ROOT, 'test/gen/fixtures'), '-I', RUNTIME_DIR, source, '-o', binary], { encoding: 'utf8' });
  assert.equal(built.status, 0, built.stderr.slice(0, 3000));
  const out = spawnSync(binary, [], { encoding: 'utf8' }).stdout.trim().split('\n').map((line) => line.split(' ').map(Number));
  const [all, kept] = out.pop()!;
  return { placed: out, all, kept };
}

describe('given a view that scrolls', { skip: !compiler && 'no C++ compiler' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'forge-win-scroll-'));
  after(() => rmSync(dir, { recursive: true, force: true }));

  for (const how of ['written', 'table'] as const) {
    it(`when its content does not fit (${how}), then it keeps its height and leaves room for the bar`, () => {
      const { placed, all } = placedBy(20, how, 0, dir);
      assert.equal(all, 20 * 30 + 19 * 2 + 8);
      assert.deepEqual(placed[0], [4, 4, 400 - 17 - 8, 30]);
      assert.deepEqual(placed[19], [4, 4 + 19 * 32, 375, 30]);
      // What is under it keeps its place: the view takes only the room its parent gives.
      assert.deepEqual(placed[20], [0, 280, 400, 20]);
    });
    it(`when it is scrolled (${how}), then everything in it is that far up, never past the end`, () => {
      assert.deepEqual(placedBy(20, how, 100, dir).placed[0], [4, -96, 375, 30]);
      const far = placedBy(20, how, 9999, dir);
      assert.equal(far.kept, far.all - 280);
    });
    it(`when its content fits (${how}), then it is as wide as the view and does not scroll`, () => {
      const { placed, kept } = placedBy(3, how, 50, dir);
      assert.deepEqual([placed[0], kept], [[4, 4, 392, 30], 0]);
    });
    it(`when a text in it wraps (${how}), then its height is that of the width beside the bar`, () => {
      const { placed } = placedBy(20, how, 0, dir, true);
      assert.deepEqual(placed[0], [4, 4, 375, Math.ceil(900 / 375) * 15]);
      assert.deepEqual(placed[1], [4, 4 + 45 + 2, 375, 30]);
    });
  }
});

describe('given an app with a view that scrolls', () => {
  const APP = `const on = state(false);
export default function App() {
  return (<window title="M"><view class="page"><checkbox checked={on}>A</checkbox><view class="box"><text>B</text></view></view><button primary>OK</button></window>);
}
`;
  const CSS = '.page { flex: 1; overflow: scroll; } .box { background: field; }';
  let code = '';
  let files: Map<string, string | Buffer>;
  before(async () => {
    const ir = await irOf(APP, CSS);
    files = generateProject(ir, 'windows');
    code = files.get('ui_windows.cpp') as string;
  });

  it('when Windows is asked for it, then it has it', () => assert.ok(PIECES.windows.includes('scroll')));
  it('when it is generated, then it has the code of views that scroll, with a bar for each', () => {
    assert.ok(files.has('win_scroll.hpp'));
    assert.match(code, /#include "win_scroll.hpp"/);
    assert.match(code, /L"SCROLLBAR", L"", SBS_VERT/);
    assert.match(code, /ScrollView views\[\] = \{\{0, 1, 2, 0, 1, -1\}\};/);
    assert.match(code, /scroll_done\(g_window, h, views, 1, -1, S\(17\)\);/);
  });
  it('when it is painted, then what is in the view is cut to it', () => {
    assert.match(code, /SaveDC\(dc\);\n +IntersectClipRect\(dc, 0, views\[0\]\.area\.top, area\.right, views\[0\]\.area\.bottom\);\n[^\n]*boxes\[0\][^\n]*\n +RestoreDC\(dc, -1\);/);
  });
  it('when the wheel turns, the bar is used or the keyboard moves, then it scrolls', () => {
    assert.match(code, /case WM_VSCROLL:/);
    assert.match(code, /case WM_MOUSEWHEEL:/);
    assert.match(code, /if \(IsDialogMessageW\(g_window, &message\)\) \{\n +if \(message\.message == WM_KEYDOWN\) reveal\(\);/);
  });
  it('when the window has no view that scrolls, then none of this is in the program', async () => {
    const plain = generateProject(await irOf(APP, '.box { background: field; }'), 'windows', { i18n: helloI18nOptions() });
    assert.equal(plain.has('win_scroll.hpp'), false);
    assert.doesNotMatch(plain.get('ui_windows.cpp') as string, /scroll|reveal/i);
  });
});

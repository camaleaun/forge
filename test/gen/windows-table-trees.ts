// Random widget trees as a C++ program that lays each one out twice, with the code forge writes for it and with its
// table of nodes (runtime/win_layout.hpp), and compares where every control and painted box ended up.
import { shownAtTimes } from '../../src/gen/windows.ts';
import { Layout } from '../../src/gen/windows-layout.ts';
import type { Widget } from '../../src/gen/windows-layout.ts';
import { tableLayout } from '../../src/gen/windows-table.ts';
import type { LayoutNode } from '../../src/gen/layout.ts';

export type TableOptions = { wrap?: boolean; hidden?: boolean; rtl?: boolean; long?: boolean };

// A seeded generator: a failure names the tree, and the tree is the same every run.
function random(seed: number): { below: (n: number) => number; chance: (p: number) => boolean; pick: <T>(list: readonly T[]) => T } {
  let state = seed * 2654435761 % 4294967296 || 1;
  const next = (): number => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 4294967296;
  };
  return { below: (n) => Math.floor(next() * n), chance: (p) => next() < p, pick: (list) => list[Math.floor(next() * list.length)] };
}

type Random = ReturnType<typeof random>;
type Box = [number, number, number, number];

const padding = (r: Random): Box => (r.chance(0.6) ? [0, 0, 0, 0] : [r.below(12), r.below(12), r.below(12), r.below(12)]);
const size = (r: Random): number | undefined => (r.chance(0.8) ? undefined : r.pick([0, 1, 20, 60, 140]));

const LEAVES = ['text', 'text', 'text', 'button', 'button', 'progress', 'select', 'checkbox', 'radio', 'input', 'icon', 'iconButton', 'row', 'default'] as const;

function tree(r: Random, options: TableOptions): { root: Widget; widgets: Widget[]; controls: number; boxes: number } {
  const widgets: Widget[] = [];
  let controls = 0;
  let boxes = 0;
  const visit = (depth: number, parent: Widget | undefined): Widget => {
    const id = `n${widgets.length}`;
    const what = depth === 0 || (depth < 4 && r.chance(0.3)) ? 'box' : r.pick(LEAVES);
    const kind = what === 'iconButton' || what === 'default' ? 'button' : what === 'row' ? 'radio' : what;
    const node = {
      id, kind, horizontal: kind === 'box' && r.chance(0.4), gap: r.below(3) === 0 ? 0 : r.below(10),
      padding: kind === 'box' || (kind === 'text' && r.chance(0.2)) ? padding(r) : [0, 0, 0, 0],
      align: r.pick(['stretch', 'stretch', 'start', 'center', 'end'] as const), justify: r.pick(['start', 'start', 'center', 'end', 'space-between'] as const),
      grow: r.chance(0.25), paint: {}, children: [],
    } as unknown as LayoutNode;
    const [width, height] = [size(r), size(r)];
    if (depth > 0 && width !== undefined) node.width = width;
    if (depth > 0 && height !== undefined) node.height = height;
    if (options.rtl && r.chance(0.3)) node.paddingRtl = padding(r);
    if (options.wrap && kind === 'text' && r.chance(0.5)) node.wrap = true;
    if (what === 'iconButton' || (what === 'row' && r.chance(0.5))) node.icon = 0;
    if (what === 'row') node.row = true;
    if (what === 'default') node.handler = 'choose-default';
    const widget: Widget = { node, name: id, parent, children: [], gone: false, flag: parent?.flag };
    widgets.push(widget);
    if (kind !== 'box' && kind !== 'icon') widget.control = controls++;
    if (kind === 'icon' || (kind === 'box' && r.chance(0.2)) || (kind === 'text' && r.chance(0.1))) widget.painted = boxes++;
    if (options.hidden && depth > 0 && r.chance(0.2)) widget.flag = widget.flag ? `${widget.flag} && on_${id}` : `on_${id}`;
    if (kind === 'box' && depth > 0 && r.chance(0.3)) widget.frame = { node: { ...node, kind: 'frame' }, name: `${id}_frame`, parent, children: [], gone: false, flag: widget.flag, control: controls++ };
    if (kind === 'box') {
      const many = options.long && depth > 0 ? r.below(12) : r.below(depth === 0 ? 5 : 4) + (depth === 0 ? 1 : 0);
      for (let i = many; i > 0; --i) widget.children.push(visit(depth + 1, widget));
    }
    return widget;
  };
  const root = visit(0, undefined);
  return { root, widgets, controls, boxes };
}

export function tableTrees(count: number, options: TableOptions): string {
  const programs: string[] = [];
  for (let seed = 1; seed <= count; ++seed) {
    const r = random(seed);
    const { root, widgets, controls, boxes } = tree(r, options);
    const all = widgets.flatMap((widget) => [widget, ...(widget.frame ? [widget.frame] : [])]).filter((widget) => widget.control !== undefined);
    const flags = widgets.filter((widget) => widget.flag?.endsWith(`on_${widget.name}`)).map((widget) => [widget.name, r.chance(0.5)] as const);
    const [width, height] = [100 + r.below(600), 80 + r.below(400)];
    const dpi = r.pick([96, 96, 120, 144, 168]);
    const rtl = !!options.rtl && r.chance(0.7);
    const context = { rtl: !!options.rtl, font: () => 'nullptr', flags: () => 'DT_NOPREFIX', iconOnly: () => false };
    const layout = new Layout(context);
    const body = layout.window(root, 'area.right', 'area.bottom');
    const table = tableLayout(root, context);
    if (!table) throw new Error(`tree ${seed} has no table`);
    const reset = `  for (int i = 0; i < ${controls || 1}; ++i) placed[i] = {};\n  for (int i = 0; i < ${boxes || 1}; ++i) boxes[i] = {};\n  for (int i = 0; i < ${controls || 1}; ++i) showing[i] = -1;`;
    programs.push(`namespace t${seed} {
int g_vw, g_vh;
bool g_rtl = ${rtl};
${flags.map(([name, on]) => `bool on_${name} = ${on};`).join('\n')}
HWND h[${controls || 1}];
HFONT fonts[1];
RECT boxes[${boxes || 1}];
[[maybe_unused]] const UINT g_dpi = ${dpi};
int S(int value) { return (value * ${dpi} + 48) / 96; }
${layout.functions.join('\n')}
int run() {
${all.map((widget) => `  natural_widths[${widget.control}] = ${widget.node.wrap ? 30 + r.below(500) : r.below(120)};\n  h[${widget.control}] = ${widget.control};`).join('\n')}
  const RECT area = {0, 0, ${width}, ${height}};
  [[maybe_unused]] const int g_width = area.right;
  forge::win::Rect written[${controls || 1}];
  RECT painted[${boxes || 1}];
  int seen[${controls || 1}];
${reset}
  {
${[...body, ...shownAtTimes([...all].sort((a, b) => a.control! - b.control!))].map((line) => `    ${line}`).join('\n')}
  }
  for (int i = 0; i < ${controls || 1}; ++i) written[i] = placed[i], seen[i] = showing[i];
  for (int i = 0; i < ${boxes || 1}; ++i) painted[i] = boxes[i];
${reset}
  {
${table.map((line) => `    ${line}`).join('\n')}
  }
  int failures = 0;
  for (int i = 0; i < ${controls}; ++i) failures += check(${seed}, "control", i, written[i]) + (seen[i] != showing[i]);
  for (int i = 0; i < ${boxes}; ++i) failures += same(${seed}, i, painted[i], boxes[i]);
  return failures;
}
}
`);
  }
  return `#include <algorithm>
#include <cstdio>

#include "flex_reference.hpp"
#include "windows_stubs.hpp"
#define FORGE_ONCE inline
#define FORGE_ICONS
#include "win_layout.hpp"

inline int same(int tree, int box, const RECT& want, const RECT& is) {
  if (is.left == want.left && is.top == want.top && is.right == want.right && is.bottom == want.bottom) return 0;
  std::printf("tree %d box %d: %d %d %d %d, not %d %d %d %d\\n", tree, box, is.left, is.top, is.right, is.bottom, want.left, want.top, want.right, want.bottom);
  return 1;
}

${programs.join('\n')}
int main() {
  int failures = 0;
${Array.from({ length: count }, (_, i) => `  failures += t${i + 1}::run();\n  if (failures > 8) return 1;`).join('\n')}
  return failures != 0;
}
`;
}

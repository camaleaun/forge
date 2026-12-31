// Random widget trees as a C++ program: the layout forge writes for each one, and the reference one, compared.
import { Layout } from '../../src/gen/windows-layout.ts';
import type { Widget } from '../../src/gen/windows-layout.ts';
import { effective } from '../../src/gen/layout.ts';
import type { Changes, LayoutNode } from '../../src/gen/layout.ts';
import type { MediaQuery } from '../../src/ir/types.ts';
import { queryCondition } from '../../src/gen/layout.ts';

// stacks: columns of plain labels and buttons, which the layout writes as a table.
export type TreeOptions = { wrap?: boolean; hidden?: boolean; variants?: boolean; rtl?: boolean; stacks?: boolean };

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

function changes(r: Random, rtl: boolean): Changes {
  const set: Changes = {};
  if (r.chance(0.3)) set.horizontal = r.chance(0.5);
  if (r.chance(0.3)) set.gap = r.below(10);
  if (r.chance(0.2)) set.padding = padding(r);
  if (r.chance(0.2)) set.width = r.pick([-1, 0, 30, 90]);
  if (r.chance(0.2)) set.height = r.pick([-1, 0, 25, 80]);
  if (r.chance(0.3)) set.grow = r.chance(0.5);
  if (rtl && set.padding) set.paddingRtl = padding(r);
  return set;
}

const QUERIES: MediaQuery[] = [{ maxWidth: 400 }, { minWidth: 300 }, { maxHeight: 250 }, { minWidth: 200, maxWidth: 500 }];

function tree(r: Random, options: TreeOptions): { root: Widget; widgets: Widget[] } {
  const widgets: Widget[] = [];
  let controls = 0;
  const visit = (depth: number, parent: Widget | undefined): Widget => {
    const id = `n${widgets.length}`;
    const kind = depth === 0 ? 'box' : depth < 3 && r.chance(options.stacks ? 0.2 : 0.35) ? 'box' : r.pick(options.stacks ? ['text', 'text', 'text', 'button', 'button', 'button', 'progress'] as const : ['text', 'text', 'button', 'progress', 'select'] as const);
    const node: LayoutNode = {
      id, kind, horizontal: kind === 'box' && r.chance(0.4), gap: r.below(3) === 0 ? 0 : r.below(10),
      padding: kind === 'box' || (kind === 'text' && r.chance(0.2)) ? padding(r) : [0, 0, 0, 0],
      align: r.pick(['stretch', 'stretch', 'start', 'center', 'end'] as const), justify: r.pick(['start', 'start', 'center', 'end', 'space-between'] as const),
      grow: r.chance(0.25), stretchInset: false, paint: {}, children: [],
    } as LayoutNode;
    const [width, height] = options.stacks && kind === 'box' && r.chance(0.8) ? [undefined, undefined] : [size(r), size(r)];
    if (depth > 0 && width !== undefined) node.width = width;
    if (depth > 0 && height !== undefined) node.height = height;
    if (options.rtl && r.chance(0.3)) node.paddingRtl = padding(r);
    if (options.wrap && kind === 'text' && r.chance(0.5)) node.wrap = true;
    if (options.variants && r.chance(0.3)) node.variants = [{ query: r.pick(QUERIES), set: changes(r, !!options.rtl) }];
    if (node.variants && depth === 0) for (const variant of node.variants) delete variant.set.width, delete variant.set.height;
    // Most leaves plain, so that runs of them form between the ones that are not.
    if (options.stacks && kind !== 'box' && r.chance(0.85)) Object.assign(node, { grow: false, padding: [0, 0, 0, 0] });
    // Some boxes are rows that a table holds too.
    if (options.stacks && kind === 'box') Object.assign(node, depth === 0 ? { horizontal: false } : r.chance(0.7) ? { justify: 'start', grow: false, padding: [0, 0, 0, 0], paddingRtl: undefined } : {});
    const widget: Widget = { node, name: id, parent, children: [], gone: false, flag: parent?.flag };
    widgets.push(widget);
    if (kind !== 'box') widget.control = controls++;
    if (options.hidden && depth > 0 && r.chance(0.2)) widget.flag = widget.flag ? `${widget.flag} && on_${id}` : `on_${id}`;
    if (kind === 'box') for (let i = r.below(options.stacks ? 9 : depth === 0 ? 5 : 4) + (depth === 0 ? 1 : 0); i > 0; --i) widget.children.push(visit(depth + 1, widget));
    return widget;
  };
  return { root: visit(0, undefined), widgets };
}

// The natural size of each control, as the stubs report it, in the same words for both layouts.
function natural(r: Random, widgets: Widget[]): Map<Widget, [number, number]> {
  return new Map(widgets.filter((widget) => widget.control !== undefined).map((widget) => [widget, [widget.node.wrap ? 30 + r.below(500) : r.below(120), 15]]));
}

const LEAF: Record<string, (text: [number, number], scale: (n: number) => number) => [number, number]> = {
  text: (text) => text,
  button: ([w, h], s) => [Math.max(w + s(24), s(75)), Math.max(h + s(8), s(23))],
  select: ([w, h], s) => [w + s(34), Math.max(h + s(8), s(23))],
  progress: (_, s) => [s(150), s(15)],
};

export function randomTrees(count: number, options: TreeOptions): string {
  const programs: string[] = [];
  for (let seed = 1; seed <= count; ++seed) {
    const r = random(seed);
    const { root, widgets } = tree(r, options);
    const texts = natural(r, widgets);
    const [width, height] = [100 + r.below(600), 80 + r.below(400)];
    const dpi = r.pick([96, 96, 144]);
    const rtl = !!options.rtl && r.chance(0.7);
    const flags = widgets.filter((widget) => widget.flag?.endsWith(`on_${widget.name}`)).map((widget) => [widget.name, r.chance(0.5)] as const);
    const layout = new Layout({ rtl: !!options.rtl, font: () => 'nullptr', flags: () => 'DT_NOPREFIX', iconOnly: () => false, stackAt: options.stacks ? 2 : undefined });
    const body = layout.window(root, 'area.right', 'area.bottom');
    const controls = widgets.filter((widget) => widget.control !== undefined);

    // The reference tree: every property resolved for this window, in pixels.
    const scale = (n: number): number => Math.round((n * dpi) / 96);
    const [vw, vh] = [Math.round((width * 96) / dpi), Math.round((height * 96) / dpi)];
    const matches = (query: MediaQuery): boolean => new Function('vw', 'vh', `return ${queryCondition(query, 'vw', 'vh')};`)(vw, vh) as boolean;
    const reference: string[] = [];
    for (const widget of widgets) {
      const node = widget.node;
      let now: LayoutNode = node;
      for (const variant of node.variants ?? []) {
        if (!matches(variant.query)) continue;
        const set = variant.set;
        now = { ...now, ...set, padding: (set.padding ?? now.padding) as Box, paddingRtl: (set.paddingRtl ?? now.paddingRtl) as Box | undefined };
      }
      const name = widget.name;
      const sides = (rtl ? now.paddingRtl ?? now.padding : now.padding).map((value) => scale(Math.max(0, value)));
      const fixed = (value: number | undefined, root: boolean): number => (root || value === undefined || value < 0 ? -1 : value > 0 ? Math.max(1, scale(value)) : 0);
      reference.push(`  forge::win::Item ${name};`);
      reference.push(`  ${name}.style.horizontal = ${now.horizontal};`);
      reference.push(`  ${name}.style.gap = ${scale(now.gap)};`);
      reference.push(`  ${name}.style.padding = {${sides[0]}, ${sides[1]}, ${sides[2]}, ${sides[3]}};`);
      reference.push(`  ${name}.style.width = ${fixed(now.width, !widget.parent)};`);
      reference.push(`  ${name}.style.height = ${fixed(now.height, !widget.parent)};`);
      reference.push(`  ${name}.style.grow = ${now.grow};`);
      reference.push(`  ${name}.style.align = forge::win::Align::${node.align[0].toUpperCase()}${node.align.slice(1)};`);
      reference.push(`  ${name}.style.justify = forge::win::Justify::${{ start: 'Start', center: 'Center', end: 'End', 'space-between': 'Between' }[node.justify]};`);
      if (widget.control !== undefined) {
        const [w, h] = LEAF[node.kind](texts.get(widget)!, scale);
        reference.push(`  ${name}.content = {${w}, ${h}};`);
        if (node.wrap) reference.push(`  ${name}.wrap = paragraph; ${name}.wrap_context = &natural_widths[${widget.control}];`);
      }
      if (widget.flag?.endsWith(`on_${name}`)) reference.push(`  ${name}.hidden = !on_${name};`);
    }
    for (const widget of widgets) for (const child of widget.children) reference.push(`  ${widget.name}.children.push_back(&${child.name});`);
    if (rtl) reference.push(`  forge::win::mirror_padding(n0);`);
    reference.push(`  forge::win::arrange(n0, {0, 0, ${width}, ${height}});`);
    if (rtl) reference.push(`  forge::win::mirror(n0, ${width});`);

    const checks = controls.map((widget) => {
      const name = widget.name;
      const shown = [...(widget.flag?.matchAll(/on_\w+/g) ?? [])].map(([flag]) => flag).join(' && ') || 'true';
      const lines = [`    forge::win::Rect want = ${name}.rect;`];
      if (widget.node.kind === 'text') {
        lines.push(`    const forge::win::Sides& p = ${name}.style.padding;`);
        lines.push(`    want.x += p.left; want.w = std::max(0, want.w - p.left - p.right);`);
        lines.push(`    const int room = std::max(0, want.h - p.top - p.bottom);`);
        lines.push(`    const int line = ${widget.node.wrap ? 'room' : `std::min(room, ${name}.content.h)`};`);
        lines.push(`    want.y += p.top + (room - line) / 2; want.h = line;`);
      }
      // A vertical label with no padding that is as tall as it asked keeps the line it has.
      return `  if (${shown}) {\n${lines.join('\n')}\n    failures += check(${seed}, "${name}", ${widget.control}, want);\n  }`;
    });

    programs.push(`namespace t${seed} {
int g_vw = ${vw}, g_vh = ${vh};
bool g_rtl = ${rtl};
${flags.map(([name, on]) => `bool on_${name} = ${on};`).join('\n')}
HWND h[${controls.length || 1}];
HFONT fonts[1];
RECT boxes[1];
int S(int value) { return (value * ${dpi} + 48) / 96; }
${layout.functions.join('\n')}
int run() {
${controls.map((widget) => `  natural_widths[${widget.control}] = ${texts.get(widget)![0]};\n  h[${widget.control}] = ${widget.control};`).join('\n')}
  const RECT area = {0, 0, ${width}, ${height}};
  [[maybe_unused]] const int g_width = area.right;
${body.map((line) => `  ${line}`).join('\n')}
${reference.join('\n')}
  int failures = 0;
${checks.join('\n')}
  return failures;
}
}
`);
  }
  return `#include <algorithm>
#include <cstdio>

#include "flex_reference.hpp"
#include "windows_stubs.hpp"

${programs.join('\n')}
int main() {
  int failures = 0;
${Array.from({ length: count }, (_, i) => `  failures += t${i + 1}::run();\n  if (failures > 8) return 1;`).join('\n')}
  return failures != 0;
}
`;
}

export { effective };

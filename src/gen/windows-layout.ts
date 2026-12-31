// The layout of a Windows window, written out for one app: C++ that measures its widgets and places them, box by box.
// What a box does is what flexbox does in forge's subset (see the README of the CSS reference); everything that the CSS
// decides is a constant here, and only what an @media rule or the direction of the window changes stays in the program.
import type { MediaQuery } from '../ir/types.ts';
import { PHYSICAL_UNSET } from '../css/logical.ts';
import { effective, queryCondition, TABLE_HEIGHT, TABLE_WIDTH, varies } from './layout.ts';
import type { LayoutNode } from './layout.ts';

export type Widget = {
  node: LayoutNode;
  name: string;                 // the CSS name of the node, safe in C++
  parent?: Widget;
  children: Widget[];
  control?: number;             // the index of its window in h[], for a text, button, dropdown or bar
  gone: boolean;                // never shown (a view for language downloads in an app without language packs)
  flag?: string;                // a C++ condition: shown only while it holds
  painted?: number;             // the index of its rectangle in boxes[], for a background or an icon
  frame?: Widget;               // a <group>: the group box around it
  view?: number;                // a view that scrolls: which of views[] (runtime/win_scroll.hpp)
  bar?: boolean;                // the scroll bar of such a view
};

export type Context = {
  rtl: boolean;                 // the app has a right-to-left language: g_rtl mirrors the window
  font: (widget: Widget) => string;          // the HFONT of a control
  flags: (widget: Widget) => string;         // the DrawText flags of its text
  iconOnly: (widget: Widget) => boolean;
  words?: (widget: Widget) => string | undefined;  // the text of a control, when the generator knows it
  stackAt?: number;  // from how many labels and buttons on a column is written as data
};

// Below this, the code of each control is shorter than the loop that reads them from a table.
const STACK_AT = 8;

// What a box places one after the other: a child, or a run of them that a table places.
type Item = { child: Widget; run?: never } | { child?: never; run: { name: string; count: number } };

export const condition = (query: MediaQuery): string => queryCondition(query, 'g_vw', 'g_vh');

// A CSS length in pixels of the window: S() scales it for the monitor.
const scaled = (expr: string): string => (expr === '0' ? '0' : `S(${expr})`);

function value<K extends 'gap' | 'radius'>(node: LayoutNode, key: K, base: number): string {
  if (!varies(node, key)) return scaled(String(Math.round(base)));
  return scaled(effective(node, key, String(Math.round(base)), (set) => String(Math.round(set as number)), 'g_vw', 'g_vh'));
}
export const radiusOf = (node: LayoutNode): string => value(node, 'radius', node.paint.radius ?? 0);

// The padding of side `i` (top, right, bottom, left), as the CSS gives it for one direction of the window.
function paddingOf(node: LayoutNode, i: number, rtl: boolean): string {
  let expr = String(Math.max(0, (rtl ? node.paddingRtl ?? node.padding : node.padding)[i]));
  for (const variant of node.variants ?? []) {
    const side = (rtl ? variant.set.paddingRtl ?? variant.set.padding : variant.set.padding)?.[i];
    if (side !== undefined && side !== PHYSICAL_UNSET) expr = `(${condition(variant.query)} ? ${side} : ${expr})`;
  }
  return expr;
}

// The padding in pixels: where the CSS puts it (`written`), or where the layout of a mirrored window needs it, which is
// arranged left to right and then reflected, so its left and right trade places.
function paddings(node: LayoutNode, rtl: boolean, written = false): [top: string, right: string, bottom: string, left: string] {
  return [0, 1, 2, 3].map((i) => {
    const ltr = paddingOf(node, i, false);
    if (!rtl) return scaled(ltr);
    const other = paddingOf(node, written || i % 2 === 0 ? i : 4 - i, true);
    return scaled(other === ltr ? ltr : `(g_rtl ? ${other} : ${ltr})`);
  }) as [string, string, string, string];
}

const sum = (...terms: string[]): string => {
  const kept = terms.filter((term) => term !== '0');
  return kept.length === 0 ? '0' : kept.join(' + ');
};
const minus = (from: string, ...terms: string[]): string => [from, ...terms.filter((term) => term !== '0')].join(' - ');
const atLeastZero = (expr: string, negative: boolean): string => (negative ? `larger(0, ${expr})` : expr);
const pick = (row: string, yes: string, no: string): string => (row === 'true' ? yes : row === 'false' ? no : yes === no ? yes : `(${row} ? ${yes} : ${no})`);

// The fixed width or height of a widget: what the CSS says, or an @media rule. `auto`: it may be -1, "as it needs".
type Fixed = { expr: string; auto: boolean; never?: never } | undefined;

export function wrapsInside(widget: Widget): boolean {
  return !widget.gone && (widget.node.wrap === true && widget.node.kind === 'text' || widget.children.some(wrapsInside));
}
export const isWrapLeaf = (widget: Widget): boolean => widget.node.kind === 'text' && widget.node.wrap === true;

type Dims = { w: () => string; h: () => string };

// One C++ scope: the statements so far, and what has been measured in it.
// Shown whenever its box is: the condition of the box around it already guards it.
const guarded = (widget: Widget): boolean => widget.flag === widget.parent?.flag;

// Drops what nothing reads in its block: a measure, or where the children of a box start (the compiler warns about them).
function pruned(lines: string[]): string[] {
  const depth = (line: string): number => line.length - line.trimStart().length;
  const read = (name: string, from: number): boolean => {
    for (let i = from + 1; i < lines.length && depth(lines[i]) >= depth(lines[from]); ++i) if (new RegExp(`\\b${name}\\b`).test(lines[i])) return true;
    return false;
  };
  for (;;) {
    const kept = lines.filter((line, i) => {
      // A constant, or a variable that changes only once something has read it.
      const name = /^\s*(?:const (?:int|SIZE|bool) |int (?=(?:at|free|between)_))(\w+) = /.exec(line)?.[1];
      return name === undefined || read(name, i);
    });
    if (kept.length === lines.length) return lines;
    lines = kept;
  }
}

class Scope {
  readonly lines: string[] = [];
  readonly memo = new Map<Widget, Dims>();
  declared = new Map<string, string>();  // name to the expression it holds

  add(...lines: string[]): void {
    this.lines.push(...lines);
  }

  // A name for an expression, declared once; constants stay as they are. The same widget measured for another width
  // gets another name.
  local(name: string, expr: string, type = 'int'): string {
    if (/^(-?\d+|S\(\d+\))$/.test(expr) && type === 'int') return expr;
    let named = name;
    for (let n = 2; this.declared.has(named) && this.declared.get(named) !== expr; ++n) named = `${name}_${n}`;
    if (!this.declared.has(named)) {
      this.declared.set(named, expr);
      this.add(`const ${type} ${named} = ${expr};`);
    }
    return named;
  }
}

export class Layout {
  readonly functions: string[] = [];
  needsLarger = false;
  private readonly context: Context;

  constructor(context: Context) {
    this.context = context;
  }

  private fixed(widget: Widget, key: 'width' | 'height'): Fixed {
    const { node, parent } = widget;
    // The window has the size of the root: inside it the root fills whatever the user made of it.
    const base = parent ? node[key] : undefined;
    const pixels = (size: number): string => (size > 0 ? `S(${Math.round(size)})` : size < 0 ? '-1' : '0');
    if (!parent || !varies(node, key)) return base === undefined ? undefined : { expr: pixels(base), auto: false };
    const expr = effective(node, key, base === undefined ? '-1' : pixels(base), (size) => pixels(size as number), 'g_vw', 'g_vh');
    return { expr, auto: base === undefined || (node.variants ?? []).some((variant) => (variant.set[key] ?? 0) < 0) };
  }

  private horizontal(scope: Scope, widget: Widget): string {
    const { node, name } = widget;
    if (!varies(node, 'horizontal')) return String(node.horizontal);
    return scope.local(`row_${name}`, effective(node, 'horizontal', String(node.horizontal), (row) => String(row), 'g_vw', 'g_vh'), 'bool');
  }

  private grows(widget: Widget): string {
    const { node } = widget;
    if (!varies(node, 'grow')) return String(node.grow);
    return effective(node, 'grow', String(node.grow), (grow) => String(grow), 'g_vw', 'g_vh');
  }

  private shown(widget: Widget): Widget[] {
    return widget.children.filter((child) => !child.gone);
  }

  // The natural size of a widget, without the fixed one: its text, or what its children need.
  private content(scope: Scope, widget: Widget): Dims {
    const { node, name, control } = widget;
    const font = () => this.context.font(widget);
    const flags = this.context.flags(widget);
    const once = <T>(make: () => T): (() => T) => {
      let kept: { value: T } | undefined;
      return () => (kept ??= { value: make() }).value;
    };
    const known = this.context.words?.(widget);
    const text = once(() => scope.local(`t_${name}`, known === undefined ? `text_size(h[${control}], ${font()}, ${flags})` : `measure_text(h[${control}], ${font()}, ${known}, ${flags})`, 'SIZE'));
    if (node.kind === 'text') return { w: () => `${text()}.cx`, h: () => `${text()}.cy` };
    if (node.kind === 'button') {
      if (node.icon !== undefined) {
        const size = once(() => scope.local(`b_${name}`, `icon_button_size(${text()}, g_dpi)`, 'SIZE'));
        return { w: () => `${size()}.cx`, h: () => `${size()}.cy` };
      }
      this.needsLarger = true;
      return { w: () => `larger(${text()}.cx + S(24), S(75))`, h: () => `larger(${text()}.cy + S(8), S(23))` };
    }
    if (node.row) {
      const size = once(() => scope.local(`r_${name}`, `row_size(h[${control}], ${font()}, ${flags}, ${node.icon !== undefined}, g_dpi)`, 'SIZE'));
      return { w: () => `${size()}.cx`, h: () => `${size()}.cy` };
    }
    if (node.kind === 'checkbox' || node.kind === 'radio') {
      this.needsLarger = true;
      return { w: () => `${text()}.cx + S(20)`, h: () => `larger(${text()}.cy, S(17))` };
    }
    if (node.kind === 'select') {
      const size = once(() => scope.local(`t_${name}`, `choices_size(h[${control}], ${font()})`, 'SIZE'));
      this.needsLarger = true;
      return { w: () => `${size()}.cx + S(34)`, h: () => `larger(${size()}.cy + S(8), S(23))` };
    }
    if (node.kind === 'progress') return { w: () => 'S(150)', h: () => 'S(15)' };
    if (node.kind === 'icon') return { w: () => 'S(24)', h: () => 'S(24)' };
    if (node.lines !== undefined) {
      const line = once(() => scope.local(`t_${name}`, `measure_text(h[${control}], ${font()}, L" ", DT_NOPREFIX)`, 'SIZE'));
      return { w: () => 'S(150)', h: () => `${line()}.cy * ${node.lines} + S(8)` };
    }
    if (node.kind === 'input') return { w: () => 'S(150)', h: () => 'S(23)' };
    if (node.kind === 'table') return { w: () => `S(${TABLE_WIDTH})`, h: () => `S(${TABLE_HEIGHT})` };
    const inside = this.boxContent(scope, widget);
    // A view that scrolls takes the height its parent gives, not that of its content; its bar takes room beside it.
    if (node.scroll) return { w: () => `${inside.w()} + S(17)`, h: () => '0' };
    if (!widget.frame) return inside;
    // The group box: its title on the line at the top, and its border around the rest.
    const title = once(() => scope.local(`t_${name}`, `text_size(h[${widget.frame!.control}], ${this.context.font(widget.frame!)}, DT_NOPREFIX)`, 'SIZE'));
    this.needsLarger = true;
    return { w: () => `larger(${inside.w()} + S(18), ${title()}.cx + S(24))`, h: () => `${inside.h()} + S(26)` };
  }

  // A box: its children one after another, along its axis, and the largest of them across.
  private boxContent(scope: Scope, widget: Widget): Dims {
    const { node, name } = widget;
    const kids = this.shown(widget);
    if (kids.length === 0) return { w: () => '0', h: () => '0' };
    const table = this.table(widget, kids);
    if (table) {
      const natural = (): string => {
        const name = `stack_${widget.name}_0`;
        this.declareTable(scope, name, table);
        return scope.local(`n_${widget.name}`, `stack_size(h, fonts, ${name}, ${table.length}, ${value(node, 'gap', node.gap)}, S)`, 'SIZE');
      };
      return { w: () => `${natural()}.cx`, h: () => `${natural()}.cy` };
    }
    let size: { along: string; across: string; row: string } | undefined;
    const measure = (): { along: string; across: string; row: string } => {
      if (size) return size;
      const row = this.horizontal(scope, widget);
      const dims = kids.map((child) => this.dims(scope, child));
      const along = dims.map((dim) => pick(row, dim.w(), dim.h()));
      const across = dims.map((dim) => pick(row, dim.h(), dim.w()));
      const gap = value(node, 'gap', node.gap);
      let total: string;
      let widest: string;
      if (kids.every((child) => child.flag === undefined)) {
        total = sum(...along, gap === '0' || kids.length === 1 ? '0' : kids.length === 2 ? gap : `${gap} * ${kids.length - 1}`);
        widest = across.reduce((a, b) => {
          this.needsLarger = true;
          return a === b ? a : `larger(${a}, ${b})`;
        });
      } else {
        total = `sum_${name}`;
        widest = `max_${name}`;
      }
      if (total === `sum_${name}` && !scope.declared.has(total)) {
        scope.declared.set(total, '');
        scope.add(`int ${total} = 0, ${widest} = 0, count_${name} = 0;`);
        this.needsLarger = true;
        kids.forEach((child, i) => {
          const body = `${total} += ${along[i]}; ${widest} = larger(${widest}, ${across[i]}); ++count_${name};`;
          scope.add(child.flag === undefined ? body : `if (${child.flag}) { ${body} }`);
        });
        if (gap !== '0') scope.add(`if (count_${name} > 0) ${total} += ${gap} * (count_${name} - 1);`);
      }
      size = { along: scope.local(`along_${name}`, total), across: scope.local(`across_${name}`, widest), row };
      return size;
    };
    return {
      w: () => {
        const { row, along, across } = measure();
        return pick(row, along, across);
      },
      h: () => {
        const { row, along, across } = measure();
        return pick(row, across, along);
      },
    };
  }

  // A column that is one table and nothing else: its entries, or nothing.
  private table(widget: Widget, kids: Widget[]): string[] | undefined {
    const { node } = widget;
    if (node.kind !== 'box' || widget.frame || node.horizontal || varies(node, 'horizontal') || kids.some(wrapsInside)) return undefined;
    const rows = kids.map((child) => this.stacked(child) ?? this.stackedRow(child));
    if (rows.some((row) => row === undefined)) return undefined;
    const entries = rows.flatMap((row) => row!);
    return entries.length >= (this.context.stackAt ?? STACK_AT) ? entries : undefined;
  }

  private declareTable(scope: Scope, name: string, entries: string[]): void {
    if (scope.declared.has(name)) return;
    scope.declared.set(name, '');
    scope.add(`static constexpr Stacked ${name}[] = {${entries.join(', ')}};`);
  }

  // The size a widget wants, with its padding; a text that may wrap below it is measured for the width `available`.
  dims(scope: Scope, widget: Widget, available = '-1'): Dims {
    if (wrapsInside(widget)) {
      const size = () => scope.local(`z_${widget.name}`, `measure_${widget.name}(${available})`, 'SIZE');
      const rest = (): string => {
        const fixed = this.fixed(widget, 'height');
        const [top, , bottom] = paddings(widget.node, this.context.rtl, true);
        return fixed ? fixed.expr : sum(top, bottom);
      };
      return { w: () => `${size()}.cx`, h: widget.node.scroll ? rest : () => `${size()}.cy` };
    }
    const kept = scope.memo.get(widget);
    if (kept) return kept;
    const content = this.content(scope, widget);
    const [top, right, bottom, left] = paddings(widget.node, this.context.rtl, true);
    const side = (key: 'w' | 'h'): (() => string) => {
      let done: string | undefined;
      return () => {
        if (done !== undefined) return done;
        const fixed = this.fixed(widget, key === 'w' ? 'width' : 'height');
        const natural = () => sum(content[key](), ...(key === 'w' ? [left, right] : [top, bottom]));
        if (!fixed) done = scope.local(`${key}_${widget.name}`, natural());
        else if (!fixed.auto) done = scope.local(`${key}_${widget.name}`, fixed.expr);
        else {
          const set = scope.local(`fixed_${key}_${widget.name}`, fixed.expr);
          done = scope.local(`${key}_${widget.name}`, `${set} < 0 ? ${natural()} : ${set}`);
        }
        return done;
      };
    };
    const dims = { w: side('w'), h: side('h') };
    scope.memo.set(widget, dims);
    return dims;
  }

  private wrapped(widget: Widget): string {
    const known = this.context.words?.(widget);
    const [start, args] = [`h[${widget.control}], ${this.context.font(widget)}`, `larger(1, available), ${this.context.flags(widget)}`];
    return known === undefined ? `wrapped_height(${start}, ${args})` : `wrapped_text_height(${start}, ${known}, ${args})`;
  }

  // The measure of a widget that holds a text that wraps: a function of the width there is for it.
  private measureFunction(widget: Widget): void {
    for (const child of this.shown(widget)) if (wrapsInside(child)) this.measureFunction(child);
    const scope = new Scope();
    const { node, name } = widget;
    const [top, right, bottom, left] = paddings(node, this.context.rtl, true);
    const width = this.fixed(widget, 'width');
    const height = this.fixed(widget, 'height');
    this.needsLarger = true;
    if (isWrapLeaf(widget)) {
      const content = this.content(scope, widget);
      scope.add(`SIZE size = {${content.w()}, ${content.h()}};`);
      scope.add(`if (available != -1 && size.cx > available) size = {available, ${this.wrapped(widget)}};`);
    } else {
      const row = this.horizontal(scope, widget);
      const framed = widget.frame !== undefined;
      const limit = !width ? 'available' : width.auto ? scope.local('limit', `${scope.local('set_w', width.expr)} < 0 ? available : set_w`) : width.expr;
      scope.add(`const int room = ${limit} == -1 ? -1 : ${atLeastZero(minus(limit, left, right, ...(framed ? ['S(18)'] : [])), true)};`);
      const kids = this.shown(widget);
      const gap = value(node, 'gap', node.gap);
      const held = kids.filter((child) => !wrapsInside(child));
      const wrapping = kids.filter(wrapsInside);
      let leftOver = '-1';
      if (row !== 'false' && wrapping.length > 0) {
        // In a row, what those that hold a text that wraps can still take, in equal parts.
        scope.add('int left_over = room;');
        const inner = new Scope();
        for (const child of held) {
          const w = this.dims(inner, child, '-1').w();
          inner.add(child.flag === undefined ? `left_over -= ${w};` : `if (${child.flag}) left_over -= ${w};`);
        }
        if (gap !== '0') for (const child of kids) inner.add(child.flag === undefined ? `left_over -= ${gap};` : `if (${child.flag}) left_over -= ${gap};`);
        inner.add(`left_over = larger(0, left_over${gap === '0' ? '' : ` + ${gap}`});`);
        if (wrapping.length > 1) {
          inner.add(`int wrapping = 0;`, ...wrapping.map((child) => (child.flag === undefined ? '++wrapping;' : `if (${child.flag}) ++wrapping;`)), 'left_over /= larger(1, wrapping);');
        }
        scope.add(`if (${row === 'true' ? '' : `${row} && `}room != -1) {`, ...inner.lines.map((line) => `  ${line}`), '}');
        leftOver = 'left_over';
      }
      scope.add('int along = 0, across = 0, count = 0;');
      for (const child of kids) {
        const dim = this.dims(scope, child, pick(row, wrapsInside(child) ? leftOver : '-1', 'room'));
        const body = `along += ${pick(row, dim.w(), dim.h())}; across = larger(across, ${pick(row, dim.h(), dim.w())}); ++count;`;
        scope.add(child.flag === undefined ? body : `if (${child.flag}) { ${body} }`);
      }
      if (gap !== '0') scope.add(`if (count > 0) along += ${gap} * (count - 1);`);
      scope.add(`SIZE size = {${pick(row, 'along', 'across')}, ${pick(row, 'across', 'along')}};`);
      if (framed) {
        // The group box: its title on the line at the top, and its border around the rest.
        const title = scope.local(`t_${name}`, `text_size(h[${widget.frame!.control}], ${this.context.font(widget.frame!)}, DT_NOPREFIX)`, 'SIZE');
        scope.add(`size.cx = larger(size.cx + S(18), ${title}.cx + S(24));`, 'size.cy += S(26);');
      }
    }
    const [wide, tall] = [sum(left, right), sum(top, bottom)];
    if (wide !== '0') scope.add(`size.cx += ${wide};`);
    if (tall !== '0') scope.add(`size.cy += ${tall};`);
    for (const [fixed, field] of [[width, 'cx'], [height, 'cy']] as const) {
      // What a view that scrolls measures is its whole content.
      if (!fixed || (node.scroll && field === 'cy')) continue;
      scope.add(fixed.auto ? `if (${fixed.expr} >= 0) size.${field} = ${fixed.expr};` : `size.${field} = ${fixed.expr};`);
    }
    scope.add('return size;');
    this.functions.push(`SIZE measure_${name}([[maybe_unused]] int available) {\n${pruned(scope.lines).map((line) => `  ${line}\n`).join('')}}\n`);
  }

  // The statements that give `widget` the rectangle x, y, w, h (names of locals or constants) and place all inside it.
  // `natural`: the height given is the one the widget asked for.
  private arrange(scope: Scope, widget: Widget, x: string, y: string, w: string, h: string, natural: boolean): void {
    const { node, name, control, painted } = widget;
    const { rtl } = this.context;
    // A mirrored window: the rectangle of the left-to-right one, reflected.
    const across = rtl ? scope.local(`mx_${name}`, `g_rtl ? g_width - (${x}) - (${w}) : ${x}`) : x;
    if (painted !== undefined) scope.add(`boxes[${painted}] = {${across}, ${y}, ${across === '0' ? w : `${across} + ${w}`}, ${sum(y, h)}};`);
    if (control !== undefined) {
      if (node.kind === 'text') {
        const [top, right, bottom, left] = paddings(node, rtl, true);
        const room = minus(h, top, bottom);
        let line = h;
        let lineY = y;
        const vertical = top !== '0' || bottom !== '0';
        if (!(natural && !vertical)) {
          this.needsLarger = true;
          const held = scope.local(`room_${name}`, atLeastZero(room, true));
          line = isWrapLeaf(widget) ? held : scope.local(`line_${name}`, `smaller(${held}, ${this.content(scope, widget).h()})`);
          lineY = scope.local(`top_${name}`, `${sum(y, top)} + (${held} - ${line}) / 2`);
        }
        const inner = sum(left, right) === '0' ? w : (this.needsLarger = true, `larger(0, ${minus(w, left, right)})`);
        scope.add(`MoveWindow(h[${control}], ${sum(across, left)}, ${lineY}, ${inner}, ${line}, TRUE);`);
      } else {
        if (node.kind === 'select') {
          this.needsLarger = true;
          scope.add(`SendMessageW(h[${control}], CB_SETITEMHEIGHT, static_cast<WPARAM>(-1), larger(1, ${h} - 6));`);
        }
        scope.add(`MoveWindow(h[${control}], ${across}, ${y}, ${w}, ${h}, TRUE);`);
      }
      return;
    }
    if (widget.frame) {
      scope.add(`MoveWindow(h[${widget.frame.control}], ${across}, ${y}, ${w}, ${h}, TRUE);`);
      this.needsLarger = true;
      x = scope.local(`fx_${name}`, sum(x, 'S(9)'));
      y = scope.local(`fy_${name}`, sum(y, 'S(18)'));
      w = scope.local(`fw_${name}`, `larger(0, ${w} - S(18))`);
      h = scope.local(`fh_${name}`, `larger(0, ${h} - S(26))`);
    }
    const kids = this.shown(widget);
    if (kids.length === 0) return;
    if (node.scroll) {
      const all = scope.local(`all_${name}`, `measure_${name}(larger(0, ${w} - S(17)))`, 'SIZE');
      const seen = scope.local(`seen_${name}`, `scroll_in(views[${widget.view}], ${x}, ${y}, ${w}, ${h}, ${all}.cy, S(17))`, 'RECT');
      this.needsLarger = true;
      y = scope.local(`sy_${name}`, `${seen}.top`);
      w = scope.local(`sw_${name}`, `${seen}.right - ${seen}.left`);
      h = scope.local(`sh_${name}`, `${seen}.bottom - ${seen}.top`);
    }
    const row = this.horizontal(scope, widget);
    const [top, right, bottom, left] = paddings(node, rtl);
    const gap = value(node, 'gap', node.gap);
    const inX = scope.local(`x_${name}`, sum(x, left));
    const inY = scope.local(`y_${name}`, sum(y, top));
    const growing = kids.filter((child) => this.grows(child) !== 'false');
    const justified = node.justify !== 'start';
    const needsRoomAlong = growing.length > 0 || justified;
    const stretches = node.align === 'stretch';
    const centred = node.align === 'center' || node.align === 'end';
    const needsRoomAcross = stretches || centred;
    const wraps = kids.some(wrapsInside);
    const innerW = (): string => scope.local(`iw_${name}`, sum(left, right) === '0' ? w : (this.needsLarger = true, `larger(0, ${minus(w, left, right)})`));
    const innerH = (): string => scope.local(`ih_${name}`, sum(top, bottom) === '0' ? h : (this.needsLarger = true, `larger(0, ${minus(h, top, bottom)})`));
    const roomAlong = needsRoomAlong ? pick(row, row === 'false' ? '' : innerW(), row === 'true' ? '' : innerH()) : '';
    const roomAcross = needsRoomAcross ? pick(row, row === 'false' ? '' : innerH(), row === 'true' ? '' : innerW()) : '';

    const items = row === 'false' && !wraps && node.justify !== 'space-between' ? this.runs(scope, widget, kids) : kids.map((child): Item => ({ child }));

    // In a row, what the texts that wrap share is what the others leave.
    let share = '-1';
    if (wraps && row !== 'false') {
      this.needsLarger = true;
      scope.add(`int taken_${name} = 0, wrapping_${name} = 0;`);
      for (const child of kids) {
        const body = `${wrapsInside(child) ? `++wrapping_${name};` : `taken_${name} += ${this.dims(scope, child).w()};`}${gap === '0' ? '' : ` taken_${name} += ${gap};`}`;
        scope.add(child.flag === undefined ? body : `if (${child.flag}) { ${body} }`);
      }
      if (gap !== '0') scope.add(`taken_${name} = larger(0, taken_${name} - ${gap});`);
      share = scope.local(`share_${name}`, `wrapping_${name} > 0 ? larger(0, ${innerW()} - taken_${name}) / wrapping_${name} : 0`);
    }
    const sizes = items.map(({ child }) => {
      if (!child) return undefined;
      const available = wrapsInside(child) ? pick(row, share, innerW()) : '-1';
      return this.dims(scope, child, available);
    });
    // Only what is used gets measured.
    const stack = (run: { name: string; count: number }, from: string, room: string, align: number, mirror: string, place: boolean): string =>
      `stack_column(h, fonts, ${run.name}, ${run.count}, ${from}, ${room}, ${gap}, ${align}, S, ${mirror}, ${place})`;
    const nameOf = (item: Item): string => item.child?.name ?? item.run!.name;
    const alongOf = (i: number): string => {
      const { run } = items[i];
      const length = run ? minus(stack(run, '0, 0', '0', 0, '-1', false), gap) : pick(row, row === 'false' ? '' : sizes[i]!.w(), row === 'true' ? '' : sizes[i]!.h());
      return scope.local(`al_${nameOf(items[i])}`, length);
    };
    const acrossSize = (i: number): string => pick(row, row === 'false' ? '' : sizes[i]!.h(), row === 'true' ? '' : sizes[i]!.w());
    const flagOf = (item: Item): string | undefined => item.child?.flag;

    let spread = '';
    if (needsRoomAlong) {
      if (items.every((item) => flagOf(item) === undefined)) {
        const gaps = gap === '0' || items.length === 1 ? '0' : items.length === 2 ? gap : `${gap} * ${items.length - 1}`;
        scope.add(`int free_${name} = ${atLeastZero(minus(roomAlong, ...[sum(...items.map((_, i) => alongOf(i)), gaps)].map((used) => (used === '0' ? '0' : `(${used})`))), true)};`);
      } else {
        const alongs = items.map((_, i) => alongOf(i));
        scope.add(`int used_${name} = 0, shown_${name} = 0;`);
        items.forEach((item, i) => {
          const body = `used_${name} += ${alongs[i]}; ++shown_${name};`;
          scope.add(flagOf(item) === undefined ? body : `if (${flagOf(item)}) { ${body} }`);
        });
        if (gap !== '0') scope.add(`if (shown_${name} > 1) used_${name} += ${gap} * (shown_${name} - 1);`);
        scope.add(`int free_${name} = larger(0, ${roomAlong} - used_${name});`);
      }
      this.needsLarger = true;
    }
    if (growing.length > 0) {
      const terms = growing.map((child) => {
        const grows = this.grows(child);
        if (child.flag === undefined) return grows === 'true' ? '1' : `((${grows}) ? 1 : 0)`;
        return `((${child.flag}${grows === 'true' ? '' : ` && (${grows})`}) ? 1 : 0)`;
      });
      scope.add(`int growing_${name} = ${terms.join(' + ')};`);
    }

    let start = pick(row, inX, inY);
    if (justified) {
      const none = growing.length > 0 ? `growing_${name} > 0 ? 0 : ` : '';
      if (node.justify === 'center') start = sum(start, `(${none}free_${name} / 2)`);
      if (node.justify === 'end') start = sum(start, `(${none}free_${name})`);
      if (node.justify === 'space-between' && items.length > 1) {
        const count = items.every((item) => flagOf(item) === undefined) ? String(items.length) : `shown_${name}`;
        spread = `between_${name}`;
        scope.add(`int ${spread} = ${none}free_${name} > 0 ? ${count} - 1 : 0;`);
      }
    }
    const at = `at_${name}`;
    scope.add(`int ${at} = ${start};`);

    items.forEach((item, i) => {
      // After the last child there is nothing left to place.
      const last = i === items.length - 1;
      const { child, run } = item;
      if (run) {
        const align = { start: 0, center: 1, end: 2, stretch: 3 }[node.align];
        const room = needsRoomAcross ? innerW() : '0';
        const call = stack(run, `${inX}, ${at}`, room, align, rtl ? 'g_rtl ? g_width : -1' : '-1', true);
        scope.add(`${last ? '' : `${at} = `}${call};`);
        return;
      }
      let along = alongOf(i);
      const grows = this.grows(child);
      let offset = '0';
      const size = scope.local(`ac_${child.name}`, stretches ? this.stretched(row, child, roomAcross, () => acrossSize(i)) : acrossSize(i));
      if (centred) {
        this.needsLarger = true;
        offset = scope.local(`off_${child.name}`, node.align === 'center' ? `larger(0, (${roomAcross} - ${size}) / 2)` : `larger(0, ${roomAcross} - ${size})`);
      }
      // Its own scope, opened once everything it can reuse is declared.
      const inner = new Scope();
      inner.declared = new Map(scope.declared);
      if (grows !== 'false') {
        const grown = `grown_${child.name}`;
        inner.add(`int ${grown} = ${along};`);
        const give = `const int extra_${child.name} = (free_${name} + growing_${name} - 1) / growing_${name}; ${grown} += extra_${child.name}; free_${name} -= extra_${child.name}; --growing_${name};`;
        inner.add(grows === 'true' ? `{ ${give} }` : `if (${grows}) { ${give} }`);
        along = grown;
      }
      // The height of a child is the one it asked for when nothing stretched or grew it and the CSS set none.
      const naturalHeight = this.fixed(child, 'height') === undefined && (row === 'false' ? grows === 'false' : row === 'true' && !stretches);
      const childX = inner.local(`px_${child.name}`, pick(row, at, sum(inX, offset)));
      const childY = inner.local(`py_${child.name}`, pick(row, sum(inY, offset), at));
      const childW = inner.local(`cw_${child.name}`, pick(row, along, size));
      const childH = inner.local(`ch_${child.name}`, pick(row, size, along));
      this.arrange(inner, child, childX, childY, childW, childH, naturalHeight);
      if (!last) inner.add(`${at} += ${sum(along, gap)};`);
      if (spread && !last) inner.add(`if (${spread} > 0) { const int extra = (free_${name} + ${spread} - 1) / ${spread}; ${at} += extra; free_${name} -= extra; --${spread}; }`);
      scope.add(child.flag === undefined ? '{' : `if (${child.flag}) {`, ...inner.lines.map((line) => `  ${line}`), '}');
    });
  }

  // The children of a column, with each long run of labels and buttons that have nothing of their own to decide
  // gathered into a table.
  private runs(scope: Scope, widget: Widget, kids: Widget[]): Item[] {
    const items: Item[] = [];
    let waiting: [Widget, string[]][] = [];
    const flush = (): void => {
      const entries = waiting.flatMap(([, rows]) => rows);
      if (entries.length >= (this.context.stackAt ?? STACK_AT)) {
        const name = `stack_${widget.name}_${items.length}`;
        this.declareTable(scope, name, entries);
        items.push({ run: { name, count: entries.length } });
      } else items.push(...waiting.map(([child]) => ({ child })));
      waiting = [];
    };
    for (const child of kids) {
      const row = this.stacked(child) ?? this.stackedRow(child);
      if (row) waiting.push([child, row]);
      else {
        flush();
        items.push({ child });
      }
    }
    flush();
    return items;
  }

  // The entries of a row of labels and buttons in such a table, or nothing.
  private stackedRow(widget: Widget): string[] | undefined {
    const { node, painted } = widget;
    const kids = this.shown(widget);
    const plain = node.kind === 'box' && node.role === undefined && !node.scroll && node.horizontal && node.justify === 'start' && !node.grow && guarded(widget) && painted === undefined
      && !node.variants?.length && node.width === undefined && node.height === undefined && kids.length > 0
      && node.padding.every((side) => side <= 0) && !node.paddingRtl?.some((side) => side > 0);
    if (!plain) return undefined;
    const rows = kids.map((child) => this.stacked(child));
    if (rows.some((row) => row === undefined)) return undefined;
    const align = { start: 0, center: 1, end: 2, stretch: 3 }[node.align];
    return [`{-1, ${Math.round(node.gap)}, ${kids.length}, ${align}, false, false}`, ...rows.flatMap((row) => row!)];
  }

  // The entry of a label or a button in such a table, or nothing.
  private stacked(widget: Widget): string[] | undefined {
    const { node, control, painted } = widget;
    const plain = (node.kind === 'text' || node.kind === 'button' && node.icon === undefined) && control !== undefined && guarded(widget) && painted === undefined
      && !node.variants?.length && !node.grow && node.padding.every((side) => side <= 0) && !node.paddingRtl?.some((side) => side > 0);
    const font = plain ? /^(?:fonts\[(\d+)\]|nullptr)$/.exec(this.context.font(widget)) : null;
    if (!font) return undefined;
    const sizes = (['width', 'height'] as const).map((key) => (node[key] === undefined || node[key] < 0 ? -1 : Math.round(node[key])));
    return [`{${control}, ${sizes.join(', ')}, ${font[1] ?? 0}, ${node.kind === 'button'}, ${this.context.flags(widget) !== 'DT_NOPREFIX'}}`];
  }

  // The size across of a child in a box that stretches: the room there is, unless it has a size of its own.
  private stretched(row: string, child: Widget, room: string, size: () => string): string {
    // The button that stands for an associate box sits where the box would: as wide as its text.
    if (child.node.kind === 'button' && child.node.handler === 'choose-default') return size();
    const axis = (key: 'width' | 'height'): string => {
      const fixed = this.fixed(child, key);
      if (!fixed) return room;
      if (!fixed.auto) return size();
      return `((${fixed.expr}) < 0 ? ${room} : ${size()})`;
    };
    if (row === 'true') return axis('height');
    if (row === 'false') return axis('width');
    return `(${row} ? ${axis('height')} : ${axis('width')})`;
  }

  // The body of the function that lays the whole window out, `width` by `height` pixels.
  window(root: Widget, width: string, height: string): string[] {
    if (wrapsInside(root)) this.measureFunction(root);
    // A view that scrolls is measured whole when it is placed, with or without a text that wraps.
    const measured = (widget: Widget): void => {
      if (widget.node.scroll && !wrapsInside(widget) && this.shown(widget).length > 0) this.measureFunction(widget);
      this.shown(widget).forEach(measured);
    };
    measured(root);
    const scope = new Scope();
    this.arrange(scope, root, '0', '0', width, height, false);
    return shared(pruned(scope.lines));
  }
}

// S() is a call into Windows: a length that shows more than once is scaled once.
function shared(lines: string[]): string[] {
  const seen = new Map<string, number>();
  for (const line of lines) for (const [, size] of line.matchAll(/\bS\((\d+)\)/g)) seen.set(size, (seen.get(size) ?? 0) + 1);
  const repeated = [...seen].flatMap(([size, count]) => (count > 1 ? [size] : []));
  return [
    ...repeated.map((size) => `const int s${size} = S(${size});`),
    ...lines.map((line) => line.replace(/\bS\((\d+)\)/g, (call, size) => (repeated.includes(size) ? `s${size}` : call))),
  ];
}

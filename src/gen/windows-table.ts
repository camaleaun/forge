// A large Windows window as data: the nodes of its tree for runtime/win_layout.hpp, which lays them out by the rules
// that windows-layout.ts otherwise writes out for each control. Only what no @media rule changes can be a table.
import type { LayoutNode, Padding } from './layout.ts';
import { isWrapLeaf, wrapsInside } from './windows-layout.ts';
import type { Context, Widget } from './windows-layout.ts';

const KINDS = ['kBox', 'kGroup', 'kText', 'kButton', 'kIconButton', 'kRow', 'kToggle', 'kSelect', 'kProgress', 'kIcon', 'kInput', 'kTable'] as const;
type Kind = (typeof KINDS)[number];
const ALIGN = ['start', 'center', 'end', 'stretch'];
const JUSTIFY = ['start', 'center', 'end', 'space-between'];
const UNSET = 'kUnset';

function kindOf(widget: Widget): Kind {
  const { node } = widget;
  if (node.kind === 'text') return 'kText';
  if (node.kind === 'button') return node.icon !== undefined ? 'kIconButton' : 'kButton';
  if (node.row) return 'kRow';
  if (node.kind === 'checkbox' || node.kind === 'radio') return 'kToggle';
  if (node.kind === 'select') return 'kSelect';
  if (node.kind === 'progress') return 'kProgress';
  if (node.kind === 'icon') return 'kIcon';
  if (node.kind === 'input') return 'kInput';
  if (node.kind === 'table') return 'kTable';
  return widget.frame ? 'kGroup' : 'kBox';
}

const length = (value: number | undefined): string => (value === undefined ? UNSET : String(value < 0 ? -1 : Math.round(value)));
const sides = (padding: Padding): string => `{${padding.map((side) => Math.max(0, Math.round(side))).join(', ')}}`;

// The statements that lay the window out from its table, or nothing where only written code can do it.
export function tableLayout(root: Widget, context: Context): string[] | undefined {
  const nodes: string[] = [];
  const paddings = ['{0, 0, 0, 0}'];
  const conditions = ['true'];
  let boxes = false;
  let fonts = false;
  let fits = true;
  let scrolls = false;
  const entry = (list: string[], value: string): number => {
    const at = list.indexOf(value);
    return at >= 0 ? at : list.push(value) - 1;
  };
  const font = (widget: Widget): number => {
    const found = /^(?:fonts\[(\d+)\]|nullptr)$/.exec(context.font(widget));
    if (!found) fits = false;
    else fonts ||= found[1] !== undefined;
    return Number(found?.[1] ?? 0);
  };
  const visit = (widget: Widget): void => {
    const node: LayoutNode = widget.node;
    if (node.variants?.length) fits = false;
    const at = nodes.push('') - 1;
    for (const child of widget.children) if (!child.gone) visit(child);
    const kind = kindOf(widget);
    // Of a view that scrolls, `control` is which of views[] it is.
    const control = widget.frame ? widget.frame.control : node.scroll ? widget.view : widget.control;
    scrolls ||= node.scroll === true;
    const textual = !node.scroll && control !== undefined && kind !== 'kProgress' && kind !== 'kIcon' && (kind !== 'kInput' || node.lines !== undefined);
    const flags = [
      kind === 'kBox' || kind === 'kGroup' ? (node.horizontal ? 'kHorizontal' : '') : '',
      node.grow ? 'kGrow' : '',
      node.scroll ? 'kScrolls' : '',
      isWrapLeaf(widget) || wrapsInside(widget) ? 'kWraps' : '',
      textual && kind !== 'kGroup' && context.flags(widget) !== 'DT_NOPREFIX' ? 'kMarks' : '',
      kind === 'kRow' && node.icon !== undefined ? 'kWithIcon' : '',
      // The button that stands for an associate box sits where the box would: as wide as its text.
      node.kind === 'button' && node.handler === 'choose-default' ? 'kKeepWidth' : '',
    ].filter(Boolean).join(' | ') || '0';
    boxes ||= widget.painted !== undefined;
    const pad = entry(paddings, sides(node.padding));
    const padRtl = context.rtl ? entry(paddings, sides(node.paddingRtl ?? node.padding)) : pad;
    const shown = widget.flag === undefined ? 0 : entry(conditions, widget.flag);
    nodes[at] = `{${nodes.length}, ${control ?? -1}, ${widget.painted ?? -1}, ${length(node.width)}, ${length(node.height)}, ${kind === 'kInput' ? node.lines ?? 0 : Math.round(node.gap)}, ${kind}, ${flags}, ${ALIGN.indexOf(node.align)}, ${JUSTIFY.indexOf(node.justify)}, ${shown}, ${textual ? font(widget.frame ?? widget) : 0}, ${pad}, ${padRtl}}`;
  };
  visit(root);
  if (!fits || paddings.length > 256 || conditions.length > 256 || nodes.length > 0xffff) return undefined;
  return [
    'using namespace forge::win::nodes;',
    `static constexpr Node tree[] = {\n${nodes.map((node) => `    ${node},`).join('\n')}\n  };`,
    `static constexpr short paddings[][4] = {${paddings.join(', ')}};`,
    `static SIZE kept[${nodes.length}];`,
    `const bool shown[] = {${conditions.join(', ')}};`,
    `const Window window{tree, paddings, kept, h, ${fonts ? 'fonts' : 'nullptr'}, ${boxes ? 'boxes' : 'nullptr'}, shown, S, g_dpi, ${context.rtl ? 'g_rtl' : 'false'}, area.right${scrolls ? ', [](int view, int x, int y, int width, int height, int content) { return forge::win::scroll_in(views[view], x, y, width, height, content, S(17)); }' : ''}};`,
    `lay_out(window, ${nodes.length}, area.right, area.bottom);`,
  ];
}

import type { Binding, MediaQuery, Node, Role, Shortcut, Style, Table, TextValue } from '../ir/types.ts';
import { PHYSICAL_UNSET } from '../css/logical.ts';
import { languageName } from '../i18n/names.ts';
import type { I18nGenOptions } from './i18n-options.ts';

// A platform-neutral reading of the IR: every flexbox-like decision is made here once,
// and the macOS and Linux generators only translate it into toolkit calls.
export type Align = 'start' | 'center' | 'end' | 'stretch';
export type Justify = 'start' | 'center' | 'end' | 'space-between';
export type Padding = [top: number, right: number, bottom: number, left: number];

export type Paint = {
  color?: string;       // text color, '#rrggbbaa'
  background?: string;  // '#rrggbbaa'
  radius?: number;
  fontSize?: number;
  fontWeight?: number;
  textAlign?: string;
};

// What an @media variant can change, in layout terms. A width or height of AUTO (-1) means "no fixed size".
export const AUTO = -1;
// The side of an <icon> without width and height, and of the icon inside a button.
export const ICON_SIZE = 24;
export const BUTTON_ICON_SIZE = 16;
// A <table> scrolls itself, so its rows and columns never size it: this is its natural size, which stretch, flex,
// width and height change as for any control.
export const TABLE_WIDTH = 240;
export const TABLE_HEIGHT = 120;
export type Changes = Partial<{ horizontal: boolean; gap: number; padding: Padding; paddingRtl: Padding; width: number; height: number; grow: boolean } & Paint>;
export type LayoutVariant = { query: MediaQuery; set: Changes };

// Menus are not boxes: they are apart from the children, and no gap, stretch or grow counts them. Separators are
// never first, last or doubled, and an empty menu is left out.
export type MenuItem = {
  kind: 'item';
  id: string;
  text: TextValue;
  handler?: string;     // onClick, or what opens `link`
  link?: string;        // href: the address it opens
  checked?: string;     // the flag its mark shows
  radio?: true;         // the flag is one value of a choice: picked, with a round mark, instead of toggled
  enabledBy?: string;
  shortcut?: Shortcut;  // only in the menubar
  role?: Role;          // macOS moves it to the application menu (see macMenus)
};
export type Menu = { kind: 'menu'; id: string; title: TextValue; items: MenuEntry[] };
export type MenuEntry = Menu | MenuItem | { kind: 'separator' };

function tidy(entries: MenuEntry[]): MenuEntry[] {
  const out: MenuEntry[] = [];
  for (const entry of entries) {
    if (entry.kind === 'menu' && entry.items.length === 0) continue;
    if (entry.kind === 'separator' && (out.length === 0 || out.at(-1)!.kind === 'separator')) continue;
    out.push(entry);
  }
  if (out.at(-1)?.kind === 'separator') out.pop();
  return out;
}

function menuEntry(node: Node): MenuEntry {
  if (node.kind === 'separator') return { kind: 'separator' };
  if (node.kind === 'menu') return { kind: 'menu', id: node.id, title: node.title ?? { kind: 'literal', value: '' }, items: menuEntries(node) };
  const item: MenuItem = { kind: 'item', id: node.id, text: node.content as TextValue };
  if (node.on?.click !== undefined) item.handler = node.on.click;
  if (node.link !== undefined) item.link = node.link;
  if (node.checked !== undefined) item.checked = node.checked;
  if (node.radio) item.radio = true;
  if (node.enabledBy !== undefined) item.enabledBy = node.enabledBy;
  if (node.shortcut) item.shortcut = node.shortcut;
  if (node.role) item.role = node.role;
  return item;
}

// What a <menubar> or a <menu> holds.
export const menuEntries = (node: Node): MenuEntry[] => tidy(node.children.map(menuEntry));

const isMenu = (node: Node): boolean => node.kind === 'menubar' || node.kind === 'menu' || node.kind === 'tray';

// On macOS About, Preferences and Quit are in the application menu, the last two with its own shortcuts.
export function macMenus(menubar: MenuEntry[]): { application: Partial<Record<Role, MenuItem>>; menus: Menu[] } {
  const application: Partial<Record<Role, MenuItem>> = {};
  const own: Partial<Record<Role, Shortcut>> = { preferences: { ctrl: true, key: ',' }, quit: { ctrl: true, key: 'Q' } };
  const lift = (entries: MenuEntry[]): MenuEntry[] => tidy(entries.flatMap((entry): MenuEntry[] => {
    if (entry.kind === 'menu') return [{ ...entry, items: lift(entry.items) }];
    if (entry.kind !== 'item' || !entry.role || application[entry.role]) return [entry];
    const shortcut = own[entry.role];
    application[entry.role] = shortcut ? { ...entry, shortcut } : entry;
    return [];
  }));
  const menus = lift(menubar) as Menu[];
  return { application, menus };
}

export type LayoutNode = {
  id: string;
  value?: string;
  role?: 'steps' | 'step' | 'group';  // <steps> has no visual of its own; each <step> is a screen
  step?: Node['step'];      // the window size of a screen
  disabledDuringDownload?: boolean;
  when?: Node['when'];  // shown only while the language download has failed
  wrap?: boolean;       // white-space: normal
  link?: string;        // a <link>: the address it opens
  primary?: boolean;  // the default button (Enter)
  shield?: true;      // a button with the shield of what asks for an administrator
  cancel?: boolean;   // answers Escape
  kind: 'box' | 'text' | 'button' | 'checkbox' | 'radio' | 'input' | 'select' | 'progress' | 'icon' | 'table' | 'frame';  // frame: the group box Windows makes for a <group>
  icon?: number;          // <icon>, or a button or row with an icon: which of Ir.icons
  row?: true;             // a <radio row>: no circle, filled while picked; its `icon`, its text, its `count`
  count?: Binding;
  // <select group={choice}>: one per <option>, with the flag it turns on. `checked` is not set on the select.
  options?: { id: string; flag: string; text: TextValue }[];
  title?: TextValue;      // the window title (root only)
  horizontal: boolean;    // main axis of the box
  gap: number;
  padding: Padding;
  paddingRtl?: Padding;   // the padding of a right-to-left window, when it differs
  align: Align;           // cross-axis alignment of the children
  justify: Justify;       // main-axis distribution of the children
  width?: number;         // fixed size
  height?: number;
  grow: boolean;          // flex > 0: takes the free space of the parent's main axis
  // Set when the parent stretches this child across and it has no cross size of its own:
  // the child fills the parent's cross axis minus this padding inset.
  stretchInset?: number;
  paint: Paint;
  checked?: string;
  enabledBy?: string;
  visibleBy?: string;
  number?: string;
  content?: Binding;      // text and button content
  handler?: string;       // button click handler
  languages?: [string, string][]; // select: [tag, endonym] choices
  progress?: Node['progress'];    // progress: value/max, indeterminate or source (passed through)
  variants?: LayoutVariant[];     // @media variants in cascade order (a later one wins)
  lines?: number;         // input: a field of several lines, `lines` high unless CSS sets its height
  scroll?: true;          // a box that scrolls vertically; it takes the room its parent gives, not that of its content
  table?: Table;            // its columns and rows, as data: write them as arrays and one loop, not code per row
  choose?: Node['choose'];  // button: the system dialog it opens (no handler)
  menubar?: Menu[];       // root only
  contextMenu?: MenuEntry[];  // what a right click on it shows
  tray?: { entries: MenuEntry[]; closeToTray?: true | string };  // root only: the icon in the system's tray
  children: LayoutNode[];
};

const num = (value: unknown): number | undefined => (typeof value === 'number' ? value : undefined);
const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

const ALIGN: Align[] = ['start', 'center', 'end', 'stretch'];
const JUSTIFY: Justify[] = ['start', 'center', 'end', 'space-between'];

// An <icon> keeps its shape: a side that its base CSS does not set follows the other one, in @media rules too.
export function followSides(style: Style, base: Style): Style {
  const { width, height } = style;
  if (width !== undefined && height === undefined && base.height === undefined) return { ...style, height: width };
  if (height !== undefined && width === undefined && base.width === undefined) return { ...style, width: height };
  return style;
}

function paintOf(node: Node): Paint {
  const { style } = node;
  const paint: Paint = {};
  const color = str(style.color);
  const background = str(style.background);
  const radius = num(style.borderRadius);
  const fontSize = num(style.fontSize);
  const fontWeight = num(style.fontWeight);
  const textAlign = str(style.textAlign);
  if (color !== undefined) paint.color = color;
  if (background !== undefined) paint.background = background;
  if (radius !== undefined) paint.radius = radius;
  if (fontSize !== undefined) paint.fontSize = fontSize;
  if (fontWeight !== undefined) paint.fontWeight = fontWeight;
  if (textAlign !== undefined) paint.textAlign = textAlign;
  return paint;
}

function changesOf(style: Style): Changes {
  const set: Changes = {};
  if (style.flexDirection !== undefined) set.horizontal = style.flexDirection === 'row';
  const gap = num(style.gap);
  if (gap !== undefined) set.gap = gap;
  if (Array.isArray(style.padding)) set.padding = style.padding as Padding;
  if (Array.isArray(style.paddingRtl)) set.paddingRtl = style.paddingRtl as Padding;
  if (style.width !== undefined) set.width = num(style.width) ?? AUTO;
  if (style.height !== undefined) set.height = num(style.height) ?? AUTO;
  const flex = num(style.flex);
  if (flex !== undefined) set.grow = flex > 0;
  const { color, background, radius, fontSize, fontWeight, textAlign } = paintOf({ style } as Node);
  if (color !== undefined) set.color = color;
  if (background !== undefined) set.background = background;
  if (radius !== undefined) set.radius = radius;
  if (fontSize !== undefined) set.fontSize = fontSize;
  if (fontWeight !== undefined) set.fontWeight = fontWeight;
  if (textAlign !== undefined) set.textAlign = textAlign;
  return set;
}

// The value of side `i` of the box's padding at the current window size; a variant may leave a side alone (-1). With
// `mirrored` (an app with a right-to-left language) the expression also follows the C++ variable `rtl`.
export function paddingSide(node: LayoutNode, i: number, mirrored = false): string {
  const at = (rtl: boolean): string => {
    let expr = String((rtl ? node.paddingRtl ?? node.padding : node.padding)[i]);
    for (const variant of node.variants ?? []) {
      const value = (rtl ? variant.set.paddingRtl ?? variant.set.padding : variant.set.padding)?.[i];
      if (value !== undefined && value !== PHYSICAL_UNSET) expr = `(${queryCondition(variant.query, 'w', 'h')} ? ${value} : ${expr})`;
    }
    return expr;
  };
  const ltr = at(false);
  const rtl = mirrored ? at(true) : ltr;
  return rtl === ltr ? ltr : `(rtl ? ${rtl} : ${ltr})`;
}

// Is the padding of a right-to-left window ever another one?
export function paddingMirrors(node: LayoutNode): boolean {
  return node.paddingRtl !== undefined || (node.variants ?? []).some((variant) => variant.set.paddingRtl !== undefined);
}

// Does some @media variant of the node set `key`?
export function varies(node: LayoutNode, key: keyof Changes): boolean {
  return (node.variants ?? []).some((variant) => key in variant.set);
}

// The C++ condition that tells whether a window of `w` by `h` matches the query.
export function queryCondition(query: MediaQuery, w: string, h: string): string {
  const parts: string[] = [];
  if (query.minWidth !== undefined) parts.push(`${w} >= ${query.minWidth}`);
  if (query.maxWidth !== undefined) parts.push(`${w} <= ${query.maxWidth}`);
  if (query.minHeight !== undefined) parts.push(`${h} >= ${query.minHeight}`);
  if (query.maxHeight !== undefined) parts.push(`${h} <= ${query.maxHeight}`);
  return parts.join(' && ');
}

// A C++ expression for the value of `key` at the current window size: the base, overridden by each variant that
// sets it, later variants last (so they win). `valueOf` turns a variant value into a C++ expression.
export function effective<K extends keyof Changes>(
  node: LayoutNode,
  key: K,
  base: string,
  valueOf: (value: NonNullable<Changes[K]>) => string,
  w = 'w',
  h = 'h',
): string {
  let expr = base;
  for (const variant of node.variants ?? []) {
    const value = variant.set[key];
    if (value !== undefined) expr = `(${queryCondition(variant.query, w, h)} ? ${valueOf(value as NonNullable<Changes[K]>)} : ${expr})`;
  }
  return expr;
}

// English first, then the endonym of every pack (no "Auto": the dropdown shows the language in use).
export function languageChoices(i18n: I18nGenOptions | undefined): [string, string][] {
  return [['en', 'English'], ...(i18n?.packs ?? []).map((pack): [string, string] => [pack.tag, languageName(pack.tag)])];
}

function build(node: Node, parent: LayoutNode | undefined, languages: [string, string][] | undefined): LayoutNode {
  const { style } = node;
  const kind = node.kind === 'window' || node.kind === 'view' || node.kind === 'steps' || node.kind === 'step' || node.kind === 'group' ? 'box' : node.kind as LayoutNode['kind'];
  const align = ALIGN.find((value) => value === style.alignItems) ?? 'stretch';
  const result: LayoutNode = {
    id: node.id,
    kind,
    horizontal: style.flexDirection === 'row',
    gap: num(style.gap) ?? 0,
    padding: (style.padding as Padding | undefined) ?? [0, 0, 0, 0],
    align,
    justify: JUSTIFY.find((value) => value === style.justifyContent) ?? 'start',
    grow: (num(style.flex) ?? 0) > 0,
    paint: paintOf(node),
    children: [],
  };
  if (style.paddingRtl !== undefined) result.paddingRtl = style.paddingRtl as Padding;
  if (node.title !== undefined) result.title = node.title;
  const width = num(style.width);
  const height = num(style.height);
  if (width !== undefined) result.width = width;
  if (height !== undefined) result.height = height;
  if (node.content !== undefined) result.content = node.content;
  if (node.checked !== undefined) result.checked = node.checked;
  if (node.enabledBy !== undefined) result.enabledBy = node.enabledBy;
  if (node.visibleBy !== undefined) result.visibleBy = node.visibleBy;
  if (node.number !== undefined) result.number = node.number;
  if (node.lines !== undefined) result.lines = node.lines;
  if (node.choose) result.choose = node.choose;
  if (node.table) result.table = node.table;
  if (style.overflow === 'scroll') result.scroll = true;
  if (node.icon !== undefined) result.icon = node.icon;
  // An icon has no natural size: it is never stretched, and a side that is not set follows the other one.
  if (kind === 'icon') {
    result.width = width ?? height ?? ICON_SIZE;
    result.height = height ?? width ?? ICON_SIZE;
  }
  if (node.on?.click !== undefined) result.handler = node.on.click;
  if (node.kind === 'steps' || node.kind === 'step' || node.kind === 'group') result.role = node.kind;
  if (node.value !== undefined) result.value = node.value;
  if (node.step !== undefined) result.step = node.step;
  // The screens fill the window, so a footer (a last child after a growing one) sits at the bottom edge.
  if (result.role === 'steps' || result.role === 'step') result.grow = true;
  if (node.disabledDuringDownload) result.disabledDuringDownload = true;
  if (node.when) result.when = node.when;
  if (node.link !== undefined) result.link = node.link;
  if (node.style.whiteSpace === 'normal') result.wrap = true;
  if (node.primary) result.primary = true;
  if (node.shield) result.shield = true;
  if (node.cancel) result.cancel = true;
  if (node.progress !== undefined) result.progress = node.progress;
  if (node.variants) result.variants = node.variants.map((variant) => ({ query: variant.query, set: changesOf(kind === 'icon' ? followSides(variant.style, style) : variant.style) }));
  if (node.row) result.row = true;
  if (node.count !== undefined) result.count = node.count;
  const picks = node.select !== undefined && 'group' in node.select;
  if (picks) result.options = node.children.map((option) => ({ id: option.id, flag: option.checked!, text: option.content as TextValue }));
  else if (kind === 'select') result.languages = languages ?? [];
  if (parent && parent.align === 'stretch') {
    const crossSize = parent.horizontal ? result.height : result.width;
    if (crossSize === undefined) {
      const [top, right, bottom, left] = parent.padding;
      result.stretchInset = parent.horizontal ? top + bottom : left + right;
    }
  }
  const bar = node.children.find((child) => child.kind === 'menubar');
  if (bar && menuEntries(bar).length > 0) result.menubar = menuEntries(bar) as Menu[];
  const context = node.children.find((child) => child.kind === 'menu');
  if (context && menuEntries(context).length > 0) result.contextMenu = menuEntries(context);
  const tray = node.children.find((child) => child.kind === 'tray');
  if (tray) result.tray = { entries: menuEntries(tray), ...(tray.closeToTray === undefined ? {} : { closeToTray: tray.closeToTray }) };
  result.children = picks ? [] : node.children.filter((child) => !isMenu(child)).map((child) => build(child, result, languages));
  return result;
}

export function layoutOf(root: Node, languages?: [string, string][]): LayoutNode {
  return build(root, undefined, languages);
}

// A bar that follows the language download needs the loader, which only apps with language packs have.
export function checkProgressSources(root: Node, hasLanguagePacks: boolean): void {
  const visit = (node: Node): void => {
    if (node.progress?.source === 'language-download' && !hasLanguagePacks) {
      throw new Error('<progress source="language-download"> needs at least one language pack');
    }
    node.children.forEach(visit);
  };
  visit(root);
}

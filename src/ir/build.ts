import { APP_NAME_PATTERN, CPP_KEYWORDS, ID_PATTERN, RESERVED_FLAGS, RESERVED_ID_PREFIXES, SEMVER } from './names.ts';
import { Message, Raw } from '../i18n/message.ts';
import { SvgAsset } from './asset.ts';
import { Fragment } from './runtime.ts';
import type { VNode } from './runtime.ts';
import { DEFAULT_TARGET, TARGET_LIST, isTarget } from './targets.ts';
import type { Target } from './targets.ts';
import { Flag, Amount, Choice, ProgramRows, registeredChoices, registeredFlags, registeredRows, State, registeredStates, traceHandler, opening, allOf, shownValue, wordsOf } from './state.ts';
import type { Chooser } from './state.ts';
import { collectMessages, messageConflicts, toTextValue } from './text.ts';
import type { Effect, Ir, Loc, Node, Shortcut, TextValue } from './types.ts';

export type CommandDef = { description: string | Message; run: () => void };
export type BuildInput = {
  file: string;
  app: { name: string; version: string };
  App: () => unknown;
  // The export named setup, whatever it is.
  setup?: unknown;
  windows?: Record<string, unknown>;
  commands?: Record<string, CommandDef>;
  // Set when the project has an languages/ folder: literal JSX text and the window title become translatable messages.
  translateLiterals?: boolean;
  // Which target the IR is for; <only>/<except> are resolved against it. Defaults to the preview target (web).
  target?: string;
};

type Handler = () => void;

const SHORTCUT_KEY = /^(?:[A-Z0-9,.]|F(?:[1-9]|1[0-2])|Delete|Insert|Enter)$/;
const MODIFIERS = { Ctrl: 'ctrl', Alt: 'alt', Shift: 'shift' } as const;

// "Ctrl+Shift+O", in that or any order of the modifiers; undefined when it is not a shortcut.
function parseShortcut(text: unknown): Shortcut | undefined {
  if (typeof text !== 'string') return undefined;
  const parts = text.split('+');
  const key = parts.pop()!;
  const shortcut: Shortcut = { key };
  for (const part of parts) {
    const name = MODIFIERS[part as keyof typeof MODIFIERS];
    if (!name || shortcut[name]) return undefined;
    shortcut[name] = true;
  }
  return SHORTCUT_KEY.test(key) ? shortcut : undefined;
}

// What a contextMenu can belong to.
const HOSTS = ['view', 'group', 'text', 'button', 'checkbox', 'radio', 'table'];

const KINDS = ['window', 'view', 'steps', 'step', 'text', 'button', 'checkbox', 'radio', 'input', 'group', 'select', 'option', 'progress', 'icon', 'menubar', 'menu', 'item', 'separator', 'table', 'tray', 'column', 'row'];

function isVNode(value: unknown): value is VNode {
  return typeof value === 'object' && value !== null && 'type' in value;
}

// Printable ASCII only, so it goes into the generated sources and to the system exactly as written.
const LINK_PATTERN = /^https:\/\/[A-Za-z0-9][A-Za-z0-9._~:/?#@!$&'()*+,;=%-]*$/;

// `icons` lists the .svg files the IR refers to by number (Node.icon); the caller reads them into Ir.icons.
export function buildIr(input: BuildInput): { ir?: Ir; errors: string[]; icons?: string[] } {
  const { file } = input;
  const errors: string[] = [];
  const at = (loc: Loc, message: string) => errors.push(`${loc[2] ?? file}:${loc[0]}:${loc[1]}: ${message}`);
  const handlerIds = new Map<Handler, string>();
  const handlers: { id: string; effects: Effect[] }[] = [];
  const seenIds = new Set<string>();
  let preorder = 0;
  const icons: string[] = [];
  const iconNumber = (asset: SvgAsset): number => {
    const known = icons.indexOf(asset.path);
    return known >= 0 ? known : icons.push(asset.path) - 1;
  };
  const target = input.target ?? DEFAULT_TARGET;
  if (!isTarget(target)) {
    return { errors: [`unknown target "${target}" (expected ${TARGET_LIST})`] };
  }

  if (!SEMVER.test(input.app.version)) errors.push(`package.json: version "${input.app.version}" must be semver x.y.z`);
  if (!APP_NAME_PATTERN.test(input.app.name)) errors.push(`package.json: name "${input.app.name}" must match ${APP_NAME_PATTERN}`);

  const literalOrMessage = (value: string): TextValue =>
    input.translateLiterals && value !== '' ? { kind: 'message', text: value } : { kind: 'literal', value };

  const handlerFor = (fn: Handler): string => {
    const known = handlerIds.get(fn);
    if (known) return known;
    // Two handlers written in place have the same name (onClick): each needs its own.
    const name = fn.name || `handler_${handlers.length}`;
    let id = name;
    for (let n = 2; handlers.some((handler) => handler.id === id); n++) id = `${name}_${n}`;
    handlerIds.set(fn, id);
    try {
      handlers.push({ id, effects: traceHandler(id, fn) });
    } catch (error) {
      errors.push((error as Error).message);
    }
    return id;
  };

  const checkId = (id: string, loc: Loc) => {
    if (!ID_PATTERN.test(id) || CPP_KEYWORDS.has(id)) {
      at(loc, `invalid id "${id}" (must match ${ID_PATTERN} and not be a C++ keyword)`);
    } else if (RESERVED_ID_PREFIXES.some((prefix) => prefix.test(id))) {
      at(loc, `id "${id}" uses a name that forge reserves`);
    }
    if (seenIds.has(id)) at(loc, `duplicate id "${id}"`);
    seenIds.add(id);
  };

  const progressOf = (props: Record<string, unknown>, hasChildren: boolean, loc: Loc): Node['progress'] | undefined => {
    const before = errors.length;
    const progress: NonNullable<Node['progress']> = {};
    if (hasChildren) at(loc, '<progress> cannot have children');
    let max = 1;
    if (props.max !== undefined) {
      if (typeof props.max === 'number' && Number.isFinite(props.max) && props.max > 0) {
        max = props.max;
        progress.max = max;
      } else at(loc, '<progress> max must be a finite number greater than 0');
    }
    if (props.value !== undefined) {
      if (typeof props.value !== 'number') at(loc, '<progress> value must be a number, e.g. value={0.5}');
      else if (!Number.isFinite(props.value) || props.value < 0 || props.value > max) {
        at(loc, `<progress> value must be a finite number from 0 to max (${max}), got ${props.value}`);
      } else progress.value = props.value;
    }
    if (props.indeterminate !== undefined) {
      if (props.indeterminate !== true) at(loc, '<progress> indeterminate is a bare attribute');
      else if (props.value !== undefined) at(loc, '<progress> cannot be indeterminate and have a value');
      else progress.indeterminate = true;
    }
    if (props.source !== undefined) {
      if (props.source !== 'language-download') at(loc, '<progress> source must be "language-download"');
      else if (!input.translateLiterals) at(loc, '<progress source="language-download"> needs an languages/ folder with at least one language file');
      else progress.source = 'language-download';
    }
    return errors.length === before ? progress : undefined;
  };

  // Expands components, fragments and <only>/<except> into a flat list of intrinsic elements, strings and states.
  const expand = (child: unknown, top = false): unknown[] => {
    if (Array.isArray(child)) return child.flatMap((c) => expand(c, top));
    if (!isVNode(child)) return [child];
    if (child.type === Fragment) return child.children.flatMap((c) => expand(c, top));
    if (typeof child.type === 'function') {
      return expand((child.type as (props: unknown) => unknown)({ ...child.props, children: child.children }), top);
    }
    if (child.type === 'only' || child.type === 'except') return expandConditional(child, top);
    return [{ ...child, children: child.children.flatMap((c) => expand(c)) }];
  };

  const expandConditional = (vnode: VNode, top: boolean): unknown[] => {
    const tag = String(vnode.type);
    const props = vnode.props ?? {};
    const loc = (props['forge:loc'] as Loc | undefined) ?? [0, 0];
    if (top) {
      at(loc, `<${tag}> cannot wrap the root <window>`);
      return [];
    }
    const names = Object.keys(props).filter((key) => key !== 'forge:loc' && key !== 'children');
    const children = vnode.children.flatMap((c) => expand(c));
    let valid = true;
    if (names.length === 0) {
      at(loc, `<${tag}> needs at least one target (${TARGET_LIST})`);
      valid = false;
    }
    if (names.includes('only') || names.includes('except')) {
      at(loc, `<${tag}> cannot mix only and except: nest one tag in the other`);
      valid = false;
    } else {
      for (const name of names) {
        if (!isTarget(name)) {
          at(loc, `unknown target "${name}" in <${tag}> (expected ${TARGET_LIST})`);
          valid = false;
        } else if (props[name] !== true) {
          at(loc, `<${tag}> targets are bare attributes, e.g. <${tag} ${name}>`);
          valid = false;
        }
      }
    }
    if (children.some((c) => !isVNode(c))) {
      at(loc, `<${tag}> can only contain elements, not text or state`);
      valid = false;
    }
    if (!valid) return [];
    const listed = names.includes(target as Target);
    return (tag === 'only' ? listed : !listed) ? children : [];
  };

  const asText = (value: unknown): TextValue | undefined =>
    typeof value === 'string' ? literalOrMessage(value) : value instanceof Message || value instanceof Raw ? toTextValue(value) : undefined;

  // A group that is off takes everything in it along: a control inside enabled groups needs every one of them.
  const enableInGroups = (node: Node, outer: string[]): void => {
    const own = node.enabledBy;
    const takes = ['button', 'checkbox', 'radio', 'input'].includes(node.kind) || (node.kind === 'item' && node.link === undefined) || (node.select !== undefined && 'group' in node.select) || (node.kind === 'group' && own !== undefined);
    if (takes && outer.length > 0) {
      const flags = [...outer, ...(own === undefined ? [] : [own])].map((id) => registeredFlags().find((flag) => flag.id === id)!);
      node.enabledBy = allOf(flags).id;
    }
    const inside = node.kind === 'group' && own !== undefined ? [...outer, own] : outer;
    node.children.forEach((child) => enableInGroups(child, inside));
  };

  // What a <table> holds: not nodes of their own, so that a long table is only data.
  const tableOf = (vnode: VNode, loc: Loc): NonNullable<Node['table']> => {
    const table: NonNullable<Node['table']> = { columns: [], rows: [] };
    const group = vnode.props?.group;
    if (group !== undefined && !(group instanceof Choice)) at(loc, "<table> group must be a choice, e.g. choice('none')");
    else if (group instanceof Choice) {
      if (group.save !== undefined) at(loc, 'the selection of a <table> is not stored: its choice has no save');
      table.group = group.id;
      table.picked = group.initial;
    }
    const fed = vnode.props?.rows;
    if (fed !== undefined) {
      if (!(fed instanceof ProgramRows)) at(loc, "<table> rows must be programRows('…')");
      else table.program = fed.name;
      if (group !== undefined) at(loc, '<table rows> has no group: the program hears which row is selected with onPick');
      if (vnode.children.some((child) => isVNode(child) && child.type === 'row')) at(loc, '<table rows> has no <row>: the program gives them');
    }
    const inside = vnode.children.filter(isVNode);
    if (inside.length < vnode.children.length || inside.some((child) => child.type !== 'column' && child.type !== 'row')) at(loc, '<table> can only contain <column> and <row> elements');
    const where = (child: VNode): Loc => (child.props?.['forge:loc'] as Loc | undefined) ?? loc;
    for (const column of inside.filter((child) => child.type === 'column')) {
      const { width, align, texts } = column.props ?? {};
      if (typeof width !== 'number' || !(width > 0)) at(where(column), '<column> needs width={…}, in px');
      if (align !== undefined && align !== 'start' && align !== 'center' && align !== 'end') at(where(column), '<column> align must be "start", "center" or "end"');
      const only = column.children.length === 1 ? column.children[0] : undefined;
      const title = only instanceof Message || only instanceof Raw ? toTextValue(only) : column.children.every((child) => typeof child === 'string' || typeof child === 'number') ? literalOrMessage(column.children.join('')) : undefined;
      if (!title) at(where(column), 'the content of a <column> is the text of its header');
      const made: NonNullable<Node['table']>['columns'][number] = { title: title ?? { kind: 'literal', value: '' }, width: width as number, ...(align === 'center' || align === 'end' ? { align } : {}) };
      if (texts !== undefined && fed === undefined) at(where(column), 'texts is only for the <column> of a <table rows>');
      else if (texts !== undefined) {
        try {
          made.texts = wordsOf('<column>', texts);
        } catch (error) {
          at(where(column), (error as Error).message);
        }
      }
      table.columns.push(made);
    }
    if (table.columns.length === 0) at(loc, '<table> needs at least one <column>');
    // A native app starts without rows: nothing of the preview may be in it.
    if (fed instanceof ProgramRows) {
      const odd = fed.preview.find((row) => row.cells.length !== table.columns.length);
      if (odd) at(loc, `preview of "${fed.name}": a row has ${odd.cells.length} cells and the <table> ${table.columns.length} <column>`);
      else if (target === 'web') table.rows = fed.preview.map((row) => ({ value: row.id, cells: row.cells.map((cell, i) => shownValue(cell, table.columns[i].texts)) }));
      return table;
    }
    const values = new Set<string>();
    for (const row of inside.filter((child) => child.type === 'row')) {
      const { value, cells } = row.props ?? {};
      const made: NonNullable<Node['table']>['rows'][number] = { cells: [] };
      if (typeof value === 'string' && /^[A-Za-z0-9_.-]+$/.test(value)) {
        if (values.has(value)) at(where(row), `two <row> with the value "${value}"`);
        values.add(value);
        made.value = value;
      } else if (value !== undefined || table.group !== undefined) at(where(row), '<row> needs value="…", letters, digits, "_", "-" and "."');
      if (!Array.isArray(cells) || cells.length !== table.columns.length) at(where(row), `<row> needs cells={…}, one for each <column> (${table.columns.length})`);
      else {
        for (const cell of cells) {
          if (typeof cell === 'string' || typeof cell === 'number') made.cells.push({ kind: 'literal', value: String(cell) });
          else if (cell instanceof Message || cell instanceof Raw) made.cells.push(toTextValue(cell));
          else at(where(row), 'a cell is a text or a number');
        }
      }
      if (row.children.length > 0) at(where(row), '<row> has its cells in cells={…}');
      table.rows.push(made);
    }
    return table;
  };

  const toNode = (vnode: VNode, isRoot: boolean, parent?: Node['kind'], picking?: Choice): Node => {
    // <link href> is a button that looks like a link: it keeps everything a button does.
    const isLink = vnode.type === 'link';
    const kind = (isLink ? 'button' : vnode.type) as Node['kind'];
    const props = vnode.props ?? {};
    const loc = (props['forge:loc'] as Loc | undefined) ?? [0, 0];
    const index = preorder++;
    const node: Node = {
      kind,
      id: typeof props.id === 'string' ? props.id : `${kind}_${index}`,
      classes: typeof props.class === 'string' ? props.class.split(/\s+/).filter(Boolean) : [],
      style: {},
      children: [],
      loc,
    };
    if (String(kind) === 'confirmClose') {
      at(loc, '<confirmClose> is a direct child of the <window> of setup');
      return node;
    }
    if (!KINDS.includes(String(kind))) {
      at(loc, `unknown element <${String(kind)}> (expected ${KINDS.join(' | ')})`);
      return node;
    }
    if (String(kind) === 'column' || String(kind) === 'row') at(loc, `<${String(kind)}> is only supported in a <table>`);
    if (kind === 'window' && !isRoot) at(loc, '<window> can only be the root element');
    if (isLink) {
      const href = props.href;
      if (typeof href !== 'string' || !LINK_PATTERN.test(href)) at(loc, '<link> href must be an https:// address written as is, e.g. href="https://example.com/"');
      else if (props.onClick !== undefined) at(loc, '<link> cannot have onClick: it opens its href');
      else node.link = href;
    } else if (props.href !== undefined && kind !== 'item') at(loc, 'href is only supported on <link> and <item>');
    if (typeof props.id === 'string') checkId(props.id, loc);
    // `parent` is undefined for the root and for the <menu> of a contextMenu.
    if (kind === 'menubar' && parent !== 'window') at(loc, "<menubar> is a direct child of the app's <window>");
    if (kind === 'menu' && parent !== undefined && parent !== 'menubar' && parent !== 'menu' && parent !== 'tray') at(loc, '<menu> is only supported in a <menubar>, a <menu> or contextMenu={…}');
    if (kind === 'menu' && (parent === 'menubar' || parent === 'menu' || parent === 'tray') && props.title === undefined) at(loc, '<menu> needs a title');
    if (kind === 'tray') {
      if (parent !== 'window') at(loc, "<tray> is a direct child of the app's <window>");
      if (vnode.children.some((child) => !isVNode(child) || !['item', 'menu', 'separator'].includes(child.type as string))) at(loc, '<tray> can only contain <item>, <menu> and <separator>');
      else if (vnode.children.length === 0) at(loc, '<tray> needs at least one <item>');
      if (props.closeToTray === true) node.closeToTray = true;
      else if (props.closeToTray instanceof Flag) node.closeToTray = props.closeToTray.id;
      else if (props.closeToTray !== undefined) at(loc, 'closeToTray is a bare attribute or a state(true) or state(false)');
    } else if (props.closeToTray !== undefined) at(loc, 'closeToTray is only supported on <tray>');
    if ((kind === 'item' || kind === 'separator') && parent !== 'menu' && parent !== 'tray') at(loc, `<${kind}> is only supported in a <menu>`);
    if (kind === 'menubar' && vnode.children.some((child) => !isVNode(child) || child.type !== 'menu')) at(loc, '<menubar> can only contain <menu> elements');
    if (kind === 'menu' && vnode.children.some((child) => !isVNode(child) || !['item', 'menu', 'separator'].includes(child.type as string))) at(loc, '<menu> can only contain <item>, <menu> and <separator>');
    if (kind === 'separator' && vnode.children.length > 0) at(loc, '<separator> cannot have children');
    if (kind === 'item') {
      if ([props.onClick, props.checked, props.href].filter((value) => value !== undefined).length > 1) at(loc, '<item> takes onClick, checked or href, only one of them');
      if (props.href !== undefined) {
        if (props.enabled !== undefined) at(loc, '<item href> is always enabled');
        else if (typeof props.href !== 'string' || !LINK_PATTERN.test(props.href)) at(loc, '<item> href must be an https:// address written as is');
        else node.link = props.href;
      }
    }
    if (props.shortcut !== undefined) {
      const shortcut = parseShortcut(props.shortcut);
      if (kind !== 'item') at(loc, 'shortcut is only supported on <item>');
      else if (!shortcut) at(loc, `unknown shortcut "${String(props.shortcut)}": Ctrl, Alt and Shift with a letter, a digit, F1 to F12, Delete, Insert, Enter, "," or "."`);
      else if (!shortcut.ctrl && !/^(F\d+|Delete|Insert)$/.test(shortcut.key)) at(loc, `the shortcut "${String(props.shortcut)}" needs Ctrl`);
      else node.shortcut = shortcut;
    }
    if (props.role !== undefined) {
      if (kind !== 'item') at(loc, 'role is only supported on <item>');
      else if (props.role === 'show' && [props.onClick, props.checked, props.href].some((value) => value !== undefined)) at(loc, 'an <item role="show"> takes no onClick, checked or href: it brings the window back');
      else if (props.role !== 'about' && props.role !== 'preferences' && props.role !== 'quit' && props.role !== 'show') at(loc, 'role must be "about", "preferences", "quit" or "show"');
      else node.role = props.role;
    }
    if (kind === 'steps' && parent !== 'window') at(loc, '<steps> must be a direct child of the root <window>');
    if (kind === 'step') {
      if (parent !== 'steps') at(loc, '<step> must be a direct child of <steps>');
      if (typeof props.id !== 'string') at(loc, '<step> needs an id, e.g. <step id="welcome">');
      const size: NonNullable<Node['step']> = {};
      for (const side of ['width', 'height'] as const) {
        const value = props[side];
        if (value === undefined) continue;
        if (typeof value === 'number' && Number.isFinite(value) && value > 0) size[side] = value;
        else at(loc, `<step> ${side} must be a number greater than 0, e.g. ${side}={${side === 'width' ? 420 : 180}}`);
      }
      node.step = size;
      if (props.for !== undefined) {
        if (props.for === 'update' || props.for === 'same' || props.for === 'older' || props.for === 'remove') node.for = props.for;
        else at(loc, '<step> for must be "update", "same", "older" or "remove"');
      }
      if (!vnode.children.some(isVNode)) at(loc, '<step> needs at least one child element');
    }
    if (props.for !== undefined && kind !== 'step') at(loc, 'for is only supported on a <step> of the setup');
    if (props.shield !== undefined) {
      if (kind !== 'button') at(loc, 'shield is only supported on <button>');
      else if (props.shield !== true) at(loc, 'shield is a bare attribute');
      else if (isLink || props.icon !== undefined) at(loc, 'shield needs a button that the system draws: not a <link> or one with an icon');
      else node.shield = true;
    }
    if (props.waitsForDownload !== undefined) {
      if (kind !== 'button') at(loc, 'waitsForDownload is only supported on <button>');
      else if (props.waitsForDownload !== true) at(loc, 'waitsForDownload is a bare attribute');
      else if (!input.translateLiterals) at(loc, '<button waitsForDownload> needs an languages/ folder with at least one language file');
      else node.disabledDuringDownload = true;
    }
    if (props.when !== undefined) {
      if (kind !== 'view' && kind !== 'text' && kind !== 'button') at(loc, 'when is only supported on <view>, <text> and <button>');
      else if (props.when !== 'language-failed' && props.when !== 'language-downloading') at(loc, 'when must be "language-failed" or "language-downloading"');
      else if (!input.translateLiterals) at(loc, `when="${props.when}" needs an languages/ folder with at least one language file`);
      else node.when = props.when;
    }
    for (const flag of ['primary', 'cancel'] as const) {
      if (props[flag] === undefined) continue;
      if (kind !== 'button') at(loc, `${flag} is only supported on <button>`);
      else if (props[flag] !== true) at(loc, `${flag} is a bare attribute`);
      else node[flag] = true;
    }
    const picks = kind === 'select' && props.group !== undefined;
    if (props.row !== undefined) {
      if (kind !== 'radio') at(loc, 'row is only supported on <radio>');
      else if (props.row !== true) at(loc, 'row is a bare attribute');
      else node.row = true;
    }
    if (props.count !== undefined) {
      const count = props.count;
      if (!node.row) at(loc, 'count is only supported on <radio row>');
      else if (count instanceof State) node.count = { kind: 'state', state: count.id };
      else if (typeof count === 'number' && Number.isInteger(count) && count >= 0) node.count = { kind: 'literal', value: String(count) };
      else if (typeof count === 'string') node.count = literalOrMessage(count);
      else if (count instanceof Message || count instanceof Raw) node.count = toTextValue(count);
      else at(loc, 'count must be a number, a text or a state with a text');
    }
    for (const name of ['checked', 'enabled', 'visible'] as const) {
      const value = props[name];
      if (value === undefined) continue;
      if (name === 'checked' && kind !== 'checkbox' && kind !== 'item') at(loc, 'checked is only supported on <checkbox> and <item>');
      else if (name === 'enabled' && kind !== 'button' && kind !== 'checkbox' && kind !== 'radio' && kind !== 'input' && kind !== 'group' && kind !== 'item' && !picks) at(loc, 'enabled is only supported on <button>, <checkbox>, <radio>, <input> and <group>, on <select group> and on <item>');
      else if (name === 'visible' && !['view', 'text', 'button', 'checkbox', 'radio', 'input', 'group', 'table'].includes(kind) && !picks) at(loc, 'visible is only supported on <view>, <text>, <button>, <checkbox>, <radio>, <input>, <group> and <table>, and on <select group>');
      else if (name === 'visible' && props.when !== undefined) at(loc, 'an element cannot have both visible and when');
      else if (!(value instanceof Flag)) at(loc, `${name} must be a state(true) or state(false)`);
      else if (name === 'visible') node.visibleBy = value.id;
      else if (name === 'checked' && value.program !== undefined) at(loc, `checked cannot show programFlag("${value.program}"): only the program changes it`);
      else if (name === 'checked' && value.derived) at(loc, 'checked needs a state of its own, not one computed from others');
      else if (name === 'checked') {
        node.checked = value.id;
        if (kind === 'item' && value.choice) node.radio = true;
      }
      else node.enabledBy = value.id;
    }
    if (kind === 'input') {
      if (props.value instanceof State && props.value.program) at(loc, `<input> cannot change programText("${props.value.program.name}")`);
      else if (props.value instanceof State) node.value = props.value.id;
      else if (props.value instanceof Amount) node.number = props.value.flag.id;
      else at(loc, "<input> needs value={…}, a state with a text, e.g. state('')");
      if (vnode.children.length > 0) at(loc, '<input> cannot have children');
    }
    if (props.lines !== undefined) {
      if (kind !== 'input') at(loc, 'lines is only supported on <input>');
      else if (!Number.isInteger(props.lines) || (props.lines as number) < 2) at(loc, '<input> lines must be a whole number of 2 or more, e.g. lines={4}');
      else if (node.number !== undefined) at(loc, '<input> lines needs a state with a text, not a number');
      else node.lines = props.lines as number;
    }
    if (kind === 'group' && props.title === undefined) at(loc, '<group> needs a title');
    if (kind === 'checkbox' && props.checked === undefined) at(loc, '<checkbox> needs checked={…}, a state(true) or state(false)');
    if (kind === 'radio') {
      const value = props.value;
      if (!(props.group instanceof Choice)) at(loc, "<radio> needs group={…}, a choice('…')");
      else if (typeof value !== 'string' || !/^[A-Za-z0-9_.-]+$/.test(value)) at(loc, '<radio> needs value="…", letters, digits, "_", "-" and "."');
      else node.checked = props.group.flag(value).id;
    }
    if (kind === 'option') {
      const value = props.value;
      if (parent !== 'select' || !picking) at(loc, '<option> is only supported in a <select group>');
      else if (typeof value !== 'string' || !/^[A-Za-z0-9_.-]+$/.test(value)) at(loc, '<option> needs value="…", letters, digits, "_", "-" and "."');
      else node.checked = picking.flag(value).id;
      if (vnode.children.some((child) => child instanceof State)) at(loc, '<option> cannot show a state');
    }
    if (kind === 'icon') {
      if (props.src instanceof SvgAsset) node.icon = iconNumber(props.src);
      else at(loc, "<icon> needs src={…}, an imported .svg file (import play from './play.svg')");
      if (props.name !== undefined) at(loc, '<icon> has no "name" attribute: import the .svg file and use src={…}');
      if (vnode.children.length > 0) at(loc, '<icon> cannot have children');
    } else if (props.icon !== undefined) {
      if (kind !== 'button' && !node.row) at(loc, 'icon is only supported on <button> and <radio row>');
      else if (props.icon instanceof SvgAsset) node.icon = iconNumber(props.icon);
      else at(loc, "icon must be an imported .svg file (import play from './play.svg')");
    }
    if (typeof props.title === 'string') node.title = literalOrMessage(props.title);
    else if (props.title instanceof Message || props.title instanceof Raw) node.title = toTextValue(props.title);
    if (props.onClick !== undefined) {
      if (kind !== 'button' && kind !== 'item') at(loc, 'onClick is only supported on <button> and <item>');
      else if (typeof props.onClick === 'function' && 'choose' in props.onClick) {
        const { what, into, filter } = (props.onClick as Chooser).choose;
        if (kind !== 'button' || isLink) at(loc, `choose${what === 'file' ? 'File' : 'Folder'}() is the whole onClick of a <button>`);
        else node.choose = { what, state: into.id, ...(filter === undefined ? {} : { filter: { name: asText(filter.name)!, extensions: [...filter.extensions] } }) };
      } else if (typeof props.onClick === 'function') node.on = { click: handlerFor(props.onClick as Handler) };
      else at(loc, 'onClick must be a function');
    }
    if (node.link !== undefined) node.on = { click: handlerFor(opening(node.link)) };
    if (picks) {
      const options = vnode.children.filter((child): child is VNode => isVNode(child) && child.type === 'option');
      if (props.language !== undefined) at(loc, '<select> has group={…} or the language attribute, not both');
      else if (!(props.group instanceof Choice)) at(loc, "<select> needs group={…}, a choice('…'), or the language attribute");
      else if (vnode.children.length === 0) at(loc, '<select group> needs at least one <option>');
      else if (options.length < vnode.children.length) at(loc, '<select group> can only contain <option> elements');
      else {
        node.select = { group: props.group.id };
        node.children = options.map((option) => toNode(option, false, kind, props.group as Choice));
      }
    } else if (kind === 'select') {
      if (props.language !== true) at(loc, "<select> needs group={…}, a choice('…'), or the language attribute");
      else if (vnode.children.length > 0) at(loc, '<select language> cannot have children: the options are the available languages');
      else if (!input.translateLiterals) at(loc, '<select language> needs an languages/ folder with at least one language file');
      else node.select = { language: true };
    } else if (kind === 'table') {
      node.table = tableOf(vnode, loc);
    } else if (kind === 'progress') {
      node.progress = progressOf(props, vnode.children.length > 0, loc);
    } else if (kind === 'text' || kind === 'button' || kind === 'checkbox' || kind === 'radio' || kind === 'option' || kind === 'item') {
      const states = vnode.children.filter((child): child is State => child instanceof State);
      const messages = vnode.children.filter((child): child is Message => child instanceof Message);
      const raws = vnode.children.filter((child): child is Raw => child instanceof Raw);
      if (vnode.children.some((child) => child instanceof Amount)) {
        at(loc, 'a state that is a number: show it in an <input value={…}>');
      } else if (vnode.children.some((child) => child instanceof Flag)) {
        at(loc, 'a state that is on or off: it cannot be shown as text');
      } else if (vnode.children.some(isVNode)) {
        at(loc, `<${kind}> cannot contain elements${kind === 'button' ? ' (for an icon use <button icon={…}>)' : ''}`);
      } else if (states.length > 0 && states.length < vnode.children.length) {
        at(loc, `<${kind}> cannot mix text and state in v1`);
      } else if (states.length > 0) {
        node.content = { kind: 'state', state: states[0].id };
      } else if (messages.length > 0) {
        if (messages.length === 1 && vnode.children.length === 1) node.content = toTextValue(messages[0]);
        else at(loc, `<${kind}> cannot mix a message with other content in v1`);
      } else if (raws.length > 0) {
        if (vnode.children.length === 1) node.content = toTextValue(raws[0]);
        else at(loc, `<${kind}> cannot mix raw() with other content`);
      } else {
        node.content = literalOrMessage(vnode.children.map(String).join(''));
      }
      if (kind === 'item' && node.content?.kind === 'state') at(loc, '<item> cannot show a state');
    } else if (kind !== 'icon') {
      if (kind === 'steps') {
        if (vnode.children.length === 0) at(loc, '<steps> needs at least one <step>');
        else if (vnode.children.some((child) => !isVNode(child) || child.type !== 'step')) {
          const stray = vnode.children.find((child) => isVNode(child) && child.type !== 'step');
          at((stray && ((stray as VNode).props?.['forge:loc'] as Loc | undefined)) || loc, '<steps> can only contain <step> elements');
        }
      }
      node.children = vnode.children.filter(isVNode).map((child) => toNode(child, false, kind));
      if (kind === 'step' || (kind === 'window' && !node.children.some((child) => child.kind === 'steps'))) {
        const buttons: Node[] = [];
        const collect = (n: Node): void => n.children.forEach((child) => (child.kind === 'button' ? buttons.push(child) : collect(child)));
        collect(node);
        for (const flag of ['primary', 'cancel'] as const) {
          const marked = buttons.filter((button) => button[flag]);
          if (marked.length > 1) at(marked[1].loc, `a <${kind}> can have only one ${flag} button`);
        }
      }
      if (kind === 'window' && node.children.some((child) => child.kind === 'steps')) {
        const stepsNodes = node.children.filter((child) => child.kind === 'steps');
        if (stepsNodes.length > 1) at(stepsNodes[1].loc, 'a <window> can have only one <steps>');
        const other = node.children.find((child) => child.kind !== 'steps' && child.kind !== 'menubar');
        if (other) at(other.loc, 'a <window> with <steps> cannot have other content: put it inside the <step>s');
      }
    }
    if (props.contextMenu !== undefined) {
      const found = expand(props.contextMenu);
      const menu = found[0];
      if (!HOSTS.includes(kind)) at(loc, `contextMenu is only supported on ${HOSTS.map((host) => `<${host}>`).join(', ')}`);
      else if (found.length > 1 || (menu !== undefined && !(isVNode(menu) && menu.type === 'menu'))) at(loc, 'contextMenu takes one <menu>');
      else if (menu !== undefined) {
        const made = toNode(menu as VNode, false);
        const shortcut = (inside: Node): Node | undefined => (inside.shortcut ? inside : inside.children.map(shortcut).find(Boolean));
        const found = shortcut(made);
        if (found) at(found.loc, 'shortcut is only supported in the <menubar>');
        node.children.push(made);
      }
    }
    if (isRoot) enableInGroups(node, []);
    return node;
  };

  const confirmClose = (asks: VNode[]): Node['confirmClose'] => {
    const [ask, extra] = asks;
    const where = (vnode: VNode): Loc => (vnode.props?.['forge:loc'] as Loc | undefined) ?? [0, 0];
    if (extra) at(where(extra), 'the setup <window> can have only one <confirmClose>');
    const yes = asText(ask.props?.yes);
    const no = asText(ask.props?.no);
    const text = ask.children.length === 1 ? asText(ask.children[0]) : undefined;
    if (!yes || !no) at(where(ask), "<confirmClose> needs yes and no, the words of its two buttons, e.g. yes={__('&Yes')}");
    if (!text) at(where(ask), "<confirmClose> needs the question as its only content, e.g. {__('Leave the setup?')}");
    return yes && no && text ? { text, yes, no } : undefined;
  };

  let rendered: unknown;
  try {
    rendered = input.App();
  } catch (error) {
    return { errors: [`${file}: ${(error as Error).message}`] };
  }
  const roots = expand(rendered, true).filter(isVNode);
  if (roots.length !== 1) {
    if (errors.length === 0 || roots.length > 1) errors.push(`${file}: App() must return a single <window> element`);
    return { errors };
  }
  const root = toNode(roots[0], true);
  if (root.kind !== 'window') at(root.loc, 'the root element must be <window>');

  let setup: Node | undefined;
  if (input.setup !== undefined) {
    if (typeof input.setup !== 'function') errors.push(`${file}: setup must be a function that returns a <window>, e.g. export const setup = Setup`);
    else {
      let screens: unknown;
      try {
        screens = (input.setup as () => unknown)();
      } catch (error) {
        return { errors: [`${file}: ${(error as Error).message}`] };
      }
      const found = expand(screens, true).filter(isVNode);
      if (found.length !== 1) errors.push(`${file}: setup() must return a single <window> element`);
      else {
        const window = found[0];
        const asks = window.children.filter((child): child is VNode => isVNode(child) && child.type === 'confirmClose');
        setup = toNode({ ...window, children: window.children.filter((child) => !asks.includes(child as VNode)) }, true);
        if (asks.length > 0) setup.confirmClose = confirmClose(asks);
        if (setup.kind !== 'window' || !setup.children.some((child) => child.kind === 'steps')) at(setup.loc, 'the <window> of setup needs <steps>');
      }
    }
  }

  // A window is part of the app when something opens it, so what a target leaves out stays out.
  const effectsOfNode = (node: Node) => (node.on?.click ? (handlers.find((handler) => handler.id === node.on!.click)?.effects ?? []) : []);
  const windows: { name: string; root: Node }[] = [];
  const asked = new Set<string>();
  const openFrom = (node: Node): void => {
    for (const effect of effectsOfNode(node)) {
      if (effect.op !== 'window' || asked.has(effect.name)) continue;
      asked.add(effect.name);
      const component = input.windows?.[effect.name];
      if (typeof component !== 'function') {
        at(node.loc, `openWindow("${effect.name}"): there is no "${effect.name}" in export const windows`);
        continue;
      }
      if (!/^[a-z][A-Za-z0-9]*$/.test(effect.name)) errors.push(`${file}: the window name "${effect.name}" must be letters and digits, starting with a small letter`);
      const found = expand((component as () => unknown)(), true).filter(isVNode);
      if (found.length !== 1 || found[0].type !== 'window') {
        errors.push(`${file}: windows.${effect.name} must return a single <window> element`);
        continue;
      }
      const window = toNode(found[0], true);
      windows.push({ name: effect.name, root: window });
      openFrom(window);
    }
    node.children.forEach(openFrom);
  };
  openFrom(root);


  // A window shows each value of a choice once (<radio> or <option>), and the value it starts with is one of them.
  const shown = new Set<string>();
  const listed = new Set<string>();  // the choices with a <select>
  for (const window of [root, ...(setup ? [setup] : []), ...windows.map((other) => other.root)]) {
    const here = new Set<string>();
    const collect = (node: Node): void => {
      if ((node.kind === 'radio' || node.kind === 'option') && node.checked !== undefined) {
        const { value } = registeredFlags().find((flag) => flag.id === node.checked)!.choice!;
        if (here.has(node.checked)) at(node.loc, `two ${node.kind === 'option' ? '<radio> or <option>' : '<radio>'} of the same choice with the value "${value}"`);
        here.add(node.checked);
        shown.add(node.checked);
      }
      // A menu shows a value as well as a control does, and the same one as any of them.
      if (node.radio) shown.add(node.checked!);
      if (node.select && 'group' in node.select) listed.add(node.select.group);
      node.children.forEach(collect);
    };
    collect(window);
  }
  // The selection of a table is the only thing that changes its choice, and only its own window hears of it.
  const windowRoots = [root, ...(setup ? [setup] : []), ...windows.map((other) => other.root)];
  const nodesOf = (node: Node): Node[] => [node, ...node.children.flatMap(nodesOf)];
  const tables = new Map<string, { window: Node; values: Set<string | undefined> }>();
  for (const window of windowRoots) {
    for (const node of nodesOf(window)) {
      if (node.table?.group === undefined) continue;
      if (tables.has(node.table.group)) at(node.loc, 'the choice of a <table> has no other control: this one has another <table>');
      tables.set(node.table.group, { window, values: new Set(node.table.rows.map((row) => row.value)) });
    }
  }
  // The states a node asks about: what enables and shows it, and the conditions of its action.
  const askedBy = (node: Node): string[] => [node.enabledBy, node.visibleBy, typeof node.closeToTray === 'string' ? node.closeToTray : undefined, ...effectsOfNode(node).map((effect) => (effect.op === 'when' ? effect.flag : undefined))].filter((id) => id !== undefined);
  const flagById = new Map(registeredFlags().map((flag) => [flag.id, flag]));
  const partsOf = (flag: Flag): Flag[] => (!flag.derived ? [flag] : (flag.derived.op === 'not' ? [flag.derived.of] : flag.derived.of).flatMap(partsOf));
  for (const window of windowRoots) {
    for (const node of nodesOf(window)) {
      const group = node.checked === undefined ? undefined : flagById.get(node.checked)!.choice?.group;
      if (group !== undefined && tables.has(group)) at(node.loc, 'the choice of a <table> has no other control: ask about it with is()');
      for (const id of askedBy(node)) {
        if (partsOf(flagById.get(id)!).some((part) => part.choice && tables.has(part.choice.group) && tables.get(part.choice.group)!.window !== window)) {
          at(node.loc, 'the selection of a <table> is only known in its own window');
        }
      }
    }
  }

  // Each list of the program has one selection, so one table; and nothing of it runs in the screens of setup.
  const fedTables = new Set<string>();
  for (const node of windowRoots.flatMap(nodesOf)) {
    const name = node.table?.program;
    if (name === undefined) continue;
    if (fedTables.has(name)) at(node.loc, `the rows "${name}" are shown by two <table>`);
    fedTables.add(name);
  }
  const programStates = new Set<string | undefined>(registeredStates().filter((state) => state.program).map((state) => state.id));
  for (const node of setup ? nodesOf(setup) : []) {
    const uses = node.table?.program !== undefined || effectsOfNode(node).some((effect) => effect.op === 'call') || askedBy(node).some((id) => partsOf(flagById.get(id)!).some((part) => part.program !== undefined)) || [node.content, node.count].some((binding) => binding?.kind === 'state' && programStates.has(binding.state));
    if (uses) at(node.loc, 'the program does not run in the screens of setup');
  }

  for (const made of registeredChoices()) {
    const values = [...made.values];
    if (made.install) continue;
    const table = tables.get(made.id);
    if (table) {
      for (const [value] of values) if (value !== made.initial && !table.values.has(value)) errors.push(`${file}: is(…, "${value}"): no <row> has that value`);
      continue;
    }
    if (values.length === 0) continue;
    const controls = listed.has(made.id) ? '<radio> or <option>' : '<radio>';
    for (const [value, flag] of values) if (!shown.has(flag.id) && value !== made.initial) errors.push(`${file}: is(…, "${value}"): no ${controls} has that value`);
    if (!shown.has(made.values.get(made.initial)?.id ?? '')) errors.push(`${file}: choice "${made.save ?? made.id}": no ${controls} has the value "${made.initial}" it starts with`);
  }

  // Only a window of export const windows keeps changes back: elsewhere nothing is ever unsaved.
  const waiting = registeredFlags().find((flag) => flag.unsaved);
  if (waiting) {
    const waits = (id: string | undefined): boolean => {
      const made = registeredFlags().find((flag) => flag.id === id)?.derived;
      return id === waiting.id || (made !== undefined && (made.op === 'not' ? [made.of] : made.of).some((flag) => waits(flag.id)));
    };
    const uses = (node: Node): Node | undefined => (askedBy(node).some(waits) ? node : node.children.map(uses).find(Boolean));
    for (const window of [root, ...(setup ? [setup] : [])]) {
      const found = uses(window);
      if (found) at(found.loc, 'unsaved() only works in a window of export const windows');
    }
    if (![...registeredFlags(), ...registeredStates()].some((made) => made.save !== undefined)) errors.push(`${file}: unsaved() needs a state with save`);
  }

  const commandNavigates = (id: string) => handlers.find((handler) => handler.id === id)?.effects.some((effect) => effect.op === 'go');
  const commands: Ir['commands'] = [];
  for (const [flag, command] of Object.entries(input.commands ?? {})) {
    if (!flag.startsWith('--')) errors.push(`${file}: command "${flag}" must start with "--"`);
    else if (RESERVED_FLAGS.includes(flag) || flag.startsWith('--forge-')) errors.push(`${file}: command "${flag}" is reserved`);
    else {
      const handler = handlerFor(command.run);
      if (handlers.find((made) => made.id === handler)?.effects.some((effect) => effect.op === 'call' || effect.op === 'when')) errors.push(`${file}: command "${flag}" cannot use call() or when(): they need the window`);
      if (commandNavigates(handler)) errors.push(`${file}: command "${flag}" cannot navigate between steps`);
      commands.push({ flag, description: toTextValue(command.description), handler });
    }
  }

  // Each window has its own steps, and only the screens of setup can end it.
  const effectsOf = (node: Node) => (node.on?.click ? (handlers.find((handler) => handler.id === node.on!.click)?.effects ?? []) : []);
  const checkWindow = (window: Node, isSetup: boolean, own = false) => {
    const stepIds = new Set<string>();
    const collectSteps = (node: Node) => {
      if (node.kind === 'step') stepIds.add(node.id);
      node.children.forEach(collectSteps);
    };
    collectSteps(window);
    const hasSteps = window.children.some((child) => child.kind === 'steps');
    const checkEffects = (node: Node) => {
      for (const effect of effectsOf(node)) {
        if (!isSetup && (effect.op === 'install' || effect.op === 'uninstall')) at(node.loc, 'install and uninstall only work in the screens of setup');
        if (!isSetup && (effect.op === 'finish' || effect.op === 'open-app')) at(node.loc, 'finish and openWithoutInstalling only work in the screens of setup');
        if (!own && (effect.op === 'close' || effect.op === 'save')) at(node.loc, 'closeWindow and saveSettings only work in a window of export const windows');
        if (isSetup && effect.op === 'window') at(node.loc, 'openWindow does not work in the screens of setup');
        if (effect.op !== 'go') continue;
        if (!hasSteps) at(node.loc, 'navigation (next, back, goTo) needs a <steps> in the <window>');
        else if (typeof effect.to === 'object' && !stepIds.has(effect.to.step)) at(node.loc, `goTo("${effect.to.step}"): there is no <step id="${effect.to.step}">`);
      }
      node.children.forEach(checkEffects);
    };
    checkEffects(window);
  };
  checkWindow(root, false);
  if (setup) checkWindow(setup, true);
  checkInstallation(setup, [root, ...windows.map((window) => window.root)]);
  for (const window of windows) {
    if (window.root.children.some((child) => child.kind === 'steps')) at(window.root.loc, `windows.${window.name} cannot have <steps> yet`);
    checkWindow(window.root, false, true);
  }

  // What is about the installation is only there in the screens of setup.
  function checkInstallation(screens: Node | undefined, others: Node[]): void {
    const flagsById = new Map(registeredFlags().map((flag) => [flag.id, flag]));
    const texts = new Map(registeredStates().map((state) => [state.id, state.install]));
    const rolesOf = (flag: Flag): (string | undefined)[] => (!flag.derived ? [flag.install] : (flag.derived.op === 'not' ? [flag.derived.of] : flag.derived.of).flatMap(rolesOf));
    for (const node of others.flatMap(nodesOf)) {
      if (node.kind === 'step' && node.for) at(node.loc, 'for is only supported on a <step> of the setup');
      const roles = [node.enabledBy, node.visibleBy, node.checked].flatMap((id) => (id === undefined ? [] : rolesOf(flagsById.get(id)!)));
      for (const value of [node.content, node.count]) if (value?.kind === 'state') roles.push(texts.get(value.state));
      if (node.value !== undefined) roles.push(texts.get(node.value));
      if (roles.some((role) => role === 'status' || role === 'error' || role === 'installedVersion')) at(node.loc, 'installStatus(), installError() and installedVersion() only work in the screens of setup');
      else if (roles.some(Boolean)) at(node.loc, 'a state with install only works in the screens of setup');
    }
    if (!screens) return;
    const folder = registeredStates().find((state) => state.install === 'folder');
    if (folder && !nodesOf(screens).some((node) => node.value === folder.id)) errors.push(`${file}: the install folder needs an <input value={…}> in the screens of setup`);
    const steps = screens.children.find((child) => child.kind === 'steps')?.children ?? [];
    for (const [i, step] of steps.entries()) {
      if (step.for && steps.findIndex((other) => other.for === step.for) !== i) at(step.loc, `only one <step for="${step.for}">`);
      for (const effect of nodesOf(step).flatMap(effectsOfNode)) {
        if (effect.op !== 'go' || typeof effect.to !== 'string') continue;
        const to = steps[i + (effect.to === 'next' ? 1 : -1)];
        if (to && to.for !== step.for) at(step.loc, 'next() and back() stay among steps with the same for: use goTo()');
      }
    }
    if (steps[0]?.for) at(screens.loc, 'the setup needs a <step> without for first: the one of the first installation');
  }

  const barsIn = (node: Node): Node[] => [...(node.kind === 'menubar' ? [node] : []), ...node.children.flatMap(barsIn)];
  const bars = barsIn(root);
  if (bars.length > 1) at(bars[1].loc, 'the <window> can have only one <menubar>');
  if (bars.length > 0 && root.children.some((child) => child.kind === 'steps')) at(bars[0].loc, 'a <window> with <steps> cannot have a <menubar>');
  for (const other of [...(setup ? [setup] : []), ...windows.map((window) => window.root)]) {
    for (const found of barsIn(other)) at(found.loc, "<menubar> is a direct child of the app's <window>");
  }
  const trays = nodesOf(root).filter((node) => node.kind === 'tray');
  if (trays.length > 1) at(trays[1].loc, 'the <window> can have only one <tray>');
  if (trays.length > 0 && root.children.some((child) => child.kind === 'steps')) at(trays[0].loc, 'a <window> with <steps> cannot have a <tray>');
  for (const other of [...(setup ? [setup] : []), ...windows.map((window) => window.root)]) {
    for (const found of nodesOf(other).filter((node) => node.kind === 'tray')) at(found.loc, "<tray> is a direct child of the app's <window>");
  }
  const inTray = new Set(trays.flatMap(nodesOf));
  for (const node of windowRoots.flatMap(nodesOf)) {
    if (node.role === 'show' && !inTray.has(node)) at(node.loc, 'role="show" is only supported in a <tray>');
  }
  for (const node of inTray) {
    if (node.shortcut) at(node.loc, 'shortcut is only supported in the <menubar>');
    if (node.role && node.role !== 'show') at(node.loc, 'in a <tray>, role must be "show"');
  }
  for (const tray of trays) {
    if (tray.closeToTray === undefined) continue;
    const items = nodesOf(tray);
    if (!items.some((node) => node.role === 'show')) at(tray.loc, 'closing to the tray needs an <item role="show">: a click on the icon only opens the menu on some desktops');
    if (!items.some((node) => effectsOfNode(node).some((effect) => effect.op === 'quit'))) at(tray.loc, 'closing to the tray needs an <item onClick={quit}>, so that the app can be left');
  }
  const used = new Set<string>();
  const roles = new Set<string>();
  // macOS gives Preferences and Quit its own shortcuts, whatever theirs say (see macMenus).
  const onMac = { preferences: { ctrl: true as const, key: ',' }, quit: { ctrl: true as const, key: 'Q' } };
  const shortcutsIn = (node: Node): void => {
    if (node.role) {
      if (roles.has(node.role)) at(node.loc, `two <item> with role="${node.role}"`);
      roles.add(node.role);
    }
    const shortcut = target === 'macos' && node.role && node.role !== 'about' ? onMac[node.role] : node.shortcut;
    if (shortcut) {
      const { ctrl, alt, shift, key } = shortcut as Shortcut;
      const text = [ctrl && 'Ctrl', alt && 'Alt', shift && 'Shift', key].filter(Boolean).join('+');
      if (used.has(text)) at(node.loc, `the shortcut "${text}" is used twice`);
      used.add(text);
    }
    node.children.forEach(shortcutsIn);
  };
  bars.forEach(shortcutsIn);

  // What a system starts with is what the program says; only the preview has something to show in its place.
  const preview = target === 'web';
  const calls = [...new Set(handlers.flatMap((handler) => handler.effects.flatMap((effect) => (effect.op === 'call' ? [effect.name] : []))))].sort();
  const rows = registeredRows().map(({ name, onPick }) => ({ name, ...(onPick === undefined ? {} : { onPick }) }));
  const programmed = rows.length > 0 || calls.length > 0 || programStates.size > 0 || registeredFlags().some((flag) => flag.program !== undefined);
  const initialOf = (flag: Flag): boolean => {
    if (flag.program !== undefined) return preview && flag.preview === true;
    if (!flag.derived) return flag.initial;
    return flag.derived.op === 'not' ? !initialOf(flag.derived.of) : flag.derived.of.every(initialOf);
  };
  const ir: Ir = {
    irVersion: 2,
    app: input.app,
    root,
    ...(setup ? { setup } : {}),
    ...(windows.length > 0 ? { windows } : {}),
    states: registeredStates().map((s) => ({ id: s.id, initial: (preview && s.preview) || s.initial, ...(s.save === undefined ? {} : { save: s.save }), ...(s.program ? { program: s.program } : {}), ...(s.install ? { install: s.install } : {}) })),
    ...(registeredFlags().length > 0 ? { flags: registeredFlags().map((f) => ({ id: f.id, initial: initialOf(f), ...(f.save === undefined ? {} : { save: f.save }), ...(f.autostart ? { autostart: true as const } : {}), ...(f.associate ? { associate: true as const } : {}), ...(f.install ? { install: f.install } : {}), ...(f.choice ? { choice: f.choice } : {}), ...(f.number ? { number: f.number } : {}), ...(f.program === undefined ? {} : { program: f.program }), ...(f.unsaved ? { unsaved: true as const } : {}), ...(f.derived ? { derived: f.derived.op === 'not' ? { op: 'not' as const, of: f.derived.of.id } : { op: 'all' as const, of: f.derived.of.map((flag) => flag.id) } } : {}) })) } : {}),
    ...(programmed ? { program: { rows, calls } } : {}),
    messages: [],
    handlers,
    commands,
  };
  ir.messages = collectMessages(ir);
  errors.push(...messageConflicts(ir).map((message) => `${file}: ${message}`));

  if (errors.length > 0) return { errors };
  return { ir, errors, icons };
}

import { languageName } from '../i18n/names.ts';
import { textOf } from '../ir/text.ts';
import { plainText } from '../i18n/mnemonic.ts';
import type { Ir, Node, Style, TextValue, MessageText } from '../ir/types.ts';
import { iconSvg } from './icon-svg.ts';
import { BUTTON_ICON_SIZE, ICON_SIZE, TABLE_HEIGHT, TABLE_WIDTH, followSides, menuEntries } from '../gen/layout.ts';
import type { MenuEntry, MenuItem } from '../gen/layout.ts';
import { CLIENT_SOURCE, forgeMarkText } from './i18n-client.ts';
import { PHYSICAL_UNSET } from '../css/logical.ts';

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (text: string): string => text.replace(/[&<>"']/g, (c) => ESCAPES[c]);

/** JSON that is safe inside <script>: no `<`, `>`, `&` or line separators can appear in it. */
const safeJson = (value: unknown): string =>
  JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

const UNITLESS = new Set(['flex', 'fontWeight']);
const KEYWORDS: Record<string, string> = {
  start: 'flex-start', end: 'flex-end', between: 'space-between', around: 'space-around', evenly: 'space-evenly',
};
const SAFE_VALUE = /^[#\w .%,()-]+$/;

const cssName = (key: string): string => key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());

// `start` and `end` of align-items and justify-content are flex-start and flex-end; text-align has them as they are.
const FLEX_ALIGNMENT = new Set(['alignItems', 'justifyContent']);

// The system colors, as CSS names them.
const CSS_COLORS: Record<string, string> = { window: 'light-dark(#f0f0f0,#202020)', field: 'light-dark(#fff,#2b2b2b)', text: 'CanvasText', 'muted-text': 'GrayText', line: 'color-mix(in srgb, CanvasText 20%, transparent)' };

function cssValue(key: string, value: string | number | number[]): string | undefined {
  if (typeof value === 'string' && value.startsWith('system:')) return CSS_COLORS[value.slice(7)];
  let out: string;
  if (Array.isArray(value)) out = value.map((n) => `${n}px`).join(' ');
  else if (typeof value === 'number') out = UNITLESS.has(key) ? String(value) : `${value}px`;
  else out = (FLEX_ALIGNMENT.has(key) ? KEYWORDS[value] : undefined) ?? value;
  return SAFE_VALUE.test(out) ? out : undefined;
}

// The preview is plain HTML in the browser: the app window's own size (width, height, flex) is ignored and
// the root fills the whole page, so @media and the layout follow the real viewport.
const WINDOW_IGNORED = new Set(['width', 'height', 'flex']);

function styleAttr(kind: Node['kind'], style: Style, fill = 'min-height:100vh'): string {
  const decls: string[] = [];
  if (kind === 'window' || kind === 'view' || kind === 'step' || kind === 'group') {
    decls.push('display:flex');
    if (style.flexDirection === undefined) decls.push('flex-direction:column');
  }
  if (kind === 'step') decls.push('flex:1 1 auto');
  decls.push(...declarations(kind, style));
  if (kind === 'window') decls.push('width:100%', fill, 'box-sizing:border-box');
  return decls.length ? ` style="${esc(decls.join(';'))}"` : '';
}

const SIDES = ['top', 'right', 'bottom', 'left'];
// The specificity of an id alone, so that source order decides against the @media rules.
const RTL = ':where([dir="rtl"])';
const LTR = ':where(html:not([dir="rtl"]))';

// Declarations for the entries of a style that are valid CSS; the app window's own size is dropped.
function declarations(kind: Node['kind'], style: Style, suffix = ''): string[] {
  const out: string[] = [];
  for (const [key, value] of Object.entries(style)) {
    if (value === undefined || !/^[a-zA-Z]+$/.test(key) || key === 'paddingRtl' || key === 'overflow' || (kind === 'window' && WINDOW_IGNORED.has(key))) continue;
    // A variant may set some sides of the padding only.
    if (key === 'padding' && Array.isArray(value) && value.includes(PHYSICAL_UNSET)) {
      SIDES.forEach((side, i) => {
        if (value[i] !== PHYSICAL_UNSET) out.push(`padding-${side}:${value[i]}px${suffix}`);
      });
      continue;
    }
    const css = cssValue(key, value);
    if (css !== undefined) out.push(`${cssName(key)}:${css}${suffix}`);
  }
  return out;
}

const QUERY_FEATURES = [['minWidth', 'min-width'], ['maxWidth', 'max-width'], ['minHeight', 'min-height'], ['maxHeight', 'max-height']] as const;

// @media variants as real CSS: the browser's viewport drives them. The base style is inline, so they use !important;
// they keep their order, so a later variant still wins over an earlier one. A padding that differs in a right-to-left
// window is a rule for dir=rtl, repeated after each variant that sets padding.
function mediaCss(node: Node): string {
  const selector = isLanguage(node) ? '#forge-lang' : `#${node.id}`;
  const mirrored = [node.style, ...(node.variants ?? []).map((variant) => variant.style)].some((style) => style.paddingRtl !== undefined);
  const rtlRule = (style: Style): string =>
    mirrored && style.padding !== undefined ? `${RTL} ${selector}{${declarations(node.kind, { padding: style.paddingRtl ?? style.padding }, '!important').join(';')}}` : '';
  const own = (node.variants ?? []).flatMap((variant) => {
    const style = node.kind === 'icon' ? followSides(variant.style, node.style) : variant.style;
    // In a box whose padding depends on the direction, each direction has its own padding rule.
    const decls = declarations(node.kind, mirrored ? { ...style, padding: undefined } : style, '!important');
    const ltr = mirrored && style.padding !== undefined ? `${LTR} ${selector}{${declarations(node.kind, { padding: style.padding }, '!important').join(';')}}` : '';
    const query = QUERY_FEATURES.filter(([key]) => variant.query[key] !== undefined).map(([key, name]) => `(${name}:${variant.query[key]}px)`);
    const rtl = rtlRule(variant.style);
    const block = (rule: string) => `@media ${query.join(' and ')}{${rule}}`;
    return [decls.length === 0 ? '' : block(`${selector}{${decls.join(';')}}`), ltr === '' ? '' : block(ltr), rtl === '' ? '' : block(rtl)];
  });
  return rtlRule(node.style) + own.join('') + node.children.map(mediaCss).join('');
}

function languageOptions(languages: string[], auto: boolean): string {
  return (auto ? ['<option value="auto">Auto</option>'] : [])
    .concat('<option value="en">English</option>', languages.map((tag) => `<option value="${esc(tag)}">${esc(languageName(tag))}</option>`))
    .join('');
}

function hasSteps(node: Node): boolean {
  return node.kind === 'steps' || node.children.some(hasSteps);
}

const isLanguage = (node: Node): boolean => node.select !== undefined && 'language' in node.select;

function hasLanguageSelect(node: Node): boolean {
  return isLanguage(node) || node.children.some(hasLanguageSelect);
}

/** Collects the message texts the script re-renders; the index in the list is the data-msg-key. */
type Texts = TextValue[];

// The size an icon has without CSS (see layoutOf): the side that is set, for both.
function iconSize(style: Style): [number, number] {
  const width = typeof style.width === 'number' ? style.width : undefined;
  const height = typeof style.height === 'number' ? style.height : undefined;
  return [width ?? height ?? ICON_SIZE, height ?? width ?? ICON_SIZE];
}

function msgKey(value: TextValue, texts: Texts): string {
  if (value.kind !== 'message') return '';
  texts.push(value);
  return ` data-msg-key="${texts.length - 1}"`;
}

// `popups` are the context menus, rendered after the window: nothing around their element may hide or click them.
type Page = { ir: Ir; texts: Texts; languages: string[]; gradients: { next: number }; popups: string[]; inPopup?: boolean; fill?: string };

const MENUBAR_HEIGHT = 28;

// The text of a menu or an item, with its shortcut letter underlined.
function menuLabel(value: TextValue, texts: Texts): string {
  if (value.kind !== 'message') return `<span>${esc(value.value)}</span>`;
  return `<span${msgKey(value, texts)} data-mnemonic>${esc(markedText(value)).replace(/\u0001(.+?)\u0002/u, '<u>$1</u>')}</span>`;
}

function menuItem(item: MenuItem, page: Page): string {
  const { ir, texts } = page;
  const flag = item.checked === undefined ? undefined : ir.flags!.find((other) => other.id === item.checked)!;
  const role = flag ? (item.radio ? 'menuitemradio' : 'menuitemcheckbox') : 'menuitem';
  const mark = flag ? ` data-mark="${esc(flag.id)}" aria-checked="${flag.initial}"` : '';
  const { ctrl, alt, shift, key } = item.shortcut ?? {};
  const keys = item.shortcut ? [ctrl && 'Ctrl', alt && 'Alt', shift && 'Shift', key].filter(Boolean).join('+') : '';
  const inside = `<span data-tick></span>${menuLabel(item.text, texts)}${keys && `<span data-keys>${esc(keys)}</span>`}`;
  const attrs = ` id="${esc(item.id)}" data-menu-item role="${role}"`;
  const off = item.enabledBy !== undefined && !ir.flags!.find((other) => other.id === item.enabledBy)!.initial;
  if (item.link !== undefined) return `<a${attrs} href="${esc(item.link)}" target="_blank" rel="noopener noreferrer">${inside}</a>`;
  const click = item.handler === undefined ? '' : ` data-click="${esc(item.handler)}"`;
  const enabled = item.enabledBy === undefined ? '' : ` data-enabled="${esc(item.enabledBy)}"${off ? ' disabled' : ''}`;
  return `<button type="button"${attrs}${click}${mark}${keys && ` data-shortcut="${esc(keys)}"`}${enabled}>${inside}</button>`;
}

// `path` lists the menus around the entries: they stay open when one of these opens.
function menuList(entries: MenuEntry[], page: Page, path: string[]): string {
  return entries.map((entry) => {
    if (entry.kind === 'separator') return '<hr>';
    if (entry.kind === 'item') return menuItem(entry, page);
    const id = esc(entry.id);
    const own = [...path, id];
    return `<div data-menu><button type="button" id="${id}" data-menu-title="${id}" aria-haspopup="true">${path.length > 0 || page.inPopup ? '<span data-tick></span>' : ''}${menuLabel(entry.title, page.texts)}</button><div data-menu-list="${id}" data-path="${own.join(' ')}" role="menu" hidden>${menuList(entry.items, page, own)}</div></div>`;
  }).join('');
}

// enabled={…}: the flag a control depends on, disabled from the start when it is off.
function enabledBy(ir: Ir, node: Node): string {
  if (node.enabledBy === undefined) return '';
  const on = ir.flags!.find((flag) => flag.id === node.enabledBy)!.initial;
  return ` data-enabled="${esc(node.enabledBy)}"${on ? '' : ' disabled'}`;
}

// The attribute that ties an element to its context menu, which is kept for the end of the page.
function contextMenu(node: Node, page: Page): string {
  const menu = node.kind === 'menu' || node.kind === 'menubar' || node.kind === 'tray' ? undefined : node.children.find((child) => child.kind === 'menu');
  const entries = menu ? menuEntries(menu) : [];
  if (entries.length === 0) return '';
  page.popups.push(`<div data-context="${esc(node.id)}" role="menu" hidden>${menuList(entries, { ...page, inPopup: true }, [])}</div>`);
  return ` data-contextmenu="${esc(node.id)}"`;
}

// The wrapper scrolls; the rows can be picked, one at a time.
function renderTable(node: Node, attrs: string, style: string, page: Page): string {
  const { group, picked, columns, rows, program } = node.table!;
  const selectable = group !== undefined || program !== undefined;
  const align = (i: number): string => (columns[i].align ? ` style="text-align:${columns[i].align}"` : '');
  const cols = columns.map((column) => `<col style="width:${column.width}px">`).join('');
  const titled = columns.some((column) => shown(column.title) !== '');
  const head = titled ? `<thead><tr>${columns.map((column, i) => `<th${msgKey(column.title, page.texts)}${align(i)}>${esc(shown(column.title))}</th>`).join('')}</tr></thead>` : '';
  const first = Math.max(0, rows.findIndex((row) => group !== undefined && row.value === picked));
  const body = rows.map((row, r) => {
    const value = !selectable ? '' : `${group === undefined ? '' : ` data-pick="${esc(group)}"`} data-value="${esc(row.value!)}"`;
    const selected = group !== undefined && row.value === picked;
    const cells = row.cells.map((cell, i) => `<td${msgKey(cell, page.texts)}${align(i)}>${esc(shown(cell))}</td>`).join('');
    if (!selectable) return `<tr>${cells}</tr>`;
    return `<tr data-table-row="${esc(node.id)}"${value} aria-selected="${selected}" tabindex="${r === first ? 0 : -1}">${cells}</tr>`;
  }).join('');
  const width = columns.reduce((sum, column) => sum + column.width, 0);
  return `<div${attrs} data-table${style}><table style="width:${width}px"><colgroup>${cols}</colgroup>${head}<tbody>${body}</tbody></table></div>`;
}

function renderNode(node: Node, page: Page, hiddenStep = false): string {
  const { ir, texts, languages } = page;
  // The preview downloads nothing, so what shows only after a failure stays hidden.
  const attrs = ` id="${esc(node.id)}"` + (node.classes.length ? ` class="${esc(node.classes.join(' '))}"` : '') + (node.visibleBy === undefined ? '' : ` data-visible="${esc(node.visibleBy)}"${ir.flags!.find((flag) => flag.id === node.visibleBy)!.initial ? '' : ' hidden'}`) + (node.when ? ` data-${node.when} hidden` : '') + (node.style.overflow === 'scroll' ? ' data-scroll' : '') + contextMenu(node, page);
  let text = '';
  let bound = '';
  if (node.content && node.content.kind !== 'state') {
    bound = msgKey(node.content, texts);
    // A button shows its shortcut letter underlined.
    if (node.kind === 'button' && node.content.kind === 'message') {
      text = esc(markedText(node.content)).replace(/\u0001(.+?)\u0002/u, '<u>$1</u>');
      bound += ' data-mnemonic';
    } else text = esc(shown(node.content));
  }
  else if (node.content?.kind === 'state') {
    const stateId = node.content.state;
    bound = ` data-state="${esc(stateId)}"`;
    const initial = ir.states.find((s) => s.id === stateId)?.initial;
    text = esc(initial ? shown(initial) : '');
  }
  const style = styleAttr(node.kind, node.style, page.fill);
  const children = node.children.filter((child) => child.kind !== 'menu' && child.kind !== 'menubar' && child.kind !== 'tray').map((child, index) => renderNode(child, page, node.kind === 'steps' && index > 0)).join('');
  switch (node.kind) {
    case 'icon':
      return iconSvg(ir.icons![node.icon!], attrs + style, iconSize(node.style), page.gradients);
    case 'steps':
      return `<div${attrs} style="display:contents">${children}</div>`;
    case 'step':
      return `<div${attrs} data-step="${esc(node.id)}"${hiddenStep ? ' hidden' : ''}${style}>${children}</div>`;
    case 'text':
      return `<div${attrs}${bound}${style}>${text}</div>`;
    case 'select': {
      if (node.select && 'group' in node.select) {
        const flags = node.children.map((option) => ir.flags!.find((flag) => flag.id === option.checked)!);
        const save = flags[0].save;
        const options = node.children.map((option, i) => `<option value="${esc(flags[i].choice!.value)}"${msgKey(option.content as TextValue, texts)}${flags[i].initial ? ' selected' : ''}>${esc(shown(option.content as TextValue))}</option>`).join('');
        return `<select${attrs} data-select="${esc(node.select.group)}"${save === undefined ? '' : ` data-save="${esc(save)}"`}${enabledBy(ir, node)}${style}>${options}</select>`;
      }
      // The language dropdown: English plus one option per available pack; the script wires it up by id.
      const options = languageOptions(languages, false);
      return `<select id="forge-lang"${node.classes.length ? ` class="${esc(node.classes.join(' '))}"` : ''}${style}>${options}</select>`;
    }
    case 'table':
      return renderTable(node, attrs, style, page);
    case 'progress': {
      // value/max like HTML; no value attribute = indeterminate. A language-download bar starts hidden and the script shows it.
      const { value, max = 1, source } = node.progress ?? {};
      const extra = (value !== undefined ? ` value="${value}"` : '') + ` max="${max}"`;
      const bound = source === 'language-download' ? ' data-source="language-download" hidden' : '';
      return `<progress${attrs}${bound}${extra}${style}></progress>`;
    }
    case 'group':
      return `<fieldset${attrs}${style}><legend${msgKey(node.title!, texts)}>${esc(shown(node.title!))}</legend>${children}</fieldset>`;
    case 'input': {
      if (node.number !== undefined) {
        const { save, number } = ir.flags!.find((flag) => flag.id === node.number)!;
        return `<input type="text" inputmode="numeric"${attrs} data-number="${esc(node.number)}" data-min="${number!.min}" data-max="${number!.max}"${save === undefined ? '' : ` data-save="${esc(save)}"`} value="${number!.initial}"${enabledBy(ir, node)}${style}>`;
      }
      const initial = ir.states.find((s) => s.id === node.value)!.initial;
      // The browser drops one line break right after <textarea>: this one, not one of the text.
      if (node.lines !== undefined) return `<textarea${attrs} data-field="${esc(node.value!)}" rows="${node.lines}"${enabledBy(ir, node)}${style}>\n${esc(shown(initial))}</textarea>`;
      return `<input type="text"${attrs} data-field="${esc(node.value!)}"${enabledBy(ir, node)} value="${esc(shown(initial))}"${style}>`;
    }
    case 'checkbox':
    case 'radio': {
      const { initial, save, choice } = ir.flags!.find((flag) => flag.id === node.checked)!;
      const type = choice ? `type="radio" name="${esc(choice.group)}"` : 'type="checkbox"';
      const value = choice ? ` data-value="${esc(choice.value)}"` : '';
      if (node.row) {
        // Still a radio, for the keyboard and for who reads the screen: only the circle is not drawn.
        const drawing = node.icon === undefined ? '' : iconSvg(ir.icons![node.icon], '', [BUTTON_ICON_SIZE, BUTTON_ICON_SIZE], page.gradients);
        let count = '';
        if (node.count?.kind === 'state') {
          const id = node.count.state;
          count = `<span data-count data-state="${esc(id)}">${esc(shown(ir.states.find((s) => s.id === id)!.initial))}</span>`;
        } else if (node.count) count = `<span data-count${msgKey(node.count, texts)}>${esc(shown(node.count))}</span>`;
        return `<label${attrs} data-row${style}><input ${type} data-flag="${esc(node.checked!)}"${value}${save === undefined ? '' : ` data-save="${esc(save)}"`}${enabledBy(ir, node)}${initial ? ' checked' : ''}> ${drawing}<span${bound}>${text}</span>${count}</label>`;
      }
      return `<label${attrs}${style}><input ${type} data-flag="${esc(node.checked!)}"${value}${save === undefined ? '' : ` data-save="${esc(save)}"`}${enabledBy(ir, node)}${initial ? ' checked' : ''}> <span${bound}>${text}</span></label>`;
    }
    case 'button': {
      if (node.link !== undefined) return `<a${attrs} href="${esc(node.link)}" target="_blank" rel="noopener noreferrer"${bound}${style}>${text}</a>`;
      // The system's dialog is stood in for by a prompt: a browser does not tell the path of what is picked.
      const { what, state, filter } = node.choose ?? {};
      const choose = node.choose ? ` data-choose="${esc(state!)}" data-what="${what}"${filter ? ` data-filter="${esc(`${shown(filter.name)} (${filter.extensions.map((extension) => `.${extension}`).join(', ')})`)}"` : ''}` : '';
      const click = node.on?.click ? ` data-click="${esc(node.on.click)}"` : choose;
      const waits = node.disabledDuringDownload ? ' data-waits-download' : '';
      const marks = (node.primary ? ' data-primary' : '') + (node.cancel ? ' data-cancel' : '') + (node.shield ? ' data-shield' : '') + enabledBy(ir, node);
      if (node.icon === undefined) return `<button type="button"${attrs}${bound}${click}${waits}${marks}${style}>${text}</button>`;
      // The text has an element of its own: the script replaces the content of what is bound.
      const icon = iconSvg(ir.icons![node.icon], '', [BUTTON_ICON_SIZE, BUTTON_ICON_SIZE], page.gradients);
      const label = text === '' && bound === '' ? '' : `<span${bound}>${text}</span>`;
      return `<button type="button"${attrs}${click}${waits}${marks} data-icon-button${style}>${icon}${label}</button>`;
    }
    default:
      return `<div${attrs}${style}>${children}</div>`;
  }
}

const RELOAD = `try{new EventSource('/events').onmessage=function(e){if(e.data==='reload')location.reload();};}catch(e){}`;

// Light and dark follow the system, or ?theme=light|dark; the app's own CSS colours are left as authored.
const CSS = `:root{color-scheme:light dark}
progress[hidden]{display:none}
button[data-icon-button]{display:inline-flex;align-items:center;justify-content:center;gap:6px}
svg{flex-shrink:0}
button[data-primary]{outline:2px solid #0a84ff;outline-offset:-1px}
[data-step][hidden]{display:none!important}\n[data-visible][hidden]{display:none!important}
[data-language-failed][hidden]{display:none!important}
[data-language-downloading][hidden]{display:none!important}
#forge-notice{padding:8px 16px;font-size:13px;background:#fff3cd;color:#533f03}
body{margin:0;padding:0;font-family:system-ui,sans-serif;background:light-dark(#f0f0f0,#202020);color:light-dark(#222,#f2f2f7)}
h1.forge-errors{color:light-dark(#b00020,#ff6b81)}
#forge-tools{padding:16px;font-size:13px}
#forge-cli{max-width:480px}
#forge-cli button{margin:0 8px 8px 0}
#forge-cli-out{white-space:pre-wrap;font-family:ui-monospace,monospace;background:light-dark(#111,#000);color:light-dark(#8f8,#9f9);padding:8px;min-height:1em}`;

// Only in the pages that have them.
const ROW_CSS = `
[data-row]{display:flex;align-items:center;gap:6px;padding:4px 8px;border-radius:4px;position:relative}
[data-row] input{position:absolute;opacity:0;width:1px;height:1px;margin:0}
[data-row]:has(input:checked){background:#0a64d8;color:#fff}
[data-row]:has(input:focus-visible){outline:2px solid #0a84ff;outline-offset:1px}
[data-row]:has(input:disabled){opacity:.5}
[data-row] [data-count]{margin-inline-start:auto;opacity:.65}`;
// Its size does not come from its rows (see TABLE_HEIGHT). :where lets the app's own CSS win.
const TABLE_CSS = `
:where([data-table]){contain:size;contain-intrinsic-size:${TABLE_WIDTH}px ${TABLE_HEIGHT}px;min-width:0;min-height:0}
[data-table]{overflow:auto;background:light-dark(#fff,#2b2b2b);font-size:13px}
[data-table] table{table-layout:fixed;border-collapse:collapse}
[data-table] th,[data-table] td{padding:2px 6px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;text-align:start}
[data-table] th{position:sticky;top:0;height:20px;font-weight:normal;background:light-dark(#f0f0f0,#202020)}
[data-table] tr[aria-selected=true]{background:#0a64d8;color:#fff}
div:has([data-table]),fieldset:has([data-table]){min-height:0;min-width:0}`;
// A view that scrolls needs a window of a fixed height, and every box around it free to be smaller than its content.
const SCROLL_CSS = `
[data-scroll]{overflow:hidden auto;min-height:0}
[data-scroll]>*{flex-shrink:0}
div:has([data-scroll]),fieldset:has([data-scroll]){min-height:0}`;
const MENU_CSS = `
[data-menubar]{display:flex;align-items:stretch;height:${MENUBAR_HEIGHT}px;box-sizing:border-box;padding:0 4px;font-size:13px;background:light-dark(#f8f8f8,#2b2b2b);border-bottom:1px solid #8884}
[data-menu]{position:relative;display:flex;flex-direction:column}
[data-menu-title],[data-menu-item]{display:flex;align-items:center;gap:6px;padding:4px 8px;border:0;border-radius:4px;background:none;color:inherit;font:inherit;font-size:13px;text-align:start;text-decoration:none;white-space:nowrap}
[data-menu-title]:hover,[data-menu-item]:hover:not(:disabled){background:#0a64d8;color:#fff}
[data-menu-item]:disabled{opacity:.5;pointer-events:none}
[data-menu-list],[data-context]{position:absolute;z-index:20;display:flex;flex-direction:column;min-width:220px;padding:4px;border:1px solid #8886;border-radius:6px;box-shadow:0 6px 20px #0005;background:light-dark(#fff,#2b2b2b);color:light-dark(#222,#f2f2f7)}
[data-menu-list]{top:100%;inset-inline-start:0}
[data-menu-list] [data-menu-list],[data-context] [data-menu-list]{top:-5px;inset-inline-start:100%}
[data-context]{position:fixed}
[data-menu-list][hidden],[data-context][hidden]{display:none}
[data-menu-list] hr,[data-context] hr{width:100%;border:0;border-top:1px solid #8886;margin:4px 0}
[data-tick]{width:14px;flex-shrink:0}
[data-menu-list]>[data-menu]>[data-menu-title]::after,[data-context]>[data-menu]>[data-menu-title]::after{content:"\\203A";margin-inline-start:auto;padding-inline-start:24px}
[role=menuitemcheckbox][aria-checked=true] [data-tick]::before{content:"\\2713"}
[role=menuitemradio][aria-checked=true] [data-tick]::before{content:"\\25CF"}
[data-keys]{margin-inline-start:auto;padding-inline-start:24px;opacity:.65}`;
const TRAY_CSS = `
[data-tray]{position:fixed;inset-inline-end:8px;bottom:8px;z-index:19}
[data-tray]>[data-menu]>[data-menu-title]{border:1px solid #8886;background:light-dark(#f8f8f8,#2b2b2b);color:light-dark(#222,#f2f2f7)}
[data-tray]>[data-menu]>[data-menu-list]{top:auto;bottom:100%;inset-inline-start:auto;inset-inline-end:0}`;
const WINDOW_CSS = `
.forge-window{position:fixed;inset:0;z-index:10;display:flex;align-items:center;justify-content:center;background:#0006}
.forge-window-box{display:flex;flex-direction:column;max-width:96vw;max-height:96vh;overflow:hidden;border-radius:8px;box-shadow:0 12px 40px #0008;background:light-dark(#f0f0f0,#202020)}
.forge-window-bar{display:flex;justify-content:space-between;align-items:center;padding:4px 6px 4px 12px;font-size:13px}
.forge-window iframe{border:0;max-width:100%;min-height:0;flex:0 1 auto}`;

const APP_SCRIPT = `(function(){
${CLIENT_SOURCE}
var data=JSON.parse(document.getElementById('forge-ir').textContent);
var theme=/[?&]theme=(light|dark)(&|$)/.exec(typeof location!=='undefined'&&location.search?location.search:'');
if(theme&&document.documentElement&&document.documentElement.style)document.documentElement.style.colorScheme=theme[1];
var texts=data.texts||[];
var languages=data.languages||[];
var handlers={};
data.handlers.forEach(function(h){handlers[h.id]=h;});
var values={};
data.states.forEach(function(s){values[s.id]=s.initial;});
// The texts that are stored, and what each one was when last read or stored.
var texts_=data.states.filter(function(s){return s.save!==undefined;});
var baseText={};
var pack=null;
var active='en';
var request=0;
function tr(v,marks){
  var read=marks?forgeMarkText:forgePlainText;
  if(v.kind!=='message')return v.value;
  var args=v.args||[];
  var entry=pack&&pack.entries[(v.context||'')+'\\u0004'+v.text];
  if(entry){
    var i=v.plural!==undefined&&pack.plural?pack.plural(v.count===undefined?1:v.count):0;
    var form=entry[i]!==undefined?entry[i]:entry[0];
    if(form)return forgeFormat(read(form),args,forgeIsRtl(active));
  }
  return forgeFormat(read(v.plural!==undefined&&v.count!==1?v.plural:v.text),args,forgeIsRtl(active));
}
function all(selector){return document.querySelectorAll(selector);}
function renderState(id){
  var els=all('[data-state="'+id+'"]');
  for(var i=0;i<els.length;i++)els[i].textContent=tr(values[id]);
  var fields=all('[data-field="'+id+'"]');
  for(var j=0;j<fields.length;j++)if(fields[j].value!==tr(values[id]))fields[j].value=tr(values[id]);
}
// A button's text, with its shortcut letter in a <u>.
function setText(el,t){
  if(el.getAttribute('data-mnemonic')===null){el.textContent=tr(t);return;}
  var parts=tr(t,true).split(/[\\u0001\\u0002]/);
  el.textContent=parts[0];
  if(parts.length<3)return;
  var letter=document.createElement('u');
  letter.textContent=parts[1];
  el.appendChild(letter);
  el.appendChild(document.createTextNode(parts.slice(2).join('')));
}
function render(){
  var page=document.documentElement;
  if(page){page.lang=active;page.dir=forgeIsRtl(active)?'rtl':'ltr';}
  var els=all('[data-msg-key]');
  for(var i=0;i<els.length;i++){var t=texts[Number(els[i].getAttribute('data-msg-key'))];if(t)setText(els[i],t);}
  for(var id in values)renderState(id);
  renderTitle();
}
function renderTitle(){
  var steps=data.root.children.filter(function(c){return c.kind==='steps';})[0];
  var title=(steps&&steps.children[current]&&steps.children[current].title)||data.root.title;
  if(title)document.title=tr(title);
}
// <steps>: only the current step shows; next, back, goTo and quit move between them (the preview ignores step sizes).
var current=0;
// ?all shows every screen at once, each in the size of its window, to look them over.
function showAll(){
  if(!/[?&]all([=&]|$)/.test(typeof location!=='undefined'&&location.search?location.search:''))return;
  var group=data.root.children.filter(function(c){return c.kind==='steps';})[0];
  var steps=all('[data-step]');
  if(!group)return;
  for(var i=0;i<steps.length;i++){
    var node=group.children[i];
    var size=node.step||{};
    steps[i].hidden=false;
    steps[i].style.flex='none';
    steps[i].style.width=(size.width||data.root.style.width)+'px';
    steps[i].style.height=(size.height||data.root.style.height)+'px';
    steps[i].style.overflow='hidden';
    steps[i].style.outline='1px solid #8888';
    steps[i].style.margin='0 0 12px';
    steps[i].title=node.id;
  }
}
function showStep(to){
  var steps=all('[data-step]');
  if(!steps.length)return;
  var at=current;
  if(to==='next')at=Math.min(steps.length-1,current+1);
  else if(to==='back')at=Math.max(0,current-1);
  else if(to&&to.step){for(var i=0;i<steps.length;i++)if(steps[i].getAttribute('data-step')===to.step)at=i;}
  else if(to===0)at=0;
  current=at;
  for(var j=0;j<steps.length;j++)steps[j].hidden=j!==current;
  renderTitle();
}
// Enter fires the primary button and Escape the cancel button of the visible step (a disabled button does nothing).
function pressKey(name){
  var found=Array.prototype.slice.call(all('['+name+']')).filter(function(b){return !b.disabled&&!(b.closest&&b.closest('[data-step][hidden]'));})[0];
  if(found)found.click();
  return !!found;
}
if(document.addEventListener)document.addEventListener('keydown',function(e){
  var tag=e.target&&e.target.tagName;
  if(e.defaultPrevented)return;
  if((e.key==='Escape'&&closeMenus())||shortcut(e)){e.preventDefault();return;}
  if(tag==='SELECT')return;
  if(e.key==='Enter'&&tag!=='BUTTON'&&tag!=='TEXTAREA'&&pressKey('data-primary'))e.preventDefault();
  else if(e.key==='Escape'&&pressKey('data-cancel'))e.preventDefault();
});
function notice(show){var n=document.getElementById('forge-notice');if(n)n.hidden=!show;}
function programNotice(show){var n=document.getElementById('forge-program-notice');if(n)n.hidden=!show;}
function run(id){
  var printed=[];
  var h=handlers[id];
  if(!h)return printed;
  notice(false);
  programNotice(false);
  refused=false;
  // Of each condition around an effect, whether its way is not taken.
  var skipped=[];
  h.effects.forEach(function(e){
    if(e.op==='when'){skipped.push(!on[e.flag]);return;}
    if(e.op==='else'){skipped.push(!skipped.pop());return;}
    if(e.op==='end'){skipped.pop();return;}
    if(skipped.indexOf(true)>=0)return;
    if(e.op==='call'){programNotice(true);return;}
    if(e.op==='go'){showStep(e.to);return;}
    if(e.op==='quit'){showStep(0);notice(true);return;}
    if(e.op==='language')return;
    if(e.op==='install'||e.op==='uninstall'){pretendInstall();return;}
    if(e.op==='window'){openWindow(e.name);return;}
    if(e.op==='save'){save();return;}
    if(e.op==='close'){if(!refused)closeWindow();return;}
    if(e.op!=='set')return;
    values[e.state]=e.value;
    renderState(e.state);
    textChanged(e.state);
    printed.push(tr(e.value));
  });
  return printed;
}
var out=document.getElementById('forge-cli-out');
var lines=[];
function on(selector,attr,show){
  var els=all(selector);
  for(var i=0;i<els.length;i++)(function(el){
    el.addEventListener('click',function(){
      var printed=run(el.getAttribute(attr));
      if(show&&out){lines.push(el.getAttribute('data-command')+': '+printed.join(' | '));out.textContent=lines.join('\\n');}
    });
  })(els[i]);
}
on('[data-click]','data-click',false);
on('[data-command]','data-handler',true);
// What is on or off. A window of export const windows stores only when it is told to (data.held).
var flagList=data.flags||[];
var flags={},on={},base={},baseNumber={};
var held=!!data.held,refused=false;
flagList.forEach(function(f){flags[f.id]=f;on[f.id]=f.initial;base[f.id]=f.initial;});
function read(name){try{return localStorage.getItem('forge-save-'+name);}catch(e){return null;}}
function write(name,value){try{localStorage.setItem('forge-save-'+name,value);}catch(e){}}
var kept=function(f){return f.save!==undefined&&!f.number;};
// A choice turns one of its values on and the others off.
function choose(id){
  var group=flags[id].choice.group;
  flagList.forEach(function(f){if(f.choice&&f.choice.group===group)on[f.id]=f.id===id;});
}
function flagOf(group,value){return flagList.filter(function(f){return f.choice&&f.choice.group===group&&f.choice.value===value;})[0];}
// What storage holds; a value that no control of the choice has is ignored.
function stored(f){
  var value=read(f.save);
  if(value===null)return f.initial;
  if(!f.choice)return value==='true';
  return flagOf(f.choice.group,value)?value===f.choice.value:f.initial;
}
function follow(id,state){
  var enabled=all('[data-enabled="'+id+'"]');
  for(var k=0;k<enabled.length;k++)enabled[k].disabled=!state;
  var visible=all('[data-visible="'+id+'"]');
  for(var v=0;v<visible.length;v++)visible[v].hidden=!state;
}
var numberFields=Array.prototype.slice.call(all('[data-number]'));
function good(field){var text=field.value;return /^[0-9]{1,10}$/.test(text)&&+text>=+field.getAttribute('data-min')&&+text<=+field.getAttribute('data-max');}
// unsaved(): something here is not what is stored.
function differs(){
  return flagList.some(function(f){return kept(f)&&on[f.id]!==base[f.id];})||
    numberFields.some(function(field){var id=field.getAttribute('data-number');return field.getAttribute('data-save')!==null&&good(field)&&field.value!==baseNumber[id];})||
    texts_.some(textDiffers)||
    languageChanged();
}
// Every control shows what is on, and what depends on it follows.
function sync(){
  flagList.forEach(function(f){if(f.unsaved&&held)on[f.id]=differs();});
  flagList.forEach(function(f){
    if(!f.derived)return;
    on[f.id]=f.derived.op==='not'?!on[f.derived.of]:f.derived.of.every(function(id){return on[id];});
  });
  flagList.forEach(function(f){
    var marks=all('[data-mark="'+f.id+'"]');
    for(var m=0;m<marks.length;m++)marks[m].setAttribute('aria-checked',String(!!on[f.id]));
    var boxes=all('[data-flag="'+f.id+'"]');
    for(var i=0;i<boxes.length;i++)boxes[i].checked=on[f.id];
    follow(f.id,on[f.id]);
  });
  var lists=all('[data-select]');
  for(var j=0;j<lists.length;j++){
    var list=lists[j];
    flagList.forEach(function(f){if(f.choice&&f.choice.group===list.getAttribute('data-select')&&on[f.id])list.value=f.choice.value;});
  }
}
function textChanged(id){
  texts_.forEach(function(s){
    if(s.id!==id)return;
    if(!held)write(s.save,tr(values[id]));
    sync();
  });
}
// What storage holds of the texts; in a window that keeps its changes, one changed here stays.
function readTexts(){
  texts_.forEach(function(s){
    var value=read(s.save);
    if(value===null||(held&&textDiffers(s)))return;
    values[s.id]={kind:'literal',value:value};
    baseText[s.id]=value;
    renderState(s.id);
  });
}
function textDiffers(s){return baseText[s.id]!==undefined&&tr(values[s.id])!==baseText[s.id];}
function changed(id){
  var f=flags[id];
  if(!held&&kept(f)){
    if(!f.choice)write(f.save,String(on[id]));
    else if(on[id])write(f.save,f.choice.value);
  }
  sync();
}
function boxes(){
  var found=all('[data-flag]');
  for(var i=0;i<found.length;i++)(function(box){
    box.addEventListener('change',function(){
      var id=box.getAttribute('data-flag');
      if(flags[id].choice){if(!box.checked)return;choose(id);}
      else on[id]=box.checked;
      changed(id);
    });
  })(found[i]);
  var lists=all('[data-select]');
  for(var j=0;j<lists.length;j++)(function(list){
    list.addEventListener('change',function(){
      var picked=flagOf(list.getAttribute('data-select'),list.value);
      choose(picked.id);
      changed(picked.id);
    });
  })(lists[j]);
}
// A number is kept while it is in its range; leaving its field with anything else shows what depends on that.
function numbers(){
  numberFields.forEach(function(field){
    var id=field.getAttribute('data-number');
    var name=field.getAttribute('data-save');
    var value=name&&read(name);
    if(value){var was=field.value;field.value=value;if(!good(field))field.value=was;}
    baseNumber[id]=field.value;
    field.addEventListener('input',function(){if(good(field))on[id]=false;sync();});
    field.addEventListener('change',function(){
      if(!held&&name&&good(field))write(name,field.value);
      on[id]=!good(field);
      sync();
    });
  });
}
// saveSettings: stores what was changed here and nothing else, so that what another window stored stays.
function save(){
  numberFields.forEach(function(field){on[field.getAttribute('data-number')]=!good(field);});
  refused=numberFields.some(function(field){return !good(field);});
  if(!refused){
    flagList.forEach(function(f){
      if(!kept(f)||on[f.id]===base[f.id])return;
      if(!f.choice)write(f.save,String(on[f.id]));
      else if(on[f.id])write(f.save,f.choice.value);
    });
    numberFields.forEach(function(field){
      var name=field.getAttribute('data-save'),id=field.getAttribute('data-number');
      if(name!==null&&field.value!==baseNumber[id])write(name,field.value);
      baseNumber[id]=field.value;
    });
    flagList.forEach(function(f){base[f.id]=on[f.id];});
    texts_.forEach(function(s){
      if(textDiffers(s))write(s.save,tr(values[s.id]));
      baseText[s.id]=tr(values[s.id]);
    });
    saveLanguage();
  }
  sync();
}
// What another window stored is read again; what was changed here and not saved yet stays.
function reload(){
  var mine=flagList.filter(function(f){return held&&kept(f)&&on[f.id]!==base[f.id];}).map(function(f){return [f.id,on[f.id]];});
  flagList.forEach(function(f){if(kept(f))on[f.id]=base[f.id]=stored(f);});
  mine.forEach(function(change){
    if(!flags[change[0]].choice)on[change[0]]=change[1];
    else if(change[1])choose(change[0]);
  });
  numberFields.forEach(function(field){
    var id=field.getAttribute('data-number'),name=field.getAttribute('data-save');
    var value=name&&read(name);
    if(!value||(held&&field.value!==baseNumber[id]))return;
    field.value=baseNumber[id]=value;
  });
  readTexts();
  sync();
}
flagList.forEach(function(f){if(kept(f))on[f.id]=base[f.id]=stored(f);});
// Tables: the selected row is a value of the table's choice, turned on in the flags that ask about it.
function tables(){
  each('[data-table-row]',function(row){
    var rows=function(){return Array.prototype.slice.call(all('[data-table-row="'+row.getAttribute('data-table-row')+'"]'));};
    function pick(chosen){
      rows().forEach(function(other){
        other.setAttribute('aria-selected',String(other===chosen));
        other.setAttribute('tabindex',other===chosen?'0':'-1');
      });
      var group=chosen.getAttribute('data-pick');
      flagList.forEach(function(f){if(f.choice&&f.choice.group===group)on[f.id]=f.choice.value===chosen.getAttribute('data-value');});
      sync();
    }
    row.addEventListener('click',function(){pick(row);});
    // Before the menu of the table shows.
    row.addEventListener('contextmenu',function(){pick(row);});
    row.addEventListener('keydown',function(e){
      var step=e.key==='ArrowDown'?1:e.key==='ArrowUp'?-1:0;
      if(!step&&e.key!==' '&&e.key!=='Enter')return;
      e.preventDefault();
      var list=rows();
      var next=list[Math.max(0,Math.min(list.length-1,list.indexOf(row)+step))];
      pick(next);
      next.focus();
    });
  });
}
// Menus: one open at a time (with those around it), closed by an item, Escape or a click elsewhere.
function closeMenus(keep){
  var closed=false;
  var lists=Array.prototype.slice.call(all('[data-menu-list]'));
  lists.forEach(function(list){
    if(!list.hidden&&(!keep||keep.indexOf(list.getAttribute('data-menu-list'))<0)){list.hidden=true;closed=true;}
  });
  if(!keep)Array.prototype.slice.call(all('[data-context]')).forEach(function(popup){if(!popup.hidden){popup.hidden=true;closed=true;}});
  return closed;
}
function each(selector,act){var els=all(selector);for(var i=0;i<els.length;i++)act(els[i]);}
function menus(){
  each('[data-menu-title]',function(title){
    title.addEventListener('click',function(){
      var list=all('[data-menu-list="'+title.getAttribute('data-menu-title')+'"]')[0];
      var path=list.getAttribute('data-path').split(' ');
      var open=list.hidden;
      closeMenus(path);
      // A context menu stays only for its own submenus.
      var popup=title.closest('[data-context]');
      each('[data-context]',function(other){if(other!==popup)other.hidden=true;});
      list.hidden=!open;
    });
  });
  each('[data-menu-item]',function(item){
    item.addEventListener('click',function(){
      var id=item.getAttribute('data-mark');
      if(id!==null){
        if(flags[id].choice)choose(id);
        else on[id]=!on[id];
        changed(id);
      }
      closeMenus();
    });
  });
  each('[data-contextmenu]',function(el){
    el.addEventListener('contextmenu',function(e){
      // The innermost element with a menu wins.
      e.preventDefault();e.stopPropagation();
      closeMenus();
      var popup=all('[data-context="'+el.getAttribute('data-contextmenu')+'"]')[0];
      popup.hidden=false;
      popup.style.left=e.clientX+'px';
      popup.style.top=e.clientY+'px';
    });
  });
  if(document.addEventListener)document.addEventListener('click',function(e){
    if(!(e.target&&e.target.closest&&e.target.closest('[data-menu],[data-context]')))closeMenus();
  });
}
// The shortcut of a menubar item, with Command for Ctrl on a Mac; in a text field only Ctrl and F keys are.
function shortcut(e){
  var tag=e.target&&e.target.tagName;
  var ctrl=!!(e.ctrlKey||e.metaKey);
  var key=e.key&&e.key.length===1?e.key.toUpperCase():e.key;
  if(!ctrl&&(tag==='INPUT'||tag==='TEXTAREA')&&!/^F\d/.test(key))return false;
  var found=Array.prototype.slice.call(all('[data-shortcut]')).filter(function(item){
    var parts=item.getAttribute('data-shortcut').split('+');
    return parts.pop()===key&&(parts.indexOf('Ctrl')>=0)===ctrl&&(parts.indexOf('Alt')>=0)===!!e.altKey&&(parts.indexOf('Shift')>=0)===!!e.shiftKey;
  })[0];
  if(!found||found.disabled)return false;
  found.click();
  return true;
}
// Setup screens that drive the installation (only the app knows the handlers): nothing is installed. ?install=failed or
// refused ends it that way, and ?situation=update, same, older or remove opens the screen of that situation.
function asked(name){var m=new RegExp('[?&]'+name+'=([a-z]+)').exec(typeof location!=='undefined'&&location.search?location.search:'');return m?m[1]:'';}
function told(role,text){
  (data.states||[]).forEach(function(s){if(s.install===role){values[s.id]={kind:'literal',value:text};renderState(s.id);}});
}
function status(value){
  flagList.forEach(function(f){if(f.install==='status')on[f.id]=f.choice.value===value;});
  sync();
}
function pretendInstall(){
  var end=asked('install')||'done';
  if(end==='ready')return;
  status('installing');
  var finish=function(){
    if(end==='failed')told('error','The installation failed (preview)');
    status(end);
  };
  if(typeof setTimeout==='function')setTimeout(finish,1500);else finish();
}
function situation(){
  var wanted=asked('situation');
  var group=data.root.children.filter(function(c){return c.kind==='steps';})[0];
  var found=group&&wanted&&group.children.filter(function(c){return c['for']===wanted;})[0];
  if(!found)return;
  told('installedVersion','0.0.9');
  showStep({step:found.id});
}
tables();
menus();
boxes();
numbers();
// The windows of export const windows open over the page, each in a frame of its own: what it does not save is gone
// with the frame.
var layers={};
function address(name){
  var search=typeof location!=='undefined'&&location.search?location.search.slice(1):'';
  return '?'+search.split('&').filter(function(p){return p&&!/^(window|setup|all)(=|$)/.test(p)&&!(storedLanguage()!==null&&/^lang=/.test(p));}).concat('window='+name).join('&');
}
function drop(name){if(layers[name]){layers[name].layer.remove();delete layers[name];}}
function make(tag,kind){var el=document.createElement(tag);if(kind)el.setAttribute('class',kind);return el;}
function openWindow(name){
  var found=(data.windows||[]).filter(function(w){return w.name===name;})[0];
  if(!found||layers[name])return;
  var layer=make('div','forge-window'),box=make('div','forge-window-box'),bar=make('div','forge-window-bar');
  var title=make('span'),shut=make('button'),frame=make('iframe');
  var caption=found.root.title?tr(found.root.title):name;
  title.textContent=caption;
  shut.textContent='\u00d7';
  shut.setAttribute('type','button');
  shut.setAttribute('aria-label','Close');
  shut.addEventListener('click',function(){drop(name);});
  frame.setAttribute('src',address(name));
  frame.setAttribute('title',caption);
  frame.style.width=(found.root.style.width||480)+'px';
  frame.style.height=(found.root.style.height||360)+'px';
  frame.addEventListener('load',function(){frame.focus();});
  bar.appendChild(title);bar.appendChild(shut);
  box.appendChild(bar);box.appendChild(frame);
  layer.appendChild(box);
  document.body.appendChild(layer);
  layers[name]={layer:layer,frame:frame};
}
function closeWindow(){
  if(typeof window!=='undefined'&&window.parent&&window.parent!==window)window.parent.postMessage({forge:'close'},'*');
  else location.search='';
}
if(typeof addEventListener==='function'){
  addEventListener('storage',function(e){
    if(e.key==='forge-lang')languageStored();
    else reload();
  });
  addEventListener('message',function(e){
    if(!e.data||e.data.forge!=='close')return;
    Object.keys(layers).forEach(function(name){if(layers[name].frame.contentWindow===e.source)drop(name);});
  });
}
// Typing in a field changes its state.
function fields(){
  var inputs=all('[data-field]');
  for(var i=0;i<inputs.length;i++)(function(input){
    input.addEventListener('input',function(){
      var id=input.getAttribute('data-field');
      values[id]={kind:'literal',value:input.value};
      renderState(id);
      textChanged(id);
    });
  })(inputs[i]);
}
// A file or folder button: what is picked goes into the text as if typed.
function choosers(){
  each('[data-choose]',function(button){
    button.addEventListener('click',function(){
      var id=button.getAttribute('data-choose');
      var kind=button.getAttribute('data-what')==='folder'?'Folder':(button.getAttribute('data-filter')||'File');
      var picked=prompt(kind+' (the app opens the system dialog here):',tr(values[id]));
      if(picked===null)return;
      values[id]={kind:'literal',value:picked};
      renderState(id);
      textChanged(id);
    });
  });
}
fields();
choosers();
texts_.forEach(function(s){baseText[s.id]=tr(values[s.id]);});
readTexts();
situation();
showAll();
function storedLanguage(){try{return localStorage.getItem('forge-lang');}catch(e){return null;}}
function queryLang(){
  var m=/[?&]lang=([^&]*)/.exec(typeof location!=='undefined'&&location.search?location.search:'');
  if(!m)return null;
  try{return decodeURIComponent(m[1]);}catch(e){return null;}
}
function resolve(choice){
  if(choice&&choice!=='auto')return choice==='en'?'en':forgePickLocale([choice],languages);
  var preferred=typeof navigator!=='undefined'?(navigator.languages||(navigator.language?[navigator.language]:[])):[];
  return forgePickLocale(Array.prototype.slice.call(preferred),languages);
}
// The <progress source="language-download"> bars: shown while a pack downloads, hidden otherwise.
// value is null while the total size is unknown (indeterminate), else 0..1.
function bars(show,value){
  var els=all('[data-source="language-download"]');
  for(var i=0;i<els.length;i++){
    els[i].hidden=!show;
    if(show&&value!==null&&value!==undefined)els[i].value=value;
    else els[i].removeAttribute('value');
  }
  var fetching=all('[data-language-downloading]');
  for(var j=0;j<fetching.length;j++)fetching[j].hidden=!show;
  var waiting=all('[data-waits-download]');
  for(var k=0;k<waiting.length;k++)waiting[k].disabled=show;
}
// Reads the response as text; with a Content-Length and a streaming body the bars follow the bytes received.
function download(r,mine){
  var total=r.headers&&r.headers.get?Number(r.headers.get('Content-Length')):0;
  if(!total||!r.body||!r.body.getReader||typeof TextDecoder==='undefined')return r.text();
  var reader=r.body.getReader();
  var parts=[];
  var got=0;
  function next(){
    return reader.read().then(function(step){
      if(step.done){
        var all_=new Uint8Array(got);var at=0;
        parts.forEach(function(p){all_.set(p,at);at+=p.length;});
        return new TextDecoder().decode(all_);
      }
      parts.push(step.value);got+=step.value.length;
      if(mine===request)bars(true,Math.min(1,got/total));
      return next();
    });
  }
  return next();
}
function apply(choice){
  var tag=resolve(choice);
  var mine=++request;
  if(tag==='en'||typeof fetch==='undefined'){bars(false);pack=null;active='en';render();return;}
  bars(true,null);
  fetch('lang/'+encodeURIComponent(tag)+'.lang',{credentials:'same-origin'}).then(function(r){
    if(!r.ok)throw new Error('no pack');
    return download(r,mine);
  }).then(function(text){
    if(mine!==request)return;
    bars(false);
    pack=forgeParseLang(text);active=tag;render();
  }).catch(function(){
    if(mine!==request)return;
    bars(false);
    pack=null;active='en';render();
  });
}
var select=document.getElementById('forge-lang');
var initial=queryLang()||storedLanguage()||'auto';
var keptLanguage;
function showLanguage(choice){if(select)select.value=select.getAttribute('data-auto')?choice:resolve(choice);}
function storeLanguage(){try{localStorage.setItem('forge-lang',select.value);}catch(e){}}
// In a window that keeps its changes, the language applies at once and is stored with the rest.
var drafted=held&&!!select&&!select.getAttribute('data-auto');
function languageChanged(){return drafted&&select.value!==keptLanguage;}
function saveLanguage(){if(languageChanged()){keptLanguage=select.value;storeLanguage();}}
function languageStored(){
  var choice=storedLanguage()||'auto';
  if(languageChanged())return;
  showLanguage(choice);
  if(select)keptLanguage=select.value;
  if(languages.length)apply(choice);
  sync();
}
var tools=document.getElementById('forge-tools');
if(tools&&typeof window!=='undefined'&&window.parent&&window.parent!==window)tools.hidden=true;
showLanguage(initial);
if(select){
  keptLanguage=select.value;
  select.addEventListener('change',function(){
    if(!drafted)storeLanguage();
    apply(select.value);
    sync();
  });
}
sync();
if(languages.length)apply(initial);
${RELOAD}
})();`;

function markedText(value: MessageText): string {
  return textOf({ ...value, text: forgeMarkText(value.text), ...(value.plural === undefined ? {} : { plural: forgeMarkText(value.plural) }) });
}

// The English text as the preview shows it: the "&" of a translatable text only marks a shortcut letter.
function shown(value: TextValue): string {
  if (value.kind === 'literal') return value.value;
  return textOf({ ...value, text: plainText(value.text), ...(value.plural === undefined ? {} : { plural: plainText(value.plural) }) });
}

function document_(title: string, body: string, script: string, css = ''): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark">
<title>${esc(title)}</title><style>${CSS}${css}</style></head>
<body>${body}<script>${script}</script></body></html>
`;
}

// A button with a shield: what asks for an administrator on Windows.
const SHIELD_CSS = '\n[data-shield]::before{content:"\\1F6E1";margin-right:4px}';

export function renderPage(app: Ir, options: { languages?: string[]; setup?: boolean; window?: string } = {}): string {
  // The setup screens are a window of their own: the preview shows them in place of the app.
  const own = app.windows?.find((window) => window.name === options.window)?.root;
  const ir: Ir = own ? { ...app, root: own, setup: undefined } : options.setup && app.setup ? { ...app, root: app.setup, setup: undefined } : app;
  const languages = options.languages ?? [];
  const texts: Texts = [];
  const bar = ir.root.children.find((child) => child.kind === 'menubar');
  const menus = bar ? menuEntries(bar) : [];
  const scrolls = (node: Node): boolean => node.style.overflow === 'scroll' || node.table !== undefined || node.children.some(scrolls);
  const fill = `${scrolls(ir.root) ? 'height' : 'min-height'}:${menus.length > 0 ? `calc(100vh - ${MENUBAR_HEIGHT}px)` : '100vh'}`;
  const page: Page = { ir, texts, languages, gradients: { next: 0 }, popups: [], fill };
  const top = menus.length > 0 ? `<nav id="${esc(bar!.id)}" data-menubar role="menubar">${menuList(menus, page, [])}</nav>` : '';
  const card = top + renderNode(ir.root, page);
  const tray = ir.root.children.find((child) => child.kind === 'tray');
  const icon = tray ? `<div data-tray><div data-menu><button type="button" id="${esc(tray.id)}" data-menu-title="${esc(tray.id)}" aria-haspopup="true" title="Tray icon">${esc(ir.app.displayName ?? ir.app.name)}</button><div data-menu-list="${esc(tray.id)}" data-path="${esc(tray.id)}" role="menu" hidden>${menuList(menuEntries(tray), page, [tray.id])}</div></div></div>` : '';
  const apply = own ? ir.flags?.find((flag) => flag.unsaved) : undefined;
  const held = own ? { held: true } : {};
  const mark = apply ? `<span hidden data-unsaved="${esc(apply.id)}"></span>` : '';
  const cli = ir.commands.length
    ? `<section id="forge-cli"><strong>CLI</strong><p>${ir.commands
        .map(
          (c) =>
            `<button type="button" data-command="${esc(c.flag)}" data-handler="${esc(c.handler)}">${esc(c.flag)}</button> <span${msgKey(c.description, texts)}>${esc(shown(c.description))}</span><br>`,
        )
        .join('')}</p><div id="forge-cli-out"></div></section>`
    : '';
  const select =
    languages.length && !hasLanguageSelect(ir.root)
      ? `<p><select id="forge-lang" data-auto="1" aria-label="Language">${languageOptions(languages, true)}</select></p>`
      : '';
  // The app is the page; the language picker and the CLI panel sit below it and never shrink it.
  const tools = select || cli ? `<div id="forge-tools">${select}${cli}</div>` : '';
  const media = mediaCss(ir.root);
  const notice = hasSteps(ir.root) ? '<div id="forge-notice" hidden>The app would quit here. The preview goes back to the first step.</div>' : '';
  const programNotice = ir.program ? '<div id="forge-program-notice" style="padding:8px 16px;font-size:13px;background:#fff3cd;color:#533f03" hidden>This only runs in the built app: the preview has no program behind it.</div>' : '';
  const body = `${media ? `<style id="forge-media">${media}</style>` : ''}${card}${icon}${page.popups.join('')}${mark}${notice}${programNotice}${tools}`;
  const json = `<script type="application/json" id="forge-ir">${safeJson({ ...ir, ...held, icons: undefined, languages, texts })}</script>`;
  const first = ir.root.children.find((child) => child.kind === 'steps')?.children[0]?.title ?? ir.root.title;
  const hasRows = (node: Node): boolean => node.row === true || node.children.some(hasRows);
  const has = (node: Node, test: (node: Node) => boolean): boolean => test(node) || node.children.some((child) => has(child, test));
  const css = (has(ir.root, (node) => node.style.overflow === 'scroll') ? SCROLL_CSS : '') + (has(ir.root, (node) => node.table !== undefined) ? TABLE_CSS : '') + (has(ir.root, (node) => node.lines !== undefined) ? '\ntextarea{resize:none;font:inherit}' : '') + (hasRows(ir.root) ? ROW_CSS : '') + (has(ir.root, (node) => node.shield === true) ? SHIELD_CSS : '') + (menus.length > 0 || page.popups.length > 0 || tray ? MENU_CSS : '') + (tray ? TRAY_CSS : '') + (ir.windows ? WINDOW_CSS : '');
  return document_(first ? shown(first) : ir.app.name, body + json, APP_SCRIPT, css);
}

export function renderErrorPage(errors: string[]): string {
  const items = errors.map((e) => `<li><code>${esc(e)}</code></li>`).join('');
  const body = `<h1 class="forge-errors">Build errors</h1><ul>${items}</ul>`;
  return document_('forge: errors', body, RELOAD);
}

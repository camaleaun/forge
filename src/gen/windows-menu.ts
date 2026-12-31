// The menus of a Windows window as the table of runtime/win_menu.hpp: the menu bar first, then the menu of each
// element that has one, and what their items do.
import type { MenuEntry } from './layout.ts';
import type { Shortcut } from '../ir/types.ts';
import type { Widget } from './windows-layout.ts';

const KEYS: Record<string, string> = { Delete: 'VK_DELETE', Insert: 'VK_INSERT', Enter: 'VK_RETURN', ',': 'VK_OEM_COMMA', '.': 'VK_OEM_PERIOD' };
const keyOf = (shortcut: Shortcut | undefined): string => {
  if (!shortcut) return '0';
  const { key } = shortcut;
  if (/^F\d+$/.test(key)) return `VK_${key}`;
  return KEYS[key] ?? `0x${key.charCodeAt(0).toString(16)}`;
};

export type Menus = {
  rows: { entry: MenuEntry; end: number }[];
  bar: number;      // the rows of the menu bar: 0 up to this one
  titles: number;   // how many menus the bar has
  places: { first: number; end: number; widget: Widget }[];
  tray?: { first: number; end: number };  // the rows of the menu of the <tray>
};

export function menusOf(root: Widget, widgets: readonly Widget[]): Menus | undefined {
  const rows: Menus['rows'] = [];
  const add = (entries: MenuEntry[]): void => {
    for (const entry of entries) {
      const row = { entry, end: 0 };
      rows.push(row);
      if (entry.kind === 'menu') add(entry.items);
      row.end = rows.length;
    }
  };
  add(root.node.menubar ?? []);
  const bar = rows.length;
  const places = widgets.filter((widget) => widget.node.contextMenu && !widget.gone).map((widget) => {
    const first = rows.length;
    add(widget.node.contextMenu!);
    return { first, end: rows.length, widget };
  });
  const first = rows.length;
  add(root.node.tray?.entries ?? []);
  const tray = root.node.tray ? { first, end: rows.length } : undefined;
  return rows.length > 0 ? { rows, bar, titles: root.node.menubar?.length ?? 0, places, ...(tray ? { tray } : {}) } : undefined;
}

// The initializer of a row; `text` is its literal, or nullptr for a text the app gives in the language in use.
export function menuRow({ entry, end }: Menus['rows'][number], flag: (id: string) => number, text: string): string {
  if (entry.kind === 'separator') return `{${end}, kMenuSeparator, 0, 0, -1, -1, nullptr}`;
  if (entry.kind === 'menu') return `{${end}, kMenuTitle, 0, 0, -1, -1, ${text}}`;
  const { shortcut } = entry;
  const mods = shortcut ? (shortcut.ctrl ? 1 : 0) + (shortcut.alt ? 2 : 0) + (shortcut.shift ? 4 : 0) : 0;
  const kind = entry.checked === undefined ? 'kMenuItem' : entry.radio ? 'kMenuRadio' : 'kMenuCheck';
  return `{${end}, ${kind}, ${mods}, ${keyOf(shortcut)}, ${entry.checked === undefined ? -1 : flag(entry.checked)}, ${entry.enabledBy === undefined ? -1 : flag(entry.enabledBy)}, ${text}}`;
}

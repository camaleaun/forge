// <tray> on Windows: the table runtime/win_tray.hpp works with and the call that starts the window procedure.
import { cppString } from './escape.ts';
import type { LayoutNode } from './layout.ts';

export type TrayHook = { table: string; call: string };

export function trayHook(tray: NonNullable<LayoutNode['tray']>, rows: { first: number; end: number }, options: { flag(id: string): number; words: string; title: string; rtl: string }): TrayHook {
  const { closeToTray } = tray;
  const keeps = closeToTray === undefined ? 'nullptr' : closeToTray === true ? '[] { return true; }' : `[] { return g_flags[${options.flag(closeToTray)}]; }`;
  return {
    table: `constexpr TrayParts kTray{kMenu, {${rows.first}, ${rows.end}, -1, -1}, ${options.words}, menu_picked, ${keeps}, L${cppString(options.title)}};\n`,
    call: `if (tray_message(window, message, wparam, lparam, kTray, ${options.rtl})) return 0;`,
  };
}

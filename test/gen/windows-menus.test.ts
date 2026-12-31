// <menubar>, contextMenu and shortcuts on Windows: the menus of a window are a table (runtime/win_menu.hpp).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateProject, RUNTIME_DIR } from '../../src/gen/index.ts';
import { PIECES } from '../../src/gen/pieces.ts';
import { menusIr } from './windows-menus-app.ts';
import { helloI18nOptions, helloIr } from './helpers.ts';

const compiler = process.platform === 'win32' ? undefined : ['clang++', 'g++'].find((name) => spawnSync(name, ['--version']).status === 0);

describe('given an app with a menu bar and context menus', () => {
  let code = '';
  let translated = '';
  let other = '';
  let files: Map<string, string | Buffer>;
  before(async () => {
    const ir = await menusIr();
    files = generateProject(ir, 'windows');
    code = files.get('ui_windows.cpp') as string;
    other = files.get('ui_window_more.cpp') as string;
    translated = generateProject(ir, 'windows', { i18n: helloI18nOptions() }).get('ui_windows.cpp') as string;
  });

  it('when Windows is asked for them, then it has them', () => {
    assert.ok(PIECES.windows.includes('menubar'));
    assert.ok(PIECES.windows.includes('context-menu'));
  });
  it('when it is generated, then the menus are a table', () => {
    assert.ok(files.has('win_menu.hpp'));
    assert.match(code, /#include "win_menu.hpp"/);
    assert.match(code, /constexpr MenuRow kMenu\[\] = \{/);
    assert.match(code, /\{\d+, kMenuTitle, 0, 0, -1, -1, L"File"\}/);
    // Ctrl+Shift+O and a lone F6.
    assert.match(code, /\{\d+, kMenuItem, 5, 0x4f, -1, -1, L"&Open"\}/);
    assert.match(code, /\{\d+, kMenuCheck, 0, VK_F6, 0, -1, L"&Status"\}/);
    assert.match(code, /\{\d+, kMenuRadio, 0, 0, \d+, -1, L"Quit"\}/);
    assert.match(code, /kMenuSeparator/);
  });
  it('when the window is made, then it has the bar and room for it', () => {
    assert.match(code, /fill_bar\(bar, kMenu, \d+, nullptr\);/);
    assert.match(code, /outer_size\(S\(400\), S\(300\), WS_OVERLAPPEDWINDOW, TRUE, g_dpi\)/);
    assert.match(code, /nullptr, bar, GetModuleHandleW/);
  });
  it('when an item is used, then it runs its handler or changes its state', () => {
    assert.match(code, /void menu_picked\(\[\[maybe_unused\]\] int row\) \{\n  switch \(row\) \{/);
    assert.match(code, /action_\w+\(g_surface\);/);
    assert.match(code, /if \(item\.kind == kMenuCheck\) g_flags\[item\.flag\] = !g_flags\[item\.flag\];\n  else if \(item\.kind == kMenuRadio\) choose_flag\(item\.flag\);\n  else return;\n  flags_changed\(\);/);
    assert.match(code, /if \(!lparam && LOWORD\(wparam\) >= kFirstCommand\) menu_picked\(LOWORD\(wparam\) - kFirstCommand\);/);
  });
  it('when a menu opens, then its marks and what is disabled are as the states are', () => {
    assert.match(code, /case WM_INITMENUPOPUP:\n +update_menu\(reinterpret_cast<HMENU>\(wparam\), kMenu, \d+, g_flags\);/);
  });
  it('when a shortcut is pressed, then it comes before the keys of the dialog', () => {
    assert.match(code, /if \(menu_key\(message, kMenu, \d+, g_flags, picked\)\) \{\n +if \(picked >= 0\) menu_picked\(picked\);\n +continue;\n +\}[\s\S]*handle_key/);
  });
  it('when something is right clicked, then the menu of the innermost element shows', () => {
    // A view (by its rectangle), and a button inside it (by its control).
    assert.match(code, /constexpr MenuPlace kPlaces\[\] = \{\{\d+, \d+, -1, 0\}, \{\d+, \d+, \d+, -1\}\};/);
    assert.match(code, /case WM_CONTEXTMENU: \{/);
    assert.match(code, /context_at\(window, h, boxes, kPlaces, 2, lparam, at\)/);
  });
  it('when the other window has one, then it has its own table and no bar', () => {
    assert.match(other, /constexpr MenuRow kMenu\[\]/);
    assert.match(other, /case WM_CONTEXTMENU: \{/);
    assert.doesNotMatch(other, /fill_bar|menu_key/);
  });
  it('when the window is dark, then forge draws the titles of the bar and finds their letters', () => {
    assert.match(code, /style_bar\(g_window, GetMenu\(g_window\), g_menu_brush, false\);/);
    assert.match(code, /measure_bar_title\(/);
    assert.match(code, /draw_bar_title\(/);
    assert.match(code, /case WM_MENUCHAR:/);
  });
  it('when the app has languages, then the Language menu goes after its menus, which follow the language', () => {
    assert.match(translated, /fill_bar\(bar, kMenu, \d+, menu_text\);/);
    assert.match(translated, /set_menu\(g_window, GetMenu\(g_window\), [^\n]*, kFirstMenuItem, false, 3\);/);
    assert.match(translated, /if \(g_menu_language != active_language\(\)\) \{/);
    // Rows that are only a message are a table and one call: a case for each would be most of a long menu's code.
    assert.match(translated, /static constexpr unsigned short kWords\[\]\[2\] = \{\{0, \d+\}/);
    assert.match(translated, /render_marked\(Text::msg\(item\[1\]\)\)/);
    assert.doesNotMatch(translated.slice(translated.indexOf('void menu_text(int row, wchar_t* out, int size) {')).split('\n}')[0], /switch/);
    assert.doesNotMatch(translated, /theme_menu\(|draw_menu_title\(/);
  });
  it('when an app has no menu of its own, then none of this is in the program', () => {
    const plain = generateProject(helloIr(), 'windows', { i18n: helloI18nOptions() });
    assert.equal(plain.has('win_menu.hpp'), false);
    assert.doesNotMatch(plain.get('ui_windows.cpp') as string, /kMenu|win_menu|menu_picked/);
  });
});

describe('given the shortcuts of a menu bar', { skip: !compiler && 'no C++ compiler' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'forge-win-keys-'));
  after(() => rmSync(dir, { recursive: true, force: true }));

  it('when keys are pressed, then they are an item only with their modifiers, and in a field only with Ctrl or an F key', () => {
    const header = readFileSync(join(RUNTIME_DIR, 'win_menu.hpp'), 'utf8');
    const match = /inline int shortcut_row[\s\S]*?\n}\n/.exec(header)?.[0] ?? '';
    const source = join(dir, 'keys.cpp');
    writeFileSync(source, `#include <cstdio>
struct MenuRow { unsigned short end; unsigned char kind, mods; unsigned short key; short flag, enabled; const wchar_t* text; };
${match}
int main() {
  static constexpr MenuRow rows[] = {{0, 0, 1, 'O', -1, -1, nullptr}, {0, 0, 0, 0x2e, -1, -1, nullptr}, {0, 0, 0, 0x75, -1, -1, nullptr}, {0, 0, 3, 'E', -1, -1, nullptr}};
  // key, modifiers, a field has the focus, the right Alt is down
  const int asked[][4] = {{'O', 1, 0, 0}, {'O', 1, 1, 0}, {'O', 0, 0, 0}, {'O', 5, 0, 0}, {0x2e, 0, 0, 0}, {0x2e, 0, 1, 0}, {0x75, 0, 1, 0}, {'E', 3, 1, 0}, {'E', 3, 1, 1}, {'E', 3, 0, 1}};
  for (const auto& a : asked) std::printf("%d ", shortcut_row(rows, 4, static_cast<unsigned>(a[0]), static_cast<unsigned>(a[1]), a[2] != 0, a[3] != 0));
}\n`);
    const binary = join(dir, 'keys');
    const built = spawnSync(compiler!, ['-std=c++20', '-Werror', '-Wall', source, '-o', binary], { encoding: 'utf8' });
    assert.equal(built.status, 0, built.stderr);
    assert.equal(spawnSync(binary, [], { encoding: 'utf8' }).stdout.trim(), '0 0 -1 -1 1 -1 2 3 -1 3');
  });
});

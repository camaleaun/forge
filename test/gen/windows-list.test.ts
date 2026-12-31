// <table> on Windows: a list view whose columns, rows and followed flags are data (runtime/win_list.hpp).
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateProject, RUNTIME_DIR } from '../../src/gen/index.ts';
import { PIECES } from '../../src/gen/pieces.ts';
import { tableIr, ROWS } from './windows-data-app.ts';
import { helloI18nOptions, helloIr } from './helpers.ts';
import { bundledArabic } from './native/rtl-irs.ts';

const compiler = process.platform === 'win32' ? undefined : ['clang++', 'g++'].find((name) => spawnSync(name, ['--version']).status === 0);
const gen = (ir: Awaited<ReturnType<typeof tableIr>>, options = {}) => {
  const files = generateProject(ir, 'windows', options);
  return { files, main: files.get('ui_windows.cpp') as string, other: files.get('ui_window_w.cpp') as string };
};
const PICKS = `<table group={picked}>${ROWS}</table><button enabled={not(is(picked, 'none'))}>Remove</button><text visible={is(picked, 'b')}>B</text>`;

describe('given a table in a Windows app', () => {
  it('when Windows is asked for it, then it has it', () => {
    assert.ok(PIECES.windows.includes('table'));
  });
  it('when it is generated, then its columns and cells are data and one call makes it', async () => {
    const { files, main } = gen(await tableIr(`<table>${ROWS}</table>`));
    assert.ok(files.has('win_list.hpp'));
    assert.match(main, /#include "win_list.hpp"/);
    assert.match(main, /constexpr TableColumn columns_table_\d+\[\] = \{\{200, LVCFMT_LEFT\}, \{60, LVCFMT_RIGHT\}\};/);
    assert.match(main, /constexpr const wchar_t\* titles_table_\d+\[\] = \{L"Name", L"Size"\};/);
    assert.match(main, /constexpr const wchar_t\* cells_table_\d+\[\] = \{L"One", L"1", L"\$& two", L"2"\};/);
    assert.match(main, /Table table_table_\d+ = \{columns_table_\d+, nullptr, 2, 2, 0, -1, false\};/);
    assert.match(main, /WC_LISTVIEWW, L"", [^\n]*WS_TABSTOP \| WS_BORDER \| LVS_REPORT \| LVS_SINGLESEL \| LVS_SHOWSELALWAYS \| LVS_NOSORTHEADER/);
    assert.match(main, /make_list\(h\[\d\], table_table_\d+, nullptr, nullptr, titles_table_\d+, cells_table_\d+\);/);
    assert.match(main, /size_list\(h\[\d\], table_table_\d+, g_dpi\);/);
    assert.match(main, /ICC_LISTVIEW_CLASSES/);
    assert.match(main, /theme_list\(h\[\d\]\);/);
    assert.doesNotMatch(main, /table_picked/);
  });
  it('when the headers are all empty, then none shows', async () => {
    const { main } = gen(await tableIr('<table><column width={50}></column><row cells={[1]} /></table>'));
    assert.match(main, /LVS_NOSORTHEADER \| LVS_NOCOLUMNHEADER/);
  });
  it('when it has no rows, then it has no cells', async () => {
    const { main } = gen(await tableIr('<table><column width={50}>N</column></table>'));
    assert.match(main, /make_list\(h\[\d\], table_table_\d+, nullptr, nullptr, titles_table_\d+, nullptr\);/);
  });
  it('when its rows are asked about, then picking one says which', async () => {
    const { main } = gen(await tableIr(PICKS));
    assert.match(main, /constexpr TableFlag flags_table_\d+\[\] = \{\{\d, -1\}, \{\d, 1\}\};/);
    assert.match(main, /Table table_table_\d+ = \{columns_table_\d+, flags_table_\d+, 2, 2, 2, -1, true\};/);
    assert.match(main, /make_list\(h\[\d\], table_table_\d+, g_flags, table_picked, /);
    assert.match(main, /void table_picked\(\) \{\n  sync_flags\(\);\n  layout\(\);\n\}/);
  });
  it('when the right button is used on it, then its menu is found by its control', async () => {
    const { main } = gen(await tableIr(`<table group={picked} contextMenu={<menu><item enabled={is(picked, 'a')}>Start</item></menu>}>${ROWS}</table>`));
    assert.match(main, /constexpr MenuPlace kPlaces\[\] = \{\{\d+, \d+, \d+, -1\}\};/);
  });
  it('when the window is large, then the table is a row of its data', async () => {
    const { main } = gen(await tableIr(PICKS), { windowsTables: true });
    assert.match(main, /kListClass/);
    assert.match(main, /kTable,/);
    assert.match(main, /make_list\(/);
  });
  it('when its window is another one, then each table selects what it starts with when shown again', async () => {
    const { other } = gen(await tableIr(`<table group={from}>${ROWS}</table><text visible={is(from, 'a')}>A</text>`, { window: true }));
    assert.match(other, /Table table_table_\d+ = \{columns_table_\d+, flags_table_\d+, 2, 2, 1, 1, true\};/);
    assert.match(other, /if \(shown_again\(kParts, \[\] \{\n\s+select_row\(h\[\d\], table_table_\d+\);/);
  });
  it('when the app has languages, then the titles and cells follow the language', async () => {
    const body = `<table><column width={50}>{__('Name')}</column><row cells={[__('Seeding')]} /><row cells={['x']} /></table>`;
    const { main } = gen(await tableIr(body), { i18n: helloI18nOptions() });
    assert.match(main, /constexpr TableWords titles_table_\d+\[\] = \{\{\d+, 0, \{\}\}\};/);
    assert.match(main, /constexpr TableWords cells_table_\d+\[\] = \{\{\d+, 0, \{\}\}, \{-1, 0, \{"x"\}\}\};/);
    assert.match(main, /if \(g_table_language != active_language\(\)\) \{\n[\s\S]*?fill_list<Text>\(h\[\d\], table_table_\d+, titles_table_\d+, cells_table_\d+\);/);
  });
  it('when the window is mirrored, then the table and its header are', async () => {
    const { main } = gen(await tableIr(`<table>${ROWS}</table>`), { i18n: bundledArabic() });
    assert.match(main, /direct\(h\[\d\], true, rtl\);\n\s+direct\(ListView_GetHeader\(h\[\d\]\), true, rtl\);/);
  });
  it('when an app has no table, then none of this is in the program', () => {
    const plain = generateProject(helloIr(), 'windows');
    assert.equal(plain.has('win_list.hpp'), false);
    assert.doesNotMatch(plain.get('ui_windows.cpp') as string, /make_list|LISTVIEW/);
  });
});

describe('given the flags that follow a table', { skip: !compiler && 'no C++ compiler' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'forge-win-list-'));
  after(() => rmSync(dir, { recursive: true, force: true }));

  it('when a row or none is picked, then the flag of that row is the one on, and a change is told once', () => {
    const header = readFileSync(join(RUNTIME_DIR, 'win_list.hpp'), 'utf8');
    const match = /struct TableFlag[\s\S]*?inline bool picked_flags[\s\S]*?\n}\n/.exec(header)?.[0] ?? '';
    const source = join(dir, 'flags.cpp');
    writeFileSync(source, `#include <cstdio>
${match}
int main() {
  bool flags[3] = {true, false, true};
  static constexpr TableFlag list[] = {{0, -1}, {1, 2}};
  const int rows[] = {-1, 2, 2, 0, -1};
  for (const int row : rows) {
    const bool changed = picked_flags(flags, list, 2, row);
    std::printf("%d%d%d%d ", changed, flags[0], flags[1], flags[2]);
  }
}\n`);
    const binary = join(dir, 'flags');
    const built = spawnSync(compiler!, ['-std=c++20', '-Werror', '-Wall', source, '-o', binary], { encoding: 'utf8' });
    assert.equal(built.status, 0, built.stderr);
    assert.equal(spawnSync(binary, [], { encoding: 'utf8' }).stdout.trim(), '0101 1011 0011 1001 1101');
  });
});

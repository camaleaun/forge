// <input lines> on Windows: an edit control of several lines, where Enter starts one.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateProject, RUNTIME_DIR } from '../../src/gen/index.ts';
import { PIECES } from '../../src/gen/pieces.ts';
import { irOf } from './windows-nav-app.ts';
import { helloI18nOptions } from './helpers.ts';

const compiler = process.platform === 'win32' ? undefined : ['clang++', 'g++'].find((name) => spawnSync(name, ['--version']).status === 0);
const APP = `const trackers = state('one\\ntwo');
export default function App() {
  return (<window title="M"><input value={trackers} lines={4} /><text>{trackers}</text><button primary onClick={() => trackers.set('a\\nb')}>Set</button></window>);
}
`;

describe('given a field of several lines', () => {
  let code = '';
  let translated = '';
  before(async () => {
    const ir = await irOf(APP);
    code = generateProject(ir, 'windows').get('ui_windows.cpp') as string;
    translated = generateProject(ir, 'windows', { i18n: helloI18nOptions() }).get('ui_windows.cpp') as string;
  });

  it('when Windows is asked for it, then it has it', () => assert.ok(PIECES.windows.includes('multiline-input')));

  it('when it is made, then it wraps, scrolls and takes Enter', () => {
    assert.match(code, /L"EDIT", L"one\\r\\ntwo", [^)]*ES_MULTILINE \| ES_AUTOVSCROLL \| ES_WANTRETURN[^)]*\)/);
    assert.doesNotMatch(code, /ES_AUTOHSCROLL/);
    assert.match(code, /WS_VSCROLL/);
  });
  it('when it is laid out, then it is as tall as its lines', () => {
    assert.match(code, /measure_text\(h\[0\], fonts\[0\], L" ", DT_NOPREFIX\)/);
    assert.match(code, /\.cy \* 4 \+ (S\(8\)|s8)/);
  });
  it('when text is typed, then there is room for much more than a line', () => {
    assert.match(code, /set_edge\(h\[0\], 4095\);/);
    assert.match(code, /wchar_t text_s0\[4096\]/);
  });
  it('when the app sets its text, then each line break is one the field shows', () => {
    assert.match(code, /put_lines\(h\[0\], text\);/);
    assert.match(translated, /changed \|= put_lines\(h\[0\], render\(g_states\[static_cast<std::size_t>\(StateId::s0\)\]\)\.c_str\(\)\);/);
    assert.match(translated, /if \(c != '\\r'\) out\[kept\+\+\] = c;/);
  });
  it('when a key is pressed in it, then the field takes Enter and Tab leaves it', () => {
    assert.match(code, /if \(lines_key\(message, g_window\)\) continue;\n +if \(handle_key/);
  });
  it('when the window is dark, then so is its scroll bar', () => {
    assert.match(code, /SetWindowTheme\(h\[0\], theme::dark\(\) \? L"DarkMode_Explorer" : nullptr, nullptr\);/);
  });
});

describe('given the line breaks of a field', { skip: !compiler && 'no C++ compiler' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'forge-win-lines-'));
  after(() => rmSync(dir, { recursive: true, force: true }));

  it('when a text is shown, then every line ends as Windows writes it, once', () => {
    const kit = readFileSync(join(RUNTIME_DIR, 'win_kit.hpp'), 'utf8');
    const source = join(dir, 'crlf.cpp');
    writeFileSync(source, `#include <cstdio>\n${/inline void windows_lines[\s\S]*?\n}\n/.exec(kit)?.[0] ?? ''}
int main() { char out[32]; windows_lines("a\\nb\\r\\n\\nc", out); for (const char* c = out; *c; ++c) std::printf("%x ", *c); }\n`);
    const binary = join(dir, 'crlf');
    const built = spawnSync(compiler!, ['-std=c++20', '-Werror', '-Wall', source, '-o', binary], { encoding: 'utf8' });
    assert.equal(built.status, 0, built.stderr);
    assert.equal(spawnSync(binary, [], { encoding: 'utf8' }).stdout, '61 d a 62 d a d a 63 ');
  });
});

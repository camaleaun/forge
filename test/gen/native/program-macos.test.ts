// Runs a generated macOS app fed by its program for real: the program changes its rows, and the table of the window
// keeps the selection, the scroll and the focus. Needs a macOS desktop session (a window server) and clang++.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { encodeLang } from '../../../src/i18n/lang.ts';
import { pluralFormsFor } from '../../../src/i18n/plural.ts';
import { generateProject, runtimeFilesFor, writeProjectFiles, RUNTIME_DIR } from '../../../src/gen/index.ts';
import type { I18nGenOptions } from '../../../src/gen/i18n-options.ts';
import { app } from '../../ir/menu-app.ts';
import { helloI18nOptions, ROOT } from '../helpers.ts';
import { AR_FILE, sha256 } from './i18n-app.ts';

const canRun = process.platform === 'darwin' && spawnSync('clang++', ['--version']).status === 0;

// High enough for a click not to scroll the table.
const CSS = 'window { width: 420px; height: 560px; } table { height: 240px; }';
const APP = `const rows = programRows('rows', { onPick: 'pick', preview: [{ id: 'x', cells: ['Made-up', 'paused'] }] });
const canStart = programFlag('canStart');
const total = programText('total', { texts: { some: __('%s rows') } });
const chosen = programText('chosen');
const ask = state(false);
const typed = state('');
const yes = () => { call('remove'); closeWindow(); };
const sure = state(true);
function Other() { return (<window title="Other"><text>{chosen}</text><button onClick={when(sure, yes)}>Yes</button><button enabled={canStart} onClick={closeWindow}>Go</button></window>); }
export const windows = { other: Other };
export default function App() {
  return (<window title="Main">
    <table rows={rows} contextMenu={<menu><item enabled={canStart} onClick={call('start')}>Start it</item></menu>}>
      <column width={120}>Name</column>
      <column width={120} texts={{ paused: __('Paused'), going: __('Going') }}>Status</column>
    </table>
    <button enabled={canStart} onClick={call('start')}>Start</button>
    <button onClick={call('up')}>Up</button>
    <button onClick={call('bottom')}>Bottom</button>
    <button onClick={call('later')}>Later</button>
    <button onClick={call('few')}>Few</button>
    <button onClick={call('dropFirst')}>Drop first</button>
    <button onClick={when(ask, () => openWindow('other'), call('remove'))}>Remove</button>
    <checkbox checked={ask}>Ask</checkbox>
    <text>{total}</text>
    <input value={typed} />
  </window>);
}
`;

// Forty rows, r0 to r39, all paused. A row that is paused can start.
const PROGRAM = `#include "forge_program.hpp"

#include <algorithm>
#include <cstdio>
#include <mutex>
#include <thread>

namespace {
std::mutex g_lock;
std::string g_picked;
std::vector<forge::Row> make() {
  std::vector<forge::Row> made;
  for (int i = 0; i < 40; ++i) made.push_back({"id" + std::to_string(i), {"r" + std::to_string(i), "paused"}});
  return made;
}
std::vector<forge::Row> g_rows = make();
std::vector<forge::Row>::iterator picked() {
  return std::find_if(g_rows.begin(), g_rows.end(), [](const forge::Row& row) { return row.id == g_picked; });
}
}  // namespace

namespace forge_program {
std::vector<forge::Row> rows() { std::lock_guard<std::mutex> held(g_lock); return g_rows; }
void pick(const std::string& id) { std::printf("pick '%s'\\n", id.c_str()); std::lock_guard<std::mutex> held(g_lock); g_picked = id; }
bool canStart() { std::lock_guard<std::mutex> held(g_lock); return picked() != g_rows.end() && picked()->cells[1].text == "paused"; }
forge::Value total() { std::lock_guard<std::mutex> held(g_lock); return {"some", {std::to_string(g_rows.size())}}; }
forge::Value chosen() { std::lock_guard<std::mutex> held(g_lock); return "chosen " + g_picked; }
void start() { std::lock_guard<std::mutex> held(g_lock); if (picked() != g_rows.end()) picked()->cells[1] = "going"; }
void up() { std::lock_guard<std::mutex> held(g_lock); if (picked() != g_rows.end() && picked() != g_rows.begin()) std::iter_swap(picked(), picked() - 1); }
void bottom() { std::lock_guard<std::mutex> held(g_lock); if (picked() != g_rows.end()) std::rotate(picked(), picked() + 1, g_rows.end()); }
// From a thread of its own: more rows, and the selected one goes below where the last one was.
void later() {
  std::thread([] {
    {
      std::lock_guard<std::mutex> held(g_lock);
      for (int i = 40; i < 45; ++i) g_rows.push_back({"id" + std::to_string(i), {"r" + std::to_string(i), "paused"}});
      std::rotate(picked(), picked() + 1, g_rows.end());
    }
    forge::changed();
  }).detach();
}
void few() { std::lock_guard<std::mutex> held(g_lock); g_rows.resize(3); }
void dropFirst() { std::lock_guard<std::mutex> held(g_lock); g_rows.erase(g_rows.begin()); }
void remove() { std::lock_guard<std::mutex> held(g_lock); if (picked() != g_rows.end()) g_rows.erase(picked()); }
}  // namespace forge_program
`;

const PACK = encodeLang({
  tag: 'ar', app: 'hello', version: '0.1.0', pluralForms: pluralFormsFor('ar'),
  entries: [{ text: 'Paused', forms: ['P-ar'] }, { text: 'Going', forms: ['G-ar'] }, { text: '%s rows', forms: ['%s R-ar'] }],
});
// Written from the right: the window is mirrored with the language.
const ARABIC = helloI18nOptions({ packs: [{ tag: 'ar', file: AR_FILE, sha256: sha256(PACK), size: Buffer.byteLength(PACK) }], download: false, menu: true, bundle: { tag: 'ar', text: PACK } });

async function build(dir: string, i18n?: I18nGenOptions): Promise<string> {
  const ir = await app(APP, 'macos', CSS);
  writeProjectFiles(generateProject(ir, 'macos', { i18n, native: [{ name: 'engine.cpp', content: PROGRAM }] }), dir);
  for (const name of runtimeFilesFor(i18n, 'macos', ir)) cpSync(join(RUNTIME_DIR, name), join(dir, name));
  const binary = join(dir, `forge-program-test-${process.pid}`);
  const result = spawnSync('clang++', [
    '-std=c++20', '-fobjc-arc', '-Wall', '-Wextra', '-Werror', '-Wno-deprecated-declarations', '-DFORGE_PROGRAM', ...(i18n ? ['-DFORGE_I18N', '-DFORGE_RTL', '-DFORGE_BUNDLED', '-Wno-unused-function'] : []), '-I', dir,  // as its CMakeLists.txt does
    join(ROOT, 'test/gen/fixtures/ui_program_driver.mm'),
    ...readdirSync(dir).filter((name) => /\.(mm|cpp)$/.test(name) && !['main.cpp', 'cli_router.cpp'].includes(name)).map((name) => join(dir, name)),
    '-framework', 'Cocoa', '-o', binary,
  ], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return binary;
}

for (const [how, i18n] of [['', undefined], [', with a right-to-left language pack', ARABIC]] as const) describe(`given a macOS app fed by its program${how}, running in a real window`, { skip: !canRun && 'needs macOS with clang++' }, () => {
  let dir = '';
  let binary = '';
  before(async () => {
    dir = mkdtempSync(join(tmpdir(), 'forge-gen-program-'));
    binary = await build(dir, i18n);
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  const run = (...steps: string[]): string[] => {
    // Its own preferences: nothing of a run is found by the next.
    const result = spawnSync(binary, steps, { encoding: 'utf8', timeout: 30000, env: { ...process.env, CFFIXED_USER_HOME: dir, FORGE_LOCALE_PREFERENCE: 'en' } });
    assert.equal(result.status, 0, `${result.signal} ${result.stderr}`);
    assert.doesNotMatch(result.stderr, /Exception|unrecognized selector|reentrant/i);
    return result.stdout.trim().split('\n');
  };
  const ALWAYS = 'Up,Bottom,Later,Few,Drop first,Remove,Ask';
  const line = (rows: number, picked: string, top: number, focus: string, start: boolean, text = `${rows} rows`) => `rows=${rows} picked=${picked} top=${top} focus=${focus} on=${start ? 'Start,' : ''}${ALWAYS} text=${text}`;

  it('when it opens, then the rows are the ones of the program, in words, and nothing is selected', () => {
    assert.deepEqual(run('focus:table'), [line(40, '-1:-/-', 0, 'table', false)]);
  });
  it('when a row is clicked, then the program hears of it once and what it enables follows', () => {
    assert.deepEqual(run('focus:table', 'click:2', 'click:2').slice(1), ["pick 'id2'", line(40, '2:r2/Paused', 0, 'table', true), line(40, '2:r2/Paused', 0, 'table', true)]);
  });
  it('when only the cells change, then they are drawn again and the rest stays', () => {
    assert.deepEqual(run('focus:table', 'scroll:10', 'click:12', 'press:Start').slice(2), ["pick 'id12'", line(40, '12:r12/Paused', 10, 'table', true), line(40, '12:r12/Going', 10, 'table', false)]);
  });
  it('when the selected row moves, then the selection goes with it, and the scroll and the focus stay', () => {
    assert.deepEqual(run('focus:table', 'scroll:10', 'click:12', 'press:Up', 'press:Up').slice(3), [
      line(40, '12:r12/Paused', 10, 'table', true), line(40, '11:r12/Paused', 10, 'table', true), line(40, '10:r12/Paused', 10, 'table', true),
    ]);
    assert.deepEqual(run('focus:field', 'scroll:10', 'click:12', 'focus:field', 'press:Bottom').at(-1), line(40, '39:r12/Paused', 10, 'field', true));
  });
  it('when a thread of the program adds rows and moves the selected one after them, then the selection follows', () => {
    assert.deepEqual(run('focus:table', 'scroll:10', 'click:12', 'press:Later', 'nothing').at(-1), line(45, '44:r12/Paused', 10, 'table', true));
  });
  it('when the selected row is removed, then nothing is selected, though another row takes its place', () => {
    assert.deepEqual(run('focus:table', 'scroll:10', 'click:12', 'press:Remove', 'nothing').slice(4), [
      "pick ''", line(39, '-1:-/-', 10, 'table', false), line(39, '-1:-/-', 10, 'table', false),
    ]);
  });
  it('when the selected row is the last one and is removed, then nothing is selected', () => {
    assert.deepEqual(run('focus:table', 'click:3', 'press:Bottom', 'press:Remove', 'click:0').slice(3), [
      line(40, '39:r3/Paused', 0, 'table', true), "pick ''", line(39, '-1:-/-', 0, 'table', false), "pick 'id0'", line(39, '0:r0/Paused', 0, 'table', true),
    ]);
  });
  it('when a row above the selected one is removed, then the selection stays with its row', () => {
    assert.deepEqual(run('focus:table', 'scroll:10', 'click:12', 'press:Drop first').at(-1), line(39, '11:r12/Paused', 10, 'table', true));
  });
  it('when few rows are left, then the table shows them from the first', () => {
    assert.deepEqual(run('focus:table', 'click:1', 'scroll:20', 'press:Few').at(-1), line(3, '1:r1/Paused', 0, 'table', true));
  });
  it('when a row is right clicked, then its menu opens with what that row enables', () => {
    assert.deepEqual(run('rightclick:4', 'press:Start', 'rightclick:4', 'rightclick:5').filter((made) => !made.startsWith('rows=')), ["pick 'id4'", 'menu Start it 1', 'menu Start it 0', "pick 'id5'", 'menu Start it 1']);
  });
  it('when an action has a condition, then the state it asks about says what it does', () => {
    const steps = run('focus:table', 'scroll:10', 'click:12', 'press:Ask', 'press:Remove', 'other', 'close', 'click:13', 'press:Remove', 'other', 'press:Yes', 'other');
    assert.deepEqual(steps.filter((made) => !made.startsWith('rows=')), [
      "pick 'id12'", 'other shown=1 text=chosen id12 on=Yes,Go', "pick 'id13'", 'other shown=1 text=chosen id13 on=Yes,Go', "pick ''", 'other shown=0 text=chosen  on=Yes',
    ]);
    const main = steps.filter((made) => made.startsWith('rows='));
    assert.equal(main[4], line(40, '12:r12/Paused', 10, 'table', true), 'another window changes nothing here');
    assert.equal(main.at(-1), line(39, '-1:-/-', 10, 'table', false));
  });
  it('when an arrow key is pressed after the selected row moved, then it goes on from where that row is now', () => {
    assert.deepEqual(run('focus:table', 'click:5', 'press:Up', 'down').slice(3), [line(40, '4:r5/Paused', 0, 'table', true), "pick 'id4'", line(40, '5:r4/Paused', 0, 'table', true)]);
  });
  if (i18n) it('when the language changes, then the words of the program follow, also with fewer rows', () => {
    const words = (rows: number) => `\u2068${rows}\u2069 R-ar`;  // a number does not turn the line around
    assert.deepEqual(run('focus:table', 'scroll:10', 'click:12', 'lang:ar', 'press:Start', 'press:Few', 'lang:en').slice(4), [
      line(40, '12:r12/P-ar', 10, 'table', true, words(40)), line(40, '12:r12/G-ar', 10, 'table', false, words(40)),
      "pick ''", line(3, '-1:-/-', 0, 'table', false, words(3)), line(3, '-1:-/-', 0, 'table', false),
    ]);
  });
});

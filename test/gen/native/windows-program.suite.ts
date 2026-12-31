// Imported by windows-menus.test.ts, not a test file of its own: both open popups that take the front from each other.
// The program behind the screens of a generated Windows app, built with Visual C++ (warnings are errors) and driven with
// win_probe: the rows change under the person, who keeps the selection, the place in the list and the keyboard.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { generateProject, runtimeFilesFor, writeProjectFiles, RUNTIME_DIR } from '../../../src/gen/index.ts';
import type { I18nGenOptions } from '../../../src/gen/i18n-options.ts';
import type { NativeFile } from '../../../src/project/native.ts';
import { compile, msvcEnvironment, skipNoMsvc } from './msvc.ts';
import { ROOT } from '../helpers.ts';
import type { Ir } from '../../../src/ir/types.ts';
import { irOf } from '../windows-nav-app.ts';
import { bundledArabic } from './rtl-irs.ts';

const hasCmake = spawnSync('cmake', ['--version']).status === 0;
const skip = skipNoMsvc || (!hasCmake && 'needs cmake');
const APP_ID = `local.forge.program-${process.pid}`;
const running = new Set<ChildProcess>();
const shots = process.env.FORGE_SHOTS;
let base = '';
let probe = '';

function start(command: string, args: string[], env = process.env): Promise<{ status: number | null; output: string }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { env });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('close', (status) => resolve({ status, output }));
  });
}

async function build(name: string, ir: Ir, options: { i18n?: I18nGenOptions; windowsTables?: boolean; native?: NativeFile[] } = {}): Promise<string> {
  const [made, out] = [join(base, `${name} source`), join(base, `${name} build`)];
  writeProjectFiles(generateProject(ir, 'windows', { appId: APP_ID, ...options }), made);
  for (const file of runtimeFilesFor(options.i18n, 'windows', ir)) writeFileSync(join(made, file), readFileSync(join(RUNTIME_DIR, file)));
  for (const args of [['-S', made, '-B', out, '-G', 'NMake Makefiles'], ['--build', out, '--config', 'Release']]) {
    const run = await start('cmake', args, msvcEnvironment());
    assert.equal(run.status, 0, run.output);
    assert.doesNotMatch(run.output, /warning C\d+|warning LNK\d+/, run.output);
  }
  return join(out, `${ir.app.name}.exe`);
}

const CSS = 'window { width: 340px; height: 470px; padding: 8px; gap: 4px; } .list { height: 120px; } .line { flex-direction: row; gap: 4px; }';
const HEAD = `import { __ } from 'forge';
const items = programRows('items', { onPick: 'pickItem' });
const inside = programRows('inside');
const canStart = programFlag('canStart');
const some = programFlag('some');
const picked = programText('picked', { texts: { known: __('%s of %d') } });
const ask = state(false, { save: 'ask' });
const said = state('quiet');
`;
const APP = `${HEAD}
function Confirm() { return (<window title="Sure">
  <table class="list" rows={inside}><column width={100}>Inside</column></table>
  <text>{picked}</text>
  <button primary onClick={() => { call('remove'); closeWindow(); }}>Yes</button>
</window>); }
export const windows = { confirm: Confirm };
export default function App() { return (<window title="M">
  <table class="list" rows={items} contextMenu={<menu><item enabled={canStart} onClick={call('start')}>Start it</item></menu>}>
    <column width={120}>Name</column><column width={80} align="end" texts={{ paused: __('Greet'), done: 'Done' }}>Status</column>
  </table>
  <view class="line"><button enabled={canStart} onClick={call('start')}>Start</button><button onClick={call('up')}>Up</button><button onClick={call('down')}>Down</button><button onClick={call('last')}>Last</button></view>
  <view class="line"><button enabled={some} onClick={when(ask, () => openWindow('confirm'), call('remove'))}>Remove</button><button onClick={call('clear')}>Clear</button><button onClick={call('later')}>Later</button><button onClick={() => said.set('pressed')}>Say</button></view>
  <checkbox checked={ask}>Ask</checkbox>
  <text>{picked}</text>
  <text visible={some}>One is selected</text>
  <text>{said}</text>
</window>); }
`;
const NATIVE = [{ name: 'native/items.cpp', content: `#include "forge_program.hpp"

#include <windows.h>

#include <atomic>
#include <thread>

namespace {
struct Item {
  std::string id;
  const char* state;
};
std::vector<Item> g_items = [] {
  std::vector<Item> made;
  for (int i = 0; i < 30; ++i) made.push_back({std::to_string(i), i % 2 ? "paused" : "done"});
  return made;
}();
std::string g_picked = "nobody";
std::atomic<int> g_late{0};
int at() {
  for (std::size_t i = 0; i < g_items.size(); ++i)
    if (g_items[i].id == g_picked) return static_cast<int>(i);
  return -1;
}
void move(int to) {
  const int from = at();
  if (from < 0 || to < 0 || to >= static_cast<int>(g_items.size())) return;
  const Item item = g_items[static_cast<std::size_t>(from)];
  g_items.erase(g_items.begin() + from);
  g_items.insert(g_items.begin() + to, item);
}
}  // namespace

namespace forge_program {
std::vector<forge::Row> items() {
  std::vector<forge::Row> rows;
  for (const Item& item : g_items) rows.push_back({item.id, {(item.id == "0" && g_late ? "late " : "Item ") + item.id, item.state}});
  return rows;
}
void pickItem(const std::string& id) { g_picked = id; }
std::vector<forge::Row> inside() { return {{"x", {"One"}}, {"y", {"Two"}}}; }
bool canStart() { return at() >= 0 && std::string(g_items[static_cast<std::size_t>(at())].state) == "paused"; }
bool some() { return at() >= 0; }
forge::Value picked() { return {"known", {"'" + g_picked + "'", std::to_string(g_items.size())}}; }
void start() { g_items[static_cast<std::size_t>(at())].state = "done"; }
void up() { move(at() - 1); }
void down() { move(at() + 1); }
void last() { move(static_cast<int>(g_items.size()) - 1); }
void remove() { if (at() >= 0) g_items.erase(g_items.begin() + at()); }
void clear() { g_items.resize(2); }
void later() {
  std::thread([] {
    Sleep(200);
    g_late = 1;
    forge::changed();
  }).detach();
}
}  // namespace forge_program
` }];
// The same screens with a table that never changes, to say what the pieces weigh.
const FIXED = `import { __ } from 'forge';
const one = choice('none');
const ask = state(false, { save: 'ask' });
const said = state('quiet');
export default function App() { return (<window title="M">
  <table class="list" group={one} contextMenu={<menu><item enabled={is(one, 'a')} onClick={() => said.set('a')}>Start it</item></menu>}>
    <column width={120}>Name</column><column width={80} align="end">Status</column><row value="a" cells={['One', 'Done']} />
  </table>
  <button enabled={is(one, 'a')} onClick={() => said.set('b')}>Remove</button>
  <checkbox checked={ask}>Ask</checkbox>
  <text visible={is(one, 'a')}>One is selected</text>
  <text>{said}</text>
</window>); }
`;
const FED = `${HEAD}export default function App() { return (<window title="M">
  <table class="list" rows={items} contextMenu={<menu><item enabled={some} onClick={() => said.set('a')}>Start it</item></menu>}>
    <column width={120}>Name</column><column width={80} align="end">Status</column>
  </table>
  <button enabled={some} onClick={when(ask, () => said.set('b'))}>Remove</button>
  <checkbox checked={ask}>Ask</checkbox>
  <text visible={some}>One is selected</text>
  <text>{said}</text><text>{picked}</text>
</window>); }
`;

const KINDS = ['written', 'table', 'words'] as const;

describe('given a Windows app fed by its program', { skip }, () => {
  const made: Record<string, string> = {};

  before(async () => {
    base = mkdtempSync(join(tmpdir(), 'forge win program '));
    if (shots) mkdirSync(shots, { recursive: true });
    probe = compile(base, 'probe', [join(ROOT, 'test/gen/fixtures/win_probe.cpp')], { libs: ['user32.lib', 'gdi32.lib'] });
    const ir = await irOf(APP, CSS);
    const builds: [string, Promise<string>][] = [
      ['written', build('written', ir, { native: NATIVE, windowsTables: false })],
      ['table', build('table', ir, { native: NATIVE, windowsTables: true })],
      ['words', build('words', ir, { native: NATIVE, i18n: bundledArabic() })],
    ];
    for (const [name, binary] of builds) made[name] = await binary;
  });
  after(() => {
    for (const child of running) child.kill();
    spawnSync('reg', ['delete', `HKCU\\Software\\${APP_ID}`, '/f']);
    rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  // What there is to see: `texts` are the labels, `on` the buttons that can be pressed.
  function open(binary: string, env: Record<string, string> = {}) {
    spawnSync('reg', ['delete', `HKCU\\Software\\${APP_ID}`, '/f']);
    const child = spawn(binary, [], { env: { ...process.env, LANG: '', LC_ALL: '', LC_MESSAGES: '', FORGE_LOCALE: '', FORGE_LOCALE_PREFERENCE: 'en', FORGE_APPEARANCE: 'light', ...env }, stdio: 'ignore' });
    running.add(child);
    child.on('exit', () => running.delete(child));
    const drive = async (...commands: string[]): Promise<string[]> => {
      const result = await start(probe, [String(child.pid), ...commands]);
      assert.equal(result.status, 0, result.output);
      return result.output.trim().split(/\r?\n/);
    };
    const now = async (...commands: string[]) => {
      const out = await drive(...commands, 'wait', '200', 'list', '0', 'rows', '0', '40', 'dump');
      const all = out.slice(out.findIndex((line) => line.startsWith('window ')) + 1).map((line) => /^(\w+)(?: -?\d+){4} (\S+) (.*)$/.exec(line)!).map(([, type, state, text]) => ({ type, state, text }));
      const [, count, selected] = out.find((line) => line.startsWith('list '))!.split(' ').map(Number);
      const [, top, focused] = /^top (-?\d+) focused (-?\d+)$/.exec(out.find((line) => line.startsWith('top '))!)!.map(Number);
      return {
        count, selected, top, focused,
        rows: out.filter((line) => line.startsWith('row|')).map((line) => line.slice(4)),
        keys: all.find((one) => one.state.includes('focus'))?.type,
        on: all.filter((one) => one.type === 'Button' && one.state.startsWith('on')).map((one) => one.text),
        texts: all.filter((one) => one.type === 'Static').map((one) => one.text),
      };
    };
    return { drive, now, stop: () => child.kill() };
  }

  it('when they are built, then their weight is said', async () => {
    const [fed, fixed] = await Promise.all([build('fed', await irOf(FED, CSS)), build('fixed', await irOf(FIXED, CSS))]);
    console.log(`Windows ${process.arch}: a table, values and a condition from the program ${statSync(fed).size} bytes, the same screens without a program ${statSync(fixed).size}`);
  });

  for (const how of KINDS) {
    it(`when it opens (${how}), then the rows, the texts and what is enabled are the ones the program gives`, async () => {
      const app = open(made[how]);
      const first = await app.now('wait', '300');
      assert.deepEqual([first.count, first.selected, first.top], [30, -1, 0]);
      assert.deepEqual(first.rows.slice(0, 2), ['Item 0|Done', 'Item 1|Greet']);
      assert.deepEqual(first.texts, ["'nobody' of 30", 'quiet']);
      assert.ok(!first.on.includes('Start') && !first.on.includes('Remove'), first.on.join());
      const picked = await app.now('row', '0', '1');
      assert.deepEqual([picked.selected, picked.keys], [1, 'SysListView32']);
      assert.deepEqual(picked.texts, ["'1' of 30", 'One is selected', 'quiet']);
      assert.ok(picked.on.includes('Start') && picked.on.includes('Remove'), picked.on.join());
      // An action of the window writes its own texts, and leaves the ones of the program.
      assert.deepEqual((await app.now('click', 'Say')).texts, ["'1' of 30", 'One is selected', 'pressed']);
      const done = await app.now('click', 'Start');
      assert.equal(done.rows[1], 'Item 1|Done');
      assert.deepEqual([done.selected, done.on.includes('Start')], [1, false]);
      if (shots) await app.drive('shot', join(shots, `program-${how}.bmp`));
      app.stop();
    });

    it(`when the selected row moves (${how}), then the selection goes with it, and the list and the keyboard stay`, async () => {
      const app = open(made[how]);
      await app.drive('wait', '300', 'showrow', '0', '14');
      const { top } = await app.now();
      assert.ok(top > 0, 'the list is scrolled');
      const before = await app.now('row', '0', '1');
      assert.deepEqual([before.selected, before.top, before.keys], [top + 1, top, 'SysListView32']);
      const id = `'${top + 1}' of 30`;
      const down = await app.now('click', 'Down');
      assert.deepEqual([down.selected, down.focused, down.top, down.keys, down.texts[0]], [top + 2, top + 2, top, 'SysListView32', id]);
      assert.deepEqual(down.rows.slice(1, 3).map((row) => row.split('|')[0]), [`Item ${top + 2}`, `Item ${top + 1}`]);
      const up = await app.now('click', 'Up', 'wait', '100', 'click', 'Up');
      assert.deepEqual([up.selected, up.focused, up.top, up.texts[0]], [top, top, top, id]);
      // Out of sight: the list does not run after it.
      const last = await app.now('click', 'Last');
      assert.deepEqual([last.selected, last.top, last.keys, last.texts[0]], [29, top, 'SysListView32', id]);
      app.stop();
    });

    it(`when the selected row is removed (${how}), then nothing is selected, the list stays and the keys still pick`, async () => {
      const app = open(made[how]);
      await app.drive('wait', '300', 'showrow', '0', '14');
      const { top } = await app.now();
      await app.drive('row', '0', '1');
      const gone = await app.now('click', 'Remove');
      assert.deepEqual([gone.count, gone.selected, gone.top, gone.keys], [29, -1, top, 'SysListView32']);
      assert.deepEqual(gone.texts, ["'' of 29", 'quiet']);
      assert.ok(!gone.on.includes('Remove'), gone.on.join());
      assert.equal(gone.rows[1].split('|')[0], `Item ${top + 2}`);
      const next = await app.now('key', 'down');
      assert.ok(next.selected >= 0, 'an arrow selects a row');
      assert.equal(next.texts[0], `'${next.rows[next.selected - next.top].split('|')[0].slice(5)}' of 29`);
      // Fewer rows than there were above the first visible one.
      const few = await app.now('click', 'Clear');
      assert.deepEqual([few.count, few.selected, few.top], [2, -1, 0]);
      assert.deepEqual(few.rows.map((row) => row.split('|')[0]), ['Item 0', 'Item 1']);
      app.stop();
    });
  }

  it('when a row is right clicked, then its menu already knows what the program says of it', async () => {
    const app = open(made.written);
    await app.drive('wait', '300');
    for (const [row, item] of [[1, 'item Start it'], [0, 'item - Start it'], [3, 'item Start it']] as const) {
      // On windows-2025 the menu of a posted click sometimes does not open: asked again then, from another row. The row
      // is picked every time, and a menu that opens is right.
      let menu: string[] = [];
      for (let tries = 0; tries < 4 && (tries === 0 || menu[0].startsWith('no menu')); ++tries) {
        await app.drive('row', '0', '2');
        menu = await app.drive('rightrow', '0', String(row));
        assert.equal((await app.now()).selected, row);
      }
      assert.deepEqual(menu, [item]);
    }
    app.stop();
  });

  it('when the program changes by itself, then the window follows', async () => {
    const app = open(made.table);
    assert.equal((await app.now('wait', '300', 'click', 'Later')).selected, -1);
    assert.equal((await app.now('wait', '500')).rows[0], 'late 0|Done');
    app.stop();
  });

  it('when letters are typed in the list, then the row that starts with them is selected', async () => {
    const app = open(made.written);
    await app.drive('wait', '300', 'click', 'Later', 'wait', '500', 'row', '0', '2');
    assert.equal((await app.now('letter', 'L')).selected, 0);
    assert.equal((await app.now('wait', '1500', 'letter', 'Z')).selected, 0, 'none starts with it');
    app.stop();
  });

  it('when the language changes, then the words of the program do too, and the selection stays', async () => {
    const app = open(made.words);
    await app.drive('wait', '300', 'row', '0', '1');
    const arabic = await app.now('choose', '2', 'wait', '300');
    assert.deepEqual([arabic.rows[1], arabic.selected, arabic.texts[0]], ['Item 1|رحب', 1, "'1' of 30"]);
    app.stop();
  });

  it('when removing asks first, then the other window has the program too, and keeps its selection when it is opened again', async () => {
    const app = open(made.table);
    await app.drive('wait', '300', 'tick', 'Ask', 'row', '0', '1', 'click', 'Remove', 'wait', '300');
    assert.equal((await app.now()).count, 30, 'it only asked');
    const other = await app.now('title', 'Sure', 'row', '0', '1');
    assert.deepEqual([other.rows, other.selected, other.texts], [['One', 'Two'], 1, ["'1' of 30"]]);
    await app.drive('title', 'Sure', 'close');
    assert.equal((await app.now('click', 'Remove', 'wait', '300', 'title', 'Sure')).selected, 1);
    await app.drive('title', 'Sure', 'click', 'Yes', 'wait', '300');
    const after = await app.now();
    assert.deepEqual([after.count, after.selected, after.texts[0]], [29, -1, "'' of 29"]);
    app.stop();
  });
});

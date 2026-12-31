// An app fed by its program, built with cmake on each system. The windows are not here: a stand-in for them listens on
// the main loop of the system while the program changes things from a thread of its own.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateProject, RUNTIME_DIR, runtimeFilesFor, writeProjectFiles } from '../../../src/gen/index.ts';
import { PIECES } from '../../../src/gen/pieces.ts';
import { app } from '../../ir/menu-app.ts';
import { helloI18nOptions } from '../helpers.ts';
import { hasMsvc, msvcEnvironment } from './msvc.ts';

const target = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'macos' : 'linux';
const has = (command: string, ...args: string[]): boolean => spawnSync(command, args).status === 0;
const canBuild = has('cmake', '--version') && (target === 'windows' ? hasMsvc : target === 'macos' || has('pkg-config', '--exists', 'gtk4'));
const temporary: string[] = [];
after(() => temporary.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

const APP = `const torrents = programRows('torrents', { onPick: 'pickTorrent', preview: [{ id: 'x', cells: ['Made-up', ''] }] });
const ask = state(true);
export default function App() {
  return (<window title="M">
    <table id="list" rows={torrents}><column width={9}>Name</column><column width={9} texts={{ paused: _x('Paused', 'state'), left: __('%dm %ds') }}>Status</column></table>
    <button enabled={programFlag('canStart')} onClick={when(ask, call('start'))}>Start</button>
    <checkbox checked={ask}>Ask</checkbox>
    <text>{programText('seeds', { texts: { known: __('%s of %s') } })}</text>
  </window>);
}
`;

// Two files of the app, one with a header beside it.
const NATIVE = [
  { name: 'native/engine/state.hpp', content: '#pragma once\n#include <atomic>\ninline std::atomic<bool> g_paused{false};\n' },
  { name: 'native/engine/program.cpp', content: `#include "forge_program.hpp"
#include "state.hpp"

namespace forge_program {
std::vector<forge::Row> torrents() {
  if (g_paused) return {{"a", {"Alpha", "paused"}}};
  return {{"a", {"Alpha", {"left", {"8", "40"}}}}, {"b", {"Beta", ""}}};
}
void pickTorrent(const std::string&) {}
bool canStart() { return g_paused; }
forge::Value seeds() { return {"known", {"36", "796"}}; }
void start() { g_paused = true; }
}  // namespace forge_program
` },
];

const LOOP = {
  macos: ['#include <CoreFoundation/CoreFoundation.h>', 'CFRunLoopRunInMode(kCFRunLoopDefaultMode, 20, false);'],
  linux: ['#include <glib.h>', 'g_timeout_add_seconds(20, [](gpointer) -> gboolean { std::exit(1); }, nullptr);\n  g_main_loop_run(g_main_loop_new(nullptr, FALSE));'],
  windows: ['#include <windows.h>', 'SetTimer(nullptr, 0, 20000, [](HWND, UINT, UINT_PTR, DWORD) { std::exit(1); });\n  for (MSG message; GetMessageW(&message, nullptr, 0, 0) > 0;) DispatchMessageW(&message);'],
}[target];

const WINDOW = `${LOOP[0]}

#include <cstdio>
#include <cstdlib>
#include <thread>

#include "forge_app.hpp"

using namespace forge_app;

struct Window : Surface {
${target === 'windows'
    ? '  Window() { set_state = [](StateId, TEXT) {}; is_on = [](FlagId) { return true; }; }'
    : '  void set_state(StateId, TEXT) override {}\n  bool is_on(FlagId) override { return true; }'}
};

static void hook() {
  std::printf("%d:", static_cast<int>(rows_list.change));
  for (int row = 0; row < rows_list.size(); ++row) std::printf(" %s=%s", rows_list.cell(row, 0).c_str(), rows_list.cell(row, 1).c_str());
  std::printf(" start %d %s\\n", program_flag(FlagId::f1), program_text(StateId::s0));
  std::fflush(stdout);
  if (program_flag(FlagId::f1)) std::exit(0);
}

int forge_app::run_ui(int, char**) {
  forge::add_hook(hook);
  std::thread([] {
    static Window window;
    ACTION(window);
  }).detach();
  ${LOOP[1]}
  return 1;
}
`;

const cmake = (...args: string[]) => {
  const run = spawnSync('cmake', args, { encoding: 'utf8', ...(target === 'windows' ? { env: msvcEnvironment() } : {}) });
  assert.equal(run.status, 0, `${run.stdout}${run.stderr}`);
};

async function build(native: boolean, translated: boolean): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'forge-program-build-'));
  temporary.push(dir);
  const ir = await app(APP, target);
  const i18n = translated ? helloI18nOptions({ download: false }) : undefined;
  // Whatever the windows of this system have already, the stand-in has everything.
  const had = PIECES[target];
  PIECES[target] = [...had, 'program-rows', 'program-values', 'when'];
  const files = generateProject(ir, target, { ...(native ? { native: NATIVE } : {}), i18n });
  PIECES[target] = had;
  const ui = { macos: 'ui_macos.mm', linux: 'ui_linux.cpp', windows: 'ui_windows.cpp' }[target];
  const action = ir.handlers.find((handler) => handler.effects.some((effect) => effect.op === 'when'))!.id;
  files.set(ui, WINDOW.replaceAll('TEXT', translated ? 'const Text&' : 'const char*').replace('ACTION', `action_${action}`));
  writeProjectFiles(files, dir);
  for (const name of runtimeFilesFor(i18n, target, ir)) copyFileSync(join(RUNTIME_DIR, name), join(dir, name));
  cmake('-S', dir, '-B', join(dir, 'build'), ...(target === 'windows' ? ['-G', 'NMake Makefiles'] : []));
  cmake('--build', join(dir, 'build'), '--config', 'Release');
  return join(dir, 'build', { macos: 'hello.app/Contents/MacOS/hello', linux: 'hello', windows: 'hello.exe' }[target]);
}

describe(`given an app fed by its program, built on ${target}`, { skip: !canBuild && 'needs cmake and the tools of the system' }, () => {
  for (const translated of [false, true]) {
    it(`when its C++ changes something from another thread, then the windows hear of it on the main loop${translated ? ' (with language packs)' : ''}`, async () => {
      const run = spawnSync(await build(true, translated), [], { encoding: 'utf8', timeout: 60_000 });
      assert.deepEqual(run.stdout.trim().split(/\r?\n/), ['2: Alpha=8m 40s Beta= start 0 36 of 796', '2: Alpha=Paused start 1 36 of 796'], `${run.status} ${run.stderr}`);
      assert.equal(run.status, 0);
    });
  }

  it('when this version has no C++ of its own, then it still builds', async () => {
    assert.equal(spawnSync(await build(false, false), ['--version'], { encoding: 'utf8' }).stdout.trim(), '0.1.0');
  });
});

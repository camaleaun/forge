// The common C++ of an app fed by its program, compiled and run with a program of the test in place of the app's.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateActionsCpp } from '../../../src/gen/actions-cpp.ts';
import { generateAppHeader } from '../../../src/gen/app-header.ts';
import { PROGRAM_RUNTIME_FILES, RUNTIME_DIR } from '../../../src/gen/index.ts';
import { generateProgramCpp, generateProgramHeader } from '../../../src/gen/program.ts';
import { programIr } from '../program-app.ts';
import { buildCxx, skipNoCxx } from './cxx.ts';

const temporary: string[] = [];
after(() => temporary.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

// `post` stands in for the main loop of the system: what is posted runs when the test says so.
const TEST = `#include <cstdio>
#include <thread>
#include "forge_app.hpp"
#include "forge_program.hpp"

static std::vector<forge::Row> g_rows = {
  {"a", {"Alpha", "paused", {"left", {"8", "40"}}}},
  {"b", {"paused", "odd", ""}},
};
static std::string g_picked = "never";
static bool g_start = true;
static int g_asked = 0;
namespace forge_program {
std::vector<forge::Row> torrents() { ++g_asked; return g_rows; }
void pickTorrent(const std::string& id) { g_picked = id; }
std::vector<forge::Row> files() { return {{"one", {"paused"}}, {"short", {}}}; }
bool canStart() { return g_start && g_picked == "b"; }
forge::Value seeds() { return {"known", {std::to_string(g_rows.size()), "796"}}; }
forge::Value total() { return "the one that is selected now is: " + g_picked; }
void start() { g_rows[0].cells[1] = "done"; }
void remove() {}
}

static void (*g_run)() = nullptr;
static int g_posted = 0;
void forge::start_posting(void (*run)()) { g_run = run; }
void forge::post() { ++g_posted; }
static int turn() { const int posted = g_posted; g_posted = 0; if (posted) g_run(); return posted; }

static const char* const NAMES[] = {"none", "cells", "rows"};
static forge::Listing& list = forge_app::rows_list;
static int g_hooks = 0;
// What a window still shows until its hook has run: a redraw of all of it, for one text, reads the others.
static const char* g_shown = nullptr;
static std::string g_copy;
static void hook() {
  ++g_hooks;
  if (g_shown && g_copy != g_shown) std::puts("the text of before is gone");
  g_shown = forge_app::program_text(forge_app::StateId::s1);
  g_copy = g_shown;
  std::printf("%s:", NAMES[static_cast<int>(list.change)]);
  for (int row = 0; row < list.size(); ++row) std::printf(" [%s|%s|%s]", list.cell(row, 0).c_str(), list.cell(row, 1).c_str(), list.cell(row, 2).c_str());
  std::printf(" picked %d start %d seeds %s total %s\\n", list.picked_row(), forge_app::program_flag(forge_app::FlagId::f0), forge_app::program_text(forge_app::StateId::s0), forge_app::program_text(forge_app::StateId::s1) + 33);
}
static void other() { ++g_hooks; }

struct Quiet : forge_app::Surface { void set_state(forge_app::StateId, const char*) override {} };

int main() {
  forge::changed();
  std::printf("posted before a window: %d\\n", g_posted);
  forge::add_hook(hook);
  forge::add_hook(hook);
  std::printf("hooks %d; inside %s [%s]\\n", g_hooks, forge_app::rows_inside.cell(0, 0).c_str(), forge_app::rows_inside.cell(1, 0).c_str());
  forge::add_hook(other);
  std::puts("pick");
  list.select(1);
  std::puts("at once");
  list.select(1);
  std::printf("told %s, posted %d\\n", g_picked.c_str(), turn());
  std::puts("busy");
  list.busy = true;
  list.select(-1);
  list.busy = false;
  std::printf("told %s, posted %d\\n", g_picked.c_str(), turn());
  std::puts("move");
  std::swap(g_rows[0], g_rows[1]);
  std::thread([] { for (int i = 0; i < 100; ++i) forge::changed(); }).join();
  std::printf("posted %d\\n", turn());
  std::puts("call");
  std::swap(g_rows[0], g_rows[1]);
  forge::changed();
  turn();
  Quiet surface;
  forge_app::action_call_start(surface);
  turn();
  std::puts("nothing new");
  forge::changed();
  turn();
  std::puts("remove");
  g_rows.pop_back();
  forge::changed();
  turn();
  std::printf("told '%s', posted %d\\n", g_picked.c_str(), turn());
  std::puts("out of range");
  list.select(7);
  std::printf("told '%s', posted %d, asked %d times\\n", g_picked.c_str(), turn(), g_asked);
}
`;

describe('given the common C++ of an app fed by its program', { skip: skipNoCxx }, () => {
  it('when it runs, then the rows are said in words, the selection follows its row, and one refresh serves many changes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-program-'));
    temporary.push(dir);
    const ir = await programIr();
    ir.windows = undefined;
    ir.handlers = ir.handlers.filter((handler) => handler.id.startsWith('call_'));
    writeFileSync(join(dir, 'forge_app.hpp'), generateAppHeader(ir));
    writeFileSync(join(dir, 'forge_program.hpp'), generateProgramHeader(ir));
    writeFileSync(join(dir, 'program.cpp'), generateProgramCpp(ir, false, true));
    writeFileSync(join(dir, 'actions.cpp'), generateActionsCpp(ir));
    writeFileSync(join(dir, 'test.cpp'), TEST);
    for (const name of PROGRAM_RUNTIME_FILES) copyFileSync(join(RUNTIME_DIR, name), join(dir, name));
    const program = buildCxx(dir, 'program', ['program.cpp', 'actions.cpp', 'program_ui.cpp', 'test.cpp'].map((name) => join(dir, name)), [dir]);
    const run = spawnSync(program, { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(run.stdout.trim().split(/\r?\n/), [
      'posted before a window: 0',
      'rows: [Alpha|Paused|8m 40s] [paused|odd|] picked -1 start 0 seeds 2 of 796 &known total never',
      'rows: [Alpha|Paused|8m 40s] [paused|odd|] picked -1 start 0 seeds 2 of 796 &known total never',
      'hooks 2; inside Off []',
      // Another window: what it read is new for the ones that are there too.
      'rows: [Alpha|Paused|8m 40s] [paused|odd|] picked -1 start 0 seeds 2 of 796 &known total never',
      'pick',
      // The menu of a right click opens in the same event: what follows the selection cannot wait for the main loop.
      'none: [Alpha|Paused|8m 40s] [paused|odd|] picked 1 start 1 seeds 2 of 796 &known total b',
      'at once',
      'none: [Alpha|Paused|8m 40s] [paused|odd|] picked 1 start 1 seeds 2 of 796 &known total b',
      'told b, posted 1',
      'busy',
      'told b, posted 0',
      'move',
      'rows: [paused|odd|] [Alpha|Paused|8m 40s] picked 0 start 1 seeds 2 of 796 &known total b',
      'posted 1',
      'call',
      'rows: [Alpha|Paused|8m 40s] [paused|odd|] picked 1 start 1 seeds 2 of 796 &known total b',
      'cells: [Alpha|Done|8m 40s] [paused|odd|] picked 1 start 1 seeds 2 of 796 &known total b',
      'nothing new',
      'none: [Alpha|Done|8m 40s] [paused|odd|] picked 1 start 1 seeds 2 of 796 &known total b',
      'remove',
      'rows: [Alpha|Done|8m 40s] picked -1 start 0 seeds 1 of 796 &known total ',
      'none: [Alpha|Done|8m 40s] picked -1 start 0 seeds 1 of 796 &known total ',
      "told '', posted 1",
      'out of range',
      "told '', posted 0, asked 10 times",
    ]);
  });
});

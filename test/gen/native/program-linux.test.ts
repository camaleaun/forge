// Runs a GTK app fed by C++ of its own under a virtual display. The program listens on a pipe: it changes its rows from
// another thread, and says what the window shows. Needs Linux with cmake, GTK 4, xvfb-run, dbus-run-session and xdotool.
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateProject, RUNTIME_DIR, runtimeFilesFor, writeProjectFiles } from '../../../src/gen/index.ts';
import { app } from '../../ir/menu-app.ts';
import { helloI18nOptions } from '../helpers.ts';
import { PROGRAM_APP } from '../program-app.ts';

const has = (command: string): boolean => spawnSync('sh', ['-c', `command -v ${command}`]).status === 0;
const canRun = process.platform === 'linux' && ['gtk4', 'libsoup-3.0'].every((name) => spawnSync('pkg-config', ['--exists', name]).status === 0) && ['cmake', 'xvfb-run', 'dbus-run-session', 'xdotool'].every(has);
const SKIP = !canRun && 'needs Linux with cmake, GTK 4, libsoup 3, xvfb-run, dbus-run-session and xdotool';

const dirs: string[] = [];
after(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

const APP = `const rows = programRows('torrents', { onPick: 'pickTorrent', preview: [{ id: 'x', cells: ['Made-up', ''] }] });
const canStart = programFlag('canStart');
const total = programText('total', { texts: { some: __('%s of %s') } });
const ask = state(true);
const openRemove = () => openWindow('confirm');
const yes = () => { call('removeOne'); closeWindow(); };
function Confirm() { return (<window title="Confirm"><text>{total}</text><button onClick={yes}>Yes</button></window>); }
export const windows = { confirm: Confirm };
export default function App() {
  return (<window title="Main">
    <table id="list" class="list" rows={rows} contextMenu={<menu><item enabled={canStart} onClick={call('start')}>Start</item></menu>}>
      <column width={150}>Name</column>
      <column width={90} texts={{ paused: __('Paused'), busy: __('Busy') }}>Status</column>
    </table>
    <button enabled={canStart} onClick={call('down')}>Down</button>
    <button onClick={when(ask, openRemove, call('removeOne'))}>Remove</button>
    <checkbox checked={ask}>Ask</checkbox>
    <text>{total}</text>
  </window>);
}
`;
const CSS = 'window { width: 300px; height: 330px; } .list { height: 200px; }';

// "state" says what is on the screen: the selected row, the first pixel in view, the text of the row with the focus, the
// rows from the first widget on, the button that follows a flag, and the text with the number of rows.
const PROGRAM = `#include <gtk/gtk.h>

#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <mutex>
#include <string>
#include <thread>

#include "forge_program.hpp"

namespace {
struct One { std::string id, status; };
std::mutex g_lock;
std::vector<One> g_all;
std::string g_picked;
bool g_listening = false;

std::vector<GtkWidget*> find(GtkWidget* from, GType type) {
  std::vector<GtkWidget*> found;
  if (G_TYPE_CHECK_INSTANCE_TYPE(from, type)) found.push_back(from);
  for (GtkWidget* child = gtk_widget_get_first_child(from); child; child = gtk_widget_get_next_sibling(child))
    for (GtkWidget* inside : find(child, type)) found.push_back(inside);
  return found;
}

void say_state() {
  GListModel* windows = gtk_window_get_toplevels();
  for (guint i = 0; i < g_list_model_get_n_items(windows); ++i) {
    g_autoptr(GtkWidget) window = GTK_WIDGET(g_list_model_get_item(windows, i));
    if (g_strcmp0(gtk_window_get_title(GTK_WINDOW(window)), "Main") != 0) continue;
    GtkWidget* view = find(window, GTK_TYPE_COLUMN_VIEW)[0];
    GtkSingleSelection* one = GTK_SINGLE_SELECTION(gtk_column_view_get_model(GTK_COLUMN_VIEW(view)));
    GtkWidget* focus = gtk_root_get_focus(GTK_ROOT(window));
    std::string on = "none";
    if (focus && gtk_widget_is_ancestor(focus, view)) {
      const auto labels = find(focus, GTK_TYPE_LABEL);
      on = labels.empty() ? "empty" : gtk_label_get_text(GTK_LABEL(labels[0]));
    } else if (focus) on = "elsewhere";
    std::string shown;
    for (GtkWidget* label : find(view, GTK_TYPE_LABEL))
      if (gtk_widget_has_css_class(label, "forge-cell") && gtk_widget_get_mapped(label)) shown += std::string(gtk_label_get_text(GTK_LABEL(label))) + ",";
    std::string text;
    for (GtkWidget* label : find(window, GTK_TYPE_LABEL))
      if (std::string(gtk_label_get_text(GTK_LABEL(label))).find(" of ") != std::string::npos) text = gtk_label_get_text(GTK_LABEL(label));
    const guint selected = gtk_single_selection_get_selected(one);
    std::printf("selected=%d of %u scroll=%d focus=%s down=%d total=%s told=%s shown=%s\\n", selected == GTK_INVALID_LIST_POSITION ? -1 : static_cast<int>(selected),
                g_list_model_get_n_items(G_LIST_MODEL(one)), static_cast<int>(gtk_adjustment_get_value(gtk_scrollable_get_vadjustment(GTK_SCROLLABLE(view)))), on.c_str(),
                gtk_widget_get_sensitive(find(window, GTK_TYPE_BUTTON)[0]), text.c_str(), g_picked.empty() ? "-" : g_picked.c_str(), shown.c_str());
    std::fflush(stdout);
  }
}

void command(const std::string& line) {
  std::unique_lock<std::mutex> held(g_lock);
  const std::string rest = line.substr(line.find(' ') + 1);
  const auto at = [](const std::string& id) { return std::find_if(g_all.begin(), g_all.end(), [&](const One& one) { return one.id == id; }); };
  if (line.rfind("add ", 0) == 0) g_all.insert(g_all.begin(), {rest, "paused"});
  else if (line.rfind("drop ", 0) == 0) g_all.erase(at(rest));
  else if (line.rfind("later ", 0) == 0) std::iter_swap(at(rest), at(rest) + 1);
  else if (line.rfind("sooner ", 0) == 0) std::iter_swap(at(rest), at(rest) - 1);
  else if (line.rfind("busy ", 0) == 0) at(rest)->status = "busy";
  else if (line == "clear") g_all.clear();
  held.unlock();
  forge::changed();
}

void listen() {
  if (g_listening) return;
  g_listening = true;
  const char* count = std::getenv("ROWS");
  for (int i = 0; i < std::atoi(count ? count : "3"); ++i) g_all.push_back({"r" + std::to_string(i), "paused"});
  std::thread([] {
    char line[99];
    while (std::fgets(line, sizeof line, stdin)) {
      const std::string words(line, std::string(line).find('\\n'));
      const bool asks = words == "state";
      if (!asks && words != "wait") command(words);
      // Once what came before is done and drawn.
      g_timeout_add_full(G_PRIORITY_LOW, 200, asks ? +[](gpointer) -> gboolean { say_state(); return G_SOURCE_REMOVE; } : +[](gpointer) -> gboolean {
        std::puts("done");
        std::fflush(stdout);
        return G_SOURCE_REMOVE;
      }, nullptr, nullptr);
    }
  }).detach();
}
}  // namespace

namespace forge_program {
std::vector<forge::Row> torrents() {
  std::lock_guard<std::mutex> held(g_lock);
  listen();
  std::vector<forge::Row> rows;
  for (const One& one : g_all) rows.push_back({one.id, {one.id, one.status}});
  return rows;
}
void pickTorrent(const std::string& id) { g_picked = id; }
bool canStart() {
  std::lock_guard<std::mutex> held(g_lock);
  for (const One& one : g_all) if (one.id == g_picked) return one.status == "paused";
  return false;
}
forge::Value total() {
  std::lock_guard<std::mutex> held(g_lock);
  return {"some", {g_picked.empty() ? "none" : g_picked, std::to_string(g_all.size())}};
}
void start() { command("busy " + g_picked); }
void down() { command("later " + g_picked); }
void removeOne() { command("drop " + g_picked); }
}  // namespace forge_program
`;

async function build(i18n = false, own = true, source = APP): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'forge-program-linux-'));
  dirs.push(dir);
  const ir = await app(source, 'linux', source === APP ? CSS : '');
  const options = i18n ? helloI18nOptions({ download: false, menu: false }) : undefined;
  const native = own ? [{ name: 'native/program.cpp', content: PROGRAM }] : [];
  writeProjectFiles(generateProject(ir, 'linux', { native, i18n: options }), dir);
  for (const name of runtimeFilesFor(options, 'linux', ir)) copyFileSync(join(RUNTIME_DIR, name), join(dir, name));
  for (const args of [['-S', dir, '-B', join(dir, 'build'), '-DCMAKE_BUILD_TYPE=Release'], ['--build', join(dir, 'build')]]) {
    const run = spawnSync('cmake', args, { encoding: 'utf8' });
    assert.equal(run.status, 0, `${run.stdout}${run.stderr}`);
  }
  return join(dir, 'build', 'hello');
}
const built = new Map<boolean, Promise<string>>();
const binary = (i18n = false): Promise<string> => {
  if (!built.has(i18n)) built.set(i18n, build(i18n));
  return built.get(i18n)!;
};

type Shown = { selected: string; of: string; scroll: number; focus: string; down: string; total: string; told: string; shown: string[] };

// Runs `steps` and returns what each `state` said. GTK must have nothing to complain about.
async function drive(steps: string, { rows = 3, i18n = false } = {}): Promise<Shown[]> {
  const program = await binary(i18n);
  const home = mkdtempSync(join(tmpdir(), 'forge-program-home-'));
  dirs.push(home);
  const script = join(home, 'drive.sh');
  writeFileSync(script, `set -eu
window() { xdotool search --sync --onlyvisible --name "^$1\\$" | head -n 1; }
focus() { xdotool windowfocus --sync "$(window "$1")" 2>/dev/null || true; sleep 1; }
keys() { for key in "$@"; do xdotool key "$key"; sleep 0.2; done; say wait; }
click() { xdotool mousemove --window "$(window Main)" "$1" "$2" click "\${3:-1}"; sleep 0.2; say wait; }
say() { echo "$*" >&3; read -r -t 20 answer <&4; echo "$answer"; }
state() { say state; }
mkfifo "${home}/pipe" "${home}/answers"
"${program}" < "${home}/pipe" > "${home}/answers" 2> "${home}/errors" & app=$!
exec 3> "${home}/pipe" 4< "${home}/answers"
focus Main
say wait
${steps}
kill -0 $app
kill $app
cat "${home}/errors"
`);
  const env = { PATH: process.env.PATH ?? '', HOME: home, XDG_CONFIG_HOME: home, GDK_BACKEND: 'x11', LANG: 'C.UTF-8', GTK_A11Y: 'none', ROWS: String(rows) };
  const run = spawnSync('xvfb-run', ['-a', '-s', '-screen 0 800x600x24', 'dbus-run-session', '--', 'bash', script], { encoding: 'utf8', env, timeout: 90_000 });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.doesNotMatch(run.stdout, /CRITICAL|WARNING/, run.stdout);  // xvfb-run puts the errors there
  return [...run.stdout.matchAll(/^selected=(\S+) of (\d+) scroll=(\d+) focus=(\S+) down=(\d) total=(.*?) told=(\S+) shown=(.*)$/gm)].map(([, selected, of, scroll, focus, down, total, told, shown]) => (
    { selected, of, scroll: Number(scroll), focus, down, total, told, shown: shown.split(',').slice(0, -1) }));
}
const names = (state: Shown): string[] => state.shown.filter((_, i) => i % 2 === 0);
// The middle of a row, by its number, in a table that is not scrolled.
const ROW = (n: number): string => `40 ${42 + 22 * n}`;
// The buttons and the box under the table.
const DOWN = '100 217', REMOVE = '100 251', ASK = '20 280';

describe('given a GTK app fed by its program', { skip: SKIP }, () => {
  for (const i18n of [false, true]) {
    it(`when it opens and a row is picked, then the program hears of it and what follows the selection changes${i18n ? ' (with language packs)' : ''}`, async () => {
      const [opened, picked, busy] = await drive(`state\nclick ${ROW(1)}\nstate\nsay busy r1\nstate`, { i18n });
      assert.deepEqual(opened, { selected: '-1', of: '3', scroll: 0, focus: opened.focus, down: '0', total: 'none of 3', told: '-', shown: ['r0', 'Paused', 'r1', 'Paused', 'r2', 'Paused'] });
      assert.deepEqual([picked.selected, picked.told, picked.down, picked.total, picked.focus], ['1', 'r1', '1', 'r1 of 3', 'r1']);
      assert.deepEqual([busy.selected, busy.down, busy.shown[3], busy.focus], ['1', '0', 'Busy', 'r1']);
    });
  }

  it('when the selected row moves, then the selection and the keyboard go with it', async () => {
    const [moved, next] = await drive(`click ${ROW(0)}\nsay later r0\nstate\nkeys Down\nstate`);
    assert.deepEqual([moved.selected, moved.told, moved.focus, names(moved)], ['1', 'r0', 'r0', ['r1', 'r0', 'r2']]);
    assert.deepEqual([next.selected, next.told, next.focus], ['2', 'r2', 'r2']);
  });

  it('when it is moved with a button, then the button keeps the focus and moves it again', async () => {
    const [moved, again] = await drive(`click ${ROW(0)}\nclick ${DOWN}\nstate\nkeys space\nstate`);
    assert.deepEqual([moved.selected, moved.told, moved.focus], ['1', 'r0', 'elsewhere']);
    assert.deepEqual([again.selected, again.told, again.focus, names(again)], ['2', 'r0', 'elsewhere', ['r1', 'r2', 'r0']]);
  });

  it('when the selected row is removed, then nothing is selected, and the keyboard still works there', async () => {
    for (const [n, left] of [[1, ['r0', 'r2']], [2, ['r0', 'r1']]] as const) {
      const [removed, next] = await drive(`click ${ROW(n)}\nsay drop r${n}\nstate\nkeys Up\nstate`);
      assert.deepEqual([removed.selected, removed.told, removed.down, removed.total, names(removed)], ['-1', '-', '0', 'none of 2', left]);
      assert.notEqual(removed.focus, 'none');
      assert.ok(Number(next.selected) >= 0, `the arrow picks a row: ${JSON.stringify(next)}`);
    }
  });

  it('when all the rows go and new ones come, then the table follows', async () => {
    const [empty, back] = await drive(`click ${ROW(2)}\nsay clear\nstate\nsay add new\nstate`);
    assert.deepEqual([empty.selected, empty.of, empty.told], ['-1', '0', '-']);
    assert.deepEqual([back.selected, back.of, names(back)], ['-1', '1', ['new']]);
  });

  it('when a long list is scrolled and its rows change, then it stays where it is', async () => {
    // The wheel, then a row in view.
    const [before, cells, moved, top, added, dropped] = await drive(`for i in 1 2 3 4 5 6; do click 40 100 5; done
click 40 130
state
say busy r40
state
say later r20
state
say later r0
state
say add new
state
say drop r99
state`, { rows: 100 });
    assert.ok(before.scroll > 100, String(before.scroll));
    for (const state of [cells, moved, top, added, dropped]) assert.equal(state.scroll, before.scroll);
    assert.equal(added.told, before.told);
    assert.equal(Number(added.selected), Number(before.selected) + 1);
    assert.equal(dropped.of, '100');
  });

  it('when the row in view at the top moves away, then the list does not scroll after it', async () => {
    const [before, after] = await drive('state\nsay later r0\nsay later r0\nsay later r0\nstate', { rows: 100 });
    assert.equal(before.scroll, 0);
    assert.equal(after.scroll, 0);
    assert.deepEqual(names(after).slice(0, 4), ['r1', 'r2', 'r3', 'r0']);
  });

  it('when another window opens for the first time, then the table of the first stays, and its action reaches the program', async () => {
    const [before, open, removed] = await drive(`for i in 1 2 3 4; do click 40 100 5; done
click 40 130
state
click ${REMOVE}
window Confirm > /dev/null
state
focus Confirm
keys space
state`, { rows: 100 });
    assert.deepEqual([open.selected, open.scroll, open.told], [before.selected, before.scroll, before.told]);
    assert.deepEqual([removed.selected, removed.of, removed.told], ['-1', '99', '-']);
  });

  it('when the condition is off, then the action goes the other way, without the window', async () => {
    const [removed] = await drive(`click ${ROW(1)}\nclick ${ASK}\nclick ${REMOVE}\nstate\n[ -z "$(xdotool search --onlyvisible --name '^Confirm$')" ]`);
    assert.deepEqual([removed.of, names(removed)], ['2', ['r0', 'r2']]);
  });

  it('when a row that is not selected is right clicked, then the item of its menu is already on', async () => {
    const [started] = await drive(`say busy r0\nclick ${ROW(0)}\nclick ${ROW(2)} 3\nsleep 1\nkeys Return\nstate`);
    assert.deepEqual([started.selected, started.told, started.shown[5], started.down], ['2', 'r2', 'Busy', '0']);
  });

  it('when the row with the keyboard moves out of view, then the list scrolls only to keep it there', async () => {
    const [last, moved, far] = await drive(`click 40 185\nstate\nsay later r7\nsay later r7\nsay later r7\nstate\nsay later r0\nstate`, { rows: 100 });
    assert.deepEqual([last.told, last.scroll], ['r7', 0]);
    assert.deepEqual([moved.selected, moved.focus], ['10', 'r7']);
    assert.ok(moved.scroll > 0 && moved.scroll < 100, String(moved.scroll));
    assert.equal(far.scroll, moved.scroll);
  });

  it('when the row with the keyboard was scrolled out of view before, then changes do not bring the list back to it', async () => {
    const [away, added, dropped, moved, next] = await drive(`click ${ROW(1)}\nfor i in 1 2 3 4 5 6; do click 40 100 5; done\nstate\nsay add new\nstate\nsay drop r0\nstate\nsay later r1\nstate\nkeys Down\nstate`, { rows: 100 });
    assert.ok(away.scroll > 100, String(away.scroll));
    for (const state of [added, dropped, moved]) assert.deepEqual([state.scroll, state.told, state.focus], [away.scroll, 'r1', 'r1']);
    assert.deepEqual([next.selected, next.told], [String(Number(moved.selected) + 1), 'r3']);
  });

  it('when stored states, conditions in another window and the screens of setup are there too, then it builds', async () => {
    const more = PROGRAM_APP.replace("const wide = state(false);", "const wide = state(false); const name = state('', { save: 'name' });\nfunction Setup() { return (<window title=\"S\"><steps><step id=\"one\"><button onClick={when(wide, finish)}>b</button></step></steps></window>); }\nexport const setup = Setup;")
      .replace('<text>{seeds}</text>', '<text>{seeds}</text><input value={name} />');
    for (const i18n of [false, true]) await build(i18n, false, more);
  });
});

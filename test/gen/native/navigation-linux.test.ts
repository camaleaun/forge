// Runs a generated GTK app with rows and lists under a virtual display and works it from the keyboard: what the
// app stores tells what was picked. Needs Linux with g++, GTK 4, xvfb-run, dbus-run-session and xdotool.
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateProject, writeProjectFiles, RUNTIME_DIR } from '../../../src/gen/index.ts';
import type { Ir } from '../../../src/ir/types.ts';
import { helloI18nOptions } from '../helpers.ts';
import { navigationIr } from '../navigation-app.ts';

const has = (command: string): boolean => spawnSync('sh', ['-c', `command -v ${command}`]).status === 0;
const gtk = spawnSync('pkg-config', ['--cflags', '--libs', 'gtk4'], { encoding: 'utf8' });
const canRun = process.platform === 'linux' && gtk.status === 0 && ['g++', 'xvfb-run', 'dbus-run-session', 'xdotool'].every(has);
const SKIP = !canRun && 'needs Linux with g++, GTK 4, xvfb-run, dbus-run-session and xdotool';
const APP_ID = 'local.forge.hello';

const dirs: string[] = [];
after(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

function compile(ir: Ir, i18n = false): string {
  const dir = mkdtempSync(join(tmpdir(), 'forge-navigation-linux-'));
  dirs.push(dir);
  const files = generateProject(ir, 'linux', i18n ? { i18n: helloI18nOptions() } : {});
  writeProjectFiles(files, dir);
  const units = [...files.keys()].filter((name) => /^(ui_.*|actions|cli_router)\.cpp$/.test(name)).map((name) => join(dir, name));
  // An app without command line flags or buttons leaves a parameter and a handler unused.
  const flags = ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-Wno-unused-parameter', '-Wno-unused-function', '-I', dir, '-I', RUNTIME_DIR];
  const cflags = gtk.stdout.trim().split(/\s+/);
  const args = i18n ? [...flags, '-fsyntax-only', ...units, ...cflags.filter((flag) => !flag.startsWith('-l'))] : [...flags, join(RUNTIME_DIR, 'main.cpp'), ...units, ...cflags, '-o', join(dir, 'app')];
  const result = spawnSync('g++', args, { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return dir;
}

// Starts the app with `stored` already saved, sends it the keys and returns what is stored after each "snapshot".
function drive(dir: string, stored: string, steps: string): string[] {
  const config = mkdtempSync(join(dir, 'config-'));
  mkdirSync(join(config, APP_ID));
  writeFileSync(join(config, APP_ID, 'values.ini'), `[values]\n${stored}\n`);
  const script = join(config, 'drive.sh');
  writeFileSync(script, `set -eu
window() { xdotool search --sync --name "^$1\\$" | head -n 1; }
focus() { xdotool windowfocus --sync "$(window "$1")" 2>/dev/null || true; sleep 1; }
keys() { for key in "$@"; do xdotool key "$key"; sleep 0.3; done; }
taken=0
snapshot() { taken=$((taken + 1)); cp "${config}/${APP_ID}/values.ini" "${config}/snapshot$taken"; echo $taken > "${config}/taken"; }
"${join(dir, 'app')}" & app=$!
focus Main
${steps}
kill $app
`);
  const env = { PATH: process.env.PATH ?? '', HOME: config, XDG_CONFIG_HOME: config, GDK_BACKEND: 'x11' };
  const result = spawnSync('xvfb-run', ['-a', '-s', '-screen 0 800x600x24', 'dbus-run-session', '--', 'bash', script], { encoding: 'utf8', env, timeout: 90000 });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const taken = Number(readFileSync(join(config, 'taken'), 'utf8'));
  return Array.from({ length: taken }, (_, i) => readFileSync(join(config, `snapshot${i + 1}`), 'utf8'));
}

const ROWS = '<radio row group={page} value="general" icon={gear}>General</radio><radio row group={page} value="more" count={count}>More</radio><radio row group={page} value="last" count={0}>Last</radio><checkbox checked={on}>On</checkbox>';
const SELECT = '<select group={kind}><option value="none">None</option><option value="http">HTTP</option><option value="socks">SOCKS</option></select>';

describe('given a GTK window with rows', { skip: SKIP }, () => {
  it('when it opens and Tab goes around, then the picked row stays; the arrows move among the rows and pick', async () => {
    const dir = compile(await navigationIr(ROWS));
    const [opened, tabbed] = drive(dir, 'page=more', 'snapshot\nkeys Tab Tab Tab Tab\nsnapshot');
    assert.match(opened, /^page=more$/m);
    assert.match(tabbed, /^page=more$/m);
    const [down, up] = drive(dir, 'page=more', 'keys Down\nsnapshot\nkeys Up Up\nsnapshot');
    assert.match(down, /^page=last$/m);
    assert.match(up, /^page=general$/m);
  });
});

describe('given a GTK window with a list of a choice', { skip: SKIP }, () => {
  it('when a value is picked, then it is stored at once', async () => {
    const [opened, picked] = drive(compile(await navigationIr(SELECT)), 'proxy=http', 'snapshot\nkeys space Down Return\nsnapshot');
    assert.match(opened, /^proxy=http$/m);
    assert.match(picked, /^proxy=none$/m);
  });
  it('when the window keeps its changes, then a picked value is stored only by saving', async () => {
    const dir = compile(await navigationIr(`${ROWS}${SELECT}<button onClick={saveSettings}>Save</button>`, { window: true }));
    const [picked, saved] = drive(dir, 'proxy=http', 'keys space\nfocus Preferences\nkeys Tab Tab space Down Return\nsnapshot\nkeys Tab space\nsnapshot');
    assert.match(picked, /^proxy=http$/m);
    assert.match(saved, /^proxy=none$/m);
  });
});

describe('given rows and lists in an app with languages', { skip: SKIP }, () => {
  it('when it is compiled, in the main window and in another one, then the compiler accepts it without warnings', async () => {
    const body = `${ROWS}<radio row group={page} value="messages" count={__('none')}>{__('Messages')}</radio>${SELECT.replace('>None<', ">{__('None')}<")}`;
    for (const window of [false, true]) compile(await navigationIr(body, { window }), true);
  });
});

describe('given rows and lists in the setup screens', { skip: SKIP }, () => {
  it('when they are compiled, then the compiler accepts them without warnings', async () => {
    compile(await navigationIr(`${ROWS}${SELECT}<button enabled={not(on)}>x</button><button onClick={finish}>Finish</button>`, { setup: true }), true);
  });
});

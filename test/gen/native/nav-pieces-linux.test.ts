// Runs a generated GTK app with menus, a field of several lines and a view that scrolls under a virtual display and
// works it with the keyboard and the mouse: what the app stores and the size of its window tell what happened.
// Needs Linux with g++, GTK 4, xvfb-run, dbus-run-session and xdotool.
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateProject, writeProjectFiles, RUNTIME_DIR } from '../../../src/gen/index.ts';
import type { Ir } from '../../../src/ir/types.ts';
import { helloI18nOptions } from '../helpers.ts';
import { NAVIGATION_STATES, navigationIr } from '../navigation-app.ts';

const has = (command: string): boolean => spawnSync('sh', ['-c', `command -v ${command}`]).status === 0;
const gtk = spawnSync('pkg-config', ['--cflags', '--libs', 'gtk4'], { encoding: 'utf8' });
const canRun = process.platform === 'linux' && gtk.status === 0 && ['g++', 'xvfb-run', 'dbus-run-session', 'xdotool'].every(has);
const SKIP = !canRun && 'needs Linux with g++, GTK 4, xvfb-run, dbus-run-session and xdotool';
const APP_ID = 'local.forge.hello';

const app = (body: string, { css = '', window = false, setup = false } = {}): Promise<Ir> =>
  navigationIr(body, { css, window, setup, states: `import './App.css';\n${NAVIGATION_STATES}` });

const dirs: string[] = [];
after(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

function compile(ir: Ir, i18n: false | { menu: boolean } = false): string {
  const dir = mkdtempSync(join(tmpdir(), 'forge-nav-pieces-linux-'));
  dirs.push(dir);
  const files = generateProject(ir, 'linux', i18n ? { i18n: helloI18nOptions(i18n) } : {});
  writeProjectFiles(files, dir);
  const units = [...files.keys()].filter((name) => /^(ui_.*|actions|cli_router)\.cpp$/.test(name)).map((name) => join(dir, name));
  const flags = ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-Wno-unused-parameter', '-Wno-unused-function', '-I', dir, '-I', RUNTIME_DIR];
  if (i18n) flags.push('-DFORGE_MNEMONICS');
  const cflags = gtk.stdout.trim().split(/\s+/);
  const args = i18n ? [...flags, '-fsyntax-only', ...units, ...cflags.filter((flag) => !flag.startsWith('-l'))] : [...flags, join(RUNTIME_DIR, 'main.cpp'), ...units, ...cflags, '-o', join(dir, 'app')];
  const result = spawnSync('g++', args, { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return dir;
}

// Starts the app with `stored` already saved and runs `steps`. Returns what each "snapshot" found stored, and what
// the steps printed.
function drive(dir: string, stored: string, steps: string): { stored: string[]; out: string } {
  const config = mkdtempSync(join(dir, 'config-'));
  mkdirSync(join(config, APP_ID));
  writeFileSync(join(config, APP_ID, 'values.ini'), `[values]\n${stored}\n`);
  const script = join(config, 'drive.sh');
  writeFileSync(script, `set -eu
window() { xdotool search --sync --name "^$1\\$" | head -n 1; }
focus() { xdotool windowfocus --sync "$(window "$1")" 2>/dev/null || true; sleep 1; }
keys() { for key in "$@"; do xdotool key "$key"; sleep 0.3; done; }
click() { xdotool mousemove --window "$(window "$1")" "$2" "$3" click "\${4:-1}"; sleep 0.5; }
height() { eval "$(xdotool getwindowgeometry --shell "$(window "$1")")"; echo "height=$HEIGHT"; }
taken=0
snapshot() { taken=$((taken + 1)); cp "${config}/${APP_ID}/values.ini" "${config}/snapshot$taken"; }
"${join(dir, 'app')}" & app=$!
focus Main
${steps}
echo "taken=$taken"
kill $app
`);
  const env = { PATH: process.env.PATH ?? '', HOME: config, XDG_CONFIG_HOME: config, GDK_BACKEND: 'x11' };
  const result = spawnSync('xvfb-run', ['-a', '-s', '-screen 0 800x600x24', 'dbus-run-session', '--', 'bash', script], { encoding: 'utf8', env, timeout: 90000 });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const taken = Number(/^taken=(\d+)$/m.exec(result.stdout)![1]);
  return { stored: Array.from({ length: taken }, (_, i) => readFileSync(join(config, `snapshot${i + 1}`), 'utf8')), out: result.stdout };
}

const LINES = Array.from({ length: 30 }, (_, i) => `<text>Line ${i}</text>`).join('');

describe('given a GTK window with a view that scrolls', { skip: SKIP }, () => {
  it('when its content is taller than the window, then the window keeps its height and Tab reaches what is below', async () => {
    const dir = compile(await app(`<view class="page"><checkbox checked={on}>Top</checkbox>${LINES}<checkbox checked={auth}>Bottom</checkbox></view>`, { css: 'window { width: 300px; height: 200px; } .page { flex: 1; overflow: scroll; }' }));
    const { stored, out } = drive(dir, 'on=false\nauth=false', 'height Main\nkeys Tab space\nsnapshot');
    assert.match(out, /^height=200$/m);
    assert.match(stored[0], /^auth=true$/m);
  });
});

describe('given a GTK window with a field of several lines', { skip: SKIP }, () => {
  it('when Enter is pressed in it, then the primary button is not', async () => {
    const states = `import './App.css';\n${NAVIGATION_STATES}const name = state('');\nfunction W() { return (<window title="Second"><text>x</text></window>); }\nexport const windows = { w: W };\n`;
    const dir = compile(await navigationIr(`<input value={name} lines={4} /><button primary onClick={() => openWindow('w')}>OK</button>`, { states }));
    const { out } = drive(dir, 'on=false', 'keys a Return b\necho "second=$(xdotool search --name \'^Second$\' | wc -l)"\nkeys Tab space\necho "after=$(xdotool search --sync --name \'^Second$\' | wc -l)"');
    assert.match(out, /^second=0$/m);
    assert.match(out, /^after=1$/m);
  });
  it('when it is compiled with languages, in every kind of window, then the compiler accepts it', async () => {
    const body = '<input value={count} lines={3} /><input value={count} />';
    for (const where of [{}, { window: true }, { setup: true }]) {
      compile(await app(body, where), { menu: false });
      compile(await app(body, where));
    }
  });
  it('when its height follows the window, then the compiler accepts it', async () => {
    compile(await app('<input value={count} lines={3} />', { css: '@media (max-width: 500px) { input { height: 40px; } }' }));
  });
});

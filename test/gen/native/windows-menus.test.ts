// The menus, fields of several lines and views that scroll of a generated Windows app, built with Visual C++ (warnings
// are errors) and driven with win_probe.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { generateProject, runtimeFilesFor, writeProjectFiles, RUNTIME_DIR } from '../../../src/gen/index.ts';
import type { I18nGenOptions } from '../../../src/gen/i18n-options.ts';
import type { Ir, Node } from '../../../src/ir/types.ts';
import { compile, msvcEnvironment, skipNoMsvc } from './msvc.ts';
import { ROOT } from '../helpers.ts';
import { menusIr } from '../windows-menus-app.ts';
import { irOf } from '../windows-nav-app.ts';
import { bundledArabic } from './rtl-irs.ts';
import './windows-data.suite.ts';
import './windows-program.suite.ts';

const hasCmake = spawnSync('cmake', ['--version']).status === 0;
const skip = skipNoMsvc || (!hasCmake && 'needs cmake');
const APP_ID = `local.forge.menus-${process.pid}`;
const running = new Set<ChildProcess>();
let base = '';
let probe = '';
const cleanEnv = (env: Record<string, string>) => ({ ...process.env, LANG: '', LC_ALL: '', LC_MESSAGES: '', FORGE_LOCALE: '', FORGE_LOCALE_PREFERENCE: 'en', ...env });

function start(command: string, args: string[], env = process.env): Promise<{ status: number | null; output: string }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { env });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('close', (status) => resolve({ status, output }));
  });
}

async function build(name: string, ir: Ir, options: { i18n?: I18nGenOptions; windowsTables?: boolean } = {}): Promise<string> {
  const source = join(base, `${name} source`);
  const out = join(base, `${name} build`);
  writeProjectFiles(generateProject(ir, 'windows', { appId: APP_ID, ...options }), source);
  for (const file of runtimeFilesFor(options.i18n, 'windows', ir)) writeFileSync(join(source, file), readFileSync(join(RUNTIME_DIR, file)));
  const configured = await start('cmake', ['-S', source, '-B', out, '-G', 'NMake Makefiles'], msvcEnvironment());
  assert.equal(configured.status, 0, configured.output);
  const built = await start('cmake', ['--build', out, '--config', 'Release'], msvcEnvironment());
  assert.equal(built.status, 0, built.output);
  assert.doesNotMatch(built.output, /warning C\d+|warning LNK\d+/, built.output);
  return join(out, `${ir.app.name}.exe`);
}

function open(binary: string, env: Record<string, string> = {}) {
  const child = spawn(binary, [], { env: cleanEnv(env), stdio: 'ignore' });
  running.add(child);
  child.on('exit', () => running.delete(child));
  return {
    stop: () => child.kill(),
    drive: async (...commands: string[]): Promise<string[]> => {
      const result = await start(probe, [String(child.pid), ...commands]);
      assert.equal(result.status, 0, result.output);
      return result.output.trim().split(/\r?\n/);
    },
  };
}

// The same app without the pieces, to say what they weigh.
function without(ir: Ir): Ir {
  const strip = (node: Node): Node => {
    const { lines: _, ...kept } = node;
    const { overflow: __, ...style } = kept.style;
    return { ...kept, style, children: kept.children.filter((child) => child.kind !== 'menubar' && child.kind !== 'menu').map(strip) };
  };
  return { ...ir, root: strip(ir.root), windows: ir.windows?.map(({ name, root }) => ({ name, root: strip(root) })) };
}

// The state and text of each visible control, and where it is.
const controls = (dump: string[]) => dump.slice(1).filter((line) => /^\w+( -?\d+){4} /.test(line)).map((line) => {
  const [type, x, y, w, h, ...rest] = line.split(' ');
  return { type, x: Number(x), y: Number(y), w: Number(w), h: Number(h), text: rest.slice(1).join(' ') };
});

// A column of many boxes and a field of several lines in a view that scrolls, over a button.
const scrollIr = () => irOf(`const on = state(false);
const notes = state('');
const said = state('quiet');
export default function App() {
  return (
    <window title="Scroll">
      <view class="page">
        <group title="Notes"><text class="long">A text that is long enough to wrap onto a second line in a window as narrow as this one is.</text></group>
        <input value={notes} lines={3} />
        ${Array.from({ length: 20 }, (_, i) => `<checkbox checked={on}>Box ${i}</checkbox>`).join('\n        ')}
      </view>
      <text>{said}</text>
      <button primary onClick={() => said.set('pressed')}>OK</button>
    </window>
  );
}
`, 'window { width: 300px; height: 240px; padding: 8px; gap: 6px; } .page { flex: 1; overflow: scroll; gap: 4px; } .long { white-space: normal; }');

describe('given the menus and the views that scroll of a Windows app', { skip }, () => {
  let menus = '';
  let written = '';
  let tabled = '';

  before(async () => {
    base = mkdtempSync(join(tmpdir(), 'forge win menus '));
    probe = compile(base, 'probe', [join(ROOT, 'test/gen/fixtures/win_probe.cpp')], { libs: ['user32.lib', 'gdi32.lib'] });
    const light = await scrollIr();
    light.app.darkMode = false;
    [menus, written, tabled] = await Promise.all([
      build('menus', await menusIr()),
      build('scroll', await scrollIr()),
      build('scroll-table', await scrollIr(), { windowsTables: true }),
    ]);
    await Promise.all([
      build('menus-rtl', await menusIr(), { i18n: bundledArabic() }),
      build('scroll-rtl', await scrollIr(), { i18n: bundledArabic(), windowsTables: true }),
      build('scroll-light', light),
    ]);
  });
  after(() => {
    for (const child of running) child.kill();
    spawnSync('reg', ['delete', `HKCU\\Software\\${APP_ID}`, '/f']);
    rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  it('when they are built, then their weight is said', async () => {
    const [noMenus, noScroll] = await Promise.all([build('menus-without', without(await menusIr())), build('scroll-without', without(await scrollIr()))]);
    console.log(`Windows ${process.arch}: menus ${statSync(menus).size} bytes, without ${statSync(noMenus).size}; views that scroll and lines ${statSync(written).size} bytes, without ${statSync(noScroll).size}`);
  });

  for (const appearance of ['light', 'dark']) {
    it(`when the menu bar is used in ${appearance}, then items, shortcuts and right clicks do what they say`, async () => {
      spawnSync('reg', ['delete', `HKCU\\Software\\${APP_ID}`, '/f']);
      const app = open(menus, { FORGE_APPEARANCE: appearance });
      const said = async (...commands: string[]) => controls(await app.drive(...commands, 'wait', '200', 'dump')).filter((c) => c.type === 'Static').at(-1)!.text;
      assert.deepEqual(await app.drive('wait', '300', 'bar'), ['bar File', 'bar &Options', 'bar &Help']);
      assert.deepEqual((await app.drive('menu')).slice(0, 3), ['menu File', '&Open\tCtrl+Shift+O', '- Remove\tDel']);
      assert.equal(await said('keys', '5', '4f'), 'open');
      assert.equal(await said('keys', '0', '2e'), 'open', 'a disabled item has no shortcut');
      // The view under the button has its own menu, and the button another: the innermost one.
      assert.deepEqual((await app.drive('context', '200', '100', '0')), ['item On']);
      assert.deepEqual((await app.drive('context', '200', '10', '0')), ['item Say']);
      assert.equal(await said(), 'button');
      assert.equal(await said('keys', '0', '2e'), 'gone', 'Del outside a field');
      assert.equal(await said('choose', '0'), 'open');
      // Where one Tab leads depends on where the focus was, which the menus and the runner decide: go until the field has it.
      let typing = false;
      for (let i = 0; i < 4 && !typing; ++i) typing = (await app.drive('key', 'tab', 'dump')).some((line) => /^Edit .* on\+focus /.test(line));
      assert.ok(typing, 'Tab reaches the field');
      assert.notEqual(await said('keys', '0', '2e'), 'gone', 'Del in a field is the field\'s');
      await app.drive('keys', '0', '75', 'wait', '200');
      assert.match(spawnSync('reg', ['query', `HKCU\\Software\\${APP_ID}\\values`, '/v', 'menuStatus'], { encoding: 'utf8' }).stdout, /0x0/);
      app.stop();
    });
  }

  for (const how of ['written', 'table'] as const) {
    it(`when a view scrolls (${how}), then the wheel and the keyboard move what is in it, and nothing else`, async () => {
      const app = open(how === 'written' ? written : tabled, { FORGE_APPEARANCE: 'light' });
      const first = controls(await app.drive('wait', '300', 'dump'));
      const find = (list: typeof first, text: string) => list.find((c) => c.text === text)!;
      const bar = first.find((c) => c.type === 'ScrollBar')!;
      const [box, ok] = [find(first, 'Box 0'), find(first, 'OK')];
      assert.ok(box.x + box.w <= bar.x, `the box ${box.x + box.w} ends before the bar ${bar.x}`);
      const after = controls(await app.drive('wheel', '1', 'dump'));
      assert.equal(find(after, 'Box 0').y, box.y - 48);
      assert.equal(find(after, 'OK').y, ok.y);
      // Enter starts a line in the field and does not press the default button.
      const typed = controls(await app.drive('wheel', '-9', 'key', 'tab', 'key', 'enter', 'dump'));
      assert.ok(!typed.some((c) => c.text === 'pressed'));
      // Tab walks to a box that is out of sight, which comes into sight.
      const walked = controls(await app.drive(...Array.from({ length: 20 }, () => ['key', 'tab']).flat(), 'dump'));
      const focused = find(walked, 'Box 19');
      assert.ok(focused.y >= bar.y && focused.y + focused.h <= bar.y + bar.h, `${focused.y} in ${bar.y} ${bar.h}`);
      app.stop();
    });
  }
});

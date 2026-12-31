// Imported by windows-menus.test.ts, not a test file of its own: both open popups and dialogs that take the front from
// each other, so they run one after the other.
// The tables, stored texts and file dialogs of a generated Windows app, built with Visual C++ (warnings are errors) and driven with win_probe.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { generateProject, runtimeFilesFor, writeProjectFiles, RUNTIME_DIR } from '../../../src/gen/index.ts';
import type { I18nGenOptions } from '../../../src/gen/i18n-options.ts';
import type { Ir, Node } from '../../../src/ir/types.ts';
import { compile, msvcEnvironment, skipNoMsvc } from './msvc.ts';
import { ROOT } from '../helpers.ts';
import { tableIr, textsIr } from '../windows-data-app.ts';
import { bundledArabic } from './rtl-irs.ts';

const hasCmake = spawnSync('cmake', ['--version']).status === 0;
const skip = skipNoMsvc || (!hasCmake && 'needs cmake');
const APP_ID = `local.forge.data-${process.pid}`;
const running = new Set<ChildProcess>();
let base = '';
let probe = '';
const shots = process.env.FORGE_SHOTS;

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
  const child = spawn(binary, [], { env: { ...process.env, LANG: '', LC_ALL: '', LC_MESSAGES: '', FORGE_LOCALE: '', FORGE_LOCALE_PREFERENCE: 'en', ...env }, stdio: 'ignore' });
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

// The state and text of each visible control.
const controls = (dump: string[]) => dump.slice(1).filter((line) => /^\w+( -?\d+){4} /.test(line)).map((line) => {
  const [type, x, y, w, h, state, ...text] = line.split(' ');
  return { type, x: Number(x), y: Number(y), w: Number(w), h: Number(h), state, text: text.join(' ') };
});

// The same app without its tables, to say what they weigh.
function without(ir: Ir): Ir {
  const strip = (node: Node): Node => ({ ...node, children: node.children.filter((child) => child.kind !== 'table').map(strip) });
  return { ...ir, root: strip(ir.root) };
}

// A table that picks, one that does not, and what follows the first.
const BODY = `<table group={picked} contextMenu={<menu><item enabled={is(picked, 'b')}>Start</item></menu>}>
  <column width={120} align="center">Name</column><column width={60} align="end">Size</column>
  <row value="a" cells={['One', 1]} /><row value="b" cells={['Two', 2]} />
</table>
<table><column width={120}>Other</column><row cells={['x']} /></table>
<button enabled={not(is(picked, 'none'))} onClick={() => saveSettings()}>Remove</button>
<text visible={is(picked, 'b')}>The second</text>`;
// A stored text in a field and in a label, in the app's window and in another one that waits to be saved.
const TEXTS = `<input value={dir} /><text>{dir}</text><button onClick={() => dir.set('D:\\\\set')}>Set</button>`;
const WAITS = `<input value={dir} /><button enabled={unsaved()} onClick={() => saveSettings()}>Apply</button>`;
const CHOOSE = `<text>{dir}</text><text>{file}</text><button onClick={chooseFolder(dir)}>Folder</button>
<button onClick={chooseFile(file, { name: 'Torrents', extensions: ['torrent'] })}>File</button>`;
const stored = () => spawnSync('reg', ['query', `HKCU\\Software\\${APP_ID}\\values`, '/v', 'dataDir'], { encoding: 'utf8' }).stdout.replace(/\s+$/, '').split('REG_SZ').at(-1)!.trim();
const CSS = 'window { width: 260px; height: 340px; padding: 8px; gap: 6px; }';

describe('given the tables of a Windows app', { skip }, () => {
  const made: Record<string, string> = {};

  before(async () => {
    base = mkdtempSync(join(tmpdir(), 'forge win data '));
    if (shots) mkdirSync(shots, { recursive: true });
    probe = compile(base, 'probe', [join(ROOT, 'test/gen/fixtures/win_probe.cpp')], { libs: ['user32.lib', 'gdi32.lib'] });
    const main = () => tableIr(BODY.replace('onClick={() => saveSettings()}', 'onClick={() => quit()}'), { css: CSS });
    const light = await main();
    light.app.darkMode = false;
    const builds: [string, Promise<string>][] = [
      ['written', build('list', await main())],
      ['table', build('list-table', await main(), { windowsTables: true })],
      ['light', build('list-light', light)],
      ['rtl', build('list-rtl', await main(), { i18n: bundledArabic(), windowsTables: true })],
      ['window', build('list-window', await tableIr(BODY, { window: true, css: CSS }))],
      ['texts', build('texts', await textsIr(TEXTS, { css: CSS }))],
      ['texts-rtl', build('texts-rtl', await textsIr(TEXTS.replace("'D:\\\\set'", "__('Name')"), { css: CSS }), { i18n: bundledArabic(), windowsTables: true })],
      ['choose', build('choose', await textsIr(CHOOSE, { css: CSS, head: "const file = state('none');\n" }))],
      ['waits', build('waits', await textsIr(WAITS, { window: true, css: CSS }))],
    ];
    for (const [name, binary] of builds) made[name] = await binary;
  });
  after(() => {
    for (const child of running) child.kill();
    spawnSync('reg', ['delete', `HKCU\\Software\\${APP_ID}`, '/f']);
    rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  it('when they are built, then their weight is said', async () => {
    const plain = await build('list-without', without(await tableIr(BODY.replace('onClick={() => saveSettings()}', 'onClick={() => quit()}'), { css: CSS })));
    console.log(`Windows ${process.arch}: an app with two tables ${statSync(made.written).size} bytes, without them ${statSync(plain).size}`);
  });

  it('when it opens in Arabic, then the table is mirrored and still picks', async () => {
    const app = open(made.rtl, { FORGE_APPEARANCE: 'light', FORGE_LOCALE_PREFERENCE: 'ar' });
    const directions = await app.drive('wait', '500', 'directions');
    assert.ok(directions.some((line) => /^SysListView32.* mirrored$/.test(line)), directions.join('\n'));
    assert.equal((await app.drive('row', '0', '1', 'list', '0'))[0], 'list 2 1');
    if (shots) await app.drive('shot', join(shots, 'table-rtl-arabic.bmp'));
    app.stop();
  });

  for (const [how, appearance] of [['written', 'light'], ['written', 'dark'], ['table', 'light'], ['table', 'dark'], ['light', 'dark'], ['rtl', 'dark']]) {
    it(`when rows are picked (${how}, ${appearance}), then what follows them does`, async () => {
      const app = open(made[how], { FORGE_APPEARANCE: appearance });
      const now = async (...commands: string[]) => {
        const out = await app.drive(...commands, 'wait', '200', 'list', '0', 'dump');
        const all = controls(out.slice(1));
        return { list: out.find((line) => /^list /.test(line)), button: all.find((c) => c.type === 'Button')!.state.split('+')[0], second: all.some((c) => c.type === 'Static') };
      };
      assert.deepEqual(await now('wait', '300'), { list: 'list 2 -1', button: 'off', second: false });
      assert.deepEqual(await now('row', '0', '1'), { list: 'list 2 1', button: 'on', second: true });
      // A press on no row leaves the selection, with either button.
      assert.deepEqual(await now('row', '0', '4'), { list: 'list 2 1', button: 'on', second: true });
      assert.deepEqual(await now('row', '0', '0'), { list: 'list 2 0', button: 'on', second: false });
      // A right click picks the row under it before the menu shows: its item is on, which it is for the second row only.
      // On windows-2025 the menu of a posted click sometimes does not open, even with the program in front (cause not
      // known): asked again then. The row has to be picked every time, and a menu that opens has to be right.
      let menu: string[] = [];
      for (let tries = 0; tries < 4; ++tries) {
        await app.drive('row', '0', '0');
        menu = await app.drive('rightrow', '0', '1');
        assert.deepEqual(await now(), { list: 'list 2 1', button: 'on', second: true });
        if (!menu[0]?.startsWith('no menu')) break;
        console.log(menu[0]);
      }
      assert.deepEqual(menu, ['item Start']);
      // Nothing is selected in a table without a choice.
      assert.equal((await app.drive('row', '1', '0', 'list', '1'))[0], 'list 1 -1');
      const table = controls(await app.drive('dump')).find((c) => c.type === 'SysListView32')!;
      const [background] = await app.drive('pixel', String(table.x + table.w - 6), String(table.y + table.h - 6));
      // The selected row, the second one, can be told from the rows around it.
      const [selected] = await app.drive('pixel', String(table.x + 6), String(table.y + 50));
      assert.notEqual(selected, background, 'the selection shows');
      if (how !== 'rtl') assert.equal(background, appearance === 'dark' && how !== 'light' ? '2b2b2b' : 'ffffff');
      if (shots) await app.drive('shot', join(shots, `table-${how}-${appearance}.bmp`));
      app.stop();
    });
  }

  for (const how of ['texts', 'texts-rtl']) {
    it(`when a stored text is typed or set (${how}), then it is shown and stored at once`, async () => {
      spawnSync('reg', ['delete', `HKCU\\Software\\${APP_ID}`, '/f']);
      let app = open(made[how]);
      const shown = async (...commands: string[]) => controls(await app.drive(...commands, 'wait', '200', 'dump')).filter((c) => c.type === 'Edit' || c.type === 'Static').map((c) => c.text);
      assert.deepEqual(await shown('wait', '300'), ['C:\\Downloads', 'C:\\Downloads']);
      assert.deepEqual(await shown('fill', '0', 'E:\\typed'), ['E:\\typed', 'E:\\typed']);
      assert.equal(stored(), 'E:\\typed');
      if (how === 'texts') {
        assert.deepEqual(await shown('click', 'Set'), ['D:\\set', 'D:\\set']);
        assert.equal(stored(), 'D:\\set');
      }
      app.stop();
      const kept = stored();
      app = open(made[how]);
      assert.deepEqual(await shown('wait', '300'), [kept, kept]);
      app.stop();
    });
  }

  it('when a window holds a stored text back, then only saving stores it', async () => {
    spawnSync('reg', ['delete', `HKCU\\Software\\${APP_ID}`, '/f']);
    const app = open(made.waits);
    const now = async (...commands: string[]) => {
      const all = controls(await app.drive('title', 'W', ...commands, 'wait', '200', 'dump'));
      return [all.find((c) => c.type === 'Edit')!.text, all.find((c) => c.type === 'Button')!.state.split('+')[0]];
    };
    await app.drive('wait', '300', 'click', 'O', 'wait', '300');
    assert.deepEqual(await now('fill', '0', 'E:\\held'), ['E:\\held', 'on']);
    assert.equal(stored(), '');
    // Closed without saving: what was typed is gone.
    await app.drive('title', 'W', 'close', 'title', 'M', 'click', 'O', 'wait', '300');
    assert.deepEqual(await now(), ['C:\\Downloads', 'off']);
    assert.deepEqual(await now('fill', '0', 'E:\\held', 'click', 'Apply'), ['E:\\held', 'off']);
    assert.equal(stored(), 'E:\\held');
    app.stop();
  });

  it('when a file or a folder is chosen, then it goes into the state; leaving changes nothing', async (t) => {
    spawnSync('reg', ['delete', `HKCU\\Software\\${APP_ID}`, '/f']);
    const torrent = join(base, 'one.torrent');
    writeFileSync(torrent, '');
    const long = () => realpathSync.native(torrent);  // the runner's temporary folder has a short 8.3 name
    const app = open(made.choose);
    const texts = (out: string[]) => controls(out.slice(out.findIndex((line) => line.startsWith('window '))))
      .filter((c) => c.type === 'Static').map((c) => c.text);
    const first = await app.drive('wait', '300', 'push', 'File', 'leave', 'wait', '300', 'dump');
    assert.equal(first[0], 'dialog closed');
    assert.deepEqual(texts(first), ['C:\\Downloads', 'none']);
    const chosen = await app.drive('push', 'File', 'accept', torrent, 'wait', '300', 'dump');
    const said = chosen.slice(0, chosen.findIndex((line) => line.startsWith('window '))).join('\n');
    t.diagnostic(said);
    assert.ok(said.endsWith('dialog closed'), said);
    assert.deepEqual(texts(chosen), ['C:\\Downloads', long()]);
    // A folder dialog accepted as it opens gives the folder it shows.
    const [folder] = texts(await app.drive('push', 'Folder', 'accept', '', 'wait', '300', 'dump'));
    assert.notEqual(folder, 'C:\\Downloads');
    assert.equal(stored(), folder);
    app.stop();
  });

  it('TEMPORARY: the file dialog, many times over', async (t) => {
    const torrent = join(base, 'one.torrent');
    const bad: string[] = [];
    for (let i = 0; i < 25; i++) {
      const app = open(made.choose);
      await app.drive('wait', '300', 'push', 'File', 'leave', 'wait', '300');
      const said = await app.drive('push', 'File', 'accept', torrent, 'wait', '300', 'dump');
      app.stop();
      if (!said.includes('dialog closed') || said.some((line) => / none$/.test(line))) bad.push(`#${i}\n${said.join('\n')}`);
    }
    t.diagnostic(`${bad.length} of 25 failed\n${bad.join('\n')}`);
    assert.equal(bad.length, 0);
  });

  it('when the window of a table is closed and opened again, then it starts as at first', async () => {
    const app = open(made.window, { FORGE_APPEARANCE: 'light' });
    await app.drive('wait', '300', 'click', 'O', 'wait', '300', 'title', 'W', 'row', '0', '1');
    assert.equal((await app.drive('title', 'W', 'list', '0'))[0], 'list 2 1');
    const out = await app.drive('title', 'W', 'close', 'title', 'M', 'click', 'O', 'wait', '300', 'title', 'W', 'list', '0', 'dump');
    assert.equal(out[0], 'list 2 -1');
    assert.equal(controls(out.slice(1)).find((c) => c.text === 'Remove')!.state.split('+')[0], 'off');
    app.stop();
  });
});

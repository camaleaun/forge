// A generated Windows app with an Arabic pack, built with the generated CMakeLists.txt and driven through its real
// window: the layout mirrors with the active language, and back.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { RUNTIME_DIR, generateProject, runtimeFilesFor, writeProjectFiles } from '../../../src/gen/index.ts';
import { encodePng } from '../../../src/dmg/png.ts';
import type { Ir } from '../../../src/ir/types.ts';
import { ROOT } from '../helpers.ts';
import { iconIr } from '../icon-ir.ts';
import { compile, msvcEnvironment, skipNoMsvc } from './msvc.ts';
import { bundledArabic, rtlIr } from './rtl-irs.ts';

const hasCmake = spawnSync('cmake', ['--version']).status === 0;
const skip = skipNoMsvc || (!hasCmake && 'needs cmake');
const APP_ID = `local.forge.rtl-test-${process.pid}`; // its settings live in the registry: a key of its own, removed at the end
const running = new Set<ChildProcess>();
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

async function build(name: string, ir: Ir): Promise<string> {
  const source = join(base, `${name} source`);
  const out = join(base, `${name} build`);
  const options = { ...bundledArabic(), appId: APP_ID };
  ir.app.icon = 'AppIcon.icns';
  writeProjectFiles(generateProject(ir, 'windows', { appId: APP_ID, iconSvg: readFileSync(join(ROOT, 'test/fixtures/hello-icon.svg'), 'utf8'), i18n: options }), source);
  for (const file of runtimeFilesFor(options, 'windows', ir)) writeFileSync(join(source, file), readFileSync(join(RUNTIME_DIR, file)));
  const configured = await start('cmake', ['-S', source, '-B', out, '-G', 'NMake Makefiles', '-DFORGE_VARIANT=ar'], msvcEnvironment());
  assert.equal(configured.status, 0, configured.output);
  const built = await start('cmake', ['--build', out, '--config', 'Release'], msvcEnvironment());
  assert.equal(built.status, 0, built.output);
  assert.doesNotMatch(built.output, /warning C\d+|warning LNK\d+/, built.output);
  return join(out, `${ir.app.name}.exe`);
}

function open(binary: string, extra: Record<string, string> = {}) {
  const env = { ...process.env, LANG: '', LC_ALL: '', LC_MESSAGES: '', FORGE_LOCALE: '', FORGE_LOCALE_PREFERENCE: 'ar', FORGE_APPEARANCE: 'light', FORGE_I18N_CACHE_DIR: join(base, 'no-cache'), FORGE_I18N_BASE_URL: 'http://127.0.0.1:9/', ...extra };
  const child = spawn(binary, [], { env, stdio: 'ignore' });
  running.add(child);
  child.on('exit', () => running.delete(child));
  return {
    stop: () => child.kill(),
    drive: async (...commands: string[]) => {
      const result = await start(probe, [String(child.pid), ...commands]);
      assert.equal(result.status, 0, result.output);
      return result.output.trim().split(/\r?\n/);
    },
  };
}

// The window as a PNG in the log of the test: what CI drew, to be looked at.
function printWindow(label: string, file: string): void {
  const bmp = readFileSync(file);
  const at = bmp.readUInt32LE(10), width = bmp.readInt32LE(18), height = -bmp.readInt32LE(22);
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < rgba.length; i += 4) rgba.set([bmp[at + i + 2], bmp[at + i + 1], bmp[at + i], 255], i);
  console.log(`# ${label} png ${Buffer.from(encodePng(width, height, rgba)).toString('base64')}`);
}

// "type x y w h state text" of each control, as text=x,w.
const places = (dump: string[]) => Object.fromEntries(dump.slice(1).map((line) => {
  const [type, x, , w, , , ...text] = line.split(' ');
  return [type === 'msctls_progress32' ? 'bar' : text.join(' '), `${x},${w}`];
}));

// Content 300 wide; 30px of padding where the line starts and 5px where it ends.
const RTL = { T: '170,100', U: '5,265', V: '5,265', S: '5,265', A: '210,60', B: '142,60', E: '5,60', C: '107,61', bar: '70,200' };
const LTR = { T: '30,100', U: '30,265', V: '30,265', S: '30,265', A: '30,60', B: '98,60', E: '235,60', C: '132,61', bar: '30,200' };

describe('given a generated Windows app with an Arabic pack', { skip }, () => {
  let plain = '';
  let icons = '';
  before(async () => {
    base = mkdtempSync(join(tmpdir(), 'forge win rtl '));
    probe = compile(base, 'probe', [join(ROOT, 'test/gen/fixtures/win_probe.cpp')], { libs: ['user32.lib', 'gdi32.lib'] });
    const tall = iconIr();
    tall.root.style = { ...tall.root.style, height: 200 };
    delete tall.root.children[1].style.width;
    [plain, icons] = await Promise.all([build('plain', rtlIr()), build('icons', tall)]);
  });
  after(() => {
    for (const child of running) child.kill();
    spawnSync('reg', ['delete', `HKCU\\Software\\${APP_ID}`, '/f']);
    rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  // The Language menu: Auto, English, Arabic.
  it('when it opens in Arabic, then everything starts at the right, and follows each change of language', async () => {
    const app = open(plain);
    const arabic = await app.drive('wait', '200', 'dump');
    const directions = await app.drive('directions', 'menuflags');
    const file = join(base, 'rtl.bmp');
    await app.drive('shot', file);
    printWindow('rtl window', file);
    const english = await app.drive('choose', '1', 'wait', '200', 'dump');
    const back = await app.drive('directions', 'menuflags');
    const again = await app.drive('choose', '2', 'wait', '200', 'dump');
    app.stop();
    assert.deepEqual([places(arabic), places(english), places(again)], [RTL, LTR, RTL]);
    assert.deepEqual(directions.slice(0, 3), ['Static right reading', 'Static left reading', 'Static left reading'], directions.join('\n'));
    assert.ok(directions.includes('msctls_progress32 mirrored') && directions.includes('forge-window reading') && directions.includes('menuflags right right'), directions.join('\n'));
    assert.deepEqual(back.slice(0, 3), ['Static left', 'Static right', 'Static left'], back.join('\n'));
    assert.ok(back.includes('msctls_progress32') && back.includes('forge-window') && back.includes('menuflags left left'), back.join('\n'));
  });

  it('when an argument is embedded in a right-to-left text, then the marks take no room', async () => {
    const app = open(plain);
    const [line] = await app.drive('isolates');
    app.stop();
    const [, bare, isolated] = line.split(' ');
    assert.equal(isolated, bare, line);
  });

  it('when a button has an icon and a text, then it still shows both, right to left and back', async () => {
    const app = open(icons);
    const file = join(base, 'icons.bmp');
    await app.drive('wait', '200', 'shot', file);
    printWindow('rtl icons', file);
    await app.drive('choose', '1', 'wait', '200', 'shot', file);
    printWindow('ltr icons', file);
    app.stop();
  });

  // Under another name than the app's, the program offers to install itself (nothing is installed: Cancel).
  it('when the setup runs in Arabic, then its windows are mirrored, and the folder stays left to right', async () => {
    const setup = join(base, 'setup-ar.exe');
    copyFileSync(plain, setup);
    const app = open(setup, { FORGE_LOCALE: 'ar' });
    const language = await app.drive('setup', 'physical', 'directions');
    const welcome = await app.drive('setup', 'click', 'OK', 'wait', '200', 'physical');
    const file = join(base, 'setup.bmp');
    await app.drive('setup', 'shot', file);
    printWindow('rtl setup welcome', file);
    const location = await app.drive('setup', 'click', '&Next', 'wait', '200', 'physical', 'directions', 'textstart');
    await app.drive('setup', 'shot', file);
    printWindow('rtl setup location', file);
    await app.drive('setup', 'click', 'Cancel');
    app.stop();
    // The OK button is 88 wide at 215 of 404 in a left-to-right window.
    assert.ok(language.includes('Button 101 88') && language.includes('forge-setup mirrored'), language.join('\n'));
    // Next is 88 wide at 378 of 581.
    assert.ok(welcome.includes('Button 115 88'), welcome.join('\n'));
    const edit = location.find((line) => line.startsWith('Edit'))!;
    assert.equal(edit, 'Edit 161 376');
    assert.ok(location.includes('Edit') && location.includes('forge-setup mirrored'), location.join('\n'));
    // The path starts at the left of its box.
    const start = Number(location.find((line) => line.startsWith('textstart'))!.split(' ')[1]);
    assert.ok(start >= 0 && start < 20, location.join('\n'));
  });
});

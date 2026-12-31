// Generated Windows apps, built with the generated CMakeLists.txt and driven through their real windows.
import { linkIr, resizeIr, wrapIr } from './resize-irs.ts';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { RUNTIME_DIR, generateProject, runtimeFilesFor, writeProjectFiles } from '../../../src/gen/index.ts';
import type { I18nGenOptions } from '../../../src/gen/i18n-options.ts';
import type { Ir } from '../../../src/ir/types.ts';
import { ROOT, helloI18nIr, helloIr } from '../helpers.ts';
import { PT_FILE, PT_PACK, optionsFor, ptName, markedIr, failedIr, systemColorIr } from './i18n-app.ts';
import { compile, msvcEnvironment, skipNoMsvc } from './msvc.ts';
import { footerIr, titledStepsIr } from './steps-irs.ts';
import { everythingIr } from './all-features-ir.ts';
import { confirmSetupIr, setupIr } from './setup-irs.ts';
import { followingIr } from './win-irs.ts';
import { flagsIr } from './flags-ir.ts';
import { fieldsIr } from './fields-ir.ts';
import { windowIr } from './window-ir.ts';
import { systemIr } from './system-ir.ts';
import { draftIr } from './draft-ir.ts';
import { iconIr } from '../icon-ir.ts';
import { navIr, prefsIr } from '../windows-nav-app.ts';
import { encodePng } from '../../../src/dmg/png.ts';

const hasCmake = spawnSync('cmake', ['--version']).status === 0;
const skip = skipNoMsvc || (!hasCmake && 'needs cmake');
const APP_ID = `local.forge.test-${process.pid}`; // its settings live in the registry: a key of its own, removed at the end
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

// Generates and builds an app. NMake is the quickest generator; the default one is what users get.
async function build(name: string, ir: Ir, options: { i18n?: I18nGenOptions; windowsTables?: boolean } = {}, generator: string[] = ['-G', 'NMake Makefiles']): Promise<string> {
  const source = join(base, `${name} source`);
  const out = join(base, `${name} build`);
  ir.app.icon = 'AppIcon.icns';
  writeProjectFiles(generateProject(ir, 'windows', { appId: APP_ID, iconSvg: readFileSync(join(ROOT, 'test/fixtures/hello-icon.svg'), 'utf8'), ...options }), source);
  for (const file of runtimeFilesFor(options.i18n, 'windows', ir)) writeFileSync(join(source, file), readFileSync(join(RUNTIME_DIR, file)));
  const configured = await start('cmake', ['-S', source, '-B', out, ...generator], msvcEnvironment());
  assert.equal(configured.status, 0, configured.output);
  const built = await start('cmake', ['--build', out, '--config', 'Release'], msvcEnvironment());
  assert.equal(built.status, 0, built.output);
  assert.doesNotMatch(built.output, /warning C\d+|warning LNK\d+/, built.output);
  return join(out, `${ir.app.name}.exe`);
}

const cleanEnv = (env: Record<string, string>) => ({ ...process.env, LANG: '', LC_ALL: '', LC_MESSAGES: '', FORGE_LOCALE: '', FORGE_LOCALE_PREFERENCE: '', FORGE_I18N_CACHE_DIR: join(base, 'no-cache'), FORGE_I18N_BASE_URL: 'http://127.0.0.1:9/', ...env });

// <icon> and two buttons with icons, in a window that holds them.
function tallIconIr(): Ir {
  const ir = iconIr();
  ir.root.style = { ...ir.root.style, height: 200 };
  delete ir.root.children[1].style.width;  // the button takes the width that its icon and text need
  return ir;
}

// The window of a BMP written by the probe, as a PNG in the log of the test: what CI drew, to be looked at.
function printWindow(file: string): void {
  const bmp = readFileSync(file);
  const at = bmp.readUInt32LE(10), width = bmp.readInt32LE(18), height = -bmp.readInt32LE(22);
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < rgba.length; i += 4) rgba.set([bmp[at + i + 2], bmp[at + i + 1], bmp[at + i], 255], i);
  console.log(`# icons window png ${Buffer.from(encodePng(width, height, rgba)).toString('base64')}`);
}

const releaseFile = (binary: string) => join(binary, `../hello-0.1.0-windows-${process.arch === 'arm64' ? 'arm64' : 'x86_64'}.exe`);

interface App { drive: (...commands: string[]) => Promise<string[]>; exit: Promise<number | null>; stop: () => void }
function open(binary: string, env: Record<string, string> = {}, args: string[] = []): App {
  const child = spawn(binary, args, { env: cleanEnv(env), stdio: 'ignore' });
  running.add(child);
  const exit = new Promise<number | null>((resolve) => child.on('exit', (code) => { running.delete(child); resolve(code); }));
  return {
    exit,
    stop: () => child.kill(),
    drive: async (...commands) => {
      const result = await start(probe, [String(child.pid), ...commands]);
      assert.equal(result.status, 0, result.output);
      return result.output.trim().split(/\r?\n/);
    },
  };
}
const cli = (binary: string, args: string[], env: Record<string, string> = {}) => spawnSync(binary, args, { encoding: 'utf8', env: cleanEnv(env) });

describe('given generated Windows apps', { skip }, () => {
  let hello = '';
  let steps = '';
  let footer = '';
  let translated = '';
  let bundled = '';
  let icons = '';
  let marked = '';
  let failed = '';
  let colored = '';
  let wrapped = '';
  let linked = '';
  let screens = '';
  let everything = '';
  let resizing = '';
  let following = '';
  let asking = '';
  let flags = '';
  let fields = '';
  let windows = '';
  let system = '';
  let draft = '';
  let nav = '';
  let prefs = '';

  before(async () => {
    base = mkdtempSync(join(tmpdir(), 'forge win app '));
    probe = compile(base, 'probe', [join(ROOT, 'test/gen/fixtures/win_probe.cpp')], { libs: ['user32.lib', 'gdi32.lib'] });
    const waiting = helloI18nIr();
    waiting.root.children[1].disabledDuringDownload = true;
    const [navigation, preferences] = [await navIr(), await prefsIr()];
    [hello, steps, footer, translated, bundled, icons, marked, failed, colored, wrapped, everything, resizing, linked, screens, following, asking, flags, fields, windows, system, draft, nav, prefs] = await Promise.all([
      build('hello', helloIr(), {}, []),
      build('steps', titledStepsIr()),
      build('footer', footerIr()),
      build('translated', waiting, { i18n: optionsFor({ appId: APP_ID }) }),
      build('bundled', helloI18nIr(), { i18n: optionsFor({ appId: APP_ID, bundle: { tag: 'pt-BR', text: PT_PACK } }) }),
      build('icons', tallIconIr()),
      build('marked', markedIr(), { i18n: optionsFor({ appId: APP_ID }) }),
      build('failed', failedIr(), { i18n: optionsFor({ appId: APP_ID }) }),
      build('colored', systemColorIr()),
      build('wrapped', wrapIr()),
      build('everything', everythingIr(), { i18n: optionsFor({ appId: APP_ID }) }),
      build('resizing', resizeIr()),
      build('linked', linkIr()),
      build('screens', setupIr()),
      build('following', followingIr(), { i18n: optionsFor({ appId: APP_ID }) }),
      build('asking', confirmSetupIr(), { i18n: optionsFor({ appId: APP_ID }) }),
      build('flags', flagsIr()),
      build('fields', fieldsIr()),
      build('windows', windowIr()),
      build('system', systemIr()),
      build('draft', draftIr(), { i18n: optionsFor({ appId: `${APP_ID}.draft`, menu: false, bundle: { tag: 'pt-BR', text: PT_PACK } }) }),
      build('nav', navigation),
      build('prefs', preferences),
    ]);
  });
  after(() => {
    for (const child of running) child.kill();
    spawnSync('reg', ['delete', `HKCU\\Software\\${APP_ID}`, '/f']);
    rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  it('when boxes and radios are clicked, then they change, enable and show what depends on them, and are kept', async () => {
    // type x y w h state text: the state and the text of each visible control.
    const shown = (dump: string[]) => dump.slice(1).map((line) => line.split(' ').slice(5).join(' ').replace('+focus', ''));
    const app = open(flags, { FORGE_APPEARANCE: 'light' });
    assert.deepEqual(shown(await app.drive('wait', '200', 'dump')), ['on More', 'on+checked Small', 'on Big', 'off Very big', 'on+checked Kept']);
    assert.deepEqual(shown(await app.drive('tick', 'More', 'tick', 'Big', 'wait', '100', 'dump')), ['on+checked More', 'on Small', 'on+checked Big', 'on Very big', 'on Details', 'on+checked Kept']);
    await app.drive('tick', 'Very big', 'tick', 'Kept', 'wait', '100');
    const file = join(base, 'flags.bmp');
    await app.drive('shot', file);
    printWindow(file);
    app.stop();
    await app.exit;
    const again = open(flags, { FORGE_APPEARANCE: 'dark' });
    // "More" is not saved; the others come back.
    assert.deepEqual(shown(await again.drive('wait', '200', 'dump')), ['on More', 'on Small', 'on+checked Big', 'on+checked Very big', 'on Kept']);
    await again.drive('shot', file);
    printWindow(file);
    again.stop();
  });

  it('when numbers and text are typed, then only a good number is taken, the text follows and Enter is the default button', async () => {
    const shown = (dump: string[]) => dump.slice(1).map((line) => `${line.split(' ')[0]} ${line.split(' ').slice(5).join(' ')}`);
    const app = open(fields, { FORGE_APPEARANCE: 'light' });
    assert.deepEqual(shown(await app.drive('wait', '200', 'dump')), ['Edit on 8999', 'Edit on folder', 'Static on folder', 'Button on Box', 'Static on Press the button', 'Button on+focus Greet', 'Button on Network']);
    const lines = shown(await app.drive('fill', '1', 'abc', 'wait', '100', 'key', 'enter', 'wait', '100', 'dump'));
    assert.ok(lines.includes('Static on abc'), lines.join('\n'));
    assert.ok(lines.includes('Static on Hello, world!'), 'Enter presses the default button');
    const file = join(base, 'fields.bmp');
    await app.drive('shot', file);
    printWindow(file);
    app.stop();
  });

  it('when a number field is left or Enter is pressed in it, then a good number is kept and a wrong one is not', async () => {
    const shown = (dump: string[]) => dump.slice(1).map((line) => `${line.split(' ')[0]} ${line.split(' ').slice(5).join(' ')}`);
    const app = open(fields, { FORGE_APPEARANCE: 'dark' });
    // From the default button, Tab goes round to the first field.
    let lines = shown(await app.drive('wait', '200', 'key', 'tab', 'fill', '0', '70000', 'key', 'enter', 'wait', '100', 'dump'));
    assert.ok(lines.includes('Static on Bad port'), lines.join('\n'));
    // What is inside the group is drawn, not covered by it: the field is dark and shows what was typed.
    const [x, y, width, height] = (await app.drive('dump')).find((line) => line.startsWith('Edit '))!.split(' ').slice(1, 5).map(Number);
    const bright = (hex: string) => parseInt(hex.slice(0, 2), 16);
    const [back] = await app.drive('pixel', String(x + width - 12), String(y + Math.floor(height / 2)));
    assert.ok(bright(back) < 0x60, `the field of a dark window: ${back}`);
    const row = await app.drive(...Array.from({ length: 30 }, (_, i) => ['pixel', String(x + 3 + i), String(y + Math.floor(height / 2))]).flat());
    assert.ok(row.some((hex) => bright(hex) > 0xa0), `no text in the field: ${row.join(' ')}`);
    const file = join(base, 'fields.bmp');
    await app.drive('shot', file);
    printWindow(file);
    lines = shown(await app.drive('fill', '0', '51413', 'wait', '100', 'dump'));
    assert.ok(!lines.includes('Static on Bad port'), 'the message goes as soon as the number is good');
    await app.drive('key', 'tab', 'wait', '100');
    app.stop();
    await app.exit;
    const again = open(fields);
    assert.ok(shown(await again.drive('wait', '200', 'dump')).includes('Edit on 51413'));
    again.stop();
  });

  it('when Enter is pressed on a check box, then the default button answers and the box stays', async () => {
    const app = open(fields);
    // Back to the box from the default button: Tab twice goes to the two fields, once more to the box.
    const lines = await app.drive('wait', '200', 'key', 'tab', 'key', 'tab', 'key', 'tab', 'key', 'enter', 'wait', '100', 'dump');
    assert.ok(lines.some((line) => /^Button .* on\+focus Box$/.test(line)), lines.join('\n'));
    assert.ok(lines.some((line) => line.endsWith('Hello, world!')), lines.join('\n'));
    app.stop();
  });

  it('when a second window changes something, then it holds it until saved, Cancel drops it and Apply waits for a change', async () => {
    const shown = (dump: string[]) => dump.slice(1).map((line) => line.split(' ').slice(5).join(' ').replace('+focus', ''));
    const app = open(windows, { FORGE_APPEARANCE: 'light' });
    const prefs = (...commands: string[]) => app.drive('title', 'Preferences', ...commands).then(shown);
    await app.drive('wait', '200', 'click', 'Preferences');
    assert.deepEqual(await prefs('wait', '200', 'dump'), ['on Big', 'on 80', 'off Apply', 'on OK', 'on Cancel']);
    assert.deepEqual((await prefs('tick', 'Big', 'wait', '100', 'dump'))[2], 'on Apply');
    assert.deepEqual((await prefs('tick', 'Big', 'wait', '100', 'dump'))[2], 'off Apply', 'changed back');
    // Cancel: nothing is kept.
    await prefs('tick', 'Big', 'click', 'Cancel', 'wait', '100');
    assert.equal(shown(await app.drive('dump'))[0], 'on Big', 'the main box is as it was');
    await app.drive('click', 'Preferences');
    assert.deepEqual((await prefs('wait', '200', 'dump')).slice(0, 3), ['on Big', 'on 80', 'off Apply']);
    // A number typed and dropped with Cancel is not waiting when the window opens again.
    await prefs('fill', '0', '42', 'click', 'Cancel', 'wait', '100');
    await app.drive('click', 'Preferences');
    assert.deepEqual((await prefs('wait', '200', 'dump')).slice(0, 3), ['on Big', 'on 80', 'off Apply'], 'the dropped number is not waiting');
    // Apply: stored, the main window follows, and the button waits again.
    assert.deepEqual((await prefs('tick', 'Big', 'click', 'Apply', 'wait', '100', 'dump')).slice(0, 3), ['on+checked Big', 'on 80', 'off Apply']);
    assert.equal(shown(await app.drive('dump'))[0], 'on+checked Big');
    const file = join(base, 'window.bmp');
    await app.drive('title', 'Preferences', 'shot', file);
    printWindow(file);
    // A wrong number keeps the window open and stores nothing. It is typed, so the field has the keyboard.
    let typing = false;
    for (let i = 0; i < 6 && !typing; ++i) typing = (await app.drive('title', 'Preferences', 'key', 'tab', 'dump')).some((line) => /^Edit .* on\+focus /.test(line));
    assert.ok(typing, 'Tab reaches the number field');
    assert.ok((await prefs('fill', '0', '500', 'click', 'OK', 'wait', '100', 'dump')).includes('on 500'));
    // Escape drops it.
    await prefs('key', 'escape', 'wait', '100');
    app.stop();
    await app.exit;
    const again = open(windows, { FORGE_APPEARANCE: 'dark' });
    await again.drive('wait', '200', 'click', 'Preferences');
    assert.deepEqual((await again.drive('title', 'Preferences', 'wait', '200', 'dump').then(shown)).slice(0, 2), ['on+checked Big', 'on 80']);
    await again.drive('title', 'Preferences', 'shot', file);
    printWindow(file);
    again.stop();
  });

  // What a row, a list and the states computed from them look like to who uses them.
  const state = (dump: string[], text: string): string | undefined => dump.map((line) => line.split(' ')).find((part) => part.slice(6).join(' ') === text)?.[5];
  const chosen = (dump: string[], text: string): boolean => state(dump, text)?.includes('+checked') === true;
  const focused = (dump: string[], text: string): boolean => state(dump, text)?.includes('+focus') === true;
  // Tab until the control with that text has the keyboard.
  async function tabTo(app: App, text: string, title = 'Navigation'): Promise<void> {
    for (let i = 0; i < 12; ++i) if (focused(await app.drive('title', title, 'key', 'tab', 'dump'), text)) return;
    assert.fail(`Tab never reaches ${text}`);
  }

  it('when a row is clicked, then it alone is filled and its page shows, in light and in dark', async () => {
    for (const appearance of ['light', 'dark']) {
      const app = open(nav, { FORGE_APPEARANCE: appearance });
      const dump = await app.drive('wait', '200', 'dump');
      // A pixel of each row where it has neither icon, text nor count.
      const at = (text: string): string[] => {
        const [x, y, width] = dump.find((line) => line.endsWith(` ${text}`))!.split(' ').slice(1, 5).map(Number);
        return ['pixel', String(x + Math.floor(width * 0.7)), String(y + 4)];
      };
      const [general, network] = await app.drive(...at('General'), ...at('Network\t3'));
      assert.notEqual(general, network, `${appearance}: the chosen row is filled`);
      if (appearance === 'dark') assert.deepEqual([general, network], ['4a4a4a', '2b2b2b'], 'the line color on the field color');
      else assert.equal(network, 'ffffff', 'a row lies on what is behind it');
      const after = await app.drive('tick', 'Network\t3', 'wait', '100', 'dump');
      assert.ok(chosen(after, 'Network\t3') && !chosen(after, 'General'), after.join('\n'));
      assert.ok(state(after, 'Network page') && !state(after, 'General page'), after.join('\n'));
      assert.deepEqual(await app.drive(...at('General'), ...at('Network\t3')), [network, general], `${appearance}: the fill moved`);
      const file = join(base, 'rows.bmp');
      await app.drive('shot', file);
      printWindow(file);
      app.stop();
      await app.exit;
    }
  });

  it('when the window opens and Tab goes round it, then the chosen row stays, and arrows choose another', async () => {
    const app = open(nav, { FORGE_APPEARANCE: 'light' });
    let dump = await app.drive('wait', '200', 'dump');
    assert.ok(chosen(dump, 'General'), dump.join('\n'));
    for (let i = 0; i < 10; ++i) {
      dump = await app.drive('key', 'tab', 'dump');
      assert.ok(chosen(dump, 'General') && !chosen(dump, 'Network\t3'), dump.join('\n'));
    }
    await tabTo(app, 'General');
    const file = join(base, 'rows.bmp');
    await app.drive('shot', file);  // the focus of the keyboard on a row
    printWindow(file);
    dump = await app.drive('key', 'down', 'wait', '100', 'dump');
    assert.ok(chosen(dump, 'Network\t3') && focused(dump, 'Network\t3'), dump.join('\n'));
    assert.ok(state(dump, 'Network page'), dump.join('\n'));
    dump = await app.drive('key', 'up', 'wait', '100', 'dump');
    assert.ok(chosen(dump, 'General'), dump.join('\n'));
    app.stop();
  });

  it('when a list is picked from, then what follows its choice is enabled, inside groups too, and it is kept', async () => {
    const app = open(nav, { FORGE_APPEARANCE: 'light' });
    let dump = await app.drive('wait', '200', 'dump');
    assert.deepEqual(['No proxy', 'Login', 'Check'].map((text) => state(dump, text)?.split('+')[0]), ['on', 'off', 'off'], dump.join('\n'));
    dump = await app.drive('select', '1', 'wait', '100', 'dump');
    assert.deepEqual(['HTTP', 'Login', 'Check'].map((text) => state(dump, text)?.split('+')[0]), ['on', 'on', 'on'], dump.join('\n'));
    dump = await app.drive('click', 'Check', 'wait', '100', 'dump');
    assert.ok(state(dump, 'Network\t12'), dump.join('\n'));
    dump = await app.drive('tick', 'Login', 'wait', '100', 'dump');
    assert.equal(state(dump, 'Check'), 'off', dump.join('\n'));
    dump = await app.drive('tick', 'Login', 'select', '0', 'wait', '100', 'dump');
    assert.deepEqual(['No proxy', 'Login', 'Check'].map((text) => state(dump, text)?.split('+')[0]), ['on', 'off', 'off'], dump.join('\n'));
    await app.drive('select', '1', 'wait', '100');
    app.stop();
    await app.exit;
    const again = open(nav, { FORGE_APPEARANCE: 'dark' });
    dump = await again.drive('wait', '200', 'dump');
    assert.equal(state(dump, 'HTTP'), 'on', dump.join('\n'));
    const file = join(base, 'list.bmp');
    await again.drive('shot', file);
    printWindow(file);
    again.stop();
  });

  it('when a window comes back with the focus on a row that is no longer chosen, then the choice stays', async () => {
    const app = open(nav, { FORGE_APPEARANCE: 'light' });
    await app.drive('wait', '200', 'click', 'Tabs', 'title', 'Tabs', 'wait', '200');
    await tabTo(app, 'First', 'Tabs');
    let dump = await app.drive('title', 'Tabs', 'key', 'down', 'wait', '100', 'dump');
    assert.ok(chosen(dump, 'Second') && focused(dump, 'Second'), dump.join('\n'));
    await app.drive('title', 'Tabs', 'click', 'Cancel', 'wait', '200');
    dump = await app.drive('click', 'Tabs', 'title', 'Tabs', 'wait', '300', 'dump');
    assert.ok(focused(dump, 'Second'), dump.join('\n'));  // the focus is back on it, and that alone chooses nothing
    assert.ok(chosen(dump, 'First') && !chosen(dump, 'Second'), dump.join('\n'));
    assert.ok(state(dump, 'First tab'), dump.join('\n'));
    app.stop();
  });

  it('when a list of a window that keeps its changes is picked from, then Apply waits for it, Cancel drops it and Apply keeps it', async () => {
    const app = open(prefs, { FORGE_APPEARANCE: 'light' });
    const inside = (...commands: string[]) => app.drive('title', 'Preferences', ...commands);
    const reopen = () => app.drive('click', 'Preferences', 'title', 'Preferences', 'wait', '200', 'dump');
    await app.drive('wait', '200');
    let dump = await reopen();
    assert.equal(state(dump, 'Apply'), 'off', dump.join('\n'));
    dump = await inside('select', '1', 'wait', '100', 'dump');
    assert.equal(state(dump, 'Apply')?.split('+')[0], 'on', dump.join('\n'));
    dump = await inside('select', '0', 'wait', '100', 'dump');
    assert.equal(state(dump, 'Apply')?.split('+')[0], 'off', 'changed back');
    await inside('select', '1', 'click', 'Cancel', 'wait', '200');
    dump = await reopen();
    assert.ok(state(dump, 'No proxy'), dump.join('\n'));
    dump = await inside('select', '1', 'click', 'Apply', 'wait', '100', 'dump');
    assert.equal(state(dump, 'Apply')?.split('+')[0], 'off', dump.join('\n'));
    await inside('click', 'Cancel', 'wait', '200');
    dump = await reopen();
    assert.ok(state(dump, 'HTTP'), dump.join('\n'));
    app.stop();
  });

  it('when an app starts with Windows and offers to open files, then the registry says so', async () => {
    const value = (key: string, name?: string) => spawnSync('reg', ['query', key, ...(name === undefined ? ['/ve'] : ['/v', name])], { encoding: 'utf8' });
    const run = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
    const app = open(system, { FORGE_APPEARANCE: 'light', FORGE_NO_SETTINGS: '1' });
    await app.drive('wait', '200', 'tick', 'Start with Windows', 'wait', '100');
    assert.match(value(run, APP_ID).stdout, /system\.exe"|hello\.exe"/i);
    await app.drive('tick', 'Start with Windows', 'wait', '100');
    assert.notEqual(value(run, APP_ID).status, 0, 'gone from the Run key');
    await app.drive('click', 'Make default', 'wait', '300');
    assert.match(value('HKCU\\Software\\RegisteredApplications', APP_ID).stdout, /Capabilities/);
    assert.match(value(`HKCU\\Software\\${APP_ID}\\Capabilities\\URLAssociations`, 'magnet').stdout, new RegExp(`${APP_ID}\\.magnet`));
    assert.match(value(`HKCU\\Software\\${APP_ID}\\Capabilities\\FileAssociations`, '.torrent').stdout, new RegExp(`${APP_ID}\\.torrent`));
    assert.match(value(`HKCU\\Software\\Classes\\${APP_ID}.torrent\\shell\\open\\command`).stdout, /\.exe" "%1"/);
    app.stop();
    spawnSync('reg', ['delete', 'HKCU\\Software\\RegisteredApplications', '/v', APP_ID, '/f']);
    for (const entry of ['magnet', 'torrent']) spawnSync('reg', ['delete', `HKCU\\Software\\Classes\\${APP_ID}.${entry}`, '/f']);
    spawnSync('reg', ['delete', 'HKCU\\Software\\Classes\\.torrent\\OpenWithProgids', '/v', `${APP_ID}.torrent`, '/f']);
  });

  it('when an app that opens files and links is given one, then its window opens', async () => {
    for (const argument of ['magnet:?xt=urn:btih:abc', join(base, 'some.torrent')]) {
      const app = open(system, { FORGE_APPEARANCE: 'light' }, [argument]);
      const dump = await app.drive('wait', '300', 'dump');
      assert.match(dump.join('\n'), /Start with Windows/, argument);
      app.stop();
    }
  });

  // A language applies at once; only saving keeps it.
  it('when a language is chosen in a window that keeps its changes, then Cancel brings the old one back and Apply keeps it', async () => {
    const app = open(draft, { FORGE_APPEARANCE: 'light', FORGE_LOCALE_PREFERENCE: 'en' });
    const main = async () => (await app.drive('title', 'Hello, forge', 'dump')).join('\n');
    const prefs = (...commands: string[]) => app.drive('title', 'Preferences', ...commands);
    await app.drive('wait', '300', 'click', 'Greet');
    await prefs('wait', '200', 'select', '1', 'wait', '300');
    assert.doesNotMatch(await main(), /Greet/, 'chosen: the main window follows');
    await prefs('click', 'Cancel', 'wait', '300');
    assert.match(await main(), /Greet/, 'cancelled: the old language is back');
    app.stop();
    const again = open(draft, { FORGE_APPEARANCE: 'light', FORGE_LOCALE_PREFERENCE: 'en' });
    await again.drive('wait', '300', 'click', 'Greet');
    await again.drive('title', 'Preferences', 'wait', '200', 'select', '1', 'wait', '300', 'click', 'Apply', 'wait', '200', 'close', 'wait', '300');
    assert.doesNotMatch((await again.drive('title', 'Hello, forge', 'dump')).join('\n'), /Greet/, 'applied: closing keeps it');
    again.stop();
    spawnSync('reg', ['delete', `HKCU\\Software\\${APP_ID}.draft`, '/f']);
  });

  describe('and the command line of the hello app', () => {
    it('when run with --greet, then it prints the greeting with a plain newline and exits 0', () => {
      const result = cli(hello, ['--greet']);
      assert.deepEqual([result.stdout, result.stderr, result.status], ['Hello, world!\n', '', 0]);
    });
    it('when run with an unknown option, then it exits 2 and points to --help', () => {
      const result = cli(hello, ['--nope']);
      assert.deepEqual([result.stdout, result.stderr, result.status], ['', 'unknown option: --nope (see --help)\n', 2]);
    });
    it('when built, then its size is reported and it needs only DLLs that come with Windows', () => {
      console.log(`Windows hello binary: ${statSync(hello).size} bytes; with language packs: ${statSync(translated).size}; bundled language: ${statSync(bundled).size}`);
      const imports = spawnSync('dumpbin', ['/nologo', '/dependents', hello], { encoding: 'utf8', env: msvcEnvironment() }).stdout;
      assert.match(imports, /USER32\.dll/i);
      assert.doesNotMatch(imports, /vcruntime|msvcp/i);
    });
    it('when built, then the release file is there: the same program under the name of the platform', () => {
      const release = releaseFile(hello);
      assert.deepEqual(readFileSync(release), readFileSync(hello));
      assert.equal(cli(release, ['--greet']).stdout, 'Hello, world!\n', 'a command never asks to install');
    });
  });

  it('when an app shows icons, then Direct2D draws <icon> in the window and each button holds its icon', async () => {
    console.log(`Windows hello with two icons: ${statSync(icons).size} bytes; without icons: ${statSync(hello).size}; delta ${statSync(icons).size - statSync(hello).size}`);
    const imports = spawnSync('dumpbin', ['/nologo', '/dependents', icons], { encoding: 'utf8', env: msvcEnvironment() }).stdout;
    assert.match(imports, /d2d1\.dll/i);
    assert.doesNotMatch(spawnSync('dumpbin', ['/nologo', '/dependents', hello], { encoding: 'utf8', env: msvcEnvironment() }).stdout, /d2d1/i);
    const app = open(icons, { FORGE_APPEARANCE: 'light' });
    const lines = await app.drive('wait', '200', 'dump');
    const file = join(base, 'icons.bmp');
    await app.drive('shot', file);
    printWindow(file);
    // The <icon> is 32 by 32 at the padding: its blue triangle, and the triangle under half of the CSS color.
    const [blue, mixed, corner] = await app.drive('pixel', '48', '28', 'pixel', '36', '27', 'pixel', '20', '20');
    assert.equal(corner, 'f0f0f0', 'the transparent corner keeps the color of the window');
    assert.equal(blue, '0000ff');
    assert.match(mixed, /^(7f|80)00(7f|80)$/);
    // The button with only an icon: the middle of its triangle has the color of a button's text.
    const only = lines.filter((line) => line.startsWith('Button')).at(-1)!.split(' ').slice(1, 5).map(Number);
    assert.ok(only[2] < 75, `a button with only an icon is narrow, not ${only[2]}`);
    const [center] = await app.drive('pixel', String(only[0] + Math.floor(only[2] / 2)), String(only[1] + Math.floor(only[3] / 2)));
    assert.ok([0, 2, 4].every((i) => parseInt(center.slice(i, i + 2), 16) < 0x60), `the icon of the button: ${center}`);
    // Icon and text: the button is wide enough for both, and a new text keeps the icon.
    const buttonLine = (dump: string[]) => dump.filter((line) => line.startsWith('Button'))[0];
    assert.ok(Number(buttonLine(lines).split(' ')[3]) > 100, buttonLine(lines));
    const after = await app.drive('click', 'Press the button', 'wait', '100', 'dump');
    assert.match(buttonLine(after), /Hello, world!$/);
    const [x, y, width, height] = buttonLine(after).split(' ').slice(1, 5).map(Number);
    const row = await app.drive(...Array.from({ length: Math.min(40, width) }, (_, i) => ['pixel', String(x + i), String(y + Math.floor(height / 2) - 3)]).flat());
    const colored = (hex: string) => {
      const channels = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
      return Math.max(...channels) - Math.min(...channels) > 0x60;
    };
    assert.ok(row.some(colored), `no color of the icon in the button: ${row.join(' ')}`);
    await app.drive('shot', file);
    printWindow(file);
    app.stop();
  });

  it('when the hello window opens and Greet is clicked, then the label changes; closing it exits 0', async () => {
    const app = open(hello);
    const before = await app.drive('dump');
    assert.equal(before[0], 'window 320 120 Hello, forge');
    assert.match(before[1], /^Static 20 20 \d+ \d+ on Press the button$/);
    assert.match(before[2], /^Button 20 \d+ 100 \d+ on\S* Greet$/);
    assert.match((await app.drive('click', 'Greet', 'wait', '100', 'dump'))[1], /on Hello, world!$/);
    await app.drive('close');
    assert.equal(await app.exit, 0);
  });

  // For an administrator, as on the CI runners; what others are offered is in windows-installers.test.ts.
  for (const [locale, title, buttons] of [['en', 'Welcome to the hello setup', ['&Next', 'Cancel']], ['pt-BR', 'Bem-vindo à instalação do hello', ['&Avançar', 'Cancelar']]] as const) {
    it(`when the release file is opened in ${locale}, then it offers to install in that language`, async () => {
      const app = open(releaseFile(hello), { FORGE_LOCALE: locale });
      const page = await app.drive('setup', 'dump');
      assert.equal(page[0], 'window 581 401 hello');
      assert.ok(page.some((line) => line.endsWith(` ${title}`)), page.join('\n'));
      assert.deepEqual(page.filter((line) => line.startsWith('Button')).map((line) => line.replace(/^Button( \d+){4} \S+ /, '')), buttons);
      assert.ok(page.some((line) => line.startsWith('Button 378 362 88 26 on')), page.join('\n'));
      await app.drive('setup', 'click', buttons[1]);
      assert.equal(await app.exit, 0);
    });
  }
  it('when the install wizard is closed, then nothing opens', async () => {
    const app = open(releaseFile(hello), { FORGE_LOCALE: 'en' });
    await app.drive('setup', 'close');
    assert.equal(await app.exit, 0);
  });

  it('when the system is dark, then the app and the install wizard are dark; when it is light, light', async () => {
    for (const [appearance, face, band] of [['dark', '202020', '2b2b2b'], ['light', 'f0f0f0', 'ffffff']]) {
      const app = open(hello, { FORGE_APPEARANCE: appearance });
      assert.deepEqual(await app.drive('wait', '100', 'pixel', '5', '5'), [face], appearance);
      app.stop();
      const wizard = open(releaseFile(hello), { FORGE_LOCALE: 'en', FORGE_APPEARANCE: appearance });
      assert.deepEqual(await wizard.drive('setup', 'wait', '100', 'pixel', '5', '5', 'pixel', '5', '300'), [band, face], appearance);
      wizard.stop();
    }
  });

  it('when the hello window is made smaller than its first size, then it stays at that size; bigger is fine', async () => {
    const app = open(hello);
    assert.equal((await app.drive('resize', '100', '50', 'dump'))[0], 'window 320 120 Hello, forge');
    assert.equal((await app.drive('resize', '500', '300', 'dump'))[0], 'window 500 300 Hello, forge');
    app.stop();
  });

  it('when the app has steps, then Enter and Escape press the primary and cancel buttons and the window takes the size of each page', async () => {
    const app = open(steps);
    const first = await app.drive('dump');
    assert.equal(first[0], 'window 420 180 Language');
    assert.deepEqual(first.slice(1).map((line) => line.split(' ').at(-1)), ['Next', 'Back']);
    assert.match(first[1], /on\+focus Next$/, 'the primary button has the focus');
    const second = await app.drive('key', 'enter', 'dump');
    assert.equal(second[0], 'window 600 200 Setup', 'no height or title of its own: the root ones');
    assert.deepEqual(second.slice(1).map((line) => line.split(' ').at(-1)), ['Back', 'Again', 'Next', 'Quit']);
    assert.match((await app.drive('key', 'escape', 'dump'))[0], /^window 420 180 /);
    assert.match((await app.drive('click', 'Next', 'wait', '50', 'click', 'Again', 'wait', '50', 'dump'))[0], /^window 420 180 /, 'go to a step by name');
    await app.drive('click', 'Next', 'wait', '50', 'click', 'Quit');
    assert.equal(await app.exit, 0);
  });

  it('when Tab moves the focus to another button, then Enter presses that one, also after another window took the front', async () => {
    const app = open(steps);
    await app.drive('key', 'enter');
    const other = open(hello);
    await other.drive('wait', '200');
    const lines = await app.drive('key', 'tab', 'dump');
    other.stop();
    const focused = lines.find((line) => line.includes('+focus'))!;
    assert.match(focused, / Quit$/, lines.join('\n'));
    await app.drive('key', 'enter');
    assert.equal(await app.exit, 0);
  });

  it('when a page has a content, a divider and a footer, then the footer is at the bottom right', async () => {
    const app = open(footer);
    const lines = await app.drive('dump');
    assert.deepEqual(lines.slice(2).map((line) => line.split(' ').slice(1, 5).join(' ')), ['404 402 85 24', '501 402 85 24']);
    app.stop();
  });

  it('when the release file of an app with its own screens is opened, then they take the place of the wizard, and can open the app', async () => {
    const app = open(releaseFile(screens));
    assert.equal((await app.drive('dump'))[0], 'window 420 200 Setup');
    assert.equal((await app.drive('click', 'Next', 'wait', '50', 'dump'))[0], 'window 420 200 Ready');
    await app.drive('click', 'Just open');
    assert.equal((await app.drive('wait', '500', 'dump'))[0], 'window 320 120 Hello, forge');
    // The app's own window, not the screens again under its name: its button works.
    await app.drive('click', 'Greet', 'until', 'Hello, world!', '2000');
    app.stop();
  });

  // Finishing them installs for all users: in windows-installers.test.ts, which removes it again.
  it('when those screens are closed, then nothing opens', async () => {
    const left = open(releaseFile(screens));
    await left.drive('close');
    assert.equal(await left.exit, 0);
  });

  it('when an app has a link, then it builds and shows it as a button that forge draws', async () => {
    const app = open(linked);
    const dump = await app.drive('dump');
    assert.ok(dump.some((line) => /^Button .* Project page$/.test(line)), dump.join('\n'));
    app.stop();
    await app.exit;
  });

  it('when a text wraps, then it fits the window in several lines and the next one moves down', async () => {
    const app = open(wrapped);
    const texts = (await app.drive('dump')).filter((line) => line.startsWith('Static ')).map((line) => line.split(' ').slice(1, 5).map(Number));
    const [[, top, width, height], [, next]] = texts;
    assert.ok(width <= 300 && width > 150 && height >= 26, JSON.stringify(texts));
    assert.ok(Math.abs(next - (top + height + 8)) <= 2, JSON.stringify(texts));
    app.stop();
    await app.exit;
  });

  it('when an app uses everything the window can do, then its two pages, its menu and its controls work', async () => {
    console.log(`Windows app with everything: ${statSync(everything).size} bytes`);
    // Measured on the CI runners, plus 1 KB.
    const limit = (process.arch === 'arm64' ? 227_328 : 246_784) + 1024;
    assert.ok(statSync(everything).size <= limit, `${statSync(everything).size} bytes is not under ${limit}`);
    const app = open(everything, { FORGE_LOCALE_PREFERENCE: 'en', FORGE_APPEARANCE: 'light' });
    const first = await app.drive('wait', '200', 'dump');
    const all = first.join('\n');
    assert.match(first[0], /^window 420 440 /);
    assert.ok(first.some((line) => /^ComboBox .* English$/.test(line)), all);
    assert.equal(first.filter((line) => line.startsWith('msctls_progress32')).length, 1, all);
    assert.equal((await app.drive('menu'))[0], 'menu Language');
    // The button with colors of its own is drawn by forge: its background, left of the text.
    const [bx, by, , bh] = first.find((line) => /^Button .* Greet$/.test(line))!.split(' ').slice(1, 5).map(Number);
    assert.deepEqual(await app.drive('pixel', String(bx + 6), String(by + Math.floor(bh / 2))), ['00ff00'], all);
    const greeted = await app.drive('click', 'Greet', 'wait', '100', 'dump');
    assert.ok(greeted.some((line) => line.endsWith('Hello, world!')), greeted.join('\n'));
    const second = await app.drive('click', 'Next', 'wait', '100', 'dump');
    const back = second.find((line) => /^Button .* Back$/.test(line))!;
    // 80 wide, at the end of a row with 10px of padding.
    assert.match(back, /^Button 330 \d+ 80 /, second.join('\n'));
    // The white body grew over the window, above the footer.
    assert.deepEqual(await app.drive('pixel', '300', '100'), ['ffffff']);
    assert.match((await app.drive('key', 'escape', 'wait', '100', 'dump'))[0], /^window 420 440 /);
    app.stop();
    await app.exit;
  });

  it('when the window of an app with @media rules is widened past 400px, then the column becomes a row, and back', async () => {
    const app = open(resizing);
    const places = (dump: string[]) => dump.filter((line) => line.startsWith('Static ')).map((line) => line.split(' ').slice(1, 5).map(Number));
    const column = places(await app.drive('dump'));
    const row = places(await app.drive('resize', '500', '300', 'wait', '100', 'dump'));
    const again = places(await app.drive('resize', '320', '200', 'wait', '100', 'dump'));
    const across = (boxes: number[][]) => boxes.map(([x, , width]) => [x, width]);
    assert.deepEqual([across(column), across(row), across(again)], [[[10, 60], [10, 60]], [[30, 60], [110, 120]], [[10, 60], [10, 60]]]);
    assert.ok(column[1][1] > column[0][1] && row[1][1] === row[0][1], JSON.stringify({ column, row }));
    app.stop();
    await app.exit;
  });

  it('when an app uses system colors, then it builds, opens and runs its command line', () => {
    assert.equal(cli(colored, ['--greet']).status, 0);
  });

  it('when a button marks a shortcut letter, then Windows gets the mark and underlines it', async () => {
    const app = open(marked, { FORGE_LOCALE_PREFERENCE: 'en' });
    const dump = await app.drive('dump');
    assert.ok(dump.some((line) => /^Button .* &Greet$/.test(line)), dump.join('\n'));
    app.stop();
    await app.exit;
  });

  it('when the monitor has another scale, then every control keeps its place and size', async () => {
    const boxes = (dump: string[]) => dump.slice(1).map((line) => line.split(' ').slice(1, 5).map(Number));
    for (const [name, binary] of [['hello', hello], ['footer', footer], ['everything', everything], ['wrapped', wrapped], ['resizing', resizing]] as const) {
      const app = open(binary, { FORGE_LOCALE_PREFERENCE: 'en' });
      const first = await app.drive('wait', '200', 'dump');
      for (const dpi of ['144', '192', '96']) {
        const scaled = await app.drive('dpi', dpi, 'dump');
        assert.equal(scaled[0], first[0], `${name} at ${dpi}`);
        const [was, is] = [boxes(first), boxes(scaled)];
        assert.equal(is.length, was.length, `${name} at ${dpi}`);
        // Texts are measured in the font of each scale: a few percent of difference, not another layout.
        was.forEach((box, i) => box.forEach((value, side) => assert.ok(Math.abs(is[i][side] - value) <= Math.max(3, value * 0.06), `${name} at ${dpi}, control ${i}: ${is[i]} for ${box}`)));
      }
      app.stop();
      await app.exit;
    }
  });

  // The same window twice: laid out by the code written for it and from its table (windows-table.ts).
  it('when a window is laid out from its table, then every control is where the written code puts it', async () => {
    const [navigation, preferences] = [await navIr(), await prefsIr()];
    const fixtures: [string, () => Ir, { i18n?: I18nGenOptions }, string[][]][] = [
      // Hidden pages, a group inside a group, rows: first as it opens, then with the other page and the list picked.
      ['nav', () => structuredClone(navigation), {}, [[], ['tick', 'Network\t3'], ['select', '1']]],
      ['prefs', () => structuredClone(preferences), {}, [[]]],
      ['wrapped', wrapIr, {}, [[], ['resize', '420', '300']]],
      // Buttons that hug their text, a footer, two steps and a language of long texts.
      ['footer', footerIr, {}, [[]]],
      ['everything', everythingIr, { i18n: optionsFor({ appId: APP_ID }) }, [[], ['click', 'Next']]],
    ];
    for (const [name, ir, options, steps] of fixtures) {
      const binaries = await Promise.all([false, true].map((windowsTables) => build(`${name}-${windowsTables ? 'table' : 'code'}`, ir(), { ...options, windowsTables })));
      for (const dpi of ['96', '144']) {
        const [written, table] = await Promise.all(binaries.map(async (binary) => {
          const app = open(binary, { FORGE_LOCALE_PREFERENCE: 'en' });
          const dumps = [await app.drive('wait', '200', 'dpi', dpi, 'wait', '100', 'dump')];
          if (name === 'prefs') dumps.push(await app.drive('click', 'Preferences', 'wait', '200', 'title', 'Preferences', 'dpi', dpi, 'wait', '100', 'dump'));
          else for (const step of steps) if (step.length) dumps.push(await app.drive(...step, 'wait', '150', 'dump'));
          app.stop();
          await app.exit;
          // Where the keyboard is depends on which window Windows brought to the front.
          return dumps.map((dump) => dump.map((line) => line.replace('+focus', '')));
        }));
        assert.deepEqual(table, written, `${name} at ${dpi}`);
      }
    }
  });

  // fields.ts with a state before the others that it never shows, so no place is the number of its state.
  const statesIr = (): Ir => {
    const ir = fieldsIr();
    ir.states.unshift({ id: 'other', initial: { kind: 'literal', value: 'elsewhere' } });
    return ir;
  };

  // What the tables of a large window do besides placing (runtime/win_table.hpp): the same steps on both builds.
  it('when a window written as tables is used, then it shows, keeps and reads back what the written one does', async () => {
    const step = (...commands: string[]) => [...commands, 'wait', '150', 'dump'];
    const prefs = (...commands: string[]) => step('title', 'Preferences', ...commands);
    const fixtures: [string, () => Ir, { i18n?: I18nGenOptions }, string, string[][], string[][]][] = [
      ['flags', flagsIr, {}, APP_ID, [step(), step('tick', 'More', 'tick', 'Big'), step('tick', 'Very big', 'tick', 'Kept')], [step()]],
      ['fields', fieldsIr, {}, APP_ID, [step(), step('key', 'tab', 'fill', '0', '70000', 'key', 'enter'), step('key', 'enter', 'fill', '0', '51413', 'wait', '100', 'key', 'tab'), step('fill', '1', 'abc')], [step()]],
      ['window', windowIr, {}, APP_ID, [
        step('click', 'Preferences'), prefs(), prefs('tick', 'Big'), prefs('click', 'Apply'), step('title', 'Main'),
        prefs('fill', '0', '42'), prefs('tick', 'Big', 'click', 'Cancel'), step('title', 'Main', 'click', 'Preferences'), prefs(),
      ], [step('click', 'Preferences'), prefs()]],
      // A window written as tables holds only the states it shows, each in a place of its own.
      ['states', statesIr, { i18n: optionsFor() }, APP_ID, [step(), step('fill', '1', 'abc'), step('click', 'Greet')], [step()]],
      ['draft', draftIr, { i18n: optionsFor({ appId: `${APP_ID}.draft`, menu: false, bundle: { tag: 'pt-BR', text: PT_PACK } }) }, `${APP_ID}.draft`, [
        step('click', 'Greet'), prefs(), prefs('select', '1'), prefs('click', 'Cancel'),
      ], [step('click', 'Greet'), prefs()]],
    ];
    for (const [name, ir, options, appId, first, again] of fixtures) {
      const [written, table] = await Promise.all([false, true].map((windowsTables) => build(`${name}-used-${windowsTables ? 'table' : 'code'}`, ir(), { ...options, windowsTables })));
      // One after the other: both keep their values under the same key.
      const used = async (binary: string): Promise<string[][]> => {
        spawnSync('reg', ['delete', `HKCU\\Software\\${appId}`, '/f']);
        const dumps: string[][] = [];
        for (const steps of [first, again]) {
          const app = open(binary, { FORGE_LOCALE_PREFERENCE: 'en', FORGE_APPEARANCE: 'light' });
          await app.drive('wait', '300');
          for (const commands of steps) dumps.push((await app.drive(...commands)).map((line) => line.replace('+focus', '')));
          app.stop();
          await app.exit;
        }
        return dumps;
      };
      assert.deepEqual(await used(table), await used(written), name);
    }
    spawnSync('reg', ['delete', `HKCU\\Software\\${APP_ID}`, '/f']);
  });

  it('when setup screens ask before they are left, then No stays, Yes leaves and finishing asks nothing', async () => {
    const env = { FORGE_LOCALE_PREFERENCE: 'en' };
    const app = open(releaseFile(asking), env);
    await app.drive('close');
    const asked = await app.drive('dialog', 'dump', 'press', '7');
    assert.deepEqual(asked.slice(1).sort(), ['Button &No', 'Button &Yes'], asked.join('\n'));
    assert.ok((await app.drive('wait', '200', 'dump')).some((line) => line.endsWith(' Next')), 'No keeps the screens');
    await app.drive('click', 'Cancel');
    await app.drive('dialog', 'press', '6');
    assert.equal(await app.exit, 0);
    const other = open(releaseFile(asking), env);
    await other.drive('click', 'Next', 'wait', '50', 'click', 'Just open');
    assert.match((await other.drive('wait', '500', 'dump'))[0], /^window 320 120 /);
    other.stop();
  });

  it('when a link is shown, then forge draws it: underlined words in the link color, without a face', async () => {
    const app = open(linked, { FORGE_APPEARANCE: 'light' });
    const line = (await app.drive('wait', '200', 'dump')).find((l) => l.endsWith(' Project page'))!;
    const [x, y, width, height] = line.split(' ').slice(1, 5).map(Number);
    const column = await app.drive(...Array.from({ length: height }, (_, i) => ['pixel', String(x + Math.floor(width / 2)), String(y + i)]).flat());
    assert.ok(column.includes('0066cc'), `no line under the words: ${column.join(' ')}`);
    assert.equal(column[0], 'f0f0f0');
    app.stop();
    await app.exit;
  });

  describe('and an app whose screens follow the language', () => {
    let server: Server;
    let finish = () => {};
    let url = '';
    before(async () => {
      server = createServer((req, res) => {
        const bytes = Buffer.from(PT_PACK);
        res.writeHead(200, { 'Content-Length': bytes.length });
        res.write(bytes.subarray(0, 10));
        finish = () => res.end(bytes.subarray(10));
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    });
    after(() => { server?.closeAllConnections(); server?.close(); });

    it('when a language is fetched, then the text for it shows meanwhile; the titles and the drawn button follow', async () => {
      const app = open(following, { FORGE_I18N_BASE_URL: url, FORGE_I18N_CACHE_DIR: join(base, 'following'), FORGE_LOCALE_PREFERENCE: 'en', FORGE_APPEARANCE: 'light' });
      const shows = (dump: string[], text: string) => dump.some((line) => line.endsWith(` ${text}`));
      const first = await app.drive('wait', '200', 'dump');
      assert.match(first[0], / Greet$/);
      assert.ok(shows(first, '&Greet') && !shows(first, 'Fetching'), first.join('\n'));
      const during = await app.drive('select', '1', 'wait', '500', 'dump');
      assert.ok(shows(during, 'Fetching'), during.join('\n'));
      finish();
      const done = await app.drive('until', '&Greet', '100', 'wait', '1500', 'dump');
      assert.ok(!shows(done, 'Fetching'), done.join('\n'));
      assert.match(done[0], / Cumprimentar$/, 'the title of the screen follows the language');
      // The button with colors of its own is drawn by forge, also with a shortcut letter.
      const [x, y, , height] = done.find((line) => /^Button .* &Greet$/.test(line))!.split(' ').slice(1, 5).map(Number);
      assert.deepEqual(await app.drive('pixel', String(x + 6), String(y + Math.floor(height / 2))), ['ffff00']);
      assert.match((await app.drive('click', 'Next', 'wait', '100', 'dump'))[0], / Aperte o botão$/);
      assert.match((await app.drive('key', 'escape', 'wait', '100', 'dump'))[0], / Cumprimentar$/);
      app.stop();
      await app.exit;
    });
  });

  describe('and an app with a downloadable language', () => {
    let server: Server;
    let answer: (res: ServerResponse) => void = () => {};
    let url = '';
    before(async () => {
      server = createServer((req, res) => (req.url === `/${PT_FILE}` ? answer(res) : res.writeHead(404).end()));
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    });
    after(() => { server?.closeAllConnections(); server?.close(); });

    it('when Portuguese is chosen, then a bar shows the download, the button waits, and the texts change when it ends', async () => {
      const cache = join(base, 'cache olá');
      const bytes = Buffer.from(PT_PACK);
      let finish = () => {};
      answer = (res) => {
        res.writeHead(200, { 'Content-Length': bytes.length });
        res.write(bytes.subarray(0, bytes.length / 2));
        finish = () => res.end(bytes.subarray(bytes.length / 2));
      };
      const app = open(translated, { FORGE_I18N_BASE_URL: url, FORGE_I18N_CACHE_DIR: cache, FORGE_LOCALE_PREFERENCE: 'en' });
      assert.ok(!(await app.drive('dump')).some((line) => line.startsWith('msctls_progress32')), 'no bar without a download');
      const during = await app.drive('select', '1', 'wait', '600', 'dump');
      const bar = during.find((line) => line.startsWith('msctls_progress32'))!;
      const position = Number(bar.split(' ').at(-1));
      assert.ok(position >= 400 && position <= 600, bar);
      assert.match(during.find((line) => line.startsWith('Button'))!, / off\S* Greet$/);
      finish();
      const done = await app.drive('until', 'Cumprimentar', '5000', 'dump');
      assert.ok(done.some((line) => / on\S* Cumprimentar$/.test(line)), done.join('\n'));
      assert.ok(done.some((line) => line.endsWith('Aperte o botão')));
      assert.ok(done.some((line) => /^ComboBox .* Português \(Brasil\)$/.test(line)));
      assert.ok(!done.some((line) => line.startsWith('msctls_progress32')));
      assert.deepEqual(readdirSync(cache), [ptName()]);
      app.stop();
      await app.exit;
      assert.equal(cli(translated, ['--greet'], { FORGE_I18N_CACHE_DIR: cache }).stdout, 'Olá, mundo!\n', 'the choice is remembered');
      assert.equal(cli(translated, ['--locale', 'en', '--greet'], { FORGE_I18N_CACHE_DIR: cache }).stdout, 'Hello, world!\n');
    });

    it('when the download fails, then the row for it appears, and English puts it away', async () => {
      const cache = join(base, 'cache failed');
      answer = (res) => res.writeHead(500).end();
      const app = open(failed, { FORGE_I18N_BASE_URL: url, FORGE_I18N_CACHE_DIR: cache, FORGE_LOCALE_PREFERENCE: 'en' });
      const buttons = (dump: string[]) => dump.filter((line) => /^Button .* Greet$/.test(line)).length;
      assert.equal(buttons(await app.drive('dump')), 1, 'the row is hidden');
      const after = await app.drive('select', '1', 'wait', '1000', 'dump');
      assert.equal(buttons(after), 3, after.join('\n'));
      app.stop();
      await app.exit;
    });

    it('when the Language menu is on, then it marks the choice, changes the language in place and leaves the size of the content alone', async () => {
      answer = (res) => res.end(PT_PACK);
      const app = open(translated, { FORGE_I18N_BASE_URL: url, FORGE_I18N_CACHE_DIR: join(base, 'menu cache'), FORGE_LOCALE_PREFERENCE: 'en' });
      const size = (await app.drive('dump'))[0].split(' ').slice(0, 3);
      const menu = await app.drive('menu');
      assert.equal(menu[0], 'menu Language');
      assert.deepEqual(menu.slice(1).map((line) => line.replace(/^\* /, '')), ['Auto (system language)', 'English', 'Português (Brasil)']);
      await app.drive('choose', '2', 'until', 'Cumprimentar', '5000');
      assert.equal((await app.drive('menu'))[3], '* Português (Brasil)');
      assert.deepEqual((await app.drive('dump'))[0].split(' ').slice(0, 3), size);
      await app.drive('choose', '1', 'until', 'Greet', '2000');
      assert.equal((await app.drive('menu'))[2], '* English');
      assert.equal((await app.drive('choose', '0', 'wait', '200', 'menu'))[1], '* Auto (system language)');
      app.stop();
    });

    // Windows lets forge draw the title of the menu bar in dark only: it asks for its size once, and again when it changes.
    // Only in CI: it changes the theme of the user.
    it('when Windows is dark, then the title of the Language menu has room for its text, in each language', { skip: !process.env.CI }, async () => {
      answer = (res) => res.end(PT_PACK);
      const key = ['HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize', '/v', 'AppsUseLightTheme'];
      spawnSync('reg', ['add', ...key, '/t', 'REG_DWORD', '/d', '0', '/f']);
      try {
        const app = open(translated, { FORGE_I18N_BASE_URL: url, FORGE_I18N_CACHE_DIR: join(base, 'dark menu cache'), FORGE_LOCALE_PREFERENCE: 'en' });
        const width = async () => Number((await app.drive('menuwidth'))[0].split(' ')[1]);
        const english = await width();
        assert.ok(english > 40, `${english} for Language`);
        await app.drive('choose', '2', 'until', 'Cumprimentar', '5000');
        const portuguese = await width();
        assert.ok(portuguese > 30, `${portuguese} for Idioma`);
        await app.drive('choose', '0', 'wait', '200');  // back to Auto, for the tests that follow
        app.stop();
        await app.exit;
      } finally {
        spawnSync('reg', ['add', ...key, '/t', 'REG_DWORD', '/d', '1', '/f']);
      }
    });

    it('when the server cannot be reached, then the language is marked offline and English stays', async () => {
      const app = open(translated, { FORGE_LOCALE_PREFERENCE: 'en' });
      await app.drive('select', '1');
      const lines = await app.drive('wait', '3000', 'dump');
      assert.ok(lines.some((line) => /^ComboBox .* English$/.test(line)), lines.join('\n'));
      assert.ok(lines.some((line) => / on\S* Greet$/.test(line)), 'the button works again');
      assert.equal((await app.drive('menu'))[3], '- Português (Brasil) (offline)');
      app.stop();
    });

    it('when a cached pack is newer, then the older pack of the same language is removed', () => {
      const cache = join(base, 'old packs');
      mkdirSync(cache);
      writeFileSync(join(cache, 'pt-BR-000000000000.lang'), 'old');
      answer = (res) => res.end(PT_PACK);
      return start(translated, ['--forge-fetch-locale', 'pt-BR'], cleanEnv({ FORGE_I18N_BASE_URL: url, FORGE_I18N_CACHE_DIR: cache })).then(({ status, output }) => {
        assert.deepEqual([status, output], [0, 'Language pack pt-BR installed\n']);
        assert.deepEqual(readdirSync(cache), [ptName()]);
      });
    });
  });

  it('when the language is bundled, then the app opens in it with no cache and no network code', async () => {
    assert.equal(cli(bundled, ['--greet']).stdout, 'Olá, mundo!\n');
    assert.equal(cli(bundled, ['--locale', 'en', '--greet']).stdout, 'Hello, world!\n');
    const app = open(bundled, { FORGE_LOCALE_PREFERENCE: 'pt-BR' });
    assert.ok((await app.drive('dump')).some((line) => line.endsWith('Cumprimentar')));
    app.stop();
    assert.doesNotMatch(spawnSync('dumpbin', ['/nologo', '/dependents', bundled], { encoding: 'utf8', env: msvcEnvironment() }).stdout, /WINHTTP/i);
  });
});

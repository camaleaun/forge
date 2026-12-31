// Runs a generated macOS app for real: its menus, shortcuts, field of several lines and view that scrolls. Needs a
// macOS desktop session (a window server) and clang++.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateProject, runtimeFilesFor, writeProjectFiles, RUNTIME_DIR } from '../../../src/gen/index.ts';
import { helloI18nOptions, ROOT } from '../helpers.ts';
import { APP, CSS, menusIr } from '../macos-menus-app.ts';
import { app } from '../../ir/menu-app.ts';
import { ALWAYS, trayIr } from '../tray-helpers.ts';
import type { I18nGenOptions } from '../../../src/gen/i18n-options.ts';
import type { Ir } from '../../../src/ir/types.ts';

const canRun = process.platform === 'darwin' && spawnSync('clang++', ['--version']).status === 0;

// The keys, by their virtual key codes.
const COMMAND_O = 'shortcut:c:31';
const COMMAND_SHIFT_1 = 'shortcut:cs:18';
const COMMAND_K = 'shortcut:c:40';
const COMMAND_B = 'shortcut:c:11';
const F6 = 'shortcut::97';
const DELETE = 'key::51';
const DELETE_SHORTCUT = 'shortcut::51';
const ENTER = 'key::36';
const ESCAPE = 'key::53';
const TAB = 'key::48';
const SHIFT_TAB = 'key:s:48';

// The window is called Main, as the driver looks for it.
const TABLE_APP = `const picked = choice('a');
export default function App() { return (<window title="Main">
  <table group={picked} contextMenu={<menu><item>Start</item></menu>}>
    <column width={120}>Name</column><row value="a" cells={['One']} /><row value="b" cells={['Two']} />
  </table>
</window>); }`;

// The app of `ir` with the driver in the place of its command line, built in `dir`.
function build(ir: Ir, dir: string, i18n?: I18nGenOptions, traySvg?: string): string {
  writeProjectFiles(generateProject(ir, 'macos', { i18n, traySvg }), dir);
  for (const name of runtimeFilesFor(i18n, 'macos', ir)) cpSync(join(RUNTIME_DIR, name), join(dir, name));
  const binary = join(dir, 'app');
  const result = spawnSync('clang++', [
    '-std=c++20', '-fobjc-arc', '-Wall', '-Wextra', '-Werror', '-Wno-deprecated-declarations', '-Wno-unused-parameter', '-Wno-unused-function', ...(i18n ? ['-DFORGE_MNEMONICS'] : []), '-I', dir,  // as its CMakeLists.txt does
    join(ROOT, 'test/gen/fixtures/ui_menus_driver.mm'),
    // Every source of the app but its command line, which the driver takes the place of.
    ...readdirSync(dir).filter((name) => /\.(mm|cpp)$/.test(name) && !['main.cpp', 'cli_router.cpp'].includes(name)).map((name) => join(dir, name)),
    '-framework', 'Cocoa', '-o', binary,
  ], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return binary;
}

function drive(binary: string, home: string, ...steps: string[]): string[] {
  // Its own preferences: nothing of a run is found by the next.
  const result = spawnSync(binary, steps, { encoding: 'utf8', timeout: 30000, env: { ...process.env, CFFIXED_USER_HOME: home } });
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stderr, /Exception|observer|KVO|unrecognized selector/i);
  return result.stdout.trim().split('\n');
}

describe('given a table with a context menu on macOS, running in a real window', { skip: !canRun && 'needs macOS with clang++' }, () => {
  let dir = '';
  let binary = '';
  before(async () => {
    dir = mkdtempSync(join(tmpdir(), 'forge-gen-table-menu-'));
    binary = build(await app(TABLE_APP, 'macos'), dir);
  });
  after(() => rmSync(dir, { recursive: true, force: true }));
  it('when a row is right clicked, then it is picked and the menu opens', () => {
    assert.deepEqual(drive(binary, dir, 'rightclickrow:1'), ['opened Start', 'selected 1']);
  });
});

describe('given a tray app with a one-colour tray icon on macOS, running', { skip: !canRun && 'needs macOS with clang++' }, () => {
  let dir = '';
  let binary = '';
  before(async () => {
    dir = mkdtempSync(join(tmpdir(), 'forge-gen-tray-icon-'));
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="#000000"/></svg>';
    binary = build(await trayIr('macos', ALWAYS), dir, undefined, svg);
  });
  after(() => rmSync(dir, { recursive: true, force: true }));
  it('when it opens, then the status item shows that drawing as a template, sharp on a Retina screen', () => {
    assert.deepEqual(drive(binary, dir, 'trayimage'), ['trayimage 1 18x18 18 36']);
  });
  // A menu popped up by hand in the button lands above the screen, with a scroll arrow in place of its first item.
  it('when it is right clicked, then the status item opens its menu as the system does, and lets it go after', () => {
    assert.deepEqual(drive(binary, dir, 'trayrightclick'), ['opened Show', 'held 1', 'after 0']);
  });
});

for (const [how, i18n] of [['', undefined], [', with a language pack', helloI18nOptions()]] as const) describe(`given a generated macOS app with menus${how}, running in a real window`, { skip: !canRun && 'needs macOS with clang++' }, () => {
  let dir = '';
  let binary = '';
  before(async () => {
    // The setup screens and the other window are left out: the driver runs the app's window.
    const source = APP.replace('export const setup = Setup;\n', '');
    const ir = await menusIr(source, CSS, i18n !== undefined);
    dir = mkdtempSync(join(tmpdir(), 'forge-gen-menus-'));
    binary = build(ir, dir, i18n);
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  const run = (...steps: string[]): string[] => drive(binary, dir, ...steps);

  it('when it opens, then the menus are there, with their marks', () => {
    const lines = run('menu');
    const titles = lines.map((line) => line.split('|')[0]);
    // forge's Edit menu goes after the first one (the app has fields), its Language menu after the app's menus.
    assert.deepEqual(titles.filter((title) => !title.startsWith(' ')).slice(1), ['File', 'Edit', 'Options', 'Help', ...(i18n ? ['Language'] : [])]);
    assert.deepEqual(titles.slice(1, 6), ['  About', '  -', titles[3], '  -', '  Exit']);
    assert.match(titles[3], /^ {2}(Preferences|Settings…)$/);  // macOS renames it since Ventura
    assert.ok(lines.includes('  Status bar|0062|1|1'), lines.join('\n'));
    assert.ok(lines.includes('    A|0000|1|1'), lines.join('\n'));
    assert.ok(lines.includes('  Greyed|006b|0|0'), lines.join('\n'));
  });
  it('when shortcuts are pressed, then their items act, and a greyed one does nothing', () => {
    assert.deepEqual(run(COMMAND_O, 'log', COMMAND_SHIFT_1, 'log', F6, 'log', COMMAND_K, 'log', 'focus:none', DELETE_SHORTCUT, 'log'), ['log open', 'log shift', 'log f6', 'log f6', 'log delete']);
  });
  it('when a shortcut turns a state on or off, then the mark follows', () => {
    assert.ok(run(COMMAND_B, 'menu').includes('  Status bar|0062|0|1'));
  });
  it('when a field has the focus, then Delete is typing, and Command and F keys still act', () => {
    assert.deepEqual(run('focus:area', DELETE, 'area', COMMAND_O, 'log', F6, 'log'), ['area on', 'log open', 'log f6']);
    // In a run of its own: where the app is the active one, a key matched against the shortcuts is typed too.
    assert.deepEqual(run('focus:area', DELETE_SHORTCUT, 'log'), ['log -']);
    // A field of one line too: Delete is its own.
    assert.deepEqual(run('focus:field', DELETE_SHORTCUT, 'log'), ['log -']);
  });
  it('when the menu bar is offered Delete while a field has the focus, then it leaves it to the field', () => {
    assert.deepEqual(run('focus:area', 'offer:delete', 'log', 'focus:field', 'offer:delete', 'log'), ['taken 0', 'log -', 'taken 0', 'log -']);
    assert.deepEqual(run('focus:none', 'offer:delete', 'log'), ['taken 1', 'log delete']);
  });
  it('when Enter is pressed in a field of several lines, then it starts a line; Escape still cancels', () => {
    assert.deepEqual(run('focus:area', ENTER, 'area', 'log', ESCAPE, 'log'), ['area one/', 'log -', 'log cancel']);
    assert.deepEqual(run('focus:none', ENTER, 'log'), ['log primary']);
  });
  it('when a view scrolls, then it opens at the top, and what takes the focus comes into sight', () => {
    const [at, content, seen] = run('scroll')[0].split(' ').slice(1).map(Number);
    assert.equal(at, 0);
    assert.ok(content > seen && seen > 0, `${content} ${seen}`);
    const lines = run('focus:area', TAB, 'focused', 'scroll');
    assert.match(lines[0], /^focused field 1$/);
    assert.ok(Number(lines[1].split(' ')[1]) > 0, lines[1]);
  });
  it('when there are context menus, then a view and the box of a group have them', () => {
    const lines = run('context');
    assert.ok(lines.includes('context box') && lines.includes('context view'), lines.join('\n'));
    assert.ok(lines.includes('  Act|0000|0|1') && lines.includes('  Bar|0000|1|1'), lines.join('\n'));
  });
  it('when the menu key is pressed, then the menu of what holds the focus opens', () => {
    assert.deepEqual(run('focus:button', 'key::110'), ['opened Bar']);
  });
  it('when a right click lands on it, then the innermost menu opens, or that of what holds it', () => {
    assert.deepEqual(run('rightclick:Own', 'rightclick:Button 1'), ['opened Own', 'opened Bar']);
  });
  it('when Shift+Tab is pressed in a field of several lines, then the focus goes back to the field before it', () => {
    assert.deepEqual(run('focus:area', SHIFT_TAB, 'focused').map((line) => line.split(' ').slice(0, 2).join(' ')), ['focused field']);
  });
  it('when a page that scrolls is hidden and shown again, then it still brings the focus into sight', () => {
    const lines = run(...Array(6).fill(COMMAND_B), 'focus:area', TAB, 'focused', 'scroll');
    assert.match(lines[0], /^focused field 1$/);
    assert.ok(Number(lines[1].split(' ')[1]) > 0, lines[1]);
  });
  it('when text is typed in a field of several lines and a handler writes, then both are seen', () => {
    assert.deepEqual(run('focus:area', ENTER, 'area', COMMAND_O, 'log'), ['area one/', 'log open']);
  });
});

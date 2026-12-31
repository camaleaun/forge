// Runs a generated macOS app for real: its menus, shortcuts, field of several lines and view that scrolls. Needs a
// macOS desktop session (a window server) and clang++.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateProject, runtimeFilesFor, writeProjectFiles, RUNTIME_DIR } from '../../../src/gen/index.ts';
import { ROOT } from '../helpers.ts';
import { APP, CSS, menusIr } from '../macos-menus-app.ts';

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

describe('given a generated macOS app with menus, running in a real window', { skip: !canRun && 'needs macOS with clang++' }, () => {
  let dir = '';
  let binary = '';
  before(async () => {
    // The setup screens and the other window are left out: the driver runs the app's window.
    const app = APP.replace('export const setup = Setup;\n', '');
    const ir = await menusIr(app, CSS);
    dir = mkdtempSync(join(tmpdir(), 'forge-gen-menus-'));
    writeProjectFiles(generateProject(ir, 'macos'), dir);
    for (const name of runtimeFilesFor(undefined, 'macos', ir)) cpSync(join(RUNTIME_DIR, name), join(dir, name));
    binary = join(dir, 'app');
    const result = spawnSync('clang++', [
      '-std=c++20', '-fobjc-arc', '-Wall', '-Wextra', '-Werror', '-Wno-deprecated-declarations', '-Wno-unused-parameter', '-I', dir,
      join(ROOT, 'test/gen/fixtures/ui_menus_driver.mm'), join(dir, 'ui_macos.mm'), join(dir, 'ui_window_prefs.mm'), join(dir, 'actions.cpp'),
      '-framework', 'Cocoa', '-o', binary,
    ], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  const run = (...steps: string[]): string[] => {
    // Its own preferences: nothing of a run is found by the next.
    const result = spawnSync(binary, steps, { encoding: 'utf8', timeout: 30000, env: { ...process.env, CFFIXED_USER_HOME: dir } });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim().split('\n');
  };

  it('when it opens, then the menus are there, with their marks', () => {
    const lines = run('menu');
    const titles = lines.map((line) => line.split('|')[0]);
    assert.deepEqual(titles.filter((title) => !title.startsWith(' ')).slice(1), ['File', 'Options', 'Help']);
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
    assert.deepEqual(run('focus:area', DELETE_SHORTCUT, 'log', DELETE, 'area', COMMAND_O, 'log', F6, 'log'), ['log -', 'area on', 'log open', 'log f6']);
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
});

// The first run of a generated GTK app for real, under a virtual display.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateProject, runtimeFilesFor, writeProjectFiles, RUNTIME_DIR } from '../../../src/gen/index.ts';
import { node } from '../helpers.ts';
import { setupIr } from './setup-irs.ts';

const has = (command: string, args: string[]): boolean => spawnSync(command, args).status === 0;
const canRun = process.platform === 'linux' && has('cmake', ['--version']) && has('pkg-config', ['--exists', 'gtk4']) && has('sh', ['-c', 'command -v xvfb-run']);
const dir = mkdtempSync(join(tmpdir(), 'forge-setup-linux-'));
after(() => rmSync(dir, { recursive: true, force: true }));
let binary = '';

// The driver of the steps tests, told to go through the first run instead of the app.
before(() => {
  if (!canRun) return;
  const source = join(dir, 'source');
  const ir = setupIr();
  ir.flags = [{ id: 'f0', initial: true, save: 'startWithSystem', autostart: true, associate: true }];
  ir.app.opens = [{ extension: 'torrent', type: 'application/x-bittorrent' }, { scheme: 'magnet' }];
  ir.setup!.children[0].children[1].children.push(node('checkbox', 'start', { checked: 'f0', content: { kind: 'literal', value: 'Start' } }));
  ir.setup!.confirmClose = { text: { kind: 'literal', value: 'Leave?' }, yes: { kind: 'literal', value: 'Yes' }, no: { kind: 'literal', value: 'No' } };
  writeProjectFiles(generateProject(ir, 'linux'), source);
  for (const file of runtimeFilesFor(undefined, 'linux', ir)) writeFileSync(join(source, file), readFileSync(join(RUNTIME_DIR, file)));
  writeFileSync(join(source, 'main.cpp'), readFileSync(new URL('../fixtures/ui_steps_driver.cpp', import.meta.url), 'utf8').replace('char* only_program[] = {argv[0], nullptr};\n  ', '').replace('return forge_app::run_ui(1, only_program);', 'if (!forge_app::first_run(argv)) { std::puts("left"); return 0; }\n  std::puts("app");\n  return 0;').replace('#include "forge_app.hpp"', '#include "forge_app.hpp"\n#include "setup_screens.hpp"'));
  assert.ok(has('cmake', ['-S', source, '-B', join(dir, 'build')]));
  const built = spawnSync('cmake', ['--build', join(dir, 'build')], { encoding: 'utf8' });
  assert.equal(built.status, 0, built.stdout + built.stderr);
  assert.doesNotMatch(built.stdout + built.stderr, /warning:/);
  binary = join(dir, 'build', 'hello');
});

function launch(home: string, ...clicks: string[]): string[] {
  const env = { PATH: process.env.PATH ?? '', HOME: home, GDK_BACKEND: 'x11' };
  const result = spawnSync('xvfb-run', ['-a', 'dbus-run-session', '--', binary, ...clicks], { encoding: 'utf8', env, timeout: 60000 });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return result.stdout.trim().split('\n').filter((line) => /^(title=|left$|app$)/.test(line));
}

describe('given a generated GTK app with setup screens', { skip: !canRun && 'needs Linux with cmake, GTK 4 and xvfb-run' }, () => {
  it('when the screens are left, then the app does not open and they come back the next time', () => {
    const home = mkdtempSync(join(dir, 'home-'));
    // Cancel asks; No stays on the screen, Yes leaves.
    assert.deepEqual(launch(home, 'Cancel', 'No', 'Cancel', 'Yes'), ['title=Setup', 'title=Setup', 'title=Setup', 'title=Setup', 'left']);
    assert.deepEqual(launch(home, 'Cancel', 'Yes'), ['title=Setup', 'title=Setup', 'left']);
    assert.equal(existsSync(join(home, '.config', 'local.forge.hello', 'first-run-done')), false);
    assert.equal(existsSync(join(home, '.config', 'local.forge.hello', 'values.ini')), false, 'leaving saves nothing');
  });
  it('when they are finished, then the program starts again as the app, and later runs go straight to it', () => {
    const home = mkdtempSync(join(dir, 'home-'));
    assert.deepEqual(launch(home, 'Next', 'Finish'), ['title=Setup', 'title=Ready', 'app']);
    assert.deepEqual(launch(home), ['app']);
    assert.match(readFileSync(join(home, '.config', 'local.forge.hello', 'values.ini'), 'utf8'), /startWithSystem=true/);
    assert.match(readFileSync(join(home, '.config', 'autostart', 'local.forge.hello.desktop'), 'utf8'), /Exec='.*hello'/);
    assert.match(readFileSync(join(home, '.config', 'mimeapps.list'), 'utf8'), /x-scheme-handler\/magnet=local\.forge\.hello\.desktop/);
    // A file or a link as the argument opens the app, not a command.
    assert.deepEqual(launch(home, 'magnet:?xt=urn:btih:0'), ['app']);
    assert.deepEqual(launch(home, '/tmp/some.torrent'), ['app']);
  });
});

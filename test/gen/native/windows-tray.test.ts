// The tray of a generated Windows app, built with Visual C++ (warnings are errors) and driven with win_probe: the
// close button hides the window, a click on the icon (its message, sent as the shell sends it) brings it back.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { generateProject, runtimeFilesFor, writeProjectFiles, RUNTIME_DIR } from '../../../src/gen/index.ts';
import { compile, msvcEnvironment, skipNoMsvc } from './msvc.ts';
import { ROOT } from '../helpers.ts';
import { ALWAYS, trayIr } from '../tray-helpers.ts';

const hasCmake = spawnSync('cmake', ['--version']).status === 0;
const skip = skipNoMsvc || (!hasCmake && 'needs cmake');
const APP_ID = `local.forge.tray-${process.pid}.probe`;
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

async function build(name: string, source: string): Promise<string> {
  const ir = await trayIr('windows', source);
  const [made, out] = [join(base, `${name} source`), join(base, `${name} build`)];
  writeProjectFiles(generateProject(ir, 'windows', { appId: APP_ID }), made);
  for (const file of runtimeFilesFor(undefined, 'windows', ir)) writeFileSync(join(made, file), readFileSync(join(RUNTIME_DIR, file)));
  for (const args of [['-S', made, '-B', out, '-G', 'NMake Makefiles'], ['--build', out, '--config', 'Release']]) {
    const run = await start('cmake', args, msvcEnvironment());
    assert.equal(run.status, 0, run.output);
    assert.doesNotMatch(run.output, /warning C\d+|warning LNK\d+/, run.output);
  }
  return join(out, `${ir.app.name}.exe`);
}

function open(binary: string) {
  const child = spawn(binary, [], { stdio: 'ignore' });
  running.add(child);
  const ended = new Promise<void>((resolve) => child.on('exit', () => {
    running.delete(child);
    resolve();
  }));
  return {
    exited: () => Promise.race([ended.then(() => true), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 3000))]),
    drive: async (...commands: string[]): Promise<string[]> => {
      const result = await start(probe, [String(child.pid), ...commands]);
      assert.equal(result.status, 0, result.output);
      return result.output.trim().split(/\r?\n/);
    },
  };
}

// The list view posts a message of its own to the window: the tray's must not be taken for it.
const TABLED = `const picked = choice('a');
export default function App() { return (<window title="M">
  <table group={picked}><column width={120}>Name</column><row value="a" cells={['One']} /><row value="b" cells={['Two']} /></table>
  <tray closeToTray><item role="show">Show</item><item onClick={quit}>Quit</item></tray>
</window>); }`;

describe('given the tray of a Windows app', { skip }, () => {
  let kept = '';
  let left = '';
  let tabled = '';

  before(async () => {
    base = mkdtempSync(join(tmpdir(), 'forge win tray '));
    probe = compile(base, 'probe', [join(ROOT, 'test/gen/fixtures/win_probe.cpp')], { libs: ['user32.lib', 'gdi32.lib'] });
    [kept, left, tabled] = await Promise.all([build('kept', ALWAYS), build('left', ALWAYS.replace('<tray closeToTray>', '<tray>')), build('tabled', TABLED)]);
  });
  after(() => {
    for (const child of running) child.kill();
    spawnSync('reg', ['delete', `HKCU\\Software\\${APP_ID}`, '/f']);
    rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  it('when closing keeps it in the tray, then the window hides, the icon brings it back and Quit ends it', async () => {
    const app = open(kept);
    const [shown, works] = await app.drive('wait', '500', 'visible', 'trayworks');
    assert.equal(shown, 'visible 1');
    console.log(`Windows ${process.arch}: ${works}`);
    // Where no program can add an icon, a window hidden there could not be brought back: closing quits.
    if (works === 'trayworks 0') {
      await app.drive('syscommand-close');
      assert.ok(await app.exited());
      return;
    }
    assert.deepEqual(await app.drive('syscommand-close', 'wait', '500', 'visible', 'tray-click', 'wait', '500', 'visible'), ['visible 0', 'visible 1']);
    await app.drive('close');  // WM_CLOSE: what Quit posts
    assert.ok(await app.exited());
  });
  it('when its window has a table too, then the icon still brings it back', async () => {
    const app = open(tabled);
    const [works] = await app.drive('wait', '500', 'trayworks');
    if (works === 'trayworks 0') return app.drive('close').then(() => undefined);
    assert.deepEqual(await app.drive('syscommand-close', 'wait', '500', 'visible', 'tray-click', 'wait', '500', 'visible'), ['visible 0', 'visible 1']);
    await app.drive('close');
    assert.ok(await app.exited());
  });
  it('when it does not, then the close button ends the app', async () => {
    const app = open(left);
    await app.drive('wait', '500', 'syscommand-close');
    assert.ok(await app.exited());
  });
});

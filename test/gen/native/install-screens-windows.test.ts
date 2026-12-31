// Setup screens that drive the installation, for real on this machine: a chosen folder, shortcuts, the firewall,
// settings applied to the installed program, the screens of an update, of the same and of an older version, and of the
// removal. FORGE_INSTALL_TESTS=1 turns them on (CI does); they need an administrator.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { RUNTIME_DIR, generateProject, runtimeFilesFor, writeProjectFiles } from '../../../src/gen/index.ts';
import { buildProjectIr } from '../../../src/project/build.ts';
import { ROOT } from '../helpers.ts';
import { compile, msvcEnvironment, skipNoMsvc } from './msvc.ts';

const skip = skipNoMsvc || (process.env.FORGE_INSTALL_TESTS !== '1' && 'installs programs: set FORGE_INSTALL_TESTS=1');
const NAME = 'forge-screens-test';
const APP_ID = 'local.forge.screens-test';
const UNINSTALL = `HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${APP_ID}`;
const arch = process.arch === 'arm64' ? 'arm64' : 'x86_64';
const env = process.env;

async function eventually(what: string, check: () => boolean): Promise<void> {
  for (let tries = 0; tries < 200; tries++) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail(what);
}

describe('given an app whose screens drive the installation', { skip }, () => {
  let base = '';
  let probe = '';
  const files: Record<string, string> = {};
  const chosen = join(env.ProgramFiles ?? '', 'Forge Screens Chosen');
  const program = join(chosen, `${NAME}.exe`);
  const usual = join(env.ProgramFiles ?? '', NAME);
  const startMenu = join(env.ProgramData ?? '', 'Microsoft/Windows/Start Menu/Programs', `${NAME}.lnk`);
  const desktop = join(env.PUBLIC ?? '', 'Desktop', `${NAME}.lnk`);
  const quick = join(env.APPDATA ?? '', 'Microsoft/Internet Explorer/Quick Launch', `${NAME}.lnk`);
  const value = (key: string, name: string) => new RegExp(`${name}\\s+REG_\\w+\\s+(.*)`).exec(spawnSync('reg', ['query', key, '/v', name], { encoding: 'utf8' }).stdout)?.[1].trim();
  const hasKey = (key: string) => spawnSync('reg', ['query', key]).status === 0;
  const autostart = () => value('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', APP_ID);
  const opens = () => spawnSync('reg', ['query', `HKCU\\Software\\Classes\\${APP_ID}.forgetest\\shell\\open\\command`, '/ve'], { encoding: 'utf8' }).stdout;
  const rules = () => (spawnSync('netsh', ['advfirewall', 'firewall', 'show', 'rule', `name=${APP_ID}`], { encoding: 'utf8' }).stdout.match(/^Rule Name:/gm) ?? []).length;
  const appEnv = () => ({ ...env, FORGE_LOCALE: 'en', FORGE_NO_SETTINGS: '1' });
  const open = (path: string, args: string[] = []) => {
    const child = spawn(path, args, { stdio: 'ignore', env: appEnv(), timeout: 90000 });
    return { pid: String(child.pid), exit: new Promise<number | null>((resolve) => child.on('exit', resolve)) };
  };
  const drive = (pid: string, ...commands: string[]) => {
    const result = spawnSync(probe, [pid, ...commands], { encoding: 'utf8' });
    assert.equal(result.status, 0, `${commands.join(' ')}\n${result.stdout}${result.stderr}`);
    return result.stdout.trim().split(/\r?\n/);
  };
  const shows = (pid: string, text: string) => drive(pid, 'dump').some((line) => line.endsWith(` ${text}`));
  const stop = () => spawnSync('taskkill', ['/f', '/fi', `IMAGENAME eq ${NAME}*`]);
  const removeAll = () => {
    stop();
    for (const path of [program, join(usual, `${NAME}.exe`)]) if (existsSync(path)) spawnSync(path, ['--forge-uninstall', '--quiet'], { timeout: 60000 });
    spawnSync('reg', ['delete', `HKCU\\Software\\${APP_ID}`, '/f']);
  };

  before(async () => {
    removeAll();
    base = mkdtempSync(join(tmpdir(), 'forge screens '));
    probe = compile(base, 'probe', [join(ROOT, 'test/gen/fixtures/win_probe.cpp')], { libs: ['user32.lib', 'gdi32.lib'] });
    const { ir, errors } = await buildProjectIr(join(ROOT, 'test/fixtures/installer-app'), 'windows');
    assert.deepEqual(errors, []);
    for (const version of ['0.1.0', '0.2.0', '0.3.0']) {
      const app = structuredClone(ir!);
      Object.assign(app.app, { name: NAME, version });
      const source = join(base, `${version} source`);
      const out = join(base, `${version} build`);
      writeProjectFiles(generateProject(app, 'windows', { appId: APP_ID }), source);
      for (const file of runtimeFilesFor(undefined, 'windows', app)) writeFileSync(join(source, file), readFileSync(join(RUNTIME_DIR, file)));
      for (const args of [['-S', source, '-B', out, '-G', 'NMake Makefiles'], ['--build', out]]) {
        const result = spawnSync('cmake', args, { encoding: 'utf8', env: msvcEnvironment() });
        assert.equal(result.status, 0, result.stdout + result.stderr);
        assert.doesNotMatch(result.stdout, /warning C\d+|warning LNK\d+/);
      }
      files[version] = join(out, `${NAME}-${version}-windows-${arch}.exe`);
    }
  });
  after(() => {
    removeAll();
    rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  it('when a folder that is not one of its own in Program Files is chosen, then it says why and installs nothing; then it can be tried again with what was chosen', async () => {
    const app = open(files['0.2.0']);
    assert.ok(drive(app.pid, 'dump').some((line) => line.startsWith('Edit ') && line.endsWith(usual)), drive(app.pid, 'dump').join('\n'));
    for (const folder of [join(base, 'elsewhere'), join(env.ProgramFiles ?? '', 'Common Files', 'x'), env.ProgramFiles ?? '']) {
      drive(app.pid, 'fill', '0', folder, 'click', 'Install', 'until', 'Failed:', '5000');
      assert.deepEqual([hasKey(UNINSTALL), existsSync(folder === env.ProgramFiles ? usual : folder)], [false, false], folder);
    }
    assert.deepEqual([autostart(), hasKey(`HKCU\\Software\\${APP_ID}\\values`)], [undefined, false], 'nothing is stored before the installation');
    // Start menu off, desktop and Quick Launch on, no firewall exception.
    drive(app.pid, 'fill', '0', chosen, 'tick', 'Start menu', 'tick', 'Desktop', 'tick', 'Quick Launch', 'tick', 'Firewall');
    drive(app.pid, 'click', 'Install', 'until', 'Done.', '30000');
    assert.ok(existsSync(program), program);
    assert.equal(value(UNINSTALL, 'InstallLocation'), chosen);
    assert.deepEqual([existsSync(startMenu), existsSync(desktop), existsSync(quick), rules()], [false, true, true, 0]);
    assert.equal(autostart(), `"${program}"`);
    assert.ok(opens().includes(`"${program}" "%1"`), opens());
    drive(app.pid, 'click', 'Finish');
    assert.equal(await app.exit, 0);
    await eventually('the installed app did not open', () => spawnSync('tasklist', ['/fi', `IMAGENAME eq ${NAME}.exe`], { encoding: 'utf8' }).stdout.includes(NAME));
    stop();
  });

  it('when the same version is opened, then its own screen takes the place of the question', async () => {
    const app = open(files['0.2.0']);
    assert.ok(shows(app.pid, 'Already installed'), drive(app.pid, 'dump').join('\n'));
    drive(app.pid, 'click', 'Close same');
    assert.equal(await app.exit, 0);
  });

  it('when an older version is opened, then the screen for that shows', async () => {
    const app = open(files['0.1.0']);
    assert.ok(shows(app.pid, 'A newer version is installed'), drive(app.pid, 'dump').join('\n'));
    drive(app.pid, 'click', 'Close older');
    assert.equal(await app.exit, 0);
  });

  it('when a newer version is opened, then the update screen says the installed one and updates in place', async () => {
    const app = open(files['0.3.0']);
    assert.ok(shows(app.pid, '0.2.0'), drive(app.pid, 'dump').join('\n'));
    drive(app.pid, 'click', 'Update', 'until', 'Done.', '30000', 'click', 'Close update');
    assert.equal(await app.exit, 0);
    assert.deepEqual([value(UNINSTALL, 'DisplayVersion'), value(UNINSTALL, 'InstallLocation'), existsSync(startMenu)], ['0.3.0', chosen, false]);
  });

  it('when the installed app is told to remove itself, then its remove screen removes everything, and the settings when asked', async () => {
    const app = open(program, ['--forge-uninstall']);
    drive(app.pid, 'tick', 'Delete settings', 'click', 'Remove', 'until', 'Done.', '30000', 'click', 'Close remove');
    assert.equal(await app.exit, 0);
    await eventually('the folder stayed', () => !existsSync(chosen));
    assert.deepEqual([hasKey(UNINSTALL), existsSync(desktop), existsSync(quick), autostart(), hasKey(`HKCU\\Software\\${APP_ID}`)], [false, false, false, undefined, false]);
  });

  it('when the step that runs as an administrator is given another folder, then it does nothing', () => {
    for (const folder of ['..\\x', 'C:\\Temp\\x', 'Common Files\\x', 'a\\..\\..\\x', '']) {
      const result = spawnSync(files['0.2.0'], ['--forge-elevated', 'install', '--folder', folder], { timeout: 30000 });
      assert.notEqual(result.status, 0, folder);
    }
    assert.deepEqual([hasKey(UNINSTALL), existsSync(usual)], [false, false]);
  });
});

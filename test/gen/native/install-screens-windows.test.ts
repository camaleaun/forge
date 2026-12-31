// Setup screens that drive the installation, for real on this machine: a chosen folder, shortcuts, the firewall,
// settings applied to the installed program, the screens of an update, of the same and of an older version, and of the
// removal. FORGE_INSTALL_TESTS=1 turns them on (CI does); they need an administrator.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { RUNTIME_DIR, generateProject, runtimeFilesFor, writeProjectFiles } from '../../../src/gen/index.ts';
import { buildProjectIr } from '../../../src/project/build.ts';
import type { I18nGenOptions } from '../../../src/gen/i18n-options.ts';
import type { Ir } from '../../../src/ir/types.ts';
import { ROOT } from '../helpers.ts';
import { optionsFor } from './i18n-app.ts';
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
  // Programs are ended by process id, and only ones that this test started: its own builds, by their names, and the
  // request for an administrator that its own click raised.
  const running = (name: string) => spawnSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Name '${name}' -ErrorAction SilentlyContinue).Id`], { encoding: 'utf8' }).stdout.split(/\s+/).filter(Boolean);
  const end = (pid: string) => spawnSync('taskkill', ['/f', '/pid', pid]);
  const stop = () => running(`${NAME}*`).forEach(end);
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
    for (const version of ['0.1.0', '0.2.0', '0.3.0']) files[version] = build(version, ir!, { version });
    // The same screens for the two other choices about who is not an administrator, and with languages and a question
    // before they are left, which are generated in other ways.
    files.mine = build('mine', ir!, { version: '0.2.0', standardUser: 'per-user' });
    files.run = build('run', ir!, { version: '0.2.0', standardUser: 'run' });
    const project = join(base, 'translated');
    cpSync(join(ROOT, 'test/fixtures/installer-app'), project, { recursive: true });
    mkdirSync(join(project, 'languages'));
    writeFileSync(join(project, 'languages/pt-BR.po'), 'msgid ""\nmsgstr "Language: pt_BR\\n"\n\nmsgid "Install"\nmsgstr "Instalar"\n');
    const screens = readFileSync(join(project, 'App.tsx'), 'utf8').replace('<steps>', "<confirmClose yes={__('Yes')} no={__('No')}>{__('Leave?')}</confirmClose>\n      <steps>").replace("import { state,", "import { __, state,");
    writeFileSync(join(project, 'App.tsx'), screens);
    const translated = await buildProjectIr(project, 'windows');
    assert.deepEqual(translated.errors, []);
    files.translated = build('translated', translated.ir!, { version: '0.2.0' }, optionsFor({ appId: APP_ID }));
  });
  function build(key: string, ir: Ir, changes: Partial<Ir['app']>, i18n?: I18nGenOptions): string {
    const app = structuredClone(ir);
    Object.assign(app.app, { name: NAME }, changes);
    const source = join(base, `${key} source`);
    const out = join(base, `${key} build`);
    writeProjectFiles(generateProject(app, 'windows', { appId: APP_ID, i18n }), source);
    for (const file of runtimeFilesFor(i18n, 'windows', app)) writeFileSync(join(source, file), readFileSync(join(RUNTIME_DIR, file)));
    for (const args of [['-S', source, '-B', out, '-G', 'NMake Makefiles'], ['--build', out]]) {
      const result = spawnSync('cmake', args, { encoding: 'utf8', env: msvcEnvironment() });
      assert.equal(result.status, 0, result.stdout + result.stderr);
      assert.doesNotMatch(result.stdout, /warning C\d+|warning LNK\d+/);
    }
    return join(out, `${NAME}-${app.app.version}-windows-${arch}.exe`);
  }
  after(() => {
    removeAll();
    rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  it('when a folder that is not one of its own in Program Files is chosen, then it says why and installs nothing; then it can be tried again with what was chosen', async () => {
    const app = open(files['0.2.0']);
    assert.ok(drive(app.pid, 'dump').some((line) => line.startsWith('Edit ') && line.endsWith(usual)), drive(app.pid, 'dump').join('\n'));
    for (const folder of [join(base, 'elsewhere'), join(env.ProgramFiles ?? '', 'Common Files', 'x'), join(env.ProgramFiles ?? '', 'Forge Screens Vendor', 'x'), env.ProgramFiles ?? '']) {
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

  it('when it was removed, then it can be installed again in the same chosen folder, and removed again', async () => {
    const app = open(files['0.2.0']);
    drive(app.pid, 'fill', '0', chosen, 'click', 'Install', 'until', 'Done.', '30000', 'click', 'Close');
    assert.equal(await app.exit, 0);
    assert.equal(value(UNINSTALL, 'InstallLocation'), chosen);
    const remove = open(program, ['--forge-uninstall']);
    drive(remove.pid, 'click', 'Remove', 'until', 'Done.', '30000', 'click', 'Close remove');
    assert.equal(await remove.exit, 0);
    await eventually('the folder stayed', () => !existsSync(chosen));
  });

  it('when the app has languages, then its screens show them and ask before they are left', async () => {
    const app = open(files.translated);
    assert.ok(shows(app.pid, 'Install'), drive(app.pid, 'dump').join('\n'));
    drive(app.pid, 'close');
    drive(app.pid, 'dialog', 'press', '7');  // No: it stays
    assert.ok(shows(app.pid, 'Install'));
    drive(app.pid, 'close');
    drive(app.pid, 'dialog', 'press', '6');  // Yes
    assert.equal(await app.exit, 0);
    assert.equal(hasKey(UNINSTALL), false);
  });

  // Without an administrator: a restricted token, for which Windows does ask. Ending the program that asks declines.
  const limited = async (path: string, args: string[] = []) => {
    const child = spawn(probe, ['0', 'limited', path, ...args], { stdio: ['ignore', 'pipe', 'inherit'], env: appEnv() });
    const exit = new Promise<number | null>((resolve) => child.on('exit', resolve));
    const line = await new Promise<string>((resolve) => child.stdout.once('data', (data) => resolve(String(data))));
    const pid = /pid (\d+)/.exec(line)?.[1];
    assert.ok(pid, line);
    return { pid: pid!, exit };
  };
  // A click that only returns once what it opens is answered.
  const later = (pid: string, ...commands: string[]) => new Promise<void>((resolve) => spawn(probe, [pid, ...commands], { stdio: 'ignore' }).on('exit', () => resolve()));
  const declined = async (click: () => Promise<void>) => {
    const before = running('consent');
    const clicked = click();
    await eventually('Windows did not ask for an administrator', () => {
      const asked = running('consent').filter((pid) => !before.includes(pid));
      asked.forEach(end);
      return asked.length > 0;
    });
    await clicked;
  };

  it('when no administrator comes, then the screen says so, nothing is stored and it can be asked again; the shield shows', async () => {
    spawnSync('reg', ['delete', `HKCU\\Software\\${APP_ID}`, '/f']);  // the settings that an earlier removal kept
    const app = await limited(files['0.2.0']);
    if (env.FORGE_SHOTS) mkdirSync(env.FORGE_SHOTS, { recursive: true });
    if (env.FORGE_SHOTS) drive(app.pid, 'wait', '500', 'shot', join(env.FORGE_SHOTS, 'installer-shield.bmp'));
    for (let time = 0; time < 2; time++) {
      await declined(() => later(app.pid, 'click', 'Install'));
      drive(app.pid, 'until', 'No administrator.', '10000');
    }
    assert.deepEqual([hasKey(UNINSTALL), autostart(), hasKey(`HKCU\\Software\\${APP_ID}\\values`)], [false, undefined, false]);
    drive(app.pid, 'click', 'Close');
    assert.equal(await app.exit, 0);
  });

  it('when somebody who is not an administrator installs for themselves, then a folder of theirs is taken, and removed', async () => {
    const mine = join(env.LOCALAPPDATA ?? '', 'Forge Screens Mine');
    const key = `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${APP_ID}`;
    const app = await limited(files.mine);
    drive(app.pid, 'fill', '0', mine);
    const click = later(app.pid, 'click', 'Install');
    await eventually('no question', () => spawnSync(probe, [app.pid, 'dialog', 'press', '103']).status === 0);
    await click;
    drive(app.pid, 'until', 'Done.', '30000', 'click', 'Close');
    assert.equal(await app.exit, 0);
    assert.deepEqual([value(key, 'InstallLocation'), existsSync(join(mine, `${NAME}.exe`)), autostart()], [mine, true, `"${join(mine, `${NAME}.exe`)}"`]);
    const remove = await limited(join(mine, `${NAME}.exe`), ['--forge-uninstall']);
    drive(remove.pid, 'click', 'Remove', 'until', 'Done.', '30000', 'click', 'Close remove');
    assert.equal(await remove.exit, 0);
    await eventually('the folder stayed', () => !existsSync(mine));
    assert.equal(hasKey(key), false);
  });

  it('when only an administrator may install, then install() runs the app for somebody who is not one', async () => {
    const app = await limited(files.run);
    await later(app.pid, 'click', 'Install');
    await eventually('the app did not open', () => drive(app.pid, 'dump')[0].endsWith(' Hello, forge'));
    drive(app.pid, 'close');
    assert.equal(await app.exit, 0);
    assert.equal(hasKey(UNINSTALL), false);
  });

  it('when the step that runs as an administrator is given another folder, then it does nothing', () => {
    for (const folder of ['..\\x', 'C:\\Temp\\x', 'Common Files\\x', 'a\\..\\..\\x', '']) {
      const result = spawnSync(files['0.2.0'], ['--forge-elevated', 'install', '--folder', folder], { timeout: 30000 });
      assert.notEqual(result.status, 0, folder);
    }
    assert.deepEqual([hasKey(UNINSTALL), existsSync(usual)], [false, false]);
  });
});

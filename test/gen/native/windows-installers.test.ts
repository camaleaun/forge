// A generated Windows app installed, run, updated and removed on this machine for real: the program that installs itself
// for all users (or for the current one), and the .msi.
// FORGE_INSTALL_TESTS=1 turns them on (CI does); they need an administrator, and the .msi the wix .NET tool.
// FORGE_INSTALL_TESTS=user leaves out what needs an administrator: everything that installs for all users.
// Somebody without an administrator is made with a restricted token. For them the runners do raise the question of
// Windows (consent.exe), which ending that program declines; for the test itself, which is elevated, there is none.
// What cannot be tested here: what the question looks like, answering it, and the password of another account.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { RUNTIME_DIR, generateProject, runtimeFilesFor, writeProjectFiles } from '../../../src/gen/index.ts';
import { ROOT, helloI18nIr } from '../helpers.ts';
import { setupIr } from './setup-irs.ts';
import { optionsFor } from './i18n-app.ts';
import { compile, msvcEnvironment, skipNoMsvc } from './msvc.ts';

const mode = process.env.FORGE_INSTALL_TESTS;
const skip = skipNoMsvc || (mode !== '1' && mode !== 'user' && 'installs programs: set FORGE_INSTALL_TESTS=1');
const NAME = 'forge-install-test';
const APP_ID = 'local.forge.install-test';
const UNINSTALL_PATH = `Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${APP_ID}`;
const arch = process.arch === 'arm64' ? 'arm64' : 'x86_64';
const env = process.env;

function run(command: string, args: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv; verbatim?: boolean } = {}): string {
  const result = spawnSync(command, args, { encoding: 'utf8', cwd: options.cwd, env: options.env, windowsVerbatimArguments: options.verbatim });
  assert.equal(result.status, 0, `${command} ${args.join(' ')}\n${result.error ?? ''}${result.stdout}${result.stderr}`);
  return result.stdout;
}

async function eventually(what: string, check: () => boolean): Promise<void> {
  for (let tries = 0; tries < 150; tries++) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail(what);
}

// The two release candidates and "user" ask for the firewall; the others are variants of the second one, "user" of the first.
const builds: Record<string, { version: string; ir: typeof helloI18nIr; options: object }> = {
  '1.2.0-rc.1': { version: '1.2.0-rc.1', ir: helloI18nIr, options: { firewall: true } },
  '1.2.0-rc.2': { version: '1.2.0-rc.2', ir: helloI18nIr, options: { firewall: true } },
  user: { version: '1.2.0-rc.1', ir: helloI18nIr, options: { standardUser: 'per-user', firewall: true } },
  run: { version: '1.2.0-rc.2', ir: helloI18nIr, options: { standardUser: 'run' } },
  plain: { version: '1.2.0-rc.2', ir: helloI18nIr, options: {} },
  screens: { version: '1.2.0-rc.2', ir: setupIr, options: {} },
};

describe('given a generated Windows app in two release candidates', { skip }, () => {
  let base = '';
  let probe = '';
  const packages: Record<string, string> = {};
  const file = (key: string, extension: string) => join(packages[key], `${NAME}-${builds[key].version}-windows-${arch}.${extension}`);
  const user = {
    folder: join(env.LOCALAPPDATA ?? '', 'Programs', NAME),
    program: join(env.LOCALAPPDATA ?? '', 'Programs', NAME, `${NAME}.exe`),
    shortcut: join(env.APPDATA ?? '', 'Microsoft/Windows/Start Menu/Programs', `${NAME}.lnk`),
    key: `HKCU\\${UNINSTALL_PATH}`,
  };
  const machine = {
    folder: join(env.ProgramFiles ?? '', NAME),
    program: join(env.ProgramFiles ?? '', NAME, `${NAME}.exe`),
    shortcut: join(env.ProgramData ?? '', 'Microsoft/Windows/Start Menu/Programs', `${NAME}.lnk`),
    desktop: join(env.PUBLIC ?? '', 'Desktop', `${NAME}.lnk`),
    key: `HKLM\\${UNINSTALL_PATH}`,
  };
  const settings = join(env.LOCALAPPDATA ?? '', APP_ID);
  const value = (key: string, name: string) => new RegExp(`${name}\\s+REG_\\w+\\s+(.*)`).exec(spawnSync('reg', ['query', key, '/v', name], { encoding: 'utf8' }).stdout)?.[1].trim();
  const hasKey = (key: string) => spawnSync('reg', ['query', key]).status === 0;
  const language = () => value(`HKCU\\Software\\${APP_ID}`, 'language');
  const drive = (pid: number | string | undefined, ...commands: string[]) => run(probe, [String(pid), ...commands]).trim().split(/\r?\n/);
  const appEnv = () => ({ ...env, FORGE_LOCALE: 'en', FORGE_I18N_BASE_URL: 'http://127.0.0.1:9/' });
  const open = (path: string, args: string[] = []) => {
    const child = spawn(path, args, { stdio: 'ignore', env: appEnv(), timeout: 90000 }); // a test that fails must not hang the run
    return { child, exit: new Promise<number | null>((resolve) => child.on('exit', resolve)) };
  };
  // The same without an administrator: a restricted token (see the probe).
  const limited = (path: string, args: string[]) => spawnSync(probe, ['0', 'limited', path, ...args], { encoding: 'utf8', env: appEnv(), timeout: 60000 });
  const openLimited = async (path: string, args: string[] = []) => {
    const child = spawn(probe, ['0', 'limited', path, ...args], { stdio: ['ignore', 'pipe', 'inherit'], env: appEnv() });
    const exit = new Promise<number | null>((resolve) => child.on('exit', resolve));
    const line = await new Promise<string>((resolve) => child.stdout.once('data', (data) => resolve(String(data))));
    const pid = /pid (\d+)/.exec(line)?.[1];
    assert.ok(pid, line);
    return { pid, exit };
  };
  // Which process started the installed program that is running.
  const startedBy = async (path: string): Promise<string> => {
    let parent = '';
    const script = `Get-CimInstance Win32_Process -Filter "Name='${NAME}.exe'" | Where-Object ExecutablePath -eq '${path.replaceAll("'", "''")}' | ForEach-Object { $_.ParentProcessId }`;
    await eventually(`not running: ${path}`, () => (parent = spawnSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).stdout.trim()) !== '');
    return parent;
  };
  // The installed app and any downloaded file of it that is still running.
  const stop = () => spawnSync('taskkill', ['/f', '/fi', `IMAGENAME eq ${NAME}*`]);
  const rules = () => spawnSync('netsh', ['advfirewall', 'firewall', 'show', 'rule', `name=${APP_ID}`, 'verbose'], { encoding: 'utf8' }).stdout;
  const ruleCount = () => (rules().match(/^Rule Name:/gm) ?? []).length;
  const removeForAll = async () => {
    run(machine.program, ['--forge-uninstall', '--quiet']);
    await eventually('the folder stayed', () => !existsSync(machine.folder));
  };
  const removeAll = () => {
    stop();
    for (const program of [machine.program, user.program]) if (existsSync(program)) spawnSync(program, ['--forge-uninstall', '--quiet']);
    spawnSync('reg', ['delete', `HKCU\\Software\\${APP_ID}`, '/f']);
    rmSync(settings, { recursive: true, force: true });
  };
  const nothingInstalled = () => assert.deepEqual(
    [existsSync(machine.folder), hasKey(machine.key), existsSync(user.folder), hasKey(user.key), existsSync(machine.shortcut), existsSync(user.shortcut)],
    [false, false, false, false, false, false]);
  // The texts of the buttons and check boxes in a dump of a window.
  const buttons = (lines: string[]) => lines.filter((line) => line.startsWith('Button ')).map((line) => line.replace(/^Button (?:\S+ ){4}\S+ /, ''))
    .filter((text) => !['Program location', 'Local do programa'].includes(text)).sort(); // the title of a group is a button too
  // What the app itself writes for its account while it runs: the start with Windows and the files and links it opens.
  // The last two belong to an app whose id only starts the same, and stay.
  const written: [key: string, value: string | null][] = [
    ['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', APP_ID],
    ['HKCU\\Software\\RegisteredApplications', APP_ID],
    [`HKCU\\Software\\Classes\\${APP_ID}.torrent`, null],
    [`HKCU\\Software\\Classes\\${APP_ID}.magnet`, null],
    ['HKCU\\Software\\Classes\\.forgetest\\OpenWithProgids', `${APP_ID}.torrent`],
    [`HKCU\\Software\\${APP_ID}\\Capabilities`, 'ApplicationName'],
    ['HKCU\\Software\\Classes\\.forgetest\\OpenWithProgids', `${APP_ID}-other.torrent`],
    [`HKCU\\Software\\Classes\\${APP_ID}-other.torrent`, null],
    ['HKCU\\Software\\RegisteredApplications', `${APP_ID}-other`],
    // An app whose id is this one and a dot more.
    [`HKCU\\Software\\Classes\\${APP_ID}.other.torrent`, null],
    ['HKCU\\Software\\Classes\\.forgetest\\OpenWithProgids', `${APP_ID}.other.torrent`],
  ];
  const writeAsTheApp = () => {
    for (const [key, name] of written) run('reg', ['add', key, ...(name ? ['/v', name] : ['/ve']), '/d', 'x', '/f']);
  };
  const stillWritten = () => written.map(([key, name]) => spawnSync('reg', ['query', key, ...(name ? ['/v', name] : [])]).status === 0);
  const ONLY_THE_OTHERS = [false, false, false, false, false, false, true, true, true, true, true];
  const forgetOthers = () => {
    spawnSync('reg', ['delete', 'HKCU\\Software\\Classes\\.forgetest', '/f']);
    spawnSync('reg', ['delete', `HKCU\\Software\\Classes\\${APP_ID}-other.torrent`, '/f']);
    spawnSync('reg', ['delete', `HKCU\\Software\\Classes\\${APP_ID}.other.torrent`, '/f']);
    spawnSync('reg', ['delete', 'HKCU\\Software\\RegisteredApplications', '/v', `${APP_ID}-other`, '/f']);
  };
  // The question of Windows for an administrator, declined by ending the program that shows it.
  const decline = () => eventually('Windows did not ask for an administrator', () => spawnSync('taskkill', ['/f', '/im', 'consent.exe']).status === 0);
  // Pictures of the windows, for a person to look at.
  const shot = (pid: number | string | undefined, name: string) => {
    if (env.FORGE_SHOTS) drive(pid, 'setup', 'shot', join(env.FORGE_SHOTS, `${name}.bmp`));
  };
  const needsAdmin = mode === 'user' && 'needs an administrator';
  const EXCEPTION = 'Add a Windows &Firewall exception';
  const EXCECAO = 'Adicionar exceção no &Firewall do Windows';

  before(() => {
    base = mkdtempSync(join(tmpdir(), 'forge installers '));
    probe = compile(base, 'probe', [join(ROOT, 'test/gen/fixtures/win_probe.cpp')], { libs: ['user32.lib', 'gdi32.lib'] });
    const i18n = optionsFor({ appId: APP_ID });
    for (const [key, { version, ir, options }] of Object.entries(builds)) {
      const app = ir();
      const translated = key === 'screens' ? undefined : i18n;
      Object.assign(app.app, { name: NAME, version, icon: 'AppIcon.icns' }, options);
      const source = join(base, `${key} source`);
      const out = join(base, `${key} build`);
      writeProjectFiles(generateProject(app, 'windows', { appId: APP_ID, i18n: translated, iconSvg: readFileSync(join(ROOT, 'test/fixtures/hello-icon.svg'), 'utf8') }), source);
      for (const name of runtimeFilesFor(translated, 'windows', app)) writeFileSync(join(source, name), readFileSync(join(RUNTIME_DIR, name)));
      run('cmake', ['-S', source, '-B', out, '-G', 'NMake Makefiles'], { env: msvcEnvironment() });
      run('cmake', ['--build', out], { env: msvcEnvironment() });
      if (mode === '1' && key.startsWith('1.')) {
        const packed = spawnSync('cpack', [], { cwd: out, encoding: 'utf8', env: msvcEnvironment() });
        const logs = readdirSync(out, { recursive: true, encoding: 'utf8' }).filter((name) => /wix\.log$/.test(name));
        assert.equal(packed.status, 0, [packed.stdout, packed.stderr, ...logs.map((name) => readFileSync(join(out, name), 'utf8'))].join('\n'));
      }
      packages[key] = out;
    }
  });
  after(() => rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

  describe('and the .exe, installed for the current user only', () => {
    const { folder, program, shortcut } = user;
    const registered = (name: string) => value(user.key, name);
    const temporary = () => readdirSync(tmpdir()).filter((name) => name.startsWith(`${NAME}-uninstall-`));
    after(removeAll);

    it('when it is installed without questions, then the program runs from its folder and is in the Start menu and in the list of apps', () => {
      run(file('user', 'exe'), ['--forge-install', '--quiet', '--current-user']);
      assert.equal(run(program, ['--greet']), 'Hello, world!\n');
      assert.equal(run(program, ['--version']).trim(), '1.2.0-rc.1');
      assert.ok(existsSync(shortcut), shortcut);
      assert.deepEqual(readdirSync(folder), [`${NAME}.exe`]);
      assert.deepEqual([registered('DisplayName'), registered('DisplayVersion')], [NAME, '1.2.0-rc.1']);
      assert.equal(registered('UninstallString'), `"${program}" --forge-uninstall`);
      assert.deepEqual([hasKey(machine.key), existsSync(machine.folder)], [false, false]);
    });

    it('when a newer file is opened while the app is open, then it offers the update, closes the app, replaces it and opens the new one', async () => {
      const old = open(program);
      assert.equal(drive(old.child.pid, 'dump')[0], 'window 320 120 Hello, forge', 'the installed program does not ask');
      const update = open(file('1.2.0-rc.2', 'exe'));
      assert.deepEqual(drive(update.child.pid, 'dialog', 'dump'), [`dialog ${NAME}`, 'Button Update', 'Button Just open']);
      drive(update.child.pid, 'dialog', 'press', '101');
      assert.deepEqual([await update.exit, await old.exit], [0, 0]);
      assert.equal(run(program, ['--version']).trim(), '1.2.0-rc.2');
      assert.equal(registered('DisplayVersion'), '1.2.0-rc.2');
      assert.deepEqual(readdirSync(folder), [`${NAME}.exe`]);
      assert.deepEqual([hasKey(machine.key), existsSync(machine.folder)], [false, false], 'no second copy for all users');
      run('taskkill', ['/f', '/im', `${NAME}.exe`]); // opened by the update
    });

    it('when an older file is opened, then it warns that a newer version is installed', async () => {
      const older = open(file('1.2.0-rc.1', 'exe'));
      assert.deepEqual(drive(older.child.pid, 'dialog', 'dump'), [`dialog ${NAME}`, 'Button Install the older version', 'Button Just open']);
      drive(older.child.pid, 'dialog', 'press', '2');
      assert.equal(await older.exit, 0);
      assert.equal(run(program, ['--version']).trim(), '1.2.0-rc.2');
    });

    it('when the question to remove it is cancelled, then it stays', async () => {
      const remove = open(program, ['--forge-uninstall']);
      assert.deepEqual(drive(remove.child.pid, 'dialog', 'dump').slice(1).sort(), ['Button Cancel', 'Button Remove']);
      drive(remove.child.pid, 'dialog', 'press', '2');
      assert.equal(await remove.exit, 2);
      assert.ok(existsSync(program));
    });

    it('when it is removed, then nothing stays, not even the moved program, and the settings go if asked', async () => {
      mkdirSync(join(settings, 'lang'), { recursive: true });
      writeFileSync(join(settings, 'lang', 'pt-BR-000000000000.lang'), 'x');
      run('reg', ['add', `HKCU\\Software\\${APP_ID}`, '/v', 'language', '/d', 'en', '/f']);
      const before = temporary();
      const remove = open(program, ['--forge-uninstall']);
      drive(remove.child.pid, 'dialog', 'check', 'press', '101');
      assert.equal(await remove.exit, 0);
      await eventually('the folder stayed', () => !existsSync(folder));
      await eventually('the moved program stayed in the temporary folder', () => temporary().every((name) => before.includes(name)));
      assert.ok(!existsSync(shortcut), shortcut);
      assert.equal(registered('DisplayName'), undefined);
      assert.ok(!existsSync(settings), settings);
      assert.notEqual(spawnSync('reg', ['query', `HKCU\\Software\\${APP_ID}`]).status, 0);
    });

    it('when another program is reading the Start menu shortcut at that moment, then the shortcut is still removed', async () => {
      run(file('user', 'exe'), ['--forge-install', '--quiet', '--current-user']);
      // Like an antivirus or the search indexer: it opens the file for reading and does not share deletion, for 2 seconds.
      // Not Start-Sleep: loading its module for the first time took 20 seconds on a Windows ARM runner.
      const script = `$f = [IO.File]::Open('${shortcut.replaceAll("'", "''")}', 'Open', 'Read', 'Read'); 'held'; [Threading.Thread]::Sleep(2000); $f.Close()`;
      const holder = spawn('powershell', ['-NoProfile', '-Command', script], { stdio: ['ignore', 'pipe', 'inherit'] });
      const released = new Promise((resolve) => holder.on('exit', resolve));
      await new Promise((resolve) => holder.stdout.once('data', resolve));
      run(program, ['--forge-uninstall', '--quiet']);
      await released;
      assert.ok(!existsSync(shortcut), shortcut);
      await eventually('the folder stayed', () => !existsSync(folder));
    });

    it('when a script of an app without the choice installs again, then this account is updated, with no administrator', async () => {
      run(file('user', 'exe'), ['--forge-install', '--quiet', '--current-user']);
      const updated = limited(file('1.2.0-rc.2', 'exe'), ['--forge-install', '--quiet']);
      assert.equal(updated.status, 0, updated.stdout + updated.stderr);
      assert.deepEqual([registered('DisplayVersion'), hasKey(machine.key), existsSync(machine.folder)], ['1.2.0-rc.2', false, false]);
      const removed = limited(program, ['--forge-uninstall', '--quiet']);
      assert.equal(removed.status, 0, removed.stdout + removed.stderr);
      await eventually('the folder stayed', () => !existsSync(folder));
    });

    it('when it is removed without questions, then the settings stay', async () => {
      run(file('user', 'exe'), ['--forge-install', '--quiet', '--current-user']);
      run('reg', ['add', `HKCU\\Software\\${APP_ID}`, '/v', 'language', '/d', 'en', '/f']);
      writeAsTheApp();
      // A link scheme may have a dot: its key is known to be of this app because it opens this program.
      const dotted = `HKCU\\Software\\Classes\\${APP_ID}.web.thing`;
      run('reg', ['add', `${dotted}\\shell\\open\\command`, '/ve', '/d', `"${program}" "%1"`, '/f']);
      run(program, ['--forge-uninstall', '--quiet']);
      await eventually('the folder stayed', () => !existsSync(folder));
      assert.equal(hasKey(dotted), false);
      assert.equal(spawnSync('reg', ['query', `HKCU\\Software\\${APP_ID}`]).status, 0);
      assert.deepEqual(stillWritten(), ONLY_THE_OTHERS, 'what the app wrote for this account goes, and only that');
      forgetOthers();
    });
  });

  describe('and the .exe, installed for all users', { skip: needsAdmin }, () => {
    after(removeAll);

    it('when a script installs it, then it goes to Program Files, for everybody, with the rule of the firewall', () => {
      run(file('1.2.0-rc.1', 'exe'), ['--forge-install', '--quiet']);
      assert.equal(run(machine.program, ['--version']).trim(), '1.2.0-rc.1');
      assert.deepEqual(readdirSync(machine.folder), [`${NAME}.exe`]);
      assert.deepEqual([value(machine.key, 'DisplayVersion'), value(machine.key, 'UninstallString')], ['1.2.0-rc.1', `"${machine.program}" --forge-uninstall`]);
      assert.deepEqual([existsSync(machine.shortcut), hasKey(user.key), existsSync(user.folder)], [true, false, false]);
      assert.equal(ruleCount(), 1, rules());
      assert.match(rules(), /Direction:\s+In/);
      assert.ok(rules().toLowerCase().includes(machine.program.toLowerCase()), rules());
    });

    it('when a script installs a newer file, then it updates it, with still one rule', () => {
      run(file('1.2.0-rc.2', 'exe'), ['--forge-install', '--quiet']);
      assert.equal(value(machine.key, 'DisplayVersion'), '1.2.0-rc.2');
      assert.deepEqual([ruleCount(), hasKey(user.key)], [1, false]);
    });

    it('when a second copy for one account is asked for, then it says it is installed for all users', () => {
      const result = spawnSync(file('user', 'exe'), ['--forge-install', '--quiet', '--current-user'], { encoding: 'utf8' });
      assert.equal(result.status, 1);
      assert.match(result.stderr, /already installed for all users/);
      assert.deepEqual([hasKey(user.key), existsSync(user.folder)], [false, false]);
    });

    // To the last page of the wizard of a new file, which an administrator sees.
    const toLocation = (app: { child: { pid?: number } }) => drive(app.child.pid, 'setup', 'click', 'OK', 'click', '&Next', 'dump');
    const box = (lines: string[]) => lines.find((line) => line.endsWith(` ${EXCEPTION}`)) ?? '';

    it('when the person unticks the firewall exception, then no rule is added, not even by an update', async () => {
      await removeForAll();
      nothingInstalled();
      const first = open(file('1.2.0-rc.1', 'exe'));
      assert.match(box(toLocation(first)), /\+checked /, 'the box starts ticked');
      const again = drive(first.child.pid, 'setup', 'tick', EXCEPTION, 'click', '&Back', 'click', '&Next', 'dump');
      assert.ok(box(again), again.join('\n'));
      assert.doesNotMatch(box(again), /\+checked /, 'going back and forth keeps the choice');
      shot(first.child.pid, 'administrator-without-exception');
      drive(first.child.pid, 'setup', 'click', '&Install');
      assert.equal(await first.exit, 0);
      stop();
      assert.deepEqual([existsSync(machine.program), ruleCount()], [true, 0], rules());
      run(file('1.2.0-rc.2', 'exe'), ['--forge-install', '--quiet']);
      assert.deepEqual([value(machine.key, 'DisplayVersion'), ruleCount()], ['1.2.0-rc.2', 0], 'a quiet update');
      const older = open(file('1.2.0-rc.1', 'exe'));
      drive(older.child.pid, 'dialog', 'press', '101');
      assert.equal(await older.exit, 0);
      stop();
      assert.deepEqual([value(machine.key, 'DisplayVersion'), ruleCount()], ['1.2.0-rc.1', 0], 'an update asked for in a window');
      await removeForAll();
      run(file('1.2.0-rc.1', 'exe'), ['--forge-install', '--quiet']);
      assert.equal(ruleCount(), 1, 'removing it forgets the choice');
      await removeForAll();
    });

    it('when the person leaves the firewall exception ticked, then the rule is added', async () => {
      const first = open(file('1.2.0-rc.1', 'exe'));
      toLocation(first);
      drive(first.child.pid, 'setup', 'click', '&Install');
      assert.equal(await first.exit, 0);
      stop();
      assert.equal(ruleCount(), 1, rules());
      await removeForAll();
      assert.equal(ruleCount(), 0, rules());
    });

    it('when the app does not ask for the firewall, then the wizard has no such choice', async () => {
      const first = open(file('plain', 'exe'));
      assert.deepEqual(buttons(toLocation(first)), ['&Back', '&Install', 'Cancel', 'Create a &Start menu entry', 'Create a &desktop icon'].sort());
      drive(first.child.pid, 'setup', 'click', 'Cancel');
      assert.equal(await first.exit, 0);
      nothingInstalled();
    });

    it('when a newer file is opened, then it offers the update, and the app it opens is started by it, not by the elevated step', async () => {
      run(file('1.2.0-rc.1', 'exe'), ['--forge-install', '--quiet']);
      const old = open(machine.program);
      drive(old.child.pid, 'dump');
      const update = open(file('1.2.0-rc.2', 'exe'));
      assert.deepEqual(drive(update.child.pid, 'dialog', 'dump'), [`dialog ${NAME}`, 'Button Update', 'Button Just open']);
      drive(update.child.pid, 'dialog', 'press', '101');
      assert.deepEqual([await update.exit, await old.exit], [0, 0]);
      assert.equal(value(machine.key, 'DisplayVersion'), '1.2.0-rc.2');
      assert.equal(await startedBy(machine.program), String(update.child.pid));
      stop();
    });

    it('when it is removed from the list of apps, then nothing stays, the rule included, and the settings go if asked', async () => {
      mkdirSync(join(settings, 'lang'), { recursive: true });
      run('reg', ['add', `HKCU\\Software\\${APP_ID}`, '/v', 'language', '/d', 'en', '/f']);
      writeAsTheApp();
      const remove = open(machine.program, ['--forge-uninstall']);
      drive(remove.child.pid, 'dialog', 'check', 'press', '101');
      assert.equal(await remove.exit, 0);
      await eventually('the folder stayed', () => !existsSync(machine.folder));
      nothingInstalled();
      assert.deepEqual([ruleCount(), existsSync(settings), hasKey(`HKCU\\Software\\${APP_ID}`)], [0, false, false]);
      assert.deepEqual(stillWritten(), ONLY_THE_OTHERS);
      forgetOthers();
    });

    it('when an administrator opens a new file, then the wizard has one way to install, for all users', async () => {
      const first = open(file('user', 'exe')); // an administrator gets no more choices from the option of the app
      const setup = (...commands: string[]) => drive(first.child.pid, 'setup', ...commands);
      assert.deepEqual(buttons(setup('dump')), ['Cancel', 'OK']);
      assert.equal(setup('select', '1', 'wait', '200', 'dump')[0], 'window 404 144 Escolha o idioma');
      const welcome = setup('click', 'OK', 'dump');
      assert.ok(welcome.some((line) => line.endsWith(` Bem-vindo à instalação do ${NAME}`)));
      assert.deepEqual(buttons(welcome), ['&Avançar', '&Voltar', 'Cancelar']);
      const location = setup('click', '&Avançar', 'dump');
      assert.ok(location.some((line) => line.startsWith('Edit ') && line.endsWith(` ${machine.folder}`)), location.join('\n'));
      assert.deepEqual(buttons(location), ['&Instalar', '&Voltar', 'Cancelar', 'Criar um atalho no menu &Iniciar', 'Criar um ícone na área de &trabalho', EXCECAO].sort());
      shot(first.child.pid, 'administrator');
      setup('click', '&Instalar');
      assert.equal(await first.exit, 0);
      assert.deepEqual([existsSync(machine.program), existsSync(machine.shortcut), existsSync(machine.desktop), language()], [true, true, true, 'pt-BR']);
      assert.deepEqual([hasKey(user.key), existsSync(user.folder), ruleCount()], [false, false, 1]);
      assert.equal(await startedBy(machine.program), String(first.child.pid));
      stop();
      rmSync(machine.desktop);
      run(file('1.2.0-rc.2', 'exe'), ['--forge-install', '--quiet']);
      assert.ok(!existsSync(machine.desktop), 'an update does not bring back a shortcut that was deleted');
    });

    it('when it is removed without questions, then the settings stay', async () => {
      await removeForAll();
      nothingInstalled();
      assert.equal(language(), 'pt-BR');
      run('reg', ['delete', `HKCU\\Software\\${APP_ID}`, '/f']);
    });

    it('when only the elevated step removes it, then it leaves the account alone: that may be another administrator', async () => {
      run(file('1.2.0-rc.2', 'exe'), ['--forge-install', '--quiet']);
      writeAsTheApp();
      run(machine.program, ['--forge-elevated', 'uninstall']);
      await eventually('the folder stayed', () => !existsSync(machine.folder));
      assert.deepEqual(stillWritten(), written.map(() => true));
      run(file('1.2.0-rc.2', 'exe'), ['--forge-install', '--quiet']);
      await removeForAll();
      assert.deepEqual(stillWritten(), ONLY_THE_OTHERS, 'a quiet removal cleans the account that ran it');
      forgetOthers();
    });

    it('when the elevated step is given anything else, then it does nothing', () => {
      const words = [['install', 'C:\\Windows\\Temp'], ['install', '--quiet'], ['uninstall', '--desktop'], ['remove'], []].map((args) => ['1.2.0-rc.2', args] as const);
      // The answer about the firewall is a word only for an app that asks for it.
      for (const [key, args] of [...words, ['plain', ['install', '--firewall']] as const, ['plain', ['install', '--no-firewall']] as const]) {
        const result = spawnSync(file(key, 'exe'), ['--forge-elevated', ...args], { timeout: 30000 });
        assert.equal(result.status, 87, args.join(' ')); // ERROR_INVALID_PARAMETER
      }
      nothingInstalled();
    });

    it('when an app without the choice is asked to install for one account, then it does not know how', () => {
      const result = spawnSync(file('1.2.0-rc.2', 'exe'), ['--forge-install', '--quiet', '--current-user'], { timeout: 30000 });
      assert.notEqual(result.status, 0);
      nothingInstalled();
    });

    it('when DLLs are planted beside the downloaded file, then it does not load them', async () => {
      const downloads = join(base, 'downloads');
      mkdirSync(downloads);
      const downloaded = join(downloads, `${NAME}-download.exe`);
      cpSync(file('1.2.0-rc.2', 'exe'), downloaded);
      for (const dll of ['uxtheme.dll', 'dwmapi.dll', 'winhttp.dll', 'version.dll', 'propsys.dll']) writeFileSync(join(downloads, dll), 'not a library');
      const result = spawnSync(downloaded, ['--forge-install', '--quiet'], { encoding: 'utf8', timeout: 60000 });
      assert.equal(result.status, 0, `${result.error ?? ''}${result.stderr}`);
      await removeForAll();
    });

    it('when the app does not ask for the firewall, then no rule is added', async () => {
      run(file('plain', 'exe'), ['--forge-install', '--quiet']);
      assert.equal(ruleCount(), 0, rules());
      run(file('1.2.0-rc.2', 'exe'), ['--forge-install', '--quiet']);
      assert.equal(ruleCount(), 1, 'a version that starts asking gets it: nobody declined');
      await removeForAll();
    });

    it('when the screens of the app finish, then it is installed for all users', async () => {
      const first = open(file('screens', 'exe'));
      drive(first.child.pid, 'click', 'Next', 'until', 'Finish', '5000', 'click', 'Finish');
      assert.equal(await first.exit, 0);
      assert.deepEqual([existsSync(machine.program), existsSync(user.folder)], [true, false]);
      stop();
      await removeForAll();
    });
  });

  describe('and somebody who is not an administrator', { skip: needsAdmin }, () => {
    after(removeAll);
    const REFUSED = 'Nothing was installed. Installing needs an administrator.';
    const RUN = 'Run &without installing';
    // To the last page of the wizard, giving the buttons of each one.
    const pages = (pid: string, count: number) => ['dump', ...['OK', '&Next'].slice(0, count - 1)].map((step) => buttons(drive(pid, 'setup', ...(step === 'dump' ? ['dump'] : ['click', step, 'dump']))));
    const ran = async (app: { pid: string; exit: Promise<number | null> }) => {
      assert.equal(drive(app.pid, 'dump')[0], 'window 320 120 Hello, forge');
      assert.deepEqual(drive(app.pid, 'admin'), ['no']);
      drive(app.pid, 'close');
      assert.equal(await app.exit, 0);
    };

    // "run" only offers them to run it in its windows; a script that installs still gets it for the account, as the others.
    for (const key of ['1.2.0-rc.1', 'run']) {
      it(`when a script installs "${key}" on a machine without it, then it goes to their account, and is updated and removed there`, async () => {
        const installed = limited(file(key, 'exe'), ['--forge-install', '--quiet']);
        assert.equal(installed.status, 0, installed.stdout + installed.stderr);
        assert.deepEqual([existsSync(user.program), existsSync(user.shortcut), value(user.key, 'DisplayVersion')], [true, true, builds[key].version]);
        assert.deepEqual([existsSync(machine.folder), hasKey(machine.key), existsSync(machine.shortcut), ruleCount()], [false, false, false, 0]);
        const updated = limited(file('1.2.0-rc.2', 'exe'), ['--forge-install', '--quiet']);
        assert.equal(updated.status, 0, updated.stdout + updated.stderr);
        assert.deepEqual([value(user.key, 'DisplayVersion'), hasKey(machine.key)], ['1.2.0-rc.2', false]);
        const removed = limited(user.program, ['--forge-uninstall', '--quiet']);
        assert.equal(removed.status, 0, removed.stdout + removed.stderr);
        await eventually('the folder stayed', () => !existsSync(user.folder));
        nothingInstalled();
      });
    }

    it('when they decline the administrator that --forge-install asks for, then it ends as cancelled, with nothing installed', async () => {
      const app = await openLimited(file('1.2.0-rc.1', 'exe'), ['--forge-install']);
      await decline();
      assert.equal(await app.exit, 2);
      nothingInstalled();
    });

    it('when a new file is opened, then it offers to install with an administrator or to run without installing', async () => {
      const app = await openLimited(file('1.2.0-rc.1', 'exe'));
      assert.deepEqual(drive(app.pid, 'admin'), ['no']);
      assert.deepEqual(pages(app.pid, 3), [
        ['Cancel', 'OK', RUN],
        ['&Back', '&Next', 'Cancel', RUN],
        ['&Back', '&Install', 'Cancel', 'Create a &Start menu entry', 'Create a &desktop icon', EXCEPTION, RUN].sort(),
      ]);
      drive(app.pid, 'setup', 'click', '&Install');
      await decline();
      const refused = drive(app.pid, 'setup', 'until', REFUSED, '30000', 'dump');
      assert.ok(buttons(refused).includes('&Install'), 'the wizard stays');
      shot(app.pid, 'standard-refused');
      nothingInstalled();
      drive(app.pid, 'setup', 'click', RUN);
      await ran(app);
      nothingInstalled();
      assert.equal(hasKey(`HKCU\\Software\\${APP_ID}`), false, 'not even the language');
    });

    it('when the app only lets them run it, then there is no way to install', async () => {
      const app = await openLimited(file('run', 'exe'));
      assert.deepEqual(pages(app.pid, 2), [['Cancel', 'OK', RUN], ['&Back', 'Cancel', RUN]]);
      drive(app.pid, 'setup', 'click', RUN);
      await ran(app);
      nothingInstalled();
    });

    it('when the app offers it, then they can install it only for themselves, with no administrator', async () => {
      const app = await openLimited(file('user', 'exe'));
      assert.deepEqual(pages(app.pid, 3)[2], ['&Back', '&Install', 'Cancel', 'Create a &Start menu entry', 'Create a &desktop icon', EXCEPTION, 'Install only for &me', RUN].sort());
      assert.ok(drive(app.pid, 'setup', 'dump').some((line) => line.includes(`Only for me: ${user.folder}`)), 'the page says where that one goes');
      shot(app.pid, 'standard-only-for-me');
      drive(app.pid, 'setup', 'click', 'Install only for &me');
      assert.equal(await app.exit, 0);
      assert.deepEqual([existsSync(user.program), existsSync(user.shortcut), hasKey(user.key), existsSync(machine.folder), hasKey(machine.key), language()], [true, true, true, false, false, 'en']);
      assert.equal(await startedBy(user.program), app.pid);
      assert.equal(ruleCount(), 0, 'an installation for one account adds no rule');
      stop();
      removeAll();
      await eventually('the folder stayed', () => !existsSync(user.folder));
    });

    it('when the screens of the app finish and no administrator comes, then they can still run it', async () => {
      const app = await openLimited(file('screens', 'exe'));
      drive(app.pid, 'click', 'Next', 'until', 'Finish', '5000', 'click', 'Finish');
      await decline();
      assert.deepEqual(drive(app.pid, 'dialog', 'dump').slice(1), ['Button Install', 'Button Run without installing']);
      drive(app.pid, 'dialog', 'press', '102');
      await ran(app);
      nothingInstalled();
    });

    it('when the app is installed for all users, then a script cannot change it, and says why', async () => {
      run(file('1.2.0-rc.1', 'exe'), ['--forge-install', '--quiet']);
      for (const [path, args] of [[file('1.2.0-rc.2', 'exe'), ['--forge-install', '--quiet']], [machine.program, ['--forge-uninstall', '--quiet']]] as [string, string[]][]) {
        const result = limited(path, args);
        assert.equal(result.status, 1, result.stdout);
        assert.match(result.stderr, /administrator/);
      }
      assert.deepEqual([value(machine.key, 'DisplayVersion'), hasKey(user.key), existsSync(user.folder)], ['1.2.0-rc.1', false, false]);
      await removeForAll();
    });
  });

  describe('and the .msi, for the whole machine', { skip: needsAdmin }, () => {
    const { folder, program, shortcut } = machine;
    const msiexec = (action: string, version: string) => run('msiexec.exe', [action, `"${file(version, 'msi')}"`, '/qn', '/norestart'], { verbatim: true });

    it('when it is installed, then the program runs from its folder and is in the Start menu', () => {
      msiexec('/i', '1.2.0-rc.1');
      assert.equal(run(program, ['--greet']), 'Hello, world!\n');
      assert.equal(run(program, ['--version']).trim(), '1.2.0-rc.1');
      assert.ok(existsSync(shortcut), shortcut);
    });
    it('when the .exe would install over it, then it refuses, and leaves it as it is', () => {
      const result = spawnSync(file('1.2.0-rc.2', 'exe'), ['--forge-install', '--quiet'], { encoding: 'utf8' });
      assert.equal(result.status, 1);
      assert.match(result.stderr, /another installer/);
      assert.deepEqual([run(program, ['--version']).trim(), hasKey(machine.key)], ['1.2.0-rc.1', false]);
    });
    it('when a script without an administrator would install beside it, then it fails, and no second copy is made', () => {
      const result = limited(file('1.2.0-rc.2', 'exe'), ['--forge-install', '--quiet']);
      assert.equal(result.status, 1, result.stdout);
      assert.match(result.stderr, /administrator/);
      assert.deepEqual([hasKey(user.key), existsSync(user.folder)], [false, false]);
    });
    it('when the next release candidate is installed, then it replaces the first one', () => {
      msiexec('/i', '1.2.0-rc.2');
      assert.equal(run(program, ['--version']).trim(), '1.2.0-rc.2');
    });
    it('when it is removed, then nothing of it stays', () => {
      msiexec('/x', '1.2.0-rc.2');
      assert.ok(!existsSync(folder), folder);
      assert.ok(!existsSync(shortcut), shortcut);
    });
  });
});

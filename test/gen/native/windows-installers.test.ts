// A generated Windows app installed, run, updated and removed on this machine for real: the program that installs itself
// for the current user, and the .msi for the whole machine.
// FORGE_INSTALL_TESTS=1 turns both on (CI does); the .msi needs an administrator and the wix .NET tool.
// FORGE_INSTALL_TESTS=user leaves the .msi out.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { RUNTIME_DIR, generateProject, runtimeFilesFor, writeProjectFiles } from '../../../src/gen/index.ts';
import { ROOT, helloI18nIr } from '../helpers.ts';
import { optionsFor } from './i18n-app.ts';
import { compile, msvcEnvironment, skipNoMsvc } from './msvc.ts';

const mode = process.env.FORGE_INSTALL_TESTS;
const skip = skipNoMsvc || (mode !== '1' && mode !== 'user' && 'installs programs: set FORGE_INSTALL_TESTS=1');
const NAME = 'forge-install-test';
const APP_ID = 'local.forge.install-test';
const UNINSTALL_KEY = `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${APP_ID}`;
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

describe('given a generated Windows app in two release candidates', { skip }, () => {
  let base = '';
  let probe = '';
  const packages: Record<string, string> = {};
  const file = (version: string, extension: string) => join(packages[version], `${NAME}-${version}-windows-${arch}.${extension}`);

  before(() => {
    base = mkdtempSync(join(tmpdir(), 'forge installers '));
    probe = compile(base, 'probe', [join(ROOT, 'test/gen/fixtures/win_probe.cpp')], { libs: ['user32.lib', 'gdi32.lib'] });
    const i18n = optionsFor({ appId: APP_ID });
    for (const version of ['1.2.0-rc.1', '1.2.0-rc.2']) {
      const ir = helloI18nIr();
      Object.assign(ir.app, { name: NAME, version, icon: 'AppIcon.icns' });
      const source = join(base, `${version} source`);
      const out = join(base, `${version} build`);
      writeProjectFiles(generateProject(ir, 'windows', { appId: APP_ID, i18n, iconSvg: readFileSync(join(ROOT, 'test/fixtures/hello-icon.svg'), 'utf8') }), source);
      for (const name of runtimeFilesFor(i18n, 'windows', ir)) writeFileSync(join(source, name), readFileSync(join(RUNTIME_DIR, name)));
      run('cmake', ['-S', source, '-B', out, '-G', 'NMake Makefiles'], { env: msvcEnvironment() });
      run('cmake', ['--build', out], { env: msvcEnvironment() });
      if (mode === '1') {
        const packed = spawnSync('cpack', [], { cwd: out, encoding: 'utf8', env: msvcEnvironment() });
        const logs = readdirSync(out, { recursive: true, encoding: 'utf8' }).filter((name) => /wix\.log$/.test(name));
        assert.equal(packed.status, 0, [packed.stdout, packed.stderr, ...logs.map((name) => readFileSync(join(out, name), 'utf8'))].join('\n'));
      }
      packages[version] = out;
    }
  });
  after(() => rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

  describe('and the .exe, for the current user', () => {
    const folder = join(env.LOCALAPPDATA ?? '', 'Programs', NAME);
    const program = join(folder, `${NAME}.exe`);
    const shortcut = join(env.APPDATA ?? '', 'Microsoft/Windows/Start Menu/Programs', `${NAME}.lnk`);
    const settings = join(env.LOCALAPPDATA ?? '', APP_ID);
    const registered = (name: string) => new RegExp(`${name}\\s+REG_\\w+\\s+(.*)`).exec(spawnSync('reg', ['query', UNINSTALL_KEY, '/v', name], { encoding: 'utf8' }).stdout)?.[1].trim();
    const temporary = () => readdirSync(tmpdir()).filter((name) => name.startsWith(`${NAME}-uninstall-`));
    const drive = (pid: number | undefined, ...commands: string[]) => run(probe, [String(pid), ...commands]).trim().split(/\r?\n/);
    const open = (path: string, args: string[] = []) => {
      const child = spawn(path, args, { stdio: 'ignore', env: { ...env, FORGE_LOCALE: 'en', FORGE_I18N_BASE_URL: 'http://127.0.0.1:9/' } });
      return { child, exit: new Promise<number | null>((resolve) => child.on('exit', resolve)) };
    };
    const desktop = join(spawnSync('powershell', ['-NoProfile', '-Command', "[Environment]::GetFolderPath('Desktop')"], { encoding: 'utf8' }).stdout.trim(), `${NAME}.lnk`);
    const language = () => /REG_SZ\s+(\S+)/.exec(spawnSync('reg', ['query', `HKCU\\Software\\${APP_ID}`, '/v', 'language'], { encoding: 'utf8' }).stdout)?.[1];
    after(() => {
      if (existsSync(program)) spawnSync(program, ['--forge-uninstall', '--quiet']);
      spawnSync('reg', ['delete', `HKCU\\Software\\${APP_ID}`, '/f']);
      rmSync(settings, { recursive: true, force: true });
    });

    it('when it is installed without questions, then the program runs from its folder and is in the Start menu and in the list of apps', () => {
      run(file('1.2.0-rc.1', 'exe'), ['--forge-install', '--quiet']);
      assert.equal(run(program, ['--greet']), 'Hello, world!\n');
      assert.equal(run(program, ['--version']).trim(), '1.2.0-rc.1');
      assert.ok(existsSync(shortcut), shortcut);
      assert.deepEqual(readdirSync(folder), [`${NAME}.exe`]);
      assert.deepEqual([registered('DisplayName'), registered('DisplayVersion')], [NAME, '1.2.0-rc.1']);
      assert.equal(registered('UninstallString'), `"${program}" --forge-uninstall`);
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
      run(file('1.2.0-rc.1', 'exe'), ['--forge-install', '--quiet']);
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

    it('when a new file is opened, then a wizard asks the language, the folder and the shortcuts, installs and opens the app', async () => {
      const own = join(base, 'my apps', NAME);
      const first = open(file('1.2.0-rc.1', 'exe'));
      const setup = (...commands: string[]) => drive(first.child.pid, 'setup', ...commands);
      const languages = setup('dump');
      assert.equal(languages[0], 'window 404 144 Choose the language');
      assert.ok(languages.includes('Button 215 113 88 26 on+focus OK') || languages.includes('Button 215 113 88 26 on OK'), languages.join('\n'));
      assert.equal(setup('select', '1', 'wait', '200', 'dump')[0], 'window 404 144 Escolha o idioma');
      setup('click', 'OK');
      assert.ok(setup('dump').some((line) => line.endsWith(` Bem-vindo à instalação do ${NAME}`)));
      const location = setup('click', '&Avançar', 'dump').join('\n');
      assert.ok(location.includes(`Edit 44 146 376 23 on ${folder}`), location);
      setup('type', 'relative', 'click', '&Instalar');
      assert.ok(!existsSync(folder), 'a folder without its drive is not accepted');
      setup('type', own, 'click', '&Voltar', 'click', '&Avançar', 'click', '&Instalar');
      assert.equal(await first.exit, 0);
      assert.deepEqual([existsSync(join(own, `${NAME}.exe`)), existsSync(shortcut), existsSync(desktop), language()], [true, true, true, 'pt-BR']);
      run('taskkill', ['/f', '/im', `${NAME}.exe`]); // opened by the wizard; Windows keeps its file busy for some seconds
      rmSync(desktop);
      run(file('1.2.0-rc.2', 'exe'), ['--forge-install', '--quiet']);
      assert.equal(run(join(own, `${NAME}.exe`), ['--version']).trim(), '1.2.0-rc.2', 'the update goes to the same folder');
      assert.ok(!existsSync(desktop), 'an update does not bring back a shortcut that the user deleted');
      const remove = spawn(join(own, `${NAME}.exe`), ['--forge-uninstall'], { stdio: 'ignore', env: { ...env, FORGE_LOCALE: '' } });
      assert.deepEqual(drive(remove.pid, 'dialog', 'dump').slice(1), ['Button Remover', 'Button Cancelar'], 'in the language chosen in the wizard');
      const removed = new Promise((resolve) => remove.on('exit', resolve));
      drive(remove.pid, 'dialog', 'press', '101');
      assert.equal(await removed, 0);
      await eventually('the chosen folder stayed', () => !existsSync(own));
      assert.ok(!existsSync(shortcut));
    });

    it('when it is removed without questions, then the settings stay', async () => {
      run(file('1.2.0-rc.2', 'exe'), ['--forge-install', '--quiet']);
      run('reg', ['add', `HKCU\\Software\\${APP_ID}`, '/v', 'language', '/d', 'en', '/f']);
      run(program, ['--forge-uninstall', '--quiet']);
      await eventually('the folder stayed', () => !existsSync(folder));
      assert.equal(spawnSync('reg', ['query', `HKCU\\Software\\${APP_ID}`]).status, 0);
    });
  });

  describe('and the .msi, for the whole machine', { skip: mode === 'user' && 'needs an administrator' }, () => {
    const folder = join(env.ProgramFiles ?? '', NAME);
    const program = join(folder, `${NAME}.exe`);
    const shortcut = join(env.ProgramData ?? '', 'Microsoft/Windows/Start Menu/Programs', `${NAME}.lnk`);
    const msiexec = (action: string, version: string) => run('msiexec.exe', [action, `"${file(version, 'msi')}"`, '/qn', '/norestart'], { verbatim: true });

    it('when it is installed, then the program runs from its folder and is in the Start menu', () => {
      msiexec('/i', '1.2.0-rc.1');
      assert.equal(run(program, ['--greet']), 'Hello, world!\n');
      assert.equal(run(program, ['--version']).trim(), '1.2.0-rc.1');
      assert.ok(existsSync(shortcut), shortcut);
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

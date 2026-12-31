// "forge": { "windows": { "compress": … } }: the compressed download, built with the generated CMakeLists.txt and run.
// The stub of "xz" and "lzms" is also built around a program that says how it was started (fixtures/win_echo.cpp).
// "upx" needs UPX: FORGE_UPX=<path to upx.exe>, and FORGE_UPX_ZIP=<the pinned release zip> for the one that forge
// downloads (CI gets both). FORGE_INSTALL_TESTS=1 installs for real.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { spawn, spawnSync, type SpawnSyncOptions } from 'node:child_process';
import { RUNTIME_DIR, generateProject, runtimeFilesFor, writeProjectFiles } from '../../../src/gen/index.ts';
import type { Ir } from '../../../src/ir/types.ts';
import { ROOT, helloIr } from '../helpers.ts';
import { compile, msvcEnvironment, skipNoMsvc } from './msvc.ts';

const hasCmake = spawnSync('cmake', ['--version']).status === 0;
const skip = skipNoMsvc || (!hasCmake && 'needs cmake');
const upx = process.env.FORGE_UPX;
const APP_ID = `local.forge.compress-${process.pid}`;
const arch = process.arch === 'arm64' ? 'arm64' : 'x86_64';
const temp = join(process.env.LOCALAPPDATA ?? '', 'Temp');
const folders = (id = APP_ID) => readdirSync(temp).filter((name) => name.startsWith(`forge-${id}-`));
const stubFolderOf = (program: string) => join(temp, `forge-${APP_ID}-${createHash('sha256').update(readFileSync(program)).digest('hex').slice(0, 16)}`);

async function eventually(what: string, check: () => boolean): Promise<void> {
  for (let tries = 0; tries < 150; tries++) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.fail(what);
}

const run = (command: string, args: string[], options: SpawnSyncOptions = {}) => spawnSync(command, args, { timeout: 60000, ...options, encoding: 'utf8' });

type Built = { out: string; program: string; release: string };
// A name of its own: the other test files run at the same time, and this one installs and ends programs by name.
const PROGRAM = 'forge-zipped';
let base = '';
const folderOfTests = () => (base ||= mkdtempSync(join(tmpdir(), 'forge-compress-')));

function generate(name: string, ir: Ir, appId = APP_ID): string {
  const source = join(folderOfTests(), `${name} source`);
  writeProjectFiles(generateProject(ir, 'windows', { appId }), source);
  for (const file of runtimeFilesFor(undefined, 'windows', ir)) writeFileSync(join(source, file), readFileSync(join(RUNTIME_DIR, file)));
  return source;
}
const cmake = (args: string[]) => run('cmake', args, { env: msvcEnvironment(), timeout: 600000 });
const configure = (source: string, out: string, extra: string[] = []) => cmake(['-S', source, '-B', out, '-G', 'NMake Makefiles', ...extra]);

function build(name: string, options: Partial<Ir['app']>, appId = APP_ID): Built {
  const ir = helloIr();
  Object.assign(ir.app, options, { name: PROGRAM });
  const source = generate(name, ir, appId);
  const out = join(base, `${name} build`);
  const configured = configure(source, out, options.compress === 'upx' ? [`-DFORGE_UPX=${upx}`] : []);
  assert.equal(configured.status, 0, configured.stdout + configured.stderr);
  const built = cmake(['--build', out]);
  assert.equal(built.status, 0, built.stdout + built.stderr);
  assert.doesNotMatch(built.stdout + built.stderr, /warning C\d+|warning LNK\d+/);
  return { out, program: join(out, `${ir.app.name}.exe`), release: join(out, `${ir.app.name}-${ir.app.version}-windows-${arch}.exe`) };
}

// What the loader is told: the DLLs of the import table come from System32 only.
const loadFlag = (file: string) => /([0-9A-F]+)\s+Dependent Load Flag/.exec(run('dumpbin', ['/nologo', '/loadconfig', file], { env: msvcEnvironment() }).stdout)?.[1];
const PLANTED = ['cabinet', 'bcrypt', 'dwmapi', 'uxtheme', 'version', 'cryptbase', 'comctl32', 'profapi'];
function plant(folder: string): void {
  for (const dll of PLANTED) writeFileSync(join(folder, `${dll}.dll`), 'not a program');
}

for (const method of ['lzms', 'xz', 'upx'] as const) {
  describe(`given an app built with "compress": "${method}"`, { skip: skip || (method === 'upx' && !upx && 'needs UPX: set FORGE_UPX') }, () => {
    let app: Built;
    let host = '';
    before(() => {
      folderOfTests();
      app = build(method, { compress: method });
      host = compile(base, 'console-host', [join(ROOT, 'test/gen/fixtures/win_console_host.cpp')]);
    });

    // A console and no redirection, as when the command is typed in a terminal: what is on its screen.
    const onConsole = (program: string, args: string[], redirect: Record<string, string> = {}) => {
      const screen = join(base, `${method} screen.txt`);
      rmSync(screen, { force: true });
      const { status } = run(host, [screen, program, ...args], { env: { ...process.env, ...redirect } });
      return { status, text: readFileSync(screen, 'utf8') };
    };

    for (const [which, program] of [['program', () => app.program], ['release file', () => app.release]] as const) {
      it(`when the ${which} gets an unknown option in a console with nothing redirected, then the error is on it and it exits 2`, () => {
        const { status, text } = onConsole(program(), ['--no-such']);
        assert.equal(status, 2, text);
        assert.match(text, /^unknown option: --no-such \(see --help\)$/m);
      });

      it(`when the ${which} has only one of the two streams redirected, then each text goes where its stream does`, () => {
        const file = join(base, `${method} stream.txt`);
        const out = onConsole(program(), ['--no-such'], { FORGE_HOST_STDOUT: file });
        assert.deepEqual([out.status, readFileSync(file, 'utf8')], [2, ''], out.text);
        assert.match(out.text, /unknown option: --no-such/);
        const error = onConsole(program(), ['--no-such'], { FORGE_HOST_STDERR: file });
        assert.equal(error.status, 2, error.text);
        assert.match(readFileSync(file, 'utf8'), /^unknown option: --no-such \(see --help\)\n$/);
        assert.doesNotMatch(error.text, /unknown option/);
        const greeting = onConsole(program(), ['--greet'], { FORGE_HOST_STDERR: file });
        assert.deepEqual([greeting.status, readFileSync(file, 'utf8')], [0, ''], greeting.text);
        assert.match(greeting.text, /Hello/);
      });
    }

    it('when it is built, then the release file is smaller than the program and both load DLLs from System32 only', () => {
      console.log(`# ${method}: ${statSync(app.program).size} -> ${statSync(app.release).size}`);
      assert.ok(statSync(app.release).size < statSync(app.program).size);
      assert.deepEqual([loadFlag(app.program), loadFlag(app.release)], ['0800', '0800']);
    });

    it('when the release file runs a command from a folder with planted DLLs, then it prints and ends as the program', () => {
      const folder = join(base, `${method} download ç`);
      mkdirSync(folder, { recursive: true });
      const file = join(folder, basename(app.release));
      copyFileSync(app.release, file);
      plant(folder);
      for (const args of [['--version'], ['--help'], ['--greet'], ['--no-such']]) {
        const [plain, packed] = [run(app.program, args), run(file, args)];
        assert.deepEqual([packed.status, packed.stdout, packed.stderr], [plain.status, plain.stdout, plain.stderr], args.join(' '));
        assert.ok(plain.stdout + plain.stderr !== '', args.join(' '));
      }
      assert.deepEqual(folders(), [], 'nothing stays in Temp');
    });
  });
}

for (const method of ['lzms', 'xz'] as const) {
  describe(`given the stub of "${method}" around a program that says how it was started`, { skip }, () => {
    let app: Built;
    let echo = '';  // the program
    let download = '';
    let second = '';  // the download of another version
    before(() => {
      folderOfTests();
      app = build(`${method} echo`, { compress: method });
      const make = (name: string, flags: string[]) => {
        const dir = join(base, `${method} ${name}`);
        mkdirSync(dir, { recursive: true });
        const program = compile(dir, 'echo', [join(ROOT, 'test/gen/fixtures/win_echo.cpp'), join(RUNTIME_DIR, 'win_console.cpp')], {
          include: [RUNTIME_DIR], flags: ['/DFORGE_COMPRESS', ...flags], link: ['/SUBSYSTEM:WINDOWS', '/ENTRY:mainCRTStartup'], libs: ['user32.lib', 'advapi32.lib', 'shell32.lib'],
        });
        // The payload is newer than the program of the app: the build links the stub again with it.
        const packed = run(join(app.out, 'forge-pack.exe'), [program, join(app.out, 'forge-payload.bin')]);
        assert.equal(packed.status, 0, packed.stdout + packed.stderr);
        rmSync(join(app.out, 'forge-stub.exe'));
        const built = cmake(['--build', app.out, '--target', 'forge-stub']);
        assert.equal(built.status, 0, built.stdout + built.stderr);
        const file = join(dir, 'My App-2.0 ç.exe');
        copyFileSync(app.release, file);
        return { program, file };
      };
      second = make('second', ['/DECHO_VARIANT']).file;
      ({ program: echo, file: download } = make('first', []));
    });
    after(() => void spawnSync('taskkill', ['/f', '/im', basename(download)]));

    it('when it has arguments, a folder and input, then the program gets them as they are and its exit code comes back', () => {
      const cwd = mkdtempSync(join(base, 'from here '));
      const args = ['one two', 'say "hi"', 'ends with \\', '', 'ação ✓', '--exit', '7', '--stdin'];
      const result = run(download, args, { cwd, input: 'typed' });
      assert.equal(result.status, 7, result.stdout + result.stderr);
      const lines = result.stdout.split('\n');
      assert.deepEqual(lines.filter((line) => line.startsWith('arg: ')), args.map((arg) => `arg: ${arg}`));
      assert.ok(lines.includes(`cwd: ${cwd}`), result.stdout);
      assert.ok(lines.includes('stdin: typed'), result.stdout);
      const self = lines.find((line) => line.startsWith('self: '))!.slice(6);
      assert.equal(basename(self), basename(download));
      assert.ok(dirname(self).startsWith(join(temp, `forge-${APP_ID}-`)), self);
      assert.deepEqual(folders(), []);
    });

    it('when it runs in a console with nothing redirected, then the output is on that console', () => {
      const host = compile(base, 'console-host', [join(ROOT, 'test/gen/fixtures/win_console_host.cpp')]);
      for (const program of [echo, download]) {
        const screen = join(base, 'screen.txt');
        rmSync(screen, { force: true });
        const result = run(host, [screen, program, '--exit', '3']);
        assert.equal(result.status, 3, program);
        assert.match(readFileSync(screen, 'utf8'), /^arg: --exit\narg: 3\n/, program);
      }
    });

    it('when it is damaged, then it says so, ends with 1 and leaves nothing', () => {
      const bytes = readFileSync(download);
      const at = bytes.lastIndexOf('FPK1'); // the code of the stub has the mark too
      assert.ok(at > 0);
      bytes.fill(0x5a, at + 200, at + 264);
      const damaged = join(base, `${method} damaged.exe`);
      writeFileSync(damaged, bytes);
      const result = run(damaged, ['--exit', '0']);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /damaged/);
      assert.deepEqual(folders(), []);
    });

    it('when two run at once, then both work, and the last one removes the folder', async () => {
      const first = spawn(download, ['--sleep', '3000'], { stdio: ['ignore', 'pipe', 'inherit'] });
      const ended = new Promise((resolve) => first.on('exit', resolve));
      await new Promise((resolve) => first.stdout.once('data', resolve));
      assert.equal(run(download, ['--exit', '5']).status, 5);
      assert.equal(await ended, 0);
      assert.deepEqual(folders(), []);
    });

    it('when it is ended from outside, then the program ends too and the next version removes what stayed', async () => {
      const first = spawn(download, ['--sleep', '60000'], { stdio: ['ignore', 'pipe', 'inherit'] });
      await new Promise((resolve) => first.stdout.once('data', resolve));
      first.kill();
      await eventually('the program went on', () => !String(run('tasklist', ['/fi', `IMAGENAME eq ${basename(download)}`, '/nh']).stdout).includes('.exe'));
      assert.equal(folders().length, 1);
      const next = run(second, ['--exit', '0']);
      assert.match(String(next.stdout), /variant: 2/);
      assert.deepEqual(folders(), []);
    });

    it('when somebody without an administrator runs it over a changed copy, then the copy is written again', async () => {
      const probe = compile(base, 'probe', [join(ROOT, 'test/gen/fixtures/win_probe.cpp')], { libs: ['user32.lib', 'gdi32.lib'] });
      const folder = stubFolderOf(echo);
      const limited = spawn(probe, ['0', 'limited', download, '--sleep', '60000'], { stdio: ['ignore', 'pipe', 'inherit'] });
      let output = '';
      limited.stdout.on('data', (data) => (output += data));
      await eventually('it did not start', () => output.includes('ready'));
      assert.ok(output.includes(`self: ${join(folder, basename(download))}`), output);
      spawnSync('taskkill', ['/f', '/im', basename(download)]);
      await eventually('it went on', () => limited.exitCode !== null);
      writeFileSync(join(folder, basename(download)), 'changed by somebody');
      const again = run(probe, ['0', 'limited', download, '--exit', '4']);
      assert.equal(again.status, 4, String(again.stdout) + again.stderr);
      assert.ok(String(again.stdout).includes(`self: ${join(folder, basename(download))}`), String(again.stdout));
      assert.deepEqual(folders(), []);
    });

    // The runners are administrators, who get a new folder each time: the usual account shares the one of the program.
    it('when the usual account runs it twice at once, then both share the folder, and the last one removes it', async () => {
      const probe = compile(base, 'probe', [join(ROOT, 'test/gen/fixtures/win_probe.cpp')], { libs: ['user32.lib', 'gdi32.lib'] });
      const self = `self: ${join(stubFolderOf(echo), basename(download))}`;
      const first = spawn(probe, ['0', 'limited', download, '--sleep', '4000'], { stdio: ['ignore', 'pipe', 'inherit'] });
      let output = '';
      first.stdout.on('data', (data) => (output += data));
      await eventually('it did not start', () => output.includes('ready'));
      const second = run(probe, ['0', 'limited', download, '--exit', '5']);
      assert.equal(second.status, 5, String(second.stdout) + second.stderr);
      assert.ok(output.includes(self) && String(second.stdout).includes(self), output + second.stdout);
      await eventually('it went on', () => first.exitCode !== null);
      assert.equal(first.exitCode, 0);
      assert.deepEqual(folders(), []);
    });

    it('when the usual account has it ended from outside, then the program ends and the next version removes what stayed', async () => {
      const probe = compile(base, 'probe', [join(ROOT, 'test/gen/fixtures/win_probe.cpp')], { libs: ['user32.lib', 'gdi32.lib'] });
      const first = spawn(probe, ['0', 'limited', download, '--sleep', '60000'], { stdio: ['ignore', 'pipe', 'inherit'] });
      let output = '';
      first.stdout.on('data', (data) => (output += data));
      await eventually('it did not start', () => output.includes('ready'));
      spawnSync('taskkill', ['/f', '/pid', /pid (\d+)/.exec(output)![1]]);
      await eventually('the program went on', () => !String(run('tasklist', ['/fi', `IMAGENAME eq ${basename(download)}`, '/nh']).stdout).includes('.exe'));
      assert.deepEqual(folders(), [basename(stubFolderOf(echo))]);
      assert.equal(run(probe, ['0', 'limited', second, '--exit', '0']).status, 0);
      assert.deepEqual(folders(), []);
    });

    it('when the app starts with Windows, then what is written names the download, not the copy', () => {
      const id = `${APP_ID}.run`;
      const written = () => /REG_SZ\s+(.*)/.exec(String(run('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', id]).stdout))?.[1].trim();
      try {
        assert.equal(run(download, ['--autostart', id]).status, 0);
        assert.equal(written(), `"${download}"`);
        // An installed app that the setup started inherits the variable: it names itself.
        assert.equal(run(echo, ['--autostart', id], { env: { ...process.env, FORGE_PACKED: `C:\\other\\x.exe|${download}` } }).status, 0);
        assert.equal(written(), `"${echo}"`);
      } finally {
        spawnSync('reg', ['delete', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', id, '/f']);
      }
    });
  });
}

describe('given "compress": "upx" and FORGE_UPX pointing to what is not UPX 5.3', { skip }, () => {
  it('when it is configured, then it says what is needed and where to get it, and downloads nothing', () => {
    folderOfTests();
    const ir = helloIr();
    ir.app.compress = 'upx';
    const source = generate('no upx', ir);
    // Something that is there and is not UPX: the same message as with an old one.
    const result = configure(source, join(base, 'no upx build'), [`-DFORGE_UPX=${join(process.env.SystemRoot ?? '', 'System32', 'whoami.exe')}`]);
    assert.notEqual(result.status, 0);
    assert.match(String(result.stderr).replaceAll(/\s+/g, ' '), /needs UPX 5\.3 or later.*FORGE_UPX.*older or is not UPX/);
  });
});

const install = process.env.FORGE_INSTALL_TESTS;
// The release that forge downloads, already in the folder where it keeps it: nothing comes from the network here.
const zip = process.env.FORGE_UPX_ZIP;
describe('given "compress": "upx" on a machine without UPX', { skip: skip || (!zip && 'needs the release zip: set FORGE_UPX_ZIP') }, () => {
  it('when built, then the UPX that forge keeps packs the app, which runs', () => {
    const ir = helloIr();
    Object.assign(ir.app, { compress: 'upx', name: PROGRAM });
    const source = generate('kept upx', ir);
    const out = join(base, 'kept upx build');
    const cache = join(base, 'kept upx cache é');
    mkdirSync(cache);
    copyFileSync(zip!, join(cache, 'upx-5.3.1-win64.zip'));
    const configured = configure(source, out, [`-DFORGE_UPX_CACHE=${cache}`]);
    assert.equal(configured.status, 0, configured.stdout + configured.stderr);
    assert.doesNotMatch(configured.stdout + configured.stderr, /downloading/);
    assert.ok(existsSync(join(out, 'forge-upx', 'upx-5.3.1-win64', 'upx.exe')), configured.stdout);
    const built = cmake(['--build', out]);
    assert.equal(built.status, 0, built.stdout + built.stderr);
    const release = join(out, `${PROGRAM}-${ir.app.version}-windows-${arch}.exe`);
    assert.ok(statSync(release).size < statSync(join(out, `${PROGRAM}.exe`)).size);
    assert.equal(run(release, ['--version']).status, 0);
  });
});

for (const method of ['lzms', 'xz', 'upx'] as const) {
  const why = skip || (install !== '1' && 'installs programs: set FORGE_INSTALL_TESTS=1') || (method === 'upx' && !upx && 'needs UPX: set FORGE_UPX');
  describe(`given an installable app built with "compress": "${method}"`, { skip: why }, () => {
    const id = `${APP_ID}-${method}`;
    const machine = join(process.env.ProgramFiles ?? '', PROGRAM, `${PROGRAM}.exe`);
    const user = join(process.env.LOCALAPPDATA ?? '', 'Programs', PROGRAM, `${PROGRAM}.exe`);
    let app: Built;
    before(() => {
      folderOfTests();
      app = build(`${method} install`, { compress: method, standardUser: 'per-user' }, id);
    });
    after(() => {
      for (const program of [machine, user]) if (existsSync(program)) spawnSync(program, ['--forge-uninstall', '--quiet']);
    });
    // The stub installs the program itself; with UPX what is installed is the packed file.
    const expected = () => readFileSync(method === 'upx' ? app.release : app.program);
    const roundTrip = async (args: string[], installed: string) => {
      const first = run(app.release, args);
      assert.equal(first.status, 0, String(first.stdout) + first.stderr);
      assert.ok(readFileSync(installed).equals(expected()), 'the installed program');
      const update = run(app.release, args);
      assert.equal(update.status, 0, String(update.stdout) + update.stderr);
      assert.equal(run(installed, ['--version']).stdout, run(app.program, ['--version']).stdout);
      assert.equal(run(installed, ['--forge-uninstall', '--quiet']).status, 0);
      await eventually(`${installed} stayed`, () => !existsSync(installed));
      assert.deepEqual(folders(id), []);
    };

    it('when it installs quietly for all users, then updates and is removed, then all of it works', async () => {
      await roundTrip(['--forge-install', '--quiet'], machine);
    });

    it('when it installs for the current user, then all of it works', async () => {
      await roundTrip(['--forge-install', '--quiet', '--current-user'], user);
    });
  });
}

// The windows of the setup and of the app, opened through the stub: the window is of the program inside it.
describe('given the windows of an app built with "compress": "lzms"', { skip: skip || (install !== '1' && 'installs programs: set FORGE_INSTALL_TESTS=1') }, () => {
  const id = `${APP_ID}-windows`;
  const machine = join(process.env.ProgramFiles ?? '', PROGRAM, `${PROGRAM}.exe`);
  const user = join(process.env.LOCALAPPDATA ?? '', 'Programs', PROGRAM, `${PROGRAM}.exe`);
  const RUN = 'Run &without installing';
  let app: Built;
  let probe = '';
  before(() => {
    folderOfTests();
    app = build('windows', { compress: 'lzms', standardUser: 'per-user' }, id);
    probe = compile(base, 'probe', [join(ROOT, 'test/gen/fixtures/win_probe.cpp')], { libs: ['user32.lib', 'gdi32.lib'] });
  });
  after(() => {
    spawnSync('taskkill', ['/f', '/fi', `IMAGENAME eq ${PROGRAM}*`]);
    for (const program of [machine, user]) if (existsSync(program)) spawnSync(program, ['--forge-uninstall', '--quiet']);
  });

  // The program that the stub of `pid` started.
  async function inside(pid: number | string): Promise<string> {
    let child = '';
    await eventually('the stub started nothing', () => (child = String(run('powershell', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "ParentProcessId=${pid} AND Name LIKE '${PROGRAM}%'" | ForEach-Object { $_.ProcessId }`]).stdout).trim()) !== '');
    return child;
  }
  const drive = (pid: string, ...commands: string[]) => {
    const result = run(probe, [pid, ...commands]);
    assert.equal(result.status, 0, String(result.stdout) + result.stderr);
    return String(result.stdout).trim().split(/\r?\n/);
  };
  const open = (path: string) => {
    const child = spawn(path, [], { stdio: 'ignore', timeout: 90000 });
    return { child, exit: new Promise((resolve) => child.on('exit', resolve)) };
  };
  const limited = async (path: string, args: string[] = []) => {
    const child = spawn(probe, ['0', 'limited', path, ...args], { stdio: ['ignore', 'pipe', 'inherit'], timeout: 90000 });
    const exit = new Promise((resolve) => child.on('exit', resolve));
    const line = await new Promise<string>((resolve) => child.stdout.once('data', (data) => resolve(String(data))));
    return { pid: /pid (\d+)/.exec(line)![1], exit };
  };

  it('when the file is named as the app, then the app opens, with no setup', async () => {
    const named = join(base, 'named', `${PROGRAM}.exe`);
    mkdirSync(dirname(named), { recursive: true });
    copyFileSync(app.release, named);
    const opened = open(named);
    const pid = await inside(opened.child.pid!);
    assert.match(drive(pid, 'dump')[0], /Hello, forge/);
    drive(pid, 'close');
    assert.equal(await opened.exit, 0);
    assert.deepEqual(folders(id), []);
  });

  it('when the usual account opens the download and runs without installing, then the app opens and nothing stays', async () => {
    const stub = await limited(app.release);
    const pid = await inside(stub.pid);
    drive(pid, 'setup', 'click', '&Next', 'click', RUN);
    assert.match(drive(pid, 'dump')[0], /Hello, forge/);
    drive(pid, 'close');
    assert.equal(await stub.exit, 0);
    assert.deepEqual(folders(id), []);
    assert.ok(!existsSync(machine) && !existsSync(user));
  });

  it('when an administrator installs from the wizard, then the step that is elevated installs the program itself', async () => {
    const opened = open(app.release);
    const pid = await inside(opened.child.pid!);
    drive(pid, 'setup', 'click', '&Next', 'click', '&Install');
    assert.equal(await opened.exit, 0);
    assert.ok(readFileSync(machine).equals(readFileSync(app.program)), 'the installed program');
    spawnSync('taskkill', ['/f', '/im', `${PROGRAM}.exe`]);
    assert.equal(run(machine, ['--forge-uninstall', '--quiet']).status, 0);
    await eventually('it stayed', () => !existsSync(machine));
    assert.deepEqual(folders(id), []);
  });

  it('when the usual account installs for itself, then the program itself is installed', async () => {
    const stub = await limited(app.release, ['--forge-install', '--quiet', '--current-user']);
    assert.equal(await stub.exit, 0);
    assert.ok(readFileSync(user).equals(readFileSync(app.program)), 'the installed program');
    assert.equal(run(probe, ['0', 'limited', user, '--forge-uninstall', '--quiet']).status, 0);
    await eventually('it stayed', () => !existsSync(user));
    assert.deepEqual(folders(id), []);
  });
});

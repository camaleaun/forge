// The .exe and .msi of a generated Windows app: installed, run, updated and removed on this machine for real.
// FORGE_INSTALL_TESTS=1 turns it on (CI does); it needs an administrator, Inno Setup 6 and the wix .NET tool.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { RUNTIME_DIR, generateProject, runtimeFilesFor, writeProjectFiles } from '../../../src/gen/index.ts';
import { helloIr } from '../helpers.ts';
import { svgOf } from '../../icon/helpers.ts';
import { msvcEnvironment, skipNoMsvc } from './msvc.ts';

const skip = skipNoMsvc || (process.env.FORGE_INSTALL_TESTS !== '1' && 'installs programs: set FORGE_INSTALL_TESTS=1');
const NAME = 'forge-install-test';
const APP_ID = 'local.forge.install-test';
const arch = process.arch === 'arm64' ? 'arm64' : 'x86_64';
const env = process.env;

function run(command: string, args: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv; verbatim?: boolean } = {}): string {
  const result = spawnSync(command, args, { encoding: 'utf8', cwd: options.cwd, env: options.env, windowsVerbatimArguments: options.verbatim });
  assert.equal(result.status, 0, `${command} ${args.join(' ')}\n${result.error ?? ''}${result.stdout}${result.stderr}`);
  return result.stdout;
}

describe('given the installers of a generated Windows app in two release candidates', { skip }, () => {
  let base = '';
  const packages: Record<string, string> = {};
  const file = (version: string, extension: string) => join(packages[version], `${NAME}-${version}-windows-${arch}.${extension}`);

  before(() => {
    base = mkdtempSync(join(tmpdir(), 'forge installers '));
    for (const version of ['1.2.0-rc.1', '1.2.0-rc.2']) {
      const ir = helloIr();
      Object.assign(ir.app, { name: NAME, version, icon: 'AppIcon.icns' });
      const source = join(base, `${version} source`);
      const out = join(base, `${version} build`);
      writeProjectFiles(generateProject(ir, 'windows', { appId: APP_ID, iconSvg: svgOf('<rect width="100" height="100" fill="orange"/>') }), source);
      for (const name of runtimeFilesFor(undefined, 'windows', ir)) writeFileSync(join(source, name), readFileSync(join(RUNTIME_DIR, name)));
      run('cmake', ['-S', source, '-B', out, '-G', 'NMake Makefiles'], { env: msvcEnvironment() });
      run('cmake', ['--build', out], { env: msvcEnvironment() });
      const packed = spawnSync('cpack', ['-G', 'ZIP;INNOSETUP;WIX'], { cwd: out, encoding: 'utf8', env: msvcEnvironment() });
      const logs = readdirSync(out, { recursive: true, encoding: 'utf8' }).filter((name) => /(ISCCOutput|wix)\.log$/.test(name));
      assert.equal(packed.status, 0, [packed.stdout, packed.stderr, ...logs.map((name) => readFileSync(join(out, name), 'utf8'))].join('\n'));
      packages[version] = out;
    }
  });
  after(() => rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

  const installs = (extension: 'exe' | 'msi', root: string, menu: string, install: (path: string) => void, remove: () => void) => {
    const program = join(root, NAME, `${NAME}.exe`);
    const shortcut = join(menu, 'Microsoft/Windows/Start Menu/Programs', `${NAME}.lnk`);
    it(`when the .${extension} is installed, then the program runs from its folder and is in the Start menu`, () => {
      install(file('1.2.0-rc.1', extension));
      assert.equal(run(program, ['--greet']), 'Hello, world!\n');
      assert.equal(run(program, ['--version']).trim(), '1.2.0-rc.1');
      assert.ok(existsSync(shortcut), shortcut);
    });
    it(`when the .${extension} of the next release candidate is installed, then it replaces the first one`, () => {
      install(file('1.2.0-rc.2', extension));
      assert.equal(run(program, ['--version']).trim(), '1.2.0-rc.2');
    });
    it(`when the .${extension} is removed, then nothing of it stays`, () => {
      remove();
      assert.ok(!existsSync(join(root, NAME)), join(root, NAME));
      assert.ok(!existsSync(shortcut), shortcut);
    });
  };

  describe('and the .exe, for the current user', () => {
    const root = join(env.LOCALAPPDATA ?? '', 'Programs');
    installs('exe', root, env.APPDATA ?? '',
      (path) => run(path, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART']),
      () => {
        run(join(root, NAME, 'unins000.exe'), ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART']);
        // The uninstaller finishes in a copy of itself.
        for (let tries = 0; tries < 50 && existsSync(join(root, NAME)); tries++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
      });
  });

  describe('and the .msi, for the whole machine', () => {
    const msiexec = (action: string, path: string) => run('msiexec.exe', [action, `"${path}"`, '/qn', '/norestart'], { verbatim: true });
    installs('msi', env.ProgramFiles ?? '', env.ProgramData ?? '', (path) => msiexec('/i', path), () => msiexec('/x', file('1.2.0-rc.2', 'msi')));
  });
});

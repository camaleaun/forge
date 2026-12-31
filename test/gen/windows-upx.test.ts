// "compress": "upx" when there is no UPX on the machine: the build downloads a pinned release, checks it and keeps it.
// The CMake that does it (runtime/compress/upx.cmake) is run here with `cmake -P`, from a zip made here: no network.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../../src/gen/runtime/compress/upx.cmake', import.meta.url));
const skip = spawnSync('cmake', ['--version']).status !== 0 && 'needs cmake';
// A UPX of the machine is faked with a shell script, which Windows cannot run; there the native tests use the real one.
const skipFake = skip || (process.platform === 'win32' && 'the fake UPX is a shell script');

const NAME = 'upx-5.3.1-win64';
let base = '';
let zip = '';
let sha256 = '';
let cmakeProgram = ''; // by its full path: PATH is replaced

before(() => {
  if (skip) return;
  base = mkdtempSync(join(tmpdir(), 'forge-upx-'));
  mkdirSync(join(base, 'content', NAME), { recursive: true });
  writeFileSync(join(base, 'content', NAME, 'upx.exe'), 'not a real UPX');
  writeFileSync(join(base, 'content', NAME, 'COPYING'), 'GPL');
  zip = join(base, `${NAME}.zip`);
  assert.equal(spawnSync('cmake', ['-E', 'tar', 'cf', zip, '--format=zip', NAME], { cwd: join(base, 'content') }).status, 0);
  sha256 = createHash('sha256').update(readFileSync(zip)).digest('hex');
  writeFileSync(join(base, 'where.cmake'), 'message("${CMAKE_COMMAND}")\n');
  cmakeProgram = spawnSync('cmake', ['-P', join(base, 'where.cmake')], { encoding: 'utf8' }).stderr.trim();
  writeFileSync(join(base, 'find.cmake'), `include("\${SCRIPT}")\nforge_upx(program "\${URL}" "\${SHA256}")\nmessage(STATUS "program=\${program}")\n`);
});
after(() => base && rmSync(base, { recursive: true, force: true }));

type Options = { url?: string; hash?: string; path?: string; explicit?: string };
let count = 0;
// A build folder and a per-user cache, both with a space and an accent in the name.
function folders() {
  const root = join(base, `run ${++count} é`);
  mkdirSync(join(root, 'build'), { recursive: true });
  return { build: join(root, 'build'), cache: join(root, 'cache é') };
}
const args = (cache: string, options: Options) => [
  `-DSCRIPT=${SCRIPT}`, `-DURL=${options.url ?? pathToFileURL(zip).href}`, `-DSHA256=${options.hash ?? sha256}`, `-DFORGE_UPX_CACHE=${cache}`,
  ...(options.explicit ? [`-DFORGE_UPX=${options.explicit}`] : []),
  // No UPX of this machine: PATH, without the folders cmake also looks in, is only the fake one, if any.
  '-DCMAKE_FIND_USE_CMAKE_SYSTEM_PATH=OFF', '-DCMAKE_FIND_USE_INSTALL_PREFIX=OFF', '-P', join(base, 'find.cmake'),
];
const environment = (path = join(base, 'nothing')) => ({
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toUpperCase() !== 'PATH')),
  PATH: path,
});

function find(run: { build: string; cache: string }, options: Options = {}) {
  const result = spawnSync(cmakeProgram, args(run.cache, options), { cwd: run.build, env: environment(options.path), encoding: 'utf8' });
  const output = (result.stdout + result.stderr).replaceAll(/\s+/g, ' ');
  return { status: result.status, output, program: /^-- program=(.*)$/m.exec(result.stdout)?.[1] ?? '' };
}
const extracted = (run: { build: string }) => join(run.build, 'forge-upx', NAME, 'upx.exe');
const cached = (run: { cache: string }) => join(run.cache, `${NAME}.zip`);
const downloads = (output: string) => output.split('forge: downloading UPX').length - 1;

function fakeUpx(version: string): string {
  const folder = join(base, `fake ${version}`);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'upx'), `#!/bin/sh\necho "upx ${version}"\n`);
  chmodSync(join(folder, 'upx'), 0o755);
  return folder;
}

describe('given no UPX on the machine', { skip }, () => {
  it('when the build asks for it, then it is downloaded, said in one line with where from, checked, kept and unpacked', () => {
    const run = folders();
    const result = find(run);
    assert.equal(result.status, 0, result.output);
    assert.equal(downloads(result.output), 1, result.output);
    assert.ok(result.output.includes(`from ${pathToFileURL(zip).href}`), result.output);
    assert.equal(readFileSync(extracted(run), 'utf8'), 'not a real UPX');
    assert.ok(existsSync(join(run.build, 'forge-upx', NAME, 'COPYING')), 'the license stays with it');
    assert.ok(result.program.endsWith(`forge-upx/${NAME}/upx.exe`), result.output);
    assert.ok(readFileSync(cached(run)).equals(readFileSync(zip)));
    assert.deepEqual(readdirSync(run.cache).filter((name) => name.endsWith('.part')), []);
  });

  it('when it builds again with the source gone, then the kept one is used and nothing is said', () => {
    const run = folders();
    assert.equal(find(run).status, 0);
    const again = find(run, { url: pathToFileURL(join(base, 'gone', `${NAME}.zip`)).href });
    assert.equal(again.status, 0, again.output);
    assert.equal(downloads(again.output), 0, again.output);
    assert.ok(existsSync(extracted(run)));
  });

  it('when what arrives is not the pinned file, then it is deleted, nothing is unpacked and the build says why', () => {
    const run = folders();
    const result = find(run, { hash: '0'.repeat(64) });
    assert.notEqual(result.status, 0);
    assert.match(result.output, /is not the expected one.*SHA-256.*deleted/);
    assert.deepEqual(readdirSync(run.cache).filter((name) => name.includes('.zip')), []);
    assert.ok(!existsSync(join(run.build, 'forge-upx')));
  });

  it('when the kept file was changed, then it is not unpacked: it is downloaded again', () => {
    const run = folders();
    assert.equal(find(run).status, 0);
    writeFileSync(cached(run), 'damaged');
    const result = find(run);
    assert.equal(result.status, 0, result.output);
    assert.equal(downloads(result.output), 1, result.output);
    assert.ok(readFileSync(cached(run)).equals(readFileSync(zip)));
  });

  it('when the source cannot be reached, then the message says from where and what else to do', () => {
    const run = folders();
    const result = find(run, { url: `https://127.0.0.1:1/${NAME}.zip` });
    assert.notEqual(result.status, 0);
    assert.match(result.output, /could not be downloaded from https:\/\/127\.0\.0\.1:1\/.*internet.*-DFORGE_UPX=/);
    assert.ok(!existsSync(cached(run)) && !existsSync(`${cached(run)}.part`));
  });

  it('when two builds start at once, then both work and it is downloaded once', async () => {
    const first = folders();
    const second = { build: folders().build, cache: first.cache };
    const start = (run: { build: string; cache: string }) =>
      new Promise<{ status: number | null; output: string }>((resolve) => {
        const child = spawn(cmakeProgram, args(run.cache, {}), { cwd: run.build, env: environment() });
        let output = '';
        child.stdout.on('data', (data) => (output += data));
        child.stderr.on('data', (data) => (output += data));
        child.on('close', (status) => resolve({ status, output }));
      });
    const results = await Promise.all([start(first), start(second)]);
    for (const result of results) assert.equal(result.status, 0, result.output);
    assert.equal(downloads(results.map((result) => result.output).join('')), 1);
  });
});

describe('given a UPX on the machine', { skip: skipFake }, () => {
  it('when it is 5.3 or later, then it is used and nothing is downloaded', () => {
    const run = folders();
    const folder = fakeUpx('5.3.0');
    const result = find(run, { path: folder });
    assert.equal(result.status, 0, result.output);
    assert.equal(downloads(result.output), 0);
    assert.equal(result.program, join(folder, 'upx'));
    assert.ok(!existsSync(run.cache));
  });

  it('when it is older, then the pinned one is downloaded instead', () => {
    const run = folders();
    const result = find(run, { path: fakeUpx('4.2.4') });
    assert.equal(result.status, 0, result.output);
    assert.equal(downloads(result.output), 1, result.output);
    assert.ok(result.program.endsWith(`${NAME}/upx.exe`), result.output);
  });

  it('when FORGE_UPX points to one that is too old, then the build stops instead of using another', () => {
    const run = folders();
    const result = find(run, { explicit: join(fakeUpx('4.2.4'), 'upx') });
    assert.notEqual(result.status, 0);
    assert.match(result.output, /needs UPX 5\.3 or later.*FORGE_UPX/);
    assert.equal(downloads(result.output), 0);
  });
});

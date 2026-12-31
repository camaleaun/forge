import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateProject, writeProjectFiles, RUNTIME_DIR, runtimeFilesFor } from '../../../src/gen/index.ts';
import { helloI18nIr } from '../helpers.ts';
import { failedIr, markedIr, systemColorIr, optionsFor, PT_PACK, ptName } from './i18n-app.ts';

const has = (command: string, args: string[]) => spawnSync(command, args).status === 0;
const gtk = spawnSync('pkg-config', ['--cflags', 'gtk4'], { encoding: 'utf8' });
const canBuild = process.platform === 'linux' && has('cmake', ['--version']) && has('pkg-config', ['--exists', 'gtk4', 'libsoup-3.0']);
const SKIP = 'needs Linux, cmake and the gtk4 and libsoup-3.0 development files';
// Measured on the CI runners (Ubuntu 24.04), plus 1 KB; the second is the program without downloads.
const [MAX_BINARY_BYTES, MAX_OFFLINE_BYTES] = process.arch === 'arm64' ? [113_136 + 1024, 76_264 + 1024] : [117_448 + 1024, 76_488 + 1024];
let dir = '';
let cache = '';
let binary = '';

describe('given the generated i18n hello sources', { skip: !(has('c++', ['--version']) && gtk.status === 0) && 'needs a C++ compiler and the gtk4 development files' }, () => {
  it('when ui_linux.cpp is compiled with -fsyntax-only, then the compiler accepts it without warnings', () => {
    const syntaxDir = mkdtempSync(join(tmpdir(), 'forge-gen-linux-i18n-syntax-'));
    try {
      writeProjectFiles(generateProject(helloI18nIr(), 'linux', { i18n: optionsFor() }), syntaxDir);
      const result = spawnSync('c++', ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-fsyntax-only', '-I', syntaxDir, '-I', RUNTIME_DIR, ...gtk.stdout.trim().split(/\s+/), join(syntaxDir, 'ui_linux.cpp')], { encoding: 'utf8' });
      assert.equal(result.stderr, '');
      assert.equal(result.status, 0);
    } finally {
      rmSync(syntaxDir, { recursive: true, force: true });
    }
  });
});

describe('given a generated app with a shortcut letter', { skip: !(has('c++', ['--version']) && gtk.status === 0) && 'needs a C++ compiler and the gtk4 development files' }, () => {
  it('when the window and the loader are compiled with -fsyntax-only, then the compiler accepts them without warnings', () => {
    const syntaxDir = mkdtempSync(join(tmpdir(), 'forge-gen-linux-marked-'));
    try {
      const ir = failedIr();  // and a row for a failed download, with the marked buttons
      ir.root.children.push(...markedIr().root.children.filter((child) => child.kind === 'button').map((child) => ({ ...child, id: 'marked' })));
      ir.messages.push(...markedIr().messages.filter((message) => message.text === '&Greet'));
      writeProjectFiles(generateProject(ir, 'linux', { i18n: optionsFor() }), syntaxDir);
      for (const source of [join(syntaxDir, 'ui_linux.cpp'), join(RUNTIME_DIR, 'i18n_common.cpp')]) {
        const result = spawnSync('c++', ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-DFORGE_MNEMONICS', '-fsyntax-only', '-I', syntaxDir, '-I', RUNTIME_DIR, ...gtk.stdout.trim().split(/\s+/), source], { encoding: 'utf8' });
        assert.equal(result.stderr, '');
        assert.equal(result.status, 0);
      }
    } finally {
      rmSync(syntaxDir, { recursive: true, force: true });
    }
  });
});

describe('given a generated app with system colors', { skip: !(has('c++', ['--version']) && gtk.status === 0) && 'needs a C++ compiler and the gtk4 development files' }, () => {
  it('when ui_linux.cpp is compiled with -fsyntax-only, then the compiler accepts it without warnings', () => {
    const syntaxDir = mkdtempSync(join(tmpdir(), 'forge-gen-linux-colors-'));
    try {
      writeProjectFiles(generateProject(systemColorIr(), 'linux', {}), syntaxDir);
      const result = spawnSync('c++', ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-fsyntax-only', '-I', syntaxDir, '-I', RUNTIME_DIR, ...gtk.stdout.trim().split(/\s+/), join(syntaxDir, 'ui_linux.cpp')], { encoding: 'utf8' });
      assert.equal(result.stderr, '');
    } finally {
      rmSync(syntaxDir, { recursive: true, force: true });
    }
  });
});

describe('given a generated i18n hello project on Linux', { skip: !canBuild && SKIP }, () => {
  before(() => {
    dir = mkdtempSync(join(tmpdir(), 'forge-gen-linux-i18n-cmake-'));
    const options = optionsFor();
    writeProjectFiles(generateProject(helloI18nIr(), 'linux', { i18n: options }), dir);
    for (const file of runtimeFilesFor(options, 'linux', helloI18nIr())) copyFileSync(join(RUNTIME_DIR, file), join(dir, file));
    const configure = spawnSync('cmake', ['-S', dir, '-B', join(dir, 'build'), '-G', 'Unix Makefiles'], { encoding: 'utf8' });
    assert.equal(configure.status, 0, configure.stdout + configure.stderr);
    const build = spawnSync('cmake', ['--build', join(dir, 'build')], { encoding: 'utf8' });
    assert.equal(build.status, 0, build.stdout + build.stderr);
    binary = join(dir, 'build/hello');
    cache = mkdtempSync(join(tmpdir(), 'forge-gen-linux-i18n-cache-'));
    writeFileSync(join(cache, ptName()), PT_PACK);
  });
  after(() => {
    rmSync(dir, { recursive: true, force: true });
    rmSync(cache, { recursive: true, force: true });
  });

  it('when run with --locale pt-BR --greet and a cached pack, then it prints Olá, mundo!', () => {
    const result = spawnSync(binary, ['--locale', 'pt-BR', '--greet'], { encoding: 'utf8', env: { PATH: process.env.PATH ?? '', FORGE_I18N_CACHE_DIR: cache } });
    assert.equal(result.stdout, 'Olá, mundo!\n');
    assert.equal(result.status, 0);
  });
  it('when a language is chosen in the Language menu, then the menu itself changes language and marks the choice', { skip: !(has('sh', ['-c', 'command -v xvfb-run']) && has('sh', ['-c', 'command -v gdbus'])) && 'needs xvfb-run and gdbus' }, () => {
    const home = mkdtempSync(join(tmpdir(), 'forge-gen-linux-i18n-home-'));
    const id = /gtk_application_new\("([^"]+)"/.exec(readFileSync(join(dir, 'ui_linux.cpp'), 'utf8'))![1];
    const path = `/${id.replaceAll('.', '/').replaceAll('-', '_')}`;
    // GTK publishes the actions and the menu bar of an app on the session bus.
    // Each step waits for its answer: how long the app takes to reach the bus, or to change, differs by machine.
    const script = `"$1" & app=$!
describe() { gdbus call --session --dest ${id} --object-path ${path} --method org.gtk.Actions.Describe language; }
menubar() { gdbus call --session --dest ${id} --object-path ${path}/menus/menubar --method org.gtk.Menus.Start '[0,1,2,3]'; }
until_says() {
  for try in $(seq 150); do
    case "$("$1" 2>/dev/null)" in *"$2"*) return 0 ;; esac
    sleep 0.2
  done
}
until_says describe "(true"
until_says menubar "'Language'"
describe
menubar
gdbus call --session --dest ${id} --object-path ${path} --method org.gtk.Actions.Activate language "[<'pt-BR'>]" '{}'
until_says describe "'pt-BR'"
describe
menubar
kill $app`;
    try {
      const env = { PATH: process.env.PATH ?? '', HOME: home, GDK_BACKEND: 'x11', LANG: 'C.UTF-8', FORGE_LOCALE_PREFERENCE: 'en', FORGE_I18N_CACHE_DIR: cache };
      const result = spawnSync('xvfb-run', ['-a', 'dbus-run-session', '--', 'bash', '-c', script, 'bash', binary], { encoding: 'utf8', env, timeout: 60000 });
      const lines = result.stdout.split('\n').filter((line) => /^\((?!hello:)/.test(line)); // xvfb-run mixes in the warnings of GTK
      assert.equal(lines.length, 5, result.stdout + result.stderr);
      assert.match(lines[1], /'Language'.*'Auto \(system language\)'.*'English'.*'Português \(Brasil\)'/);
      assert.match(lines[3], /'pt-BR'/, 'the marked item');
      assert.match(lines[4], /'Português \(Brasil\)'/);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
  it('when run with --greet in English, then it prints the greeting', () => {
    const result = spawnSync(binary, ['--greet'], { encoding: 'utf8', env: { PATH: process.env.PATH ?? '', LANG: 'en_US.UTF-8' } });
    assert.equal(result.stdout, 'Hello, world!\n');
  });
  it('when its size is measured, then it is within 1 KB of what it was (printed)', () => {
    const size = statSync(binary).size;
    console.log(`# hello Linux i18n binary size: ${size} bytes`);
    assert.ok(size < MAX_BINARY_BYTES, `${size} bytes is not under ${MAX_BINARY_BYTES}`);
  });
  it('when its libraries are listed, then libsoup-3 and gtk-4 are linked', () => {
    const ldd = spawnSync('ldd', [binary], { encoding: 'utf8' }).stdout;
    assert.match(ldd, /libsoup-3/);
    assert.match(ldd, /libgtk-4/);
  });
});

describe('given a generated i18n hello on Linux with downloads off', { skip: !canBuild && SKIP }, () => {
  let offDir = '';
  before(() => {
    offDir = mkdtempSync(join(tmpdir(), 'forge-gen-linux-i18n-off-'));
    const options = optionsFor({ download: false });
    writeProjectFiles(generateProject(helloI18nIr(), 'linux', { i18n: options }), offDir);
    for (const file of runtimeFilesFor(options, 'linux', helloI18nIr())) copyFileSync(join(RUNTIME_DIR, file), join(offDir, file));
    const configure = spawnSync('cmake', ['-S', offDir, '-B', join(offDir, 'build'), '-G', 'Unix Makefiles'], { encoding: 'utf8' });
    assert.equal(configure.status, 0, configure.stdout + configure.stderr);
    const build = spawnSync('cmake', ['--build', join(offDir, 'build')], { encoding: 'utf8' });
    assert.equal(build.status, 0, build.stdout + build.stderr);
  });
  after(() => rmSync(offDir, { recursive: true, force: true }));

  it('when its libraries are listed, then libsoup-3 is not linked, and its size is printed and within its limit', () => {
    const off = join(offDir, 'build/hello');
    console.log(`# hello Linux i18n binary size, downloads off: ${statSync(off).size} bytes`);
    assert.doesNotMatch(spawnSync('ldd', [off], { encoding: 'utf8' }).stdout, /libsoup/);
    assert.ok(statSync(off).size <= MAX_OFFLINE_BYTES, `${statSync(off).size} bytes is not under ${MAX_OFFLINE_BYTES}`);
  });
  it('when --forge-fetch-locale is run, then it says downloads are disabled in this build', () => {
    const result = spawnSync(join(offDir, 'build/hello'), ['--forge-fetch-locale', 'pt-BR'], { encoding: 'utf8', env: { PATH: process.env.PATH ?? '', FORGE_I18N_CACHE_DIR: join(offDir, 'empty') } });
    assert.match(result.stderr, /downloads are disabled in this build/);
    assert.equal(result.status, 1);
  });
});

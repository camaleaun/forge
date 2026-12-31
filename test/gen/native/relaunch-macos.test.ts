// After the first-run screens the app starts in a new process (runtime/setup_screens.cpp): one that only replaced
// itself with execv is never shown in the menu bar. Built with a stub for the screens, which answers from the
// environment.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { RUNTIME_DIR } from '../../../src/gen/index.ts';

const skip = !(process.platform === 'darwin' && spawnSync('clang++', ['--version']).status === 0) && 'needs macOS with clang++';

const PROGRAM = `#include <unistd.h>
#include <cstdio>
#include <cstdlib>
#include <string>
#include "setup_screens.hpp"

const char* const forge_app::kSetupAppId = "local.forge.relaunch";

forge_app::SetupAnswer forge_app::run_setup_screens() {
  std::printf("screens %d\\n", getpid());
  return std::getenv("ANSWER") && std::string(std::getenv("ANSWER")) == "cancel" ? SetupAnswer::Cancel : SetupAnswer::Finish;
}

int main(int argc, char** argv) {
  if (!forge_app::first_run(argv)) return 0;
  std::printf("app %d", getpid());
  for (int i = 1; i < argc; ++i) std::printf(" [%s]", argv[i]);
  std::printf("\\n");
}
`;

describe('given the first run of a macOS app with setup screens', { skip }, () => {
  let dir = '';
  let binary = '';
  before(() => {
    dir = mkdtempSync(join(tmpdir(), 'forge relaunch '));
    writeFileSync(join(dir, 'program.cpp'), PROGRAM);
    binary = join(dir, 'app');
    const built = spawnSync('clang++', ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', RUNTIME_DIR, join(dir, 'program.cpp'), join(RUNTIME_DIR, 'setup_screens.cpp'), '-o', binary], { encoding: 'utf8' });
    assert.equal(built.status, 0, built.stderr);
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  // The output is read until the last process that holds it ends, the new one included.
  const run = (home: string, args: string[] = [], answer = 'finish') => {
    const result = spawnSync(binary, args, { encoding: 'utf8', timeout: 30000, env: { HOME: join(dir, home), ANSWER: answer } });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim().split('\n').map((line) => line.split(' '));
  };
  const home = (name: string) => {
    spawnSync('mkdir', ['-p', join(dir, name, 'Library/Application Support')]);
    return name;
  };
  const mark = (name: string) => existsSync(join(dir, name, 'Library/Application Support/local.forge.relaunch/first-run-done'));

  it('when the screens are finished, then the app starts in a new process with the same arguments', () => {
    const lines = run(home('finish'), ['a file.torrent', 'magnet:?xt=1']);
    assert.deepEqual(lines.map(([what]) => what), ['screens', 'app']);
    assert.notEqual(lines[1][1], lines[0][1]);
    assert.equal(lines[1].slice(2).join(' '), '[a file.torrent] [magnet:?xt=1]');
    assert.ok(mark('finish'));
  });
  it('when the app is opened again, then it starts at once, in the process that was asked for', () => {
    run(home('again'));
    assert.deepEqual(run('again').map(([what]) => what), ['app']);
  });
  it('when the screens are left, then nothing starts and they show the next time', () => {
    assert.deepEqual(run(home('left'), [], 'cancel').map(([what]) => what), ['screens']);
    assert.ok(!mark('left'));
  });
});

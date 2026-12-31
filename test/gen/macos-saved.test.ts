// An app that stores many states reads and writes them from one table per window: a line of code for each, repeated in
// every window that shows them, is what made the macOS program large.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RUNTIME_DIR, runtimeFilesFor } from '../../src/gen/index.ts';
import { generateMacosUi } from '../../src/gen/macos.ts';
import type { Ir } from '../../src/ir/types.ts';
import { helloIr } from './helpers.ts';

// The hello app with `count` states kept, the last one a number.
function stored(count: number): Ir {
  const ir = helloIr();
  ir.flags = Array.from({ length: count }, (_, i) => ({ id: `f${i}`, initial: false, save: `key${i}` }));
  ir.flags[count - 1] = { ...ir.flags[count - 1], number: { initial: 6881, min: 1, max: 65535, invalid: '' } } as NonNullable<Ir['flags']>[number];
  return ir;
}

describe('given an app that stores many states', () => {
  const source = generateMacosUi(stored(20));

  it('when generated, then they are read and written from one table', () => {
    assert.match(source, /#include "saved_macos.hpp"/);
    assert.ok(source.includes('{"key0", nullptr, 0, 0, 0, forge_saved::Kind::Flag},'));
    assert.ok(source.includes('{"key19", nullptr, 1, 65535, 19, forge_saved::Kind::Number},'));
    assert.match(source, /void load_flags\(\) \{\n  forge_saved::load\(/);
    assert.match(source, /void save_flags\(\) \{\n  forge_saved::save\(/);
    assert.ok(!source.includes('[defaults setBool:'));
  });
  it('when built, then the table code is copied with it', () => {
    assert.ok(runtimeFilesFor(undefined, 'macos', stored(20)).includes('saved_macos.hpp'));
    for (const target of ['linux', 'windows']) assert.ok(!runtimeFilesFor(undefined, target, stored(20)).includes('saved_macos.hpp'));
  });
});

describe('given an app that stores a few states', () => {
  it('when generated, then each one is still read and written by name, with nothing else to copy', () => {
    const source = generateMacosUi(stored(3));
    assert.ok(source.includes('[defaults setBool:g_flags[0] forKey:@"key0"];'));
    assert.ok(!source.includes('saved_macos.hpp'));
    assert.ok(!runtimeFilesFor(undefined, 'macos', stored(3)).includes('saved_macos.hpp'));
  });
});

const DRIVER = `#include "saved_macos.hpp"
#include <cstdio>

namespace {
int g_chosen = -1;
const forge_saved::Entry SAVED[] = {
  {"on", nullptr, 0, 0, 0, forge_saved::Kind::Flag},
  {"port", nullptr, 1, 65535, 1, forge_saved::Kind::Number},
  {"mode", "a", 0, 0, 2, forge_saved::Kind::Choice},
  {"mode", "b", 0, 0, 3, forge_saved::Kind::Choice},
  {"name", nullptr, 0, 0, 0, forge_saved::Kind::Text},
};
}

int main() {
  NSString* suite = @"local.forge.saved.probe";
  NSUserDefaults* defaults = [[NSUserDefaults alloc] initWithSuiteName:suite];
  [defaults removePersistentDomainForName:suite];
  bool flags[4] = {true, false, false, true};
  long numbers[4] = {0, 80, 0, 0};
  std::string texts[1] = {"caf\\u00e9"};
  const forge_saved::Store store{flags, numbers, texts, [](int at) { g_chosen = at; }};
  forge_saved::load(defaults, SAVED, 5, store);
  std::printf("%d %ld %s %d\\n", flags[0], numbers[1], texts[0].c_str(), g_chosen);
  forge_saved::save(defaults, SAVED, 5, store);
  std::printf("%d %ld %s %s\\n", [defaults boolForKey:@"on"], (long)[defaults integerForKey:@"port"], [defaults stringForKey:@"mode"].UTF8String, [defaults stringForKey:@"name"].UTF8String);
  flags[0] = false;
  numbers[1] = 1;
  texts[0].clear();
  forge_saved::load(defaults, SAVED, 5, store);
  std::printf("%d %ld %s %d\\n", flags[0], numbers[1], texts[0].c_str(), g_chosen);
  [defaults setObject:@"yes" forKey:@"on"];
  [defaults setInteger:70000 forKey:@"port"];
  [defaults setInteger:5 forKey:@"name"];
  forge_saved::load(defaults, SAVED, 5, store);
  std::printf("%d %ld %s\\n", flags[0], numbers[1], texts[0].c_str());
  [defaults removePersistentDomainForName:suite];
  return 0;
}
`;

const sdk = process.platform === 'darwin' ? spawnSync('xcrun', ['--find', 'clang++']) : undefined;
describe('given the table code of the stored states', { skip: sdk?.status === 0 ? false : 'needs the macOS compiler' }, () => {
  it('when it saves and reads, then each kind round-trips and a value of another kind or range is ignored', () => {
    const out = mkdtempSync(join(tmpdir(), 'forge-saved-'));
    try {
      const program = join(out, 'driver');
      writeFileSync(join(out, 'driver.mm'), DRIVER);
      const built = spawnSync('xcrun', ['clang++', '-std=c++20', '-fobjc-arc', '-Wall', '-Wextra', '-Werror', '-I', RUNTIME_DIR, join(out, 'driver.mm'), '-framework', 'Foundation', '-o', program], { encoding: 'utf8' });
      assert.equal(built.status, 0, built.stderr);
      const ran = spawnSync(program, { encoding: 'utf8' });
      assert.equal(ran.status, 0, ran.stderr);
      assert.deepEqual(ran.stdout.trim().split('\n'), ['1 80 café -1', '1 80 b café', '1 80 café 3', '1 80 café']);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});

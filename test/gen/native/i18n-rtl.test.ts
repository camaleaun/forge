// The portable loader of an app with a right-to-left pack (FORGE_RTL): the direction of the active language and the
// isolation of sprintf arguments. Runs on any machine with a C++ compiler, against a fake platform adapter.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateProject, writeProjectFiles, RUNTIME_DIR } from '../../../src/gen/index.ts';
import { ROOT } from '../helpers.ts';
import { buildCxx, skipNoCxx } from './cxx.ts';
import { AR_FILE, AR_PACK, arName, arOptions, pluralIr } from './i18n-app.ts';

let dir = '';
let driver = '';

describe('given the portable language loader of an app with an Arabic pack', { skip: skipNoCxx }, () => {
  before(() => {
    dir = mkdtempSync(join(tmpdir(), 'forge-i18n-rtl-'));
    writeProjectFiles(generateProject(pluralIr(), 'macos', { i18n: arOptions() }), dir);
    const sources = [join(dir, 'messages.cpp'), join(RUNTIME_DIR, 'i18n.cpp'), join(RUNTIME_DIR, 'i18n_common.cpp'), join(RUNTIME_DIR, 'http_common.cpp'), join(ROOT, 'test/gen/fixtures/platform_fake.cpp')];
    driver = buildCxx(dir, 'driver', sources, [dir, RUNTIME_DIR], ['-fno-exceptions', '-fno-rtti', '-DFORGE_RTL']);
    writeFileSync(join(dir, AR_FILE), AR_PACK);
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  const drive = (script: string[]): string[] => {
    const cache = mkdtempSync(join(dir, 'case-'));
    mkdirSync(join(cache, 'lang'));
    const lines = [`cachebase ${join(cache, 'lang')}`, `plant ${arName()} ${join(dir, AR_FILE)}`, ...script];
    const result = spawnSync(driver, [], { input: lines.join('\n') + '\n', encoding: 'utf8', env: { PATH: process.env.PATH ?? '' }, timeout: 20000 });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.split('\n').slice(0, -1);
  };
  const isolated = (value: string) => `\u2068${value}\u2069`;

  it('when Arabic is chosen and then English, then the direction follows the active language', () => {
    assert.deepEqual(drive(['rtl', 'choose ar', 'rtl', 'choose en', 'rtl']), ['no', 'yes', 'no']);
  });
  // MESSAGES[0] is "%d file" (see pluralIr).
  it('when a message with arguments is rendered in Arabic, then each argument is isolated and the plural form is the Arabic one', () => {
    const out = drive(['choose ar', 'msg 0 0 0', 'msg 0 1 1', 'msg 0 2 2', 'msg 0 3 3', 'msg 0 11 11', 'msg 0 100 100']);
    assert.deepEqual(out, ['لا ملفات', 'ملف واحد', 'ملفان', `${isolated('3')} ملفات`, `${isolated('11')} ملفا`, `${isolated('100')} ملف`]);
  });
  it('when the language is English, then nothing is isolated', () => {
    assert.deepEqual(drive(['msg 0 3 3']), ['3 files']);
  });
});

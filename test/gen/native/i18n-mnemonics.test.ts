// The portable loader of an app with shortcut letters (FORGE_MNEMONICS), against a fake platform adapter.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateProject, writeProjectFiles, RUNTIME_DIR } from '../../../src/gen/index.ts';
import { encodeLang } from '../../../src/i18n/lang.ts';
import { ROOT, helloI18nOptions } from '../helpers.ts';
import { buildCxx, skipNoCxx } from './cxx.ts';
import { pluralIr, sha256 } from './i18n-app.ts';

const PACK = encodeLang({ tag: 'pt-BR', app: 'hello', version: '0.1.0', entries: [{ text: '! &Open %s', forms: ['! &Abrir %s && mais'] }] });
const FILE = 'hello-0.1.0-pt-BR.lang';
let dir = '';
let driver = '';

describe('given a translation that marks a shortcut letter', { skip: skipNoCxx }, () => {
  before(() => {
    dir = mkdtempSync(join(tmpdir(), 'forge-i18n-mn-'));
    const options = helloI18nOptions({ packs: [{ tag: 'pt-BR', file: FILE, sha256: sha256(PACK), size: Buffer.byteLength(PACK) }] });
    const ir = pluralIr();
    ir.messages.unshift({ text: '! &Open %s' }); // sorts first: MESSAGES[0]
    writeProjectFiles(generateProject(ir, 'macos', { i18n: options }), dir);
    const sources = [join(dir, 'messages.cpp'), join(RUNTIME_DIR, 'i18n.cpp'), join(RUNTIME_DIR, 'i18n_common.cpp'), join(RUNTIME_DIR, 'http_common.cpp'), join(ROOT, 'test/gen/fixtures/platform_fake.cpp')];
    driver = buildCxx(dir, 'driver', sources, [dir, RUNTIME_DIR], ['-fno-exceptions', '-fno-rtti', '-DFORGE_MNEMONICS']);
    writeFileSync(join(dir, FILE), PACK);
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  it('when it is rendered, then plain places lose the mark, buttons keep it and the argument stays as it is', () => {
    const cache = mkdtempSync(join(dir, 'case-'));
    mkdirSync(join(cache, 'lang'));
    const lines = [`cachebase ${join(cache, 'lang')}`, `plant pt-BR-${sha256(PACK).slice(0, 12)}.lang ${join(dir, FILE)}`, 'choose pt-BR', 'msg 0 0 A&B', 'marked 0 0 A&B'];
    const result = spawnSync(driver, [], { input: lines.join('\n') + '\n', encoding: 'utf8', env: { PATH: process.env.PATH ?? '' }, timeout: 20000 });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.stdout.split('\n').slice(0, -1), ['! Abrir A&B & mais', '! &Abrir A&&B && mais']);
  });
});

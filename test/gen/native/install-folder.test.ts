// The rules of the folder a setup screen may choose (runtime/win_folder.hpp). The elevated step applies them again.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT } from '../helpers.ts';
import { buildCxx, skipNoCxx } from './cxx.ts';

const BASE = 'C:\\Program Files';

describe('given the folder chosen for an installation for all users', { skip: skipNoCxx }, () => {
  let dir = '';
  let driver = '';
  before(() => {
    dir = mkdtempSync(join(tmpdir(), 'forge-folder-'));
    driver = buildCxx(dir, 'folder', [join(ROOT, 'test/gen/fixtures/win_folder_driver.cpp')], [join(ROOT, 'src/gen/runtime')]);
  });
  after(() => rmSync(dir, { recursive: true, force: true }));
  const ask = (...args: string[]) => spawnSync(driver, args, { encoding: 'utf8' }).stdout.trim();

  it('when it is in Program Files, then what is under it is accepted', () => {
    assert.equal(ask('under', BASE, `${BASE}\\hello`), 'hello');
    assert.equal(ask('under', BASE, 'c:\\program files\\My Company\\hello 2'), 'My Company\\hello 2');
    assert.equal(ask('under', BASE, `${BASE}\\hello\\`), 'hello');
  });
  it('when it is anywhere else, then it is refused', () => {
    for (const path of [BASE, `${BASE}\\`, 'C:\\Users\\me\\hello', 'C:\\Program Files (x86)\\hello', 'C:\\Program Filesx\\hello', 'D:\\Program Files\\hello', '\\\\server\\share\\hello', '\\\\?\\C:\\Program Files\\hello', 'hello', '']) {
      assert.equal(ask('under', BASE, path), 'refused', path);
    }
  });
  it('when a name in it climbs out, names a device or a stream, or Windows would change it, then it is refused', () => {
    const bad = ['..', 'a\\..\\..\\Windows', '.', 'a\\.', 'a\\\\b', 'a/b', 'C:x', 'a:stream', 'a"b', 'a<b', 'a>b', 'a|b', 'a?b', 'a*b', 'a.', 'a ', ' a', 'CON', 'nul.txt', 'com1', 'LPT9.x', 'CONOUT$', 'a\tb', ''];
    for (const name of bad) assert.equal(ask('relative', name), 'refused', JSON.stringify(name));
    for (const name of ['hello', 'a\\b', 'Vendor Inc\\App (beta)', 'console', 'com10', 'a.b', "o'neil & co", '100%']) assert.equal(ask('relative', name), 'safe', name);
  });
  it('when the folder is for one account, then it is any full path of a drive with good names', () => {
    for (const path of ['C:\\Users\\me\\Apps\\hello', 'D:\\hello']) assert.equal(ask('local', path), 'safe', path);
    for (const path of ['D:\\', 'hello', '\\hello', '\\\\server\\share\\hello', 'C:\\a\\..\\b', 'C:hello']) assert.equal(ask('local', path), 'refused', path);
  });
  it('when a folder is picked, then the app gets one of its own inside it', () => {
    assert.equal(ask('append', 'D:\\Apps', 'hello'), 'D:\\Apps\\hello');
    assert.equal(ask('append', 'D:\\', 'hello'), 'D:\\hello');
    assert.equal(ask('append', 'D:\\Apps\\Hello', 'hello'), 'D:\\Apps\\Hello');
  });
});

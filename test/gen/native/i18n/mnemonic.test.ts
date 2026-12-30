import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VECTORS, buildDriver, skipNoCxx } from './helper.ts';
import type { Driver } from './helper.ts';

const vectors = JSON.parse(readFileSync(VECTORS, 'utf8'));
let driver: Driver;

describe('given the C++ shortcut letter functions', { skip: skipNoCxx }, () => {
  before(() => (driver = buildDriver()));
  after(() => driver.dispose());

  for (const [text, plain, marked, underline] of vectors.mnemonic as string[][]) {
    it(`when ${JSON.stringify(text)} is converted, then plain, Windows and GTK forms match the vectors`, () => {
      assert.equal(driver.run('mnemonic', text), [plain, marked, underline].map((v) => `[${v}]\n`).join(''));
    });
  }
});

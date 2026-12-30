import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isRtl } from '../../src/i18n/direction.ts';
import { formatPrintf } from '../../src/i18n/format.ts';
import { languageName } from '../../src/i18n/names.ts';

const vectors = JSON.parse(readFileSync(new URL('../fixtures/i18n/vectors.json', import.meta.url), 'utf8'));

describe('given the shared direction vectors', () => {
  for (const [tag, expected] of vectors.direction as [string, boolean][]) {
    it(`when the tag is "${tag}", then right to left is ${expected}`, () => {
      assert.equal(isRtl(tag), expected);
    });
  }
});

describe('given the shared format vectors', () => {
  for (const v of vectors.format as { pattern: string; args: string[]; isolate: boolean; expected: string }[]) {
    it(`when formatting ${JSON.stringify(v.pattern)} with isolation ${v.isolate}, then the result matches`, () => {
      assert.equal(formatPrintf(v.pattern, v.args, v.isolate), v.expected);
    });
  }
});

describe('given a right-to-left language', () => {
  it('when its name is asked for, then it is in its own script', () => {
    assert.deepEqual(['ar', 'he', 'fa', 'ur'].map(languageName), ['العربية', 'עברית', 'فارسی', 'اردو']);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hasMnemonics, plainText } from '../../src/i18n/mnemonic.ts';
import { forgePlainText } from '../../src/dev/i18n-client.ts';

const vectors = JSON.parse(readFileSync(new URL('../fixtures/i18n/vectors.json', import.meta.url), 'utf8'));

describe('given the shared shortcut letter vectors', () => {
  for (const [text, plain] of vectors.mnemonic as string[][]) {
    it(`when ${JSON.stringify(text)} is shown without the mark, then it reads ${JSON.stringify(plain)}`, () => {
      assert.equal(plainText(text), plain);
      assert.equal(forgePlainText(text), plain);
    });
  }
});

describe('given the messages of an app', () => {
  it('when one marks a letter, then the app has mnemonics', () => {
    assert.equal(hasMnemonics([{ text: '&Back' }]), true);
    assert.equal(hasMnemonics([{ text: '%d file', plural: '%d &files' }]), true);
  });
  it('when an "&" only joins words, then the app is left as it is', () => {
    assert.equal(hasMnemonics([{ text: 'Save & quit' }, { text: 'R&' }]), false);
  });
});

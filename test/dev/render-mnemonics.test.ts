// The "&" that marks a shortcut letter never shows in the preview: on a button or a link the letter is underlined.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderPage } from '../../src/dev/render.ts';
import { forgeMarkText } from '../../src/dev/i18n-client.ts';
import { helloIr, node } from '../gen/helpers.ts';
import { stepsIr } from '../gen/native/steps-irs.ts';

describe('given texts that mark a shortcut letter', () => {
  it('when the marks are read, then the letter is set apart and "&&" stays one "&"', () => {
    const shown = (text: string) => forgeMarkText(text).replace('\u0001', '[').replace('\u0002', ']');
    assert.equal(shown('&Next'), '[N]ext');
    assert.equal(shown('Ava&nçar && &Sair'), 'Ava[n]çar & Sair');
    assert.equal(shown('次へ(&N)'), '次へ([N])');
    assert.equal(shown('Save & quit'), 'Save & quit');
  });
  it('when the preview is rendered, then buttons underline the letter, other texts just lose the mark and raw texts keep every "&"', () => {
    const ir = helloIr();
    ir.root.title = { kind: 'message', text: 'Cut && &paste' };
    ir.root.children = [
      node('button', 'next', { content: { kind: 'message', text: '&Next' } }),
      node('text', 'label', { content: { kind: 'message', text: '&Folder:' } }),
      node('button', 'kept', { content: { kind: 'literal', value: 'A&B' } }),
    ];
    const page = renderPage(ir);
    assert.match(page, /data-mnemonic[^>]*><u>N<\/u>ext<\/button>/);
    assert.match(page, />Folder:<\/div>/);
    assert.match(page, />A&amp;B<\/button>/);
    assert.match(page, /<title>Cut &amp; paste<\/title>/);
  });
});

describe('given a preview that follows the system theme', () => {
  it('when ?theme= is in the address, then that theme is forced', () => {
    const page = renderPage(helloIr());
    assert.match(page, /theme=\(light\|dark\)/);
    assert.match(page, /body\{[^}]*background:light-dark\(#f0f0f0,#202020\)/);
  });
});

describe('given an app with screens', () => {
  it('when ?all is in the address, then every screen shows, each with its size', () => {
    const page = renderPage(stepsIr());
    assert.match(page, /\[\?&\]all\(\[=&\]\|\$\)/);
  });
});

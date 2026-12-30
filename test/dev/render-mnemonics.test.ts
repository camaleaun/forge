// Before any language is chosen the preview shows the English texts: without the "&" that marks a shortcut letter.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderPage } from '../../src/dev/render.ts';
import { helloIr, node } from '../gen/helpers.ts';

describe('given buttons whose texts mark a shortcut letter', () => {
  it('when the preview is rendered, then translatable texts lose the mark and raw texts keep every "&"', () => {
    const ir = helloIr();
    ir.root.title = { kind: 'message', text: 'Cut && &paste' };
    ir.root.children = [
      node('button', 'next', { content: { kind: 'message', text: '&Next' } }),
      node('button', 'kept', { content: { kind: 'literal', value: 'A&B' } }),
    ];
    const page = renderPage(ir);
    assert.match(page, />Next<\/button>/);
    assert.match(page, />A&amp;B<\/button>/);
    assert.match(page, /<title>Cut &amp; paste<\/title>/);
  });
});

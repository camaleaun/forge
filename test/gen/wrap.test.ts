// white-space: normal wraps a <text> to the width it has; without it a text stays on one line, as before.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { PROPERTIES } from '../../src/css/properties.ts';
import { renderPage } from '../../src/dev/render.ts';
import { helloIr } from './helpers.ts';
import { wrapIr } from './native/resize-irs.ts';

const source = (target: string, ir = wrapIr()) => [...generateProject(ir, target, {}).values()].join('\n');

describe('given white-space on a text', () => {
  it('when the CSS is read, then normal and nowrap are accepted on <text> only', () => {
    assert.deepEqual(PROPERTIES['white-space'].kinds, ['text']);
    assert.equal(PROPERTIES['white-space'].parse('normal'), 'normal');
    assert.equal(PROPERTIES['white-space'].parse('nowrap'), 'nowrap');
    assert.equal(PROPERTIES['white-space'].parse('pre'), undefined);
  });
  it('when the projects are generated, then only that text is told to wrap', () => {
    assert.match(source('macos'), /w_t0 = \[NSTextField wrappingLabelWithString:/);
    assert.match(source('macos'), /w_t1 = \[NSTextField labelWithString:/);
    assert.match(source('linux'), /gtk_label_set_wrap\(GTK_LABEL\(w_t0\), TRUE\);/);
    assert.doesNotMatch(source('linux'), /set_wrap\(GTK_LABEL\(w_t1\)/);
    assert.match(source('windows'), /SIZE measure_t0\(/);
    assert.match(source('windows'), /wrapped_text_height\(h\[0\], [^;]*L"/);
    assert.doesNotMatch(source('windows'), /measure_t1/);
  });
  it('when no text asks for it, then nothing about wrapping is generated', () => {
    for (const target of ['macos', 'linux', 'windows']) assert.doesNotMatch(source(target, helloIr()), /wrappingLabel|set_wrap|wrapped_(text_)?height\(h/);
  });
  it('when the preview is rendered, then the text has the CSS as written', () => {
    assert.match(renderPage(wrapIr()), /white-space:normal/);
  });
});

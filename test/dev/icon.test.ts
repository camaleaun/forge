// The preview draws the icons as inline SVG written again from the parsed data: nothing of the file reaches the page.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderPage } from '../../src/dev/render.ts';
import { iconFromSvg } from '../../src/icon/vector.ts';
import { iconIr } from '../gen/icon-ir.ts';

const html = renderPage(iconIr());

describe('given an app with icons, when the preview renders it', () => {
  it('then <icon> is an inline SVG with its id, its CSS size and color', () => {
    const svg = html.match(/<svg id="icon_1"[^>]*>/)![0];
    assert.match(svg, /viewBox="0 0 24 24"/);
    assert.match(svg, /width="32" height="32"/);
    assert.match(svg, /style="width:32px;color:#ff0000ff[^"]*"/);
    assert.match(svg, /aria-hidden="true"/);
  });
  it('then a button holds the icon and its text apart, so a text change keeps the icon', () => {
    assert.match(html, /<button type="button" id="button_2" data-click="greet" data-icon-button[^>]*><svg [^>]*width="16" height="16"[^>]*>.*?<\/svg><span data-state="s0">Press the button<\/span><\/button>/);
  });
  it('then an icon-only button has no text element', () => {
    assert.match(html, /<button type="button" id="button_3"[^>]*><svg .*?<\/svg><\/button>/);
  });
  it('then paths, gradients, strokes and currentColor are drawn as SVG', () => {
    assert.match(html, /<path d="M2 2L22 2L22 22Z" fill="rgb\(0,0,255\)"/);
    assert.match(html, /fill="currentColor" fill-opacity="0.5" fill-rule="evenodd"/);
    assert.match(html, /fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="miter" stroke-miterlimit="4"/);
    const ids = [...html.matchAll(/<linearGradient id="(forge-gradient-\d+)" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="24">/g)].map((m) => m[1]);
    assert.ok(ids.length > 1 && new Set(ids).size === ids.length, 'every copy of an icon has its own gradient id');
    assert.match(html, /<stop offset="1" stop-color="rgb\(255,255,255\)" stop-opacity="0.5"\/>/);
  });
  it('then the data embedded for the script has no drawings', () => {
    const json = html.match(/id="forge-ir">(.*?)<\/script>/s)![1];
    assert.ok(!('icons' in JSON.parse(json)));
  });
});

describe('given an SVG file that carries markup and script', () => {
  it('when it is read for the preview, then it is refused: only geometry and paints can pass', () => {
    const hostile = '<svg viewBox="0 0 1 1" onload="alert(1)"><rect width="1" height="1"/></svg>';
    assert.throws(() => iconFromSvg(hostile, 'a.svg'), /unsupported attribute onload/);
  });
});

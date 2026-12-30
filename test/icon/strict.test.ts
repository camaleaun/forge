// The strict reading used for interface icons: whatever is not understood is an error with file:line:column.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseSvg } from '../../src/icon/svg.ts';

const strict = (source: string) => parseSvg(source, { file: 'icons/a.svg', strict: true });
const svg = (body: string, attrs = 'viewBox="0 0 24 24"') => `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${body}</svg>`;
const rect = '<rect width="4" height="4"/>';
const fails = (source: string, message: RegExp) =>
  assert.throws(() => strict(source), (error: Error) => {
    assert.match(error.message, /^icons\/a\.svg:\d+:\d+: /);
    assert.match(error.message, message);
    return true;
  });

describe('given an SVG read strictly, when it uses something dangerous', () => {
  it('then a DOCTYPE is rejected at its position', () => {
    assert.throws(() => strict(`<?xml version="1.0"?>\n<!DOCTYPE svg [<!ENTITY a SYSTEM "file:///etc/passwd">]>\n${svg(rect)}`), /^Error: icons\/a\.svg:2:1: DOCTYPE and entity declarations are not allowed/);
  });
  it('then an unknown entity is rejected', () => fails(svg('<path d="&a;"/>'), /unknown entity &a;/));
  it('then a reference to another file is rejected', () => {
    fails(svg('<rect width="4" height="4" fill="url(other.svg#a)"/>'), /external reference/);
    fails(svg('<rect width="4" height="4" fill="url(http://example.com/a#b)"/>'), /external reference/);
    fails(svg('<image href="a.png"/>'), /unsupported element <image>/);
    fails(svg('<linearGradient id="g" href="#h"/>'), /unsupported attribute href/);
  });
  it('then a processing instruction that is not the XML declaration is rejected', () => fails(`<?xml-stylesheet href="a.css"?>${svg(rect)}`, /processing instruction/));
  it('then a file that is too big is rejected', () => fails(svg(`<!--${'x'.repeat(262144)}-->`), /too large/));
  it('then a tree that is too deep is rejected', () => fails(svg(`${'<g>'.repeat(40)}${'</g>'.repeat(40)}`), /nested too deeply/));
  it('then too many path commands are rejected', () => fails(svg(`<path d="M0 0${' l1 1'.repeat(20001)}"/>`), /too many path commands/));
  it('then a number that is not finite or is absurdly large is rejected', () => {
    fails(svg('<path d="M0 0 L1e999 1"/>'), /out of range/);
    fails(svg('<rect x="1e9" width="4" height="4"/>'), /out of range/);
  });
});

describe('given an SVG read strictly, when something would be dropped in silence', () => {
  it('then loose text and CDATA are rejected, but title and desc may hold text', () => {
    fails(svg('hello'), /unexpected text/);
    fails(svg(`<![CDATA[x]]>`), /CDATA/);
    fails(`${svg(rect)}tail`, /unexpected text/);
    assert.equal(strict(svg(`<title>Play</title><desc>x</desc>${rect}`)).shapes.length, 1);
  });
  it('then a repeated attribute or id is rejected', () => {
    fails(svg('<rect width="4" width="5" height="4"/>'), /duplicate attribute width/);
    fails(svg('<rect id="a" width="4" height="4"/><rect id="a" width="4" height="4"/>'), /duplicate id "a"/);
  });
  it('then a second root and children of a shape are rejected', () => {
    fails(`${svg(rect)}<svg viewBox="0 0 1 1"/>`, /only one root element/);
    fails(svg('<rect width="4" height="4"><animate/></rect>'), /<rect> cannot have children/);
  });
  it('then negative sizes are rejected', () => {
    fails(svg('<rect width="-4" height="4"/>'), /width cannot be negative/);
    fails(svg('<circle r="-1"/>'), /r cannot be negative/);
    fails(svg('<rect width="4" height="4" stroke="#000" stroke-width="-1"/>'), /stroke-width cannot be negative/);
  });
  it('then preserveAspectRatio other than the default is rejected', () => {
    fails(svg(rect, 'viewBox="0 0 24 24" preserveAspectRatio="none"'), /preserveAspectRatio/);
    assert.ok(strict(svg(rect, 'viewBox="0 0 24 24" preserveAspectRatio="xMidYMid meet"')));
  });
  it('then group opacity over more than one paint is rejected', () => {
    fails(svg(`<g opacity="0.5">${rect}${rect}</g>`), /opacity over more than one paint/);
    fails(svg('<rect width="4" height="4" stroke="#000" opacity="0.5"/>'), /opacity over more than one paint/);
    assert.equal(strict(svg(`<g opacity="0.5">${rect}</g>`)).shapes[0].opacity, 0.5);
    assert.equal(strict(svg(`<g fill-opacity="0.5">${rect}${rect}</g>`)).shapes.length, 2);
  });
  it('then an unsupported feature names itself', () => {
    fails(svg('<radialGradient id="r"><stop/><stop offset="1"/></radialGradient>'), /radialGradient/);
    fails(svg('<line x2="1"/>'), /unsupported element <line>/);
    fails(svg('<rect width="4" height="4" stroke-dasharray="1"/>'), /unsupported attribute stroke-dasharray/);
  });
});

describe('given an SVG read strictly, when it uses the interface icon features', () => {
  it('then currentColor paints follow the app, keeping their opacity', () => {
    const [shape] = strict(svg('<rect width="4" height="4" fill="currentColor" fill-opacity="0.5"/>')).shapes;
    assert.deepEqual(shape.fill, { type: 'current' });
    assert.equal(shape.fillOpacity, 0.5);
  });
  it('then the root may set the paint that shapes inherit', () => {
    const [shape] = strict(svg(rect, 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-miterlimit="7"')).shapes;
    assert.deepEqual([shape.fill.type, shape.stroke.type, shape.strokeWidth, shape.miterLimit], ['none', 'current', 2, 7]);
  });
  it('then #rgba and #rrggbbaa colors are read', () => {
    const [a, b] = strict(svg('<rect width="4" height="4" fill="#f008"/><rect width="4" height="4" fill="#00ff0080"/>')).shapes;
    assert.deepEqual(a.fill, { type: 'color', color: [255, 0, 0, 136 / 255] });
    assert.deepEqual(b.fill, { type: 'color', color: [0, 255, 0, 128 / 255] });
  });
  it('then skewX and skewY are read', () => {
    const [a, b] = strict(svg('<rect width="4" height="4" transform="skewX(45)"/><rect width="4" height="4" transform="skewY(45)"/>')).shapes;
    assert.ok(Math.abs(a.matrix[2] - 1) < 1e-9);
    assert.ok(Math.abs(b.matrix[1] - 1) < 1e-9);
  });
  it('then gradientTransform is kept with the gradient', () => {
    const [shape] = strict(svg('<defs><linearGradient id="g" gradientTransform="rotate(90)"><stop/><stop offset="1" stop-color="#fff"/></linearGradient></defs><rect width="4" height="4" fill="url(#g)"/>')).shapes;
    assert.equal(shape.fill.type, 'linear');
    assert.ok(shape.fill.type === 'linear' && Math.abs(shape.fill.transform![1] - 1) < 1e-9);
  });
});

describe('given the app icon reading (not strict), then published icons keep working', () => {
  it('when a file has a DOCTYPE, then it is still skipped', () => {
    assert.equal(parseSvg(`<!DOCTYPE svg>${svg(rect)}`).shapes.length, 1);
  });
});

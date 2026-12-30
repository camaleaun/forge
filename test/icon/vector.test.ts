// From an SVG to the flat form the targets draw: absolute coordinates, move/line/cubic/close, resolved paints.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { iconFromSvg } from '../../src/icon/vector.ts';

const svg = (body: string, attrs = 'viewBox="0 0 24 24"') => `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${body}</svg>`;
const icon = (body: string, attrs?: string) => iconFromSvg(svg(body, attrs), 'icons/a.svg');
const gradient = (attrs: string, w = 10, h = 10) =>
  icon(`<defs><linearGradient id="g" ${attrs}><stop stop-color="#000"/><stop offset="1" stop-color="#fff" stop-opacity="0.5"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/>`).paths[0].paint;
const line = (paint: ReturnType<typeof gradient>) => (paint.type === 'linear' ? [paint.x1, paint.y1, paint.x2, paint.y2] : []);

describe('given an icon, when it is flattened', () => {
  it('then coordinates are absolute, relative to the viewBox origin, with transforms applied', () => {
    const [path] = icon('<path d="M 11 12 h 4 v 4 z" transform="translate(1 1)"/>', 'viewBox="10 10 20 30"').paths;
    assert.equal(path.commands, 'MLLZ');
    assert.deepEqual(path.points, [2, 3, 6, 3, 6, 7]);
    const whole = icon('<rect width="1" height="1"/>', 'viewBox="10 10 20 30"');
    assert.deepEqual([whole.width, whole.height], [20, 30]);
  });
  it('then an open path has no close and a fill rule is kept', () => {
    const [path] = icon('<path fill-rule="evenodd" d="M1 1 L2 2 C 3 3 4 4 5 5"/>').paths;
    assert.equal(path.commands, 'MLC');
    assert.equal(path.evenodd, true);
  });
  it('then every opacity ends up in the color', () => {
    const [path] = icon('<g opacity="0.5"><rect width="4" height="4" fill="#ff0000" fill-opacity="0.5"/></g>').paths;
    assert.deepEqual(path.paint, { type: 'color', color: [255, 0, 0, 0.25] });
  });
  it('then currentColor keeps only its opacity', () => {
    assert.deepEqual(icon('<rect width="4" height="4" fill="currentColor" opacity="0.5"/>').paths[0].paint, { type: 'current', alpha: 0.5 });
  });
  it('then a fill and a stroke become two paths, the stroke with its scaled width', () => {
    const paths = icon('<g transform="scale(2)"><rect width="4" height="4" stroke="#000" stroke-width="1.5" stroke-linecap="round"/></g>').paths;
    assert.equal(paths.length, 2);
    assert.equal(paths[0].stroke, undefined);
    assert.deepEqual(paths[1].stroke, { width: 3, miter: 4, cap: 'round', join: 'miter' });
  });
  it('then nothing that is invisible is kept', () => {
    assert.equal(icon('<rect width="4" height="4" fill="none"/><rect width="4" height="4" fill="transparent"/><rect width="0" height="4"/>').paths.length, 0);
  });
  it('then a stroke that the transform would distort is an error with its position', () => {
    assert.throws(() => icon('<rect width="4" height="4" stroke="#000" transform="scale(2 1)"/>'), /^Error: icons\/a\.svg:1:\d+: a stroke cannot be scaled unevenly or skewed/);
  });
});

describe('given a gradient, when it is resolved', () => {
  it('then bounding box units become coordinates and stop opacity stays in the stop', () => {
    const paint = gradient('x1="0" y1="0" x2="0" y2="1"', 10, 20);
    assert.deepEqual(line(paint), [0, 0, 0, 20]);
    assert.ok(paint.type === 'linear');
    assert.deepEqual(paint.stops, [{ offset: 0, color: [0, 0, 0, 1] }, { offset: 1, color: [255, 255, 255, 0.5] }]);
  });
  it('then a diagonal gradient over a box that is not square keeps the slant of its bands', () => {
    // In the unit square the bands run along (-1, 1); in a 20x10 box along (-20, 10), and the end lies on their normal.
    assert.deepEqual(line(gradient('x1="0" y1="0" x2="1" y2="1"', 20, 10)), [0, 0, 8, 16]);
  });
  it('then userSpaceOnUse and gradientTransform are applied', () => {
    assert.deepEqual(line(gradient('gradientUnits="userSpaceOnUse" x1="1" y1="0" x2="5" y2="0" gradientTransform="rotate(90)"')), [0, 1, 0, 5]);
  });
  it('then a gradient of no length paints its last color', () => {
    assert.deepEqual(gradient('x1="0" y1="0" x2="0" y2="0"'), { type: 'color', color: [255, 255, 255, 0.5] });
  });
});

describe('given arcs that expand past what the app can hold', () => {
  it('when it is flattened, then it is an error', () => {
    const arcs = ' 1 1 0 11 0 1'.repeat(17000);
    assert.throws(() => icon(`<path d="M0 0a${arcs}"/>`), /^Error: icons\/a\.svg:1:1: a shape has too many segments/);
  });
});

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseCss } from '../../src/css/parse.ts';
import { resolveStyle } from '../../src/css/resolve.ts';

const resolve = (css: string, kind: 'view' | 'text' = 'view', classes: string[] = []) => {
  const parsed = parseCss(css, 'App.css');
  assert.deepEqual(parsed.errors, []);
  return resolveStyle(kind, { classes }, parsed.rules, 'App.css');
};
const q = { maxWidth: 500 };
const media = (body: string) => `@media (max-width: 500px) { ${body} }`;

describe('given logical text-align values', () => {
  for (const value of ['start', 'end', 'left', 'center', 'right']) {
    it(`when text-align is ${value}, then it is kept as written`, () => {
      assert.equal(resolve(`text { text-align: ${value} }`, 'text').style.textAlign, value);
    });
  }
});

// style.padding is the padding of a left-to-right window, style.paddingRtl (only when it differs) of a right-to-left one.
describe('given logical padding', () => {
  const both = (css: string) => {
    const { style } = resolve(css);
    return [style.padding, style.paddingRtl];
  };
  it('when padding-inline has one value, then both sides get it and direction does not matter', () => {
    assert.deepEqual(both('view { padding-inline: 8px }'), [[0, 8, 0, 8], undefined]);
  });
  it('when padding-inline has two values, then they are start and end', () => {
    assert.deepEqual(both('view { padding-inline: 4px 12px }'), [[0, 12, 0, 4], [0, 4, 0, 12]]);
  });
  it('when padding-block has two values, then they are top and bottom in both directions', () => {
    assert.deepEqual(both('view { padding-block: 1px 2px }'), [[1, 0, 2, 0], undefined]);
  });
  it('when the longhands are used, then start and end follow the direction', () => {
    assert.deepEqual(both('view { padding-inline-start: 6px; padding-block-end: 3px }'), [[0, 0, 3, 6], [0, 6, 3, 0]]);
    assert.deepEqual(both('view { padding-inline-end: 6px; padding-block-start: 3px }'), [[3, 6, 0, 0], [3, 0, 0, 6]]);
  });
  it('when the 4-value shorthand is used, then left and right stay physical', () => {
    assert.deepEqual(both('view { padding: 1px 2px 3px 4px }'), [[1, 2, 3, 4], undefined]);
  });
  it('when a logical longhand follows the shorthand, then it wins on the side it names in each direction', () => {
    assert.deepEqual(both('view { padding: 10px; padding-inline-start: 2px }'), [[10, 10, 10, 2], [10, 2, 10, 10]]);
  });
  it('when the shorthand follows a logical longhand, then it replaces it', () => {
    assert.deepEqual(both('view { padding-inline-start: 2px; padding: 10px }'), [[10, 10, 10, 10], undefined]);
  });
  it('when a more specific physical rule meets a logical one, then the cascade is per physical side', () => {
    const { style } = resolve('.a { padding: 0 0 0 5px }\nview { padding-inline-start: 9px }', 'view', ['a']);
    assert.deepEqual([style.padding, style.paddingRtl], [[0, 0, 0, 5], undefined]);
  });
});

describe('given logical padding inside @media', () => {
  it('when a variant sets only the start side, then the other sides are left unset (-1)', () => {
    const { variants } = resolve(`view { padding: 10px }\n${media('view { padding-inline-start: 2px }')}`);
    assert.deepEqual(variants, [{ query: q, style: { padding: [-1, -1, -1, 2], paddingRtl: [-1, 2, -1, -1] } }]);
  });
  it('when a variant sets the shorthand, then it replaces every side and has no right-to-left copy', () => {
    const { variants } = resolve(`view { padding-inline-start: 4px }\n${media('view { padding: 1px }')}`);
    assert.deepEqual(variants, [{ query: q, style: { padding: [1, 1, 1, 1] } }]);
  });
  it('when a later base rule sets a logical side, then the variant leaves out that side in each direction', () => {
    const { variants } = resolve(`${media('view { padding: 1px }')}\nview { padding-inline-start: 7px }`);
    assert.deepEqual(variants, [{ query: q, style: { padding: [1, 1, 1, -1], paddingRtl: [1, -1, 1, 1] } }]);
  });
  it('when two rules share a query, then their sides add up', () => {
    const { variants } = resolve(`${media('view { padding-inline-start: 2px }')}\n${media('view { padding-block: 3px }')}`);
    assert.deepEqual(variants, [{ query: q, style: { padding: [3, -1, 3, 2], paddingRtl: [3, 2, 3, -1] } }]);
  });
  it('when a later base shorthand beats every side, then there is no variant', () => {
    assert.deepEqual(resolve(`${media('view { padding-inline: 2px }')}\nview { padding: 7px }`).variants, []);
  });
});

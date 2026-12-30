import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderPage } from '../../src/dev/render.ts';
import { helloIr } from './helpers.ts';

const mediaBlock = (html: string) => html.match(/<style id="forge-media">([^<]*)<\/style>/)?.[1];
const rtl = ':where([dir="rtl"])';
const ltr = ':where(html:not([dir="rtl"]))';

describe('given logical CSS in the preview', () => {
  it('when text-align is start or end, then it is that CSS keyword (not the flexbox one)', () => {
    for (const value of ['start', 'end']) {
      const ir = helloIr();
      ir.root.children[0].style = { textAlign: value };
      assert.ok(renderPage(ir).includes(`style="text-align:${value}"`));
    }
  });
  it('when padding differs by direction, then the right-to-left one is a rule for dir=rtl', () => {
    const ir = helloIr();
    ir.root.style = { padding: [1, 2, 3, 4], paddingRtl: [1, 4, 3, 2] };
    const html = renderPage(ir);
    assert.ok(html.includes('padding:1px 2px 3px 4px'));
    assert.ok(!html.includes('padding-rtl:'));
    assert.equal(mediaBlock(html), `${rtl} #${ir.root.id}{padding:1px 4px 3px 2px!important}`);
  });
  it('when a variant sets only some sides, then only those are written, per direction, after the base rule', () => {
    const ir = helloIr();
    const id = ir.root.id;
    ir.root.style = { padding: [0, 0, 0, 4], paddingRtl: [0, 4, 0, 0] };
    ir.root.variants = [{ query: { maxWidth: 500 }, style: { padding: [-1, -1, -1, 2], paddingRtl: [-1, 2, -1, -1] } }];
    assert.equal(
      mediaBlock(renderPage(ir)),
      `${rtl} #${id}{padding:0px 4px 0px 0px!important}` +
        `@media (max-width:500px){${ltr} #${id}{padding-left:2px!important}}` +
        `@media (max-width:500px){${rtl} #${id}{padding-right:2px!important}}`,
    );
  });
  it('when a variant sets every side and the base differs by direction, then the variant wins in both', () => {
    const ir = helloIr();
    const id = ir.root.id;
    ir.root.style = { padding: [0, 0, 0, 4], paddingRtl: [0, 4, 0, 0] };
    ir.root.variants = [{ query: { maxWidth: 500 }, style: { padding: [1, 1, 1, 1] } }];
    assert.equal(
      mediaBlock(renderPage(ir)),
      `${rtl} #${id}{padding:0px 4px 0px 0px!important}` +
        `@media (max-width:500px){${ltr} #${id}{padding:1px 1px 1px 1px!important}}` +
        `@media (max-width:500px){${rtl} #${id}{padding:1px 1px 1px 1px!important}}`,
    );
  });
  it('when such a variant also sets other properties, then those are for both directions', () => {
    const ir = helloIr();
    const id = ir.root.id;
    ir.root.style = { padding: [0, 0, 0, 4], paddingRtl: [0, 4, 0, 0] };
    ir.root.variants = [{ query: { maxWidth: 500 }, style: { gap: 2, padding: [-1, -1, -1, 2], paddingRtl: [-1, 2, -1, -1] } }];
    assert.ok(mediaBlock(renderPage(ir))!.includes(`@media (max-width:500px){#${id}{gap:2px!important}}@media (max-width:500px){${ltr} #${id}{padding-left:2px!important}}`));
  });
});

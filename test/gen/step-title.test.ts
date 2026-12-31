// <step title="…">: the window takes the title of the screen it shows.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { renderPage } from '../../src/dev/render.ts';
import { stepsIr } from './native/steps-irs.ts';
import type { Ir } from '../../src/ir/types.ts';

// The first screen has a title of its own; the second takes the window's.
function titled(): Ir {
  const ir = stepsIr();
  ir.root.title = { kind: 'literal', value: 'Setup' };
  ir.root.children[0].children[0].title = { kind: 'literal', value: 'Language' };
  return ir;
}
const source = (target: string, ir: Ir) => [...generateProject(ir, target, {}).values()].join('\n');

describe('given steps with titles', () => {
  it('when the projects are generated, then every screen gets its title, or the window title', () => {
    for (const target of ['macos', 'linux']) {
      assert.match(source(target, titled()), /g_surface\.page_title\(\w+, "Language"\);/);
      assert.match(source(target, titled()), /g_surface\.page_title\(\w+, "Setup"\);/);
    }
    assert.match(source('windows', titled()), /case 0: put_text\(g_window, "Language"\); break;/);
    assert.match(source('windows', titled()), /case 1: put_text\(g_window, "Setup"\); break;/);
  });
  it('when no screen has a title, then nothing about them is generated', () => {
    for (const target of ['macos', 'linux']) assert.doesNotMatch(source(target, stepsIr()), /page_title/);
    assert.doesNotMatch(source('windows', stepsIr()), /retitle/);
  });
  it('when the preview is rendered, then each screen carries its title and the first one is the page title', () => {
    const page = renderPage(titled());
    assert.match(page, /<title>Language<\/title>/);
    assert.match(page, /data-step="first"/);
  });
});

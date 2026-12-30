import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { RUNTIME_DIR, generateProject } from '../../src/gen/index.ts';
import { helloI18nIr, helloI18nOptions } from './helpers.ts';
import { failedIr } from './native/i18n-app.ts';
import type { Ir } from '../../src/ir/types.ts';

// Without language packs there is no language choice to show.
function packless(node: Ir['root']): Ir['root'] {
  return { ...node, children: node.children.filter((child) => child.kind !== 'select' && child.kind !== 'progress').map(packless) };
}
const sources = (target: string, i18n = true) => {
  const ir = failedIr();
  return [...generateProject(i18n ? ir : { ...ir, root: packless(ir.root) }, target, i18n ? { i18n: helloI18nOptions() } : {}).values()].join('\n');
};

describe('given a view shown when the language download fails', () => {
  for (const [target, show] of [['macos', /add_failed_view\(w_\w+\)/], ['linux', /add_failed_view\(w_\w+\)/], ['windows', /add_failed_view\(w_\w+\)/]] as const) {
    it(`when the ${target} project is generated, then the view follows the loader and the buttons call it`, () => {
      const text = sources(target);
      assert.match(text, show);
      // The Windows surface is a runtime file; the others are generated.
      assert.match(target === 'windows' ? readFileSync(join(RUNTIME_DIR, 'win_surface.hpp'), 'utf8') : text, /download_failed\(\)/);
      assert.match(text, /retry_download\(\);/);
      assert.match(text, /choose_language\("en"\);/);
    });
    it(`when the ${target} project has no language pack, then the view is just hidden`, () => {
      const text = sources(target, false);
      assert.doesNotMatch(text, /add_failed_view|retry_download/);
      assert.match(text, /setHidden:YES|gtk_widget_set_visible\(w_\w+, FALSE\)|set_visible\(w_\w+, false\)/);
    });
  }
  it('when an app has no such view, then its sources do not change', () => {
    for (const target of ['macos', 'linux', 'windows'])
      assert.doesNotMatch([...generateProject(helloI18nIr(), target, { i18n: helloI18nOptions() }).values()].join('\n'), /add_failed_view|download_failed/);
  });
});

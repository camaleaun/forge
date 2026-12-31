// when="language-downloading": shown only while the chosen language is being fetched.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { renderPage } from '../../src/dev/render.ts';
import { helloI18nIr, helloI18nOptions, node } from './helpers.ts';

function ir() {
  const app = helloI18nIr();
  app.root.children.push(node('text', 'fetching', { when: 'language-downloading', content: { kind: 'message', text: 'Greet' } }));
  return app;
}

describe('given an element shown only while the language downloads', () => {
  it('when the projects are generated, then each window hides it until a download runs', () => {
    const windows = generateProject(ir(), 'windows', { i18n: helloI18nOptions() }).get('ui_windows.cpp') as string;
    assert.match(windows, /if \(on_fetching != downloading\)/);
    assert.match(windows, /ShowWindow\(h\[\d+\], on_fetching \? SW_SHOWNA : SW_HIDE\);/);
    assert.doesNotMatch(windows, /download_failed\(\)/);
    for (const target of ['macos', 'linux']) {
      const source = [...generateProject(ir(), target, { i18n: helloI18nOptions() }).values()].join('\n');
      assert.match(source, /g_surface\.add_downloading_view\(w_fetching\);/, target);
      assert.doesNotMatch(source, /add_failed_view\(w_fetching\)/, target);
    }
    for (const target of ['macos', 'linux']) {
      const source = [...generateProject(ir(), target, { i18n: helloI18nOptions() }).values()].join('\n');
      assert.match(source, /for \((NSView\*|GtkWidget\*) view : fetching_\)/, target);
    }
  });
  it('when the preview is rendered, then it is hidden and the script shows it with the download bar', () => {
    const page = renderPage(ir(), { languages: ['pt-BR'] });
    assert.match(page, /id="fetching" data-language-downloading hidden/);
    assert.match(page, /all\('\[data-language-downloading\]'\)/);
  });
});

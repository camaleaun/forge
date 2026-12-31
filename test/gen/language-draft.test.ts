// A language chosen in a second window that keeps its changes: closing without saving puts the old one back.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { helloI18nOptions } from './helpers.ts';
import { draftIr } from './native/draft-ir.ts';

const file = (target: string, name: string) => generateProject(draftIr(), target, { i18n: helloI18nOptions() }).get(name) as string;

describe('given a window that keeps its changes and chooses a language', () => {
  it('when it is opened, then it remembers the language it found', () => {
    assert.match(file('macos', 'ui_window_prefs.mm'), /if \(!g_shown \|\| !\[g_shown isVisible\]\) g_before = g_picked = stored_language\(\);/);
    assert.match(file('linux', 'ui_window_prefs.cpp'), /if \(!g_shown \|\| !gtk_widget_get_visible\(g_shown\)\) g_before = g_picked = stored_language\(\);/);
  });
  it('when a language is chosen, then it counts as unsaved', () => {
    for (const [target, name] of [['macos', 'ui_window_prefs.mm'], ['linux', 'ui_window_prefs.cpp']]) {
      const code = file(target, name);
      assert.match(code, /g_picked = [^\n]+;\n +choose_language\(g_picked\);\n +sync_flags\(\);/, target);
      assert.match(code, /\|\| g_picked != g_before;/, target);
    }
  });
  it('when it closes without saving, then the old language comes back, and saving keeps the new one', () => {
    for (const [target, name] of [['macos', 'ui_window_prefs.mm'], ['linux', 'ui_window_prefs.cpp']]) {
      const code = file(target, name);
      assert.match(code, /void drop_language\(\) \{\n  if \(g_picked == g_before\) return;\n  g_picked = g_before;\n  choose_language\(g_before\);\n\}/, target);
      assert.match(code, target === 'macos' ? /NSWindowWillCloseNotification object:window[^\n]*drop_language\(\);/ : /"hide", G_CALLBACK[^\n]*drop_language\(\);/, target);
      assert.match(code, /g_before = g_picked;[\s\S]{0,80}save_and_tell\(\);|save_and_tell\(\);\n +g_before = g_picked;/, target);
    }
  });
});

describe('given such a window on Windows', () => {
  const code = () => file('windows', 'ui_window_prefs.cpp');
  it('when it is opened, then it remembers the language it found', () => {
    assert.match(code(), /if \(!g_window \|\| !IsWindowVisible\(g_window\)\) g_before = g_picked = stored_language\(\);/);
  });
  it('when a language is chosen, then it counts as unsaved', () => {
    assert.match(code(), /g_picked = [^\n]+;\n +choose_language\(g_picked\);\n +sync_flags\(\);/);
    assert.match(code(), /bool differs\(\) \{[^}]*g_base[\s\S]*?return g_picked != g_before;\n\}/);
  });
  it('when it closes without saving, then the old language comes back, and saving keeps the new one', () => {
    assert.match(code(), /void drop_language\(\) \{\n  if \(g_picked == g_before\) return;\n  g_picked = g_before;\n  choose_language\(g_before\);\n\}/);
    assert.match(code(), /case WM_CLOSE:\n +drop_language\(\);/);
    assert.match(code(), /save_and_tell\(\);\n? +g_before = g_picked;/);
  });
});

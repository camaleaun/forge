// The states of the app in a window written as tables: each window holds those it shows, not all of them.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { fieldsIr } from './native/fields-ir.ts';
import { optionsFor } from './native/i18n-app.ts';

// The window of fields.ts, with a state before the others that it never shows.
function ir() {
  const app = fieldsIr();
  app.states.unshift({ id: 'other', initial: { kind: 'literal', value: 'elsewhere' } });
  return app;
}
const window = (windowsTables: boolean) => generateProject(ir(), 'windows', { appId: 'dev.forge.states', i18n: optionsFor(), windowsTables }).get('ui_windows.cpp') as string;

describe('given a Windows window written as tables and states it does not all show', () => {
  it('when it is generated, then it holds only those it shows, in their own places', () => {
    const code = window(true);
    const shown = ir().states.length - 1;
    assert.match(code, new RegExp(`Text g_states\\[${shown}\\];`));
    assert.match(code, new RegExp(`std::string g_typed\\[${shown}\\];`));
    assert.doesNotMatch(code, /g_states\[static_cast<std::size_t>\(StateId::/);
    assert.match(code, /on_typed\(\d+, h\[\d+\]\)/);
  });
  it('when its texts are shown, then the loops that show them are the shared ones', () => {
    assert.match(window(true), /changed \|= show_texts\(h, shown_texts, \d+, g_states\);/);
    assert.doesNotMatch(window(true), /for \(const auto& item : shown_texts\)|Text filled\(/);
  });
  it('when one is typed, and when the fonts are set, then the shared code does it', () => {
    assert.match(window(true), /take_typed\(field, g_typed\[at\], g_states\[at\], false\);/);
    assert.match(window(true), /set_fonts\(h, fonts, kFonts, \d+\);/);
    assert.match(window(false), /g_typed\[at\] = utf8_of\(field\);/);
  });
  it('when an action sets one, then only the place of a shown one takes it', () => {
    assert.match(window(true), /kHeld\[\] = \{StateId::\w+(, StateId::\w+)*\};/);
    assert.doesNotMatch(window(true), /kHeld\[\] = \{[^}]*StateId::other/);
  });
  it('when the window is written out, then it keeps a place for every state, as before', () => {
    assert.match(window(false), new RegExp(`Text g_states\\[${ir().states.length}\\];`));
  });
});

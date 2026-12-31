// A window that keeps its changes and has only a language list: what it draws back on Cancel is declared too.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { draftIr } from './native/draft-ir.ts';
import { helloI18nOptions } from './helpers.ts';

describe('given a second window with a language list, Apply and no check box, radio or number', () => {
  const ir = draftIr();
  delete ir.windows![0].root.children.find((child) => child.id === 'apply_9')!.enabledBy;
  const code = generateProject(ir, 'windows', { i18n: helloI18nOptions() }).get('ui_window_prefs.cpp') as string;
  it('when it is generated, then the languages it compares are declared and so is what follows them', () => {
    assert.match(code, /g_before = g_picked = stored_language\(\);/);
    assert.match(code, /std::string g_before, g_picked;/);
    assert.match(code, /void sync_flags\(\) \{/);
    assert.match(code, /bool g_flags\[/);
  });
});

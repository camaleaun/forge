// The window written for a Windows app carries only what that app uses, @media included.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import type { I18nGenOptions } from '../../src/gen/i18n-options.ts';
import type { Ir } from '../../src/ir/types.ts';
import { helloI18nIr, helloI18nOptions, helloIr } from './helpers.ts';
import { FEATURE_APPS } from './native/win-features.ts';

const window = (ir: Ir, i18n?: I18nGenOptions): string => generateProject(ir, 'windows', i18n ? { i18n } : {}).get('ui_windows.cpp') as string;

// What shows that the window carries a feature.
const MARKS: Record<string, RegExp> = {
  progress: /PROGRESS_CLASSW/,
  steps: /g_step/,
  select: /COMBOBOX/,
  menu: /CreateMenu/,
  'drawn buttons': /draw_button/,
  '@media rules': /g_vw/,
  backgrounds: /fill_round/,
  growing: /growing_/,
  justify: /\(free_\w+( \/ 2)?\)|between_/,
  wrapping: /SIZE measure_\w+\(\[\[maybe_unused\]\] int/,
  links: /look\.link|ShellExecute/,
};

describe('given the window of a Windows app', () => {
  it('when the app is the smallest one, then it carries none of the features', () => {
    for (const [feature, mark] of Object.entries(MARKS)) assert.doesNotMatch(window(helloIr()), mark, feature);
  });

  it('when nothing looks at where a box starts its children, then no variable is left unused', () => {
    for (const [, ir] of FEATURE_APPS) {
      const source = window(ir());
      for (const [, name] of source.matchAll(/int (at_\w+) = /g)) assert.ok(source.split(new RegExp(`\\b${name}\\b`)).length > 2, `${name} is unused`);
    }
  });

  for (const [name, ir, features] of FEATURE_APPS) {
    it(`when the app has ${name}, then its window has ${features.join(' and ')} and nothing else`, () => {
      const source = window(ir());
      for (const [feature, mark] of Object.entries(MARKS)) {
        if (features.includes(feature)) assert.match(source, mark, feature);
        else assert.doesNotMatch(source, mark, feature);
      }
    });
  }

  // Mirrored places depend on the width of the window, even where nothing stretches or grows.
  it('when a right-to-left window has nothing that looks at its size, then it still reads it and follows it', () => {
    const ir = helloIr();
    ir.root.style = { ...ir.root.style, alignItems: 'start' };
    const source = window(ir, helloI18nOptions({ packs: [{ tag: 'ar', file: 'hello-0.1.0-ar.lang', sha256: 'ab'.repeat(32), size: 1 }] }));
    assert.match(source, /g_width = area\.right;/);
    assert.match(source, /RECT area;\n  GetClientRect\(g_window, &area\);/);
    assert.match(source, /case WM_SIZE:/);
  });

  it('when the app has language packs, then the dropdown, the menu and the download bar are what it shows', () => {
    const source = window(helloI18nIr(), helloI18nOptions());
    for (const feature of ['select', 'progress', 'menu']) assert.match(source, MARKS[feature], feature);
    assert.doesNotMatch(window(helloI18nIr(), helloI18nOptions({ menu: false })), MARKS.menu);
  });
});

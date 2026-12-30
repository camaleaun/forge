// The smallest Windows program: an app without language packs brings no C++ containers, strings or `operator new`
// (with them comes the whole exception machinery of the C++ library, about 8 KB).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RUNTIME_DIR } from '../../src/gen/index.ts';
import { generateCliRouter } from '../../src/gen/cli-router.ts';
import { generateWindowsUi } from '../../src/gen/windows.ts';
import { helloI18nIr, helloI18nOptions, helloIr, variantsIr } from './helpers.ts';

// The source without comments and without what only apps with language packs compile.
function withoutPacks(source: string): string {
  const kept: string[] = [];
  const skipping: boolean[] = [];
  for (const line of source.split('\n')) {
    const open = /^\s*#\s*if(n?def)?\s+(.*)$/.exec(line);
    if (open) skipping.push(open[1] !== 'ndef' && /FORGE_(I18N|RTL)\b/.test(open[2]));
    else if (/^\s*#\s*else/.test(line)) skipping.push(!skipping.pop());
    else if (/^\s*#\s*endif/.test(line)) skipping.pop();
    else if (!skipping.includes(true)) kept.push(line.replace(/\/\/.*$/, ''));
  }
  return kept.join('\n');
}

describe('given the Windows runtime of an app without language packs', () => {
  for (const name of ['win_ui.hpp', 'win_ui.cpp', 'win_surface.hpp']) {
    it(`when ${name} is compiled, then it uses no std container or string and never calls operator new`, () => {
      const code = withoutPacks(readFileSync(join(RUNTIME_DIR, name), 'utf8'));
      assert.doesNotMatch(code, /std::(w?string|vector|unique_ptr|make_unique|function)\b|#include <(string|vector|memory|functional)>/);
      assert.doesNotMatch(code, /(?<!::)\bnew\s+[A-Za-z_]/);
    });
  }
  it('when the layout engine is compiled, then its trees need no std container', () => {
    assert.doesNotMatch(readFileSync(join(RUNTIME_DIR, 'win_layout.hpp'), 'utf8'), /std::vector|#include <vector>/);
  });
});

describe('given the generated window of any app', () => {
  it('when generating, then its widgets live in static memory with room for exactly them', () => {
    assert.match(generateWindowsUi(helloIr()), /^WidgetMemory<3> g_widgets;\nWindow g_window\(g_widgets\);$/m);
    assert.match(generateWindowsUi(helloI18nIr(), helloI18nOptions()), /^WidgetMemory<5> g_widgets;\nWindow g_window\(g_widgets\);$/m);
  });
  // std::string_view compares through memcmp, which on arm64 the C runtime links as 1.6 KB of code.
  it('when the command line is generated, then it compares with strcmp and no std string', () => {
    const source = generateCliRouter(helloIr());
    assert.doesNotMatch(source, /std::(w?string|string_view)\b|<string(_view)?>/);
    assert.match(source, /if \(std::strcmp\(arg, "--version"\) == 0\)/);
  });
  it('when a widget has @media variants, then they are a static table', () => {
    const source = generateWindowsUi(variantsIr());
    assert.match(source, /^  static const Variant v_window_0\[\] = \{\n      \{kAuto, 500, /m);
    assert.match(source, /^  w_window_0->variants = v_window_0;$/m);
  });
});

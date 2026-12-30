// Shortcut letters in the generated sources: an app without any mark generates the same files as before.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { englishIr } from '../../src/ir/text.ts';
import { helloI18nIr, helloI18nOptions } from './helpers.ts';
import type { Ir } from '../../src/ir/types.ts';

const MARKED = '&Greet';
function markedIr(): Ir {
  const ir = JSON.parse(JSON.stringify(helloI18nIr()).replaceAll('"Greet"', JSON.stringify(MARKED))) as Ir;
  return ir;
}
// Without language packs there is no language choice to show.
function packless(node: Ir['root']): Ir['root'] {
  return { ...node, children: node.children.filter((child) => child.kind !== 'select' && child.kind !== 'progress').map(packless) };
}
const options = () => ({ i18n: helloI18nOptions() });
const file = (ir: Ir, target: string, name: string, opts = options()) => String(generateProject(ir, target, opts).get(name));

describe('given a translatable text that marks a shortcut letter', () => {
  for (const target of ['macos', 'linux', 'windows']) {
    it(`when the ${target} project is generated, then FORGE_MNEMONICS is defined only for that app`, () => {
      assert.match(file(markedIr(), target, 'CMakeLists.txt'), /FORGE_MNEMONICS/);
      assert.doesNotMatch(file(helloI18nIr(), target, 'CMakeLists.txt'), /FORGE_MNEMONICS/);
    });
  }
  it('when the GTK surface refreshes a button, then the mark becomes an underline', () => {
    const source = file(markedIr(), 'linux', 'ui_linux.cpp');
    assert.match(source, /gtk_button_set_use_underline/);
    assert.match(source, /underline_mnemonic\(render_marked\(text\)\)/);
  });
  it('when there are no language packs, then the English texts lose the mark', () => {
    for (const target of ['macos', 'linux', 'windows']) {
      const sources = [...generateProject({ ...markedIr(), root: packless(markedIr().root) }, target, {}).values()].filter((v) => typeof v === 'string').join('\n');
      assert.doesNotMatch(sources, /"&Greet"/);
      assert.match(sources, /"Greet"/);
    }
  });
  it('when the preview reads the English texts, then the mark is gone', () => {
    assert.doesNotMatch(JSON.stringify(englishIr(markedIr()).root), /&Greet/);
  });
});

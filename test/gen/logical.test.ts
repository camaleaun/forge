import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateLinuxUi } from '../../src/gen/linux.ts';
import { generateMacosUi } from '../../src/gen/macos.ts';
import { generateWindowsUi } from '../../src/gen/windows.ts';
import { generateProject } from '../../src/gen/index.ts';
import { helloI18nIr, helloI18nOptions, helloIr } from './helpers.ts';

// Without an RTL language pack the window is left to right: logical values are their left-to-right meaning.
function ir() {
  const out = helloIr();
  out.root.children[0].style = { textAlign: 'end' };
  out.root.variants = [{ query: { maxWidth: 500 }, style: { padding: [-1, -1, -1, 2], paddingRtl: [-1, 2, -1, -1] } }];
  return out;
}

describe('given logical values in an app without a right-to-left language', () => {
  it('when generating macOS, then end is the right alignment and only the set side of a variant changes', () => {
    const source = generateMacosUi(ir());
    assert.match(source, /setAlignment:NSTextAlignmentRight\]/);
    assert.match(source, /setEdgeInsets:NSEdgeInsetsMake\(20, \(w <= 500 \? 2 : 20\), 20, 20\)\]/);
    assert.ok(!/paddingRtl|NSTextAlignmentEnd|Rtl|-1\b.*EdgeInsets/.test(source));
  });
  it('when generating Linux, then end is xalign 1 and the variant rule sets one side', () => {
    const source = generateLinuxUi(ir(), 'dev.forge.hello');
    assert.match(source, /gtk_label_set_xalign\(GTK_LABEL\(w_text_1\), 1\.0f\)/);
    assert.match(source, /#w_window_0\.m0 \{ padding-left: 2px; \}/);
    assert.ok(!source.includes('-1px'));
  });
  it('when generating Windows, then end is End and only one side is assigned', () => {
    const source = generateWindowsUi(ir());
    assert.match(source, /text_s0, WS_VISIBLE \| SS_RIGHT /);
    assert.match(source, /const int x_window_0 = S\(\(g_vw <= 500 \? 2 : 20\)\);\n  int at_window_0 = S\(20\);/);
  });
  it('when text-align is start, then it is the default of each toolkit', () => {
    const start = helloIr();
    start.root.children[0].style = { textAlign: 'start' };
    assert.match(generateMacosUi(start), /setAlignment:NSTextAlignmentNatural\]/);
    assert.match(generateLinuxUi(start, 'dev.forge.hello'), /xalign\(GTK_LABEL\(w_text_1\), 0\.0f\)/);
    assert.match(generateWindowsUi(start), /text_s0, WS_VISIBLE \| SS_LEFT /);
  });
});

describe('given the build files of an app with a right-to-left pack', () => {
  const rtl = helloI18nOptions({ packs: [{ tag: 'ar', file: 'hello-0.1.0-ar.lang', sha256: 'a'.repeat(64), size: 9 }] });
  for (const target of ['macos', 'linux', 'windows']) {
    it(`when generating ${target}, then the runtime is built with FORGE_RTL, and only then`, () => {
      const cmake = (options: typeof rtl) => generateProject(helloI18nIr(), target, { i18n: options }).get('CMakeLists.txt') as string;
      assert.match(cmake(rtl), /FORGE_RTL/);
      assert.doesNotMatch(cmake(helloI18nOptions()), /FORGE_RTL/);
    });
  }
});

describe('given a variant that sets one logical side in a GTK app with a right-to-left pack', () => {
  it('when generating, then each direction has its own padding rule, so that the other side is not touched', () => {
    const app = helloI18nIr();
    app.root.style = { ...app.root.style, padding: [0, 0, 0, 4], paddingRtl: [0, 4, 0, 0] };
    app.root.variants = [{ query: { maxWidth: 500 }, style: { gap: 2, padding: [-1, -1, -1, 2], paddingRtl: [-1, 2, -1, -1] } }];
    const source = generateProject(app, 'linux', { i18n: helloI18nOptions({ packs: [{ tag: 'ar', file: 'x-ar.lang', sha256: 'a'.repeat(64), size: 9 }] }) }).get('ui_linux.cpp') as string;
    assert.match(source, /#w_window_0 \{ padding: 0px 0px 0px 4px; \}\n#w_window_0:dir\(rtl\) \{ padding: 0px 4px 0px 0px; \}/);
    assert.match(source, /#w_window_0\.m0:dir\(ltr\) \{ padding-left: 2px; \}\n#w_window_0\.m0:dir\(rtl\) \{ padding-right: 2px; \}/);
    assert.doesNotMatch(source, /#w_window_0\.m0 \{ padding/);
  });
});

describe('given logical values in a Windows app with a right-to-left pack', () => {
  const windows = () => {
    const app = helloI18nIr();
    app.root.style = { padding: [0, 0, 0, 4], paddingRtl: [0, 4, 0, 0] };
    app.root.children[0].style = { textAlign: 'left' };
    app.root.variants = [{ query: { maxWidth: 500 }, style: { padding: [-1, -1, -1, 2], paddingRtl: [-1, 2, -1, -1] } }];
    return generateProject(app, 'windows', { i18n: helloI18nOptions({ packs: [{ tag: 'ar', file: 'x-ar.lang', sha256: 'a'.repeat(64), size: 9 }] }) }).get('ui_windows.cpp') as string;
  };

  // The window is laid out left to right and then mirrored: a right-to-left padding swaps its sides on the way.
  it('when generating, then an unconditional rule gives the right-to-left padding and keeps left at the left', () => {
    assert.ok(windows().includes('const int x_window_0 = S((g_vw <= 500 ? 2 : 4));'));
    assert.ok(windows().includes('align_label(h[0], SS_LEFT);'));
    assert.ok(windows().includes('const int mx_text_1 = g_rtl ? g_width - (px_text_1) - (cw_text_1) : px_text_1;'));
  });
  it('when a padding is the same physical side in both directions, then the mirrored layout takes it from the other one', () => {
    const app = helloI18nIr();
    app.root.style = { padding: [0, 0, 0, 7], paddingRtl: [0, 0, 0, 7] };
    const source = generateProject(app, 'windows', { i18n: helloI18nOptions({ packs: [{ tag: 'ar', file: 'x-ar.lang', sha256: 'a'.repeat(64), size: 9 }] }) }).get('ui_windows.cpp') as string;
    assert.ok(source.includes('S((g_rtl ? 0 : 7))'), source);
    assert.ok(source.includes('S((g_rtl ? 7 : 0))'), source);
  });
});

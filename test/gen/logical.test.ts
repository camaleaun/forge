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
    assert.match(source, /text_align = Align::End;/);
    assert.match(source, /\[\]\(Props& p\) \{ p\.layout\.padding\.left = 2; \}/);
  });
  it('when text-align is start, then it is the default of each toolkit', () => {
    const start = helloIr();
    start.root.children[0].style = { textAlign: 'start' };
    assert.match(generateMacosUi(start), /setAlignment:NSTextAlignmentNatural\]/);
    assert.match(generateLinuxUi(start, 'dev.forge.hello'), /xalign\(GTK_LABEL\(w_text_1\), 0\.0f\)/);
    assert.match(generateWindowsUi(start), /text_align = Align::Start;/);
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

  it('when generating, then an unconditional rule gives the right-to-left padding and keeps left at the left', () => {
    assert.ok(windows().includes('static const Variant v_window_0[] = {\n      {kAuto, kAuto, kAuto, kAuto, [](Props& p) { if (p.rtl) p.layout.padding = {0, 4, 0, 0}; }},'));
    assert.ok(windows().includes('static const Variant v_text_1[] = {\n      {kAuto, kAuto, kAuto, kAuto, [](Props& p) { p.text_align = p.rtl ? Align::End : Align::Start; }},'));
  });
  it('when a variant sets a logical side, then it sets the physical one of the direction', () => {
    assert.ok(windows().includes('[](Props& p) { if (p.rtl) { p.layout.padding.right = 2; } else { p.layout.padding.left = 2; } }},'));
  });
});

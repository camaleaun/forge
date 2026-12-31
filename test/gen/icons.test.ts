// The generated C++ of apps with icons: constant data, the drawing code of the target, and nothing for apps without.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject, runtimeFilesFor } from '../../src/gen/index.ts';
import { generateIconsHeader } from '../../src/gen/icons-cpp.ts';
import { iconFromSvg } from '../../src/icon/vector.ts';
import { helloIr, node } from './helpers.ts';
import { layoutOf } from '../../src/gen/layout.ts';
import { renderPage } from '../../src/dev/render.ts';
import { iconIr } from './icon-ir.ts';

const text = (target: string, name: string, ir = iconIr()) => generateProject(ir, target).get(name) as string;

describe('given the data of the icons', () => {
  const header = generateIconsHeader(iconIr().icons!);

  it('then each icon is a constant with its size, its paths and no local path', () => {
    assert.match(header, /inline constexpr Icon icon_0 = \{24\.f, 24\.f, /);
    assert.match(header, /inline constexpr Icon icon_1 = \{/);
    assert.doesNotMatch(header, /\.svg|\/Users|\\\\/);
  });
  it('then coordinates are 16 bit integers with one unit per icon', () => {
    const one = generateIconsHeader([iconFromSvg('<svg viewBox="0 0 24 24"><path d="M0 0L24 12Z"/></svg>', 'a.svg')]);
    assert.match(one, /commands_0_0\[\] = \{0, 1, 3\};/);
    assert.match(one, /points_0_0\[\] = \{0, 0, 24576, 12288\};/);
    assert.match(one, /icon_0 = \{24\.f, 24\.f, 0\.0009765625f, paths_0, 1\};/);
  });
  it('then a fill and a stroke share their geometry, and the same input gives the same text', () => {
    const source = '<svg viewBox="0 0 24 24"><path d="M0 0L24 12Z" stroke="#000"/></svg>';
    const one = generateIconsHeader([iconFromSvg(source, 'a.svg')]);
    assert.equal(one.match(/commands_0_\d+\[\]/g)!.length, 1);
    assert.equal(one, generateIconsHeader([iconFromSvg(source, 'a.svg')]));
  });
  it('then an icon that draws nothing is still a valid constant', () => {
    assert.match(generateIconsHeader([iconFromSvg('<svg viewBox="0 0 8 8"/>', 'a.svg')]), /icon_0 = \{8\.f, 8\.f, [^,]+, nullptr, 0\};/);
  });
});

describe('given an app without icons', () => {
  for (const target of ['macos', 'linux', 'windows']) {
    it(`when generating for ${target}, then nothing about icons is generated or copied`, () => {
      const files = generateProject(helloIr(), target);
      assert.ok(!files.has('forge_icons.hpp'));
      for (const [name, content] of files) if (typeof content === 'string') assert.doesNotMatch(content, /forge_icons|FORGE_ICONS|d2d1|win_icon/, name);
      assert.ok(!runtimeFilesFor(undefined, target, helloIr()).some((file) => file.includes('icon')));
    });
  }
});

describe('given an app with icons', () => {
  it('when generating for macOS, then images are drawn with Core Graphics and the button keeps its title', () => {
    const ui = text('macos', 'ui_macos.mm');
    assert.match(ui, /#include "forge_icons.hpp"\n#include "icon_macos.hpp"/);
    assert.match(ui, /NSImageView\* w_icon_1 = \[NSImageView imageViewWithImage:forge_icons::image\(forge_icons::icon_0, 32, 32, \[NSColor colorWithSRGBRed:1 green:0 blue:0 alpha:1\]\)\];/);
    assert.match(ui, /\[w_button_2 setImage:forge_icons::image\(forge_icons::icon_0, 16, 16, nil\)\];\n\s*\[w_button_2 setImagePosition:NSImageLeading\];/);
    assert.match(ui, /\[w_button_3 setImagePosition:NSImageOnly\];/);
    assert.deepEqual(runtimeFilesFor(undefined, 'macos', iconIr()).slice(-2), ['icon_data.hpp', 'icon_macos.hpp']);
  });
  it('when generating for Linux, then a button holds the drawing and a label of its own that the state updates', () => {
    const ui = text('linux', 'ui_linux.cpp');
    assert.match(ui, /#include "forge_icons.hpp"\n#include "icon_linux.hpp"/);
    assert.match(ui, /GtkWidget\* w_icon_1 = forge_icons::widget\(forge_icons::icon_0\);/);
    assert.match(ui, /#w_icon_1 \{ color: rgba\(255, 0, 0, 1\); \}/);
    assert.match(ui, /GtkWidget\* text_button_2 = gtk_label_new\("Press the button"\);/);
    assert.match(ui, /g_surface\.bind\(StateId::s0, text_button_2, false\);/);
    assert.match(ui, /gtk_button_set_child\(GTK_BUTTON\(w_button_2\), content_button_2\);/);
    assert.doesNotMatch(ui, /text_button_3/);
  });
  it('when generating for Windows, then Direct2D is added to the project and the widgets point to their icon', () => {
    const ui = text('windows', 'ui_windows.cpp');
    assert.match(ui, /#include "forge_icons.hpp"/);
    assert.match(ui, /draw_icon\(dc, boxes\[0\], forge_icons::icon_0, opaque\(RGB\(0xff, 0x00, 0x00\)\)\);/);
    assert.match(ui, /update_image\(h\[1\], images\[1\], forge_icons::icon_1, /);
    const cmake = text('windows', 'CMakeLists.txt');
    assert.match(cmake, /win_icon\.cpp/);
    assert.match(cmake, /FORGE_ICONS/);
    assert.match(cmake, /d2d1/);
    assert.deepEqual(runtimeFilesFor(undefined, 'windows', iconIr()).slice(-3), ['icon_data.hpp', 'win_icon.hpp', 'win_icon.cpp']);
  });
});

describe('given an icon with one side set in CSS and another one in @media', () => {
  const ir = () => {
    const app = iconIr();
    app.root.children = [node('icon', 'icon_1', { icon: 1, style: { width: 32 }, variants: [{ query: { minWidth: 500 }, style: { width: 64 } }] })];
    return app;
  };
  it('when it is laid out, then the other side follows in the variant too', () => {
    const [icon] = layoutOf(ir().root).children;
    assert.deepEqual([icon.width, icon.height, icon.variants![0].set], [32, 32, { width: 64, height: 64 }]);
  });
  it('when the preview renders it, then its media rule sets both sides', () => {
    assert.match(renderPage(ir()), /@media \(min-width:500px\)\{#icon_1\{width:64px!important;height:64px!important\}\}/);
  });
  it('when both sides are set, then a variant changes only the one it names', () => {
    const app = ir();
    app.root.children[0].style = { width: 32, height: 16 };
    assert.deepEqual(layoutOf(app.root).children[0].variants![0].set, { width: 64 });
  });
});

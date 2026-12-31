// Colors named after the system follow light and dark by themselves: window, field, text, muted-text and line.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseColor } from '../../src/css/properties.ts';
import { generateProject } from '../../src/gen/index.ts';
import { renderPage } from '../../src/dev/render.ts';
import { systemColorIr } from './native/i18n-app.ts';
import { helloIr } from './helpers.ts';

const source = (target: string) => [...generateProject(systemColorIr(), target, {}).values()].join('\n');

describe('given a system color name', () => {
  it('when it is parsed, then the name is kept for each platform to answer', () => {
    for (const name of ['window', 'field', 'text', 'muted-text', 'line']) assert.equal(parseColor(name), `system:${name}`);
    assert.equal(parseColor('canvas'), undefined);
  });
  it('when the macOS project is generated, then colors are the dynamic ones and backgrounds redraw with the theme', () => {
    const text = source('macos');
    assert.match(text, /@interface ForgeBox : NSStackView/);
    assert.match(text, /\[\(ForgeBox\*\)w_band setFill:forge_shade\(0\.95, 0\.17\)\]/);
    assert.match(text, /\[NSColor separatorColor\]/);
    assert.match(text, /setTextColor:\[NSColor secondaryLabelColor\]/);
    assert.doesNotMatch(text, /system:/);
  });
  it('when the GTK project is generated, then colors are the names of the theme', () => {
    const text = source('linux');
    assert.match(text, /background-color: @theme_base_color/);
    assert.match(text, /color: alpha\(@theme_fg_color, 0\.55\)/);
    assert.doesNotMatch(text, /system:/);
  });
  it('when the Windows project is generated, then colors ask the system at paint time', () => {
    const text = source('windows');
    assert.match(text, /fill_round\(dc, boxes\[0\], theme::color\(COLOR_WINDOW\), 0\);/);
    assert.match(text, /text = theme::color\(COLOR_GRAYTEXT\);/);
    assert.doesNotMatch(text, /system:/);
  });
  it('when the preview is rendered, then colors are the system colors of CSS', () => {
    const html = renderPage(systemColorIr());
    assert.match(html, /background:light-dark\(#fff,#2b2b2b\)/);
    assert.match(html, /color:GrayText/);
    assert.doesNotMatch(html, /style="[^"]*system:/); // the embedded data keeps the names
  });
});

describe('given a band painted with the field color on the window color, on macOS', () => {
  it('when the app is generated, then the band is a gray the window is not (the system colors are the same there)', () => {
    const ir = helloIr();
    ir.root.style.background = 'system:window';
    ir.root.children.push({ kind: 'view', id: 'band', classes: [], style: { background: 'system:field' }, children: [], loc: [1, 1] });
    const source = generateProject(ir, 'macos').get('ui_macos.mm')!;
    assert.match(source, /setFill:\[NSColor windowBackgroundColor\]/);
    assert.match(source, /setFill:forge_shade\(0\.95, 0\.17\)/);
    assert.doesNotMatch(source, /textBackgroundColor/);
    assert.match(source, /static NSColor\* forge_shade\(CGFloat light, CGFloat dark\)/);
  });
});

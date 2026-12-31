// The preview has no tray: a button in a corner stands for the icon and opens its menu.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderPage } from '../../src/dev/render.ts';
import { app } from '../ir/menu-app.ts';
import { TRAY_APP } from '../ir/tray-app.ts';
import { open } from './preview-dom.ts';

const html = renderPage(await app(TRAY_APP));

describe('given the tray of the preview', () => {
  it('when the page is rendered, then the icon has its menu, closed, and it is not a menu of the window', () => {
    assert.match(html, /<div data-tray><div data-menu><button type="button" id="(tray_\d+)" data-menu-title="\1"[^>]*>[\s\S]*?<\/button><div data-menu-list="\1"[^>]* hidden>/);
    assert.match(html, /Show app/);
    assert.match(html, /\[data-tray\]\{position:fixed/);
    assert.doesNotMatch(html, /data-contextmenu="/);
    assert.doesNotMatch(html, /data-menubar role/);
  });
  it('when an item with a mark is used, then its state follows', () => {
    const page = open(html);
    const icon = page.find('data-menu-title')[0];
    icon.click();
    const paused = page.body.all().find((el) => el.attrs.role === 'menuitemcheckbox')!;
    paused.click();
    assert.equal(paused.attrs['aria-checked'], 'true');
  });
  it('when a window has no tray, then nothing is added', async () => {
    const plain = renderPage(await app(`export default function App() { return (<window title="M"><text>a</text></window>); }`));
    assert.doesNotMatch(plain, /data-tray/);
  });
});

// The menus of the preview: the menubar opens its menus, items run, mark and follow, shortcuts work, and a right
// click shows the context menu of what is under it.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderPage } from '../../src/dev/render.ts';
import { app } from '../ir/menu-app.ts';
import { browser, open } from './preview-dom.ts';
import type { El, Page } from './preview-dom.ts';

const APP = `const bar = state(true, { save: 'bar' });
const size = choice('small', { save: 'size' });
const busy = state(false);
const said = state('');
const hi = () => said.set('hi');
export const windows = { add: () => <window title="Add"><text>a</text></window> };
export default function App() {
  return (<window title="M">
    <menubar id="bar">
      <menu id="file" title={__('&File')}>
        <item id="add" shortcut="Ctrl+O" onClick={() => openWindow('add')}>{__('&Add')}</item>
        <separator />
        <item id="off" shortcut="Delete" enabled={busy} onClick={hi}>Off</item>
        <item href="https://example.com/">Page</item>
        <menu id="more" title="More">
          <item id="small" checked={is(size, 'small')}>Small</item>
          <item id="big" checked={is(size, 'big')}>Big</item>
        </menu>
      </menu>
      <menu id="options" title="Options"><item id="status" shortcut="F6" checked={bar}>Status Bar</item></menu>
    </menubar>
    <view id="outer" contextMenu={<menu><item id="outerItem" onClick={hi}>Outer</item><menu id="sub" title="Sub"><item>Deep</item></menu></menu>}>
      <view id="statusBar" visible={bar}><text id="said">{said}</text></view>
      <radio row id="row" group={size} value="big" contextMenu={<menu><item id="rowItem">Row</item></menu>}>Row</radio>
    </view>
    <button id="cancel" cancel onClick={quit}>Cancel</button>
  </window>);
}
`;

const html = renderPage(await app(APP));

const key = (page: Page, name: string, extra: Record<string, unknown> = {}): { prevented: boolean } => {
  const seen = { prevented: false };
  page.dispatch('document:keydown', { key: name, target: page.body, preventDefault: () => { seen.prevented = true; }, ...extra });
  return seen;
};
const lists = (page: Page): string[] => page.find('data-menu-list').filter((el) => !el.hidden).map((el) => el.attrs['data-menu-list']);
const popups = (page: Page): string[] => page.find('data-context').filter((el) => !el.hidden).map((el) => el.attrs['data-context']);
const title = (page: Page, menu: string): El => page.find('data-menu-title', menu)[0];
const frames = (page: Page): number => page.body.all().filter((el) => el.tag === 'iframe').length;

describe('given the menubar of the preview', () => {
  it('when the page is rendered, then it is above the window, closed, with shortcuts and marks', () => {
    assert.ok(html.indexOf('data-menubar') < html.indexOf('id="outer"'));
    assert.match(html, /<span data-msg-key="\d+" data-mnemonic><u>F<\/u>ile<\/span>/);
    assert.match(html, /<span data-keys>Ctrl\+O<\/span>/);
    assert.match(html, /<a [^>]*role="menuitem"[^>]*href="https:\/\/example\.com\/"/);
    assert.match(html, /min-height:calc\(100vh - 28px\)/);
    const page = open(html);
    assert.deepEqual(lists(page), []);
    assert.equal(page.byId('status').attrs['aria-checked'], 'true');
    assert.equal(page.byId('off').disabled, true);
  });
  it('when its titles are clicked, then one menu is open at a time, submenus inside it', () => {
    const page = open(html);
    title(page, 'file').click();
    title(page, 'more').click();
    assert.deepEqual(lists(page), ['file', 'more']);
    title(page, 'options').click();
    assert.deepEqual(lists(page), ['options']);
    title(page, 'options').click();
    assert.deepEqual(lists(page), []);
  });
  it('when Escape is pressed with a menu open, then only the menu closes', () => {
    const page = open(html);
    title(page, 'file').click();
    key(page, 'Escape');
    assert.deepEqual(lists(page), []);
    assert.equal(page.byId('forge-notice') === null, true);
  });
  it('when something else is clicked, then the menu closes', () => {
    const page = open(html);
    title(page, 'file').click();
    page.dispatch('document:click', { target: page.byId('said') });
    assert.deepEqual(lists(page), []);
  });
  it('when an item is clicked, then it runs and the menu closes', () => {
    const page = open(html);
    title(page, 'file').click();
    page.byId('add').click();
    assert.equal(frames(page), 1);
    assert.deepEqual(lists(page), []);
  });
  it('when an item with a state is used twice, then what follows it goes and comes back', () => {
    const shared = browser();
    const page = open(html, shared);
    page.byId('status').click();
    assert.deepEqual([page.byId('statusBar').hidden, page.byId('status').attrs['aria-checked']], [true, 'false']);
    assert.equal(shared.storage.get('forge-save-bar'), 'false');
    assert.equal(key(page, 'F6').prevented, true);
    assert.deepEqual([page.byId('statusBar').hidden, page.byId('status').attrs['aria-checked']], [false, 'true']);
  });
  it('when an item picks a value, then it is marked and the others are not', () => {
    const page = open(html);
    page.byId('big').click();
    assert.deepEqual([page.byId('big').attrs['aria-checked'], page.byId('small').attrs['aria-checked']], ['true', 'false']);
    page.byId('big').click();
    assert.equal(page.byId('big').attrs['aria-checked'], 'true');
  });
  it('when the shortcut of an item is pressed, with Ctrl or Command, then it runs, and not when it is disabled', () => {
    const page = open(html);
    key(page, 'o');
    assert.equal(frames(page), 0);
    assert.equal(key(page, 'o', { metaKey: true }).prevented, true);
    assert.equal(frames(page), 1);
    key(page, 'Delete');
    assert.equal(page.byId('said').textContent, '');
  });
});

describe('given context menus in the preview', () => {
  const rightClick = (el: El): boolean => {
    let prevented = false;
    let stopped = false;
    for (let at: El | undefined = el; at && !stopped; at = at.parent) at.fire('contextmenu', { preventDefault: () => { prevented = true; }, stopPropagation: () => { stopped = true; }, clientX: 5, clientY: 6 });
    return prevented;
  };
  it('when an element is right clicked, then its menu shows where it was clicked', () => {
    const page = open(html);
    assert.deepEqual(popups(page), []);
    assert.equal(rightClick(page.byId('said')), true);
    assert.deepEqual(popups(page), ['outer']);
    assert.equal(page.find('data-context', 'outer')[0].style.left, '5px');
    page.byId('outerItem').click();
    assert.equal(page.byId('said').textContent, 'hi');
    assert.deepEqual(popups(page), []);
  });
  it('when an element with its own menu is inside another, then the inner one wins', () => {
    const page = open(html);
    rightClick(page.byId('row'));
    assert.deepEqual(popups(page), ['row']);
  });
  it('when a submenu of it opens, then it stays; when a menu of the menubar opens, then it closes', () => {
    const page = open(html);
    rightClick(page.byId('said'));
    title(page, 'sub').click();
    assert.deepEqual([popups(page), lists(page)], [['outer'], ['sub']]);
    title(page, 'file').click();
    assert.deepEqual([popups(page), lists(page)], [[], ['file']]);
  });
  it('when the menus are rendered, then they are outside what they belong to', () => {
    const page = open(html);
    assert.equal(page.byId('row').all().some((el) => 'data-context' in el.attrs), false);
  });
});

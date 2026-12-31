// The preview is where the screens are first walked through: windows open and close, keep their changes until saved,
// rows pick pages and lists pick values.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProjectIr } from '../../src/project/build.ts';
import { renderPage } from '../../src/dev/render.ts';
import { browser, open } from './preview-dom.ts';
import type { El, Page } from './preview-dom.ts';

const fixture = fileURLToPath(new URL('../fixtures/hello-app', import.meta.url));
const APP = `import gear from './gear.svg';
const page = choice('general');
const proxy = choice('none', { save: 'proxy' });
const on = state(false, { save: 'on' });
const extra = state(false);
const port = state(80, { min: 1, max: 99, save: 'port' });
const count = state('3');
const apply = () => saveSettings();
function Prefs() {
  return (<window title="Preferences">
    <radio row id="general" group={page} value="general" icon={gear} count={count}>General</radio>
    <radio row id="net" group={page} value="net" count={0}>Network</radio>
    <view id="first" visible={is(page, 'general')}>
      <checkbox id="on" checked={on}>On</checkbox>
      <checkbox id="extra" checked={extra}>Extra</checkbox>
      <group title="G" enabled={on}><group title="H" enabled={extra}><button id="both">Both</button></group></group>
    </view>
    <view id="second" visible={is(page, 'net')}>
      <select id="proxy" group={proxy}><option value="none">None</option><option value="http">HTTP</option></select>
      <button id="host" enabled={not(is(proxy, 'none'))}>Host</button>
      <input id="port" value={port} />
    </view>
    <view id="hiddenView" visible={extra}><text id="inside" visible={not(on)}>in</text></view>
    <button id="apply" enabled={unsaved()} onClick={apply}>Apply</button>
    <button id="cancel" cancel onClick={closeWindow}>Cancel</button>
  </window>);
}
function Other() {
  return (<window title="Other"><checkbox id="box" checked={state(false, { save: 'box' })}>Box</checkbox><button id="save" onClick={saveSettings}>Save</button></window>);
}
export const windows = { prefs: Prefs, other: Other };
export default function App() {
  return (<window title="Main">
    <button id="openPrefs" onClick={() => openWindow('prefs')}>Preferences</button>
    <button id="openOther" onClick={() => openWindow('other')}>Other</button>
    <button id="needs" enabled={on}>Needs</button>
  </window>);
}
`;

async function app() {
  const dir = mkdtempSync(join(tmpdir(), 'forge-preview-'));
  try {
    cpSync(fixture, dir, { recursive: true });
    writeFileSync(join(dir, 'gear.svg'), '<svg viewBox="0 0 2 2"><path d="M0 0h2v2H0z"/></svg>');
    writeFileSync(join(dir, 'App.tsx'), APP);
    writeFileSync(join(dir, 'App.css'), '');
    const { ir, errors } = await buildProjectIr(dir, 'web');
    assert.deepEqual(errors, []);
    return ir!;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const ir = await app();
const prefs = renderPage(ir, { window: 'prefs' });
const other = renderPage(ir, { window: 'other' });
const main = renderPage(ir);

// The box or radio of an element: itself or the input in its label.
const input = (page: Page, id: string): El => page.byId(id).all().find((el) => el.tag === 'input') ?? page.byId(id);
const tick = (page: Page, id: string, on = true): void => {
  input(page, id).checked = on;
  input(page, id).fire('change');
};
const choose = (page: Page, id: string, value: string): void => {
  page.byId(id).value = value;
  page.byId(id).fire('change');
};
const type = (page: Page, id: string, value: string): void => {
  page.byId(id).value = value;
  page.byId(id).fire('input');
  page.byId(id).fire('change');
};
const click = (page: Page, id: string): void => page.byId(id).fire('click');
const frames = (page: Page): El[] => page.body.all().filter((el) => el.tag === 'iframe');

describe('given rows and a list in the preview', () => {
  it('when the page is rendered, then a row is a radio with its drawing and its count', () => {
    assert.match(prefs, /<label id="general"[^>]* data-row[^>]*><input type="radio"[^>]*checked> <svg[\s\S]*?<\/svg><span>General<\/span><span data-count data-state="s0">3<\/span><\/label>/);
    assert.match(prefs, /<span data-count>0<\/span>/);
    assert.match(prefs, /\[data-row\]:has\(input:checked\)/);
    assert.match(prefs, /\[data-row\]:has\(input:focus-visible\)/);
  });
  it('when the page is rendered, then the list is a select with its options and no language list', () => {
    assert.match(prefs, /<select id="proxy" data-select="c1" data-save="proxy"><option value="none" selected>None<\/option><option value="http">HTTP<\/option><\/select>/);
    assert.match(renderPage(ir, { window: 'prefs', languages: ['pt-BR'] }), /<select id="forge-lang" data-auto="1"/);
  });
  it('when a row is picked, then its page shows and Apply stays off', () => {
    const page = open(prefs);
    assert.equal(page.byId('second').hidden, true);
    tick(page, 'net');
    assert.deepEqual([page.byId('first').hidden, page.byId('second').hidden, input(page, 'general').checked], [true, false, false]);
    assert.equal(page.byId('apply').disabled, true);
  });
  it('when a value is picked from the list, then what depends on it follows', () => {
    const page = open(prefs);
    assert.equal(page.byId('host').disabled, true);
    choose(page, 'proxy', 'http');
    assert.equal(page.byId('host').disabled, false);
    assert.equal(page.byId('apply').disabled, false);
    choose(page, 'proxy', 'none');
    assert.equal(page.byId('host').disabled, true);
    assert.equal(page.byId('apply').disabled, true, 'back to what is stored');
  });
  it('when a control is in two enabled groups, then it needs both', () => {
    const page = open(prefs);
    tick(page, 'on');
    assert.equal(page.byId('both').disabled, true);
    tick(page, 'extra');
    assert.equal(page.byId('both').disabled, false);
    tick(page, 'on', false);
    assert.equal(page.byId('both').disabled, true);
  });
  it('when a visible control is inside a hidden view, then it stays hidden', () => {
    const page = open(prefs);
    assert.deepEqual([page.byId('inside').hidden, page.byId('inside').shown], [false, false]);
    tick(page, 'extra');
    assert.equal(page.byId('inside').shown, true);
    tick(page, 'on');
    assert.equal(page.byId('inside').shown, false);
  });
});

describe('given a window of the preview that keeps its changes', () => {
  it('when something is changed and the window is left, then nothing is stored', () => {
    const shared = browser();
    const page = open(prefs, shared, { framed: true });
    tick(page, 'on');
    choose(page, 'proxy', 'http');
    assert.equal(page.byId('apply').disabled, false);
    assert.equal(shared.storage.size, 0);
    click(page, 'cancel');
    assert.equal(JSON.stringify(page.posted), '[{"forge":"close"}]');
    assert.equal(shared.storage.size, 0);
  });
  it('when it is saved, then the changes are stored, Apply goes off and they come back', () => {
    const shared = browser();
    const page = open(prefs, shared);
    tick(page, 'on');
    choose(page, 'proxy', 'http');
    type(page, 'port', '42');
    click(page, 'apply');
    assert.deepEqual(Object.fromEntries(shared.storage), { 'forge-save-on': 'true', 'forge-save-proxy': 'http', 'forge-save-port': '42' });
    assert.equal(page.byId('apply').disabled, true);
    const again = open(prefs, shared);
    assert.deepEqual([input(again, 'on').checked, again.byId('proxy').value, again.byId('port').value, again.byId('host').disabled, again.byId('apply').disabled], [true, 'http', '42', false, true]);
  });
  it('when a number is changed, then Apply is on, and a wrong one is not saved', () => {
    const shared = browser();
    const page = open(prefs, shared, { framed: true });
    type(page, 'port', '42');
    assert.equal(page.byId('apply').disabled, false);
    tick(page, 'on');
    type(page, 'port', '420');
    click(page, 'apply');
    assert.equal(shared.storage.size, 0);
  });
  it('when another window saves, then what this one does not show is left as it is', () => {
    const shared = browser();
    const second = open(other, shared);
    const first = open(prefs, shared);
    choose(first, 'proxy', 'http');
    click(first, 'apply');
    tick(second, 'box');
    click(second, 'save');
    assert.equal(shared.storage.get('forge-save-proxy'), 'http');
    assert.equal(shared.storage.get('forge-save-box'), 'true');
    assert.equal(shared.storage.has('forge-save-on'), false);
  });
  it('when it is saved, then the window that opened it follows', () => {
    const shared = browser();
    const opener = open(main, shared);
    const page = open(prefs, shared);
    assert.equal(opener.byId('needs').disabled, true);
    tick(page, 'on');
    assert.equal(opener.byId('needs').disabled, true);
    click(page, 'apply');
    assert.equal(opener.byId('needs').disabled, false);
  });
  it('when Escape is pressed, then its cancel button closes it', () => {
    const page = open(prefs, browser(), { framed: true });
    page.dispatch('document:keydown', { key: 'Escape', target: page.body, preventDefault: () => {} });
    assert.equal(JSON.stringify(page.posted), '[{"forge":"close"}]');
  });
  it('when the window was opened by its address and is closed, then the main window shows', () => {
    const page = open(prefs, browser(), { search: '?window=prefs' });
    click(page, 'cancel');
    assert.equal(page.location.search, '');
  });
});

describe('given a button that opens a window', () => {
  it('when it is clicked, then the window opens over the page, in the same language and theme', () => {
    const page = open(main, browser(), { search: '?lang=pt-BR&theme=dark&all' });
    click(page, 'openPrefs');
    assert.deepEqual(frames(page).map((frame) => frame.attrs.src), ['?lang=pt-BR&theme=dark&window=prefs']);
    assert.match(page.body.textContent, /Preferences/);
    click(page, 'openPrefs');
    assert.equal(frames(page).length, 1, 'it is already open');
  });
  it('when the window asks to close, then it goes and can be opened again', () => {
    const page = open(main);
    click(page, 'openPrefs');
    click(page, 'openOther');
    const [first] = frames(page);
    page.dispatch('message', { source: first.contentWindow, data: { forge: 'close' } });
    assert.deepEqual(frames(page).map((frame) => frame.attrs.src), ['?window=other']);
    click(page, 'openPrefs');
    assert.equal(frames(page).length, 2);
  });
  it('when its close button is clicked, then it goes', () => {
    const page = open(main);
    click(page, 'openPrefs');
    page.body.all().find((el) => el.attrs['aria-label'] === 'Close')!.fire('click');
    assert.equal(frames(page).length, 0);
  });
});

describe('given an app with languages in the preview', () => {
  const languages = ['pt-BR'];
  it("when the page's own language list is used in a window, then it is stored at once and Apply stays off", () => {
    const shared = browser();
    const page = open(renderPage(ir, { window: 'prefs', languages }), shared);
    choose(page, 'forge-lang', 'pt-BR');
    assert.equal(shared.storage.get('forge-lang'), 'pt-BR');
    assert.equal(page.byId('apply').disabled, true);
  });
  it("when a window is in a frame, then the preview's tools stay outside it", () => {
    assert.equal(open(renderPage(ir, { window: 'prefs', languages }), browser(), { framed: true }).byId('forge-tools').hidden, true);
    assert.equal(open(renderPage(ir, { window: 'prefs', languages })).byId('forge-tools').hidden, false);
  });
  it('when a language was chosen, then a window opened later does not take the one in the address', () => {
    const shared = browser();
    shared.storage.set('forge-lang', 'en');
    const page = open(renderPage(ir, { languages }), shared, { search: '?lang=pt-BR&theme=dark' });
    click(page, 'openPrefs');
    assert.deepEqual(frames(page).map((frame) => frame.attrs.src), ['?theme=dark&window=prefs']);
  });
});

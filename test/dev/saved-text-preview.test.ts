// The preview stores typed texts, waits for Apply in a second window, and stands in for the system's file dialogs.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderPage } from '../../src/dev/render.ts';
import { app } from '../ir/menu-app.ts';
import { browser, open } from './preview-dom.ts';
import type { Browser, Page } from './preview-dom.ts';

const APP = `const dir = state('start', { save: 'dir' });
const name = state('', { save: 'name' });
const free = state('');
function Prefs() {
  return (<window title="P">
    <input id="dir" value={dir} /><input id="notes" value={name} lines={2} />
    <button id="folder" onClick={chooseFolder(dir)}>...</button>
    <button id="file" onClick={chooseFile(free, { name: 'Torrent files', extensions: ['torrent'] })}>...</button>
    <button id="reset" onClick={() => dir.set('start')}>Reset</button>
    <button id="apply" enabled={unsaved()} onClick={saveSettings}>Apply</button>
  </window>);
}
export const windows = { prefs: Prefs };
export default function App() {
  return (<window title="M"><input id="main" value={dir} /><button onClick={() => openWindow('prefs')}>O</button></window>);
}
`;

const ir = await app(APP);
const prefs = renderPage(ir, { window: 'prefs' });
const main = renderPage(ir);

const type = (page: Page, id: string, value: string): void => {
  page.byId(id).value = value;
  page.byId(id).fire('input');
};
const apply = (page: Page): boolean => !page.byId('apply').disabled;

describe('given a window that keeps a typed text until Apply', () => {
  it('when a text is typed, then Apply lights up, and applying stores it', () => {
    const shared = browser();
    const page = open(prefs, shared);
    assert.equal(apply(page), false);
    type(page, 'dir', 'other');
    assert.equal(apply(page), true);
    assert.equal(shared.storage.get('forge-save-dir'), undefined);
    type(page, 'dir', 'start');
    assert.equal(apply(page), false);
    type(page, 'notes', 'a\nb');
    page.byId('apply').click();
    assert.equal(shared.storage.get('forge-save-name'), 'a\nb');
    assert.equal(shared.storage.get('forge-save-dir'), undefined);
    assert.equal(apply(page), false);
  });
  it('when a stored text was cleared, then it comes back empty', () => {
    const shared = browser();
    shared.storage.set('forge-save-dir', '');
    const page = open(prefs, shared);
    assert.equal(page.byId('dir').value, '');
    assert.equal(apply(page), false);
  });
  it('when another window stores a text, then it is read here, except for what was typed and not applied', () => {
    const shared = browser();
    const page = open(prefs, shared);
    type(page, 'notes', 'mine');
    const other = open(main, shared);
    type(other, 'main', 'theirs');
    assert.equal(page.byId('dir').value, 'theirs');
    assert.equal(page.byId('notes').value, 'mine');
  });
  it('when a handler sets a stored text, then it counts as typed', () => {
    const page = open(prefs, browser());
    type(page, 'dir', 'other');
    page.byId('apply').click();
    page.byId('reset').click();
    assert.equal(apply(page), true);
  });
});

describe('given a button that chooses a folder or a file', () => {
  const asked: string[] = [];
  const answering = (answer: string | null): Browser => Object.assign(browser(), { answer: (message: string) => (asked.push(message), answer) });

  it('when something is chosen, then it goes into the field as if typed', () => {
    const page = open(prefs, answering('/tmp/downloads'));
    page.byId('folder').click();
    assert.equal(page.byId('dir').value, '/tmp/downloads');
    assert.equal(apply(page), true);
  });
  it('when the dialog is cancelled, then nothing changes', () => {
    const page = open(prefs, answering(null));
    page.byId('file').click();
    page.byId('folder').click();
    assert.equal(page.byId('dir').value, 'start');
    assert.equal(apply(page), false);
    assert.match(asked.at(-2)!, /Torrent files.*\.torrent/);
  });
});

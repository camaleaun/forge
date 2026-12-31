// The preview has no program: it shows the first rows and texts, and says that an action only runs in the app.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderPage } from '../../src/dev/render.ts';
import { app } from '../ir/menu-app.ts';
import { open } from './preview-dom.ts';

const APP = `const files = programRows('files', { preview: [{ id: 'a', cells: ['paused'] }, { id: 'b', cells: ['<b>'] }] });
const ask = state(true);
const said = state('none');
const yes = () => { said.set('yes'); };
const no = () => { said.set('no'); };
export default function App() {
  return (<window title="M">
    <table id="list" rows={files}><column width={90} texts={{ paused: __('Paused') }}>State</column></table>
    <checkbox id="ask" checked={ask}>Ask</checkbox>
    <button id="when" onClick={when(ask, yes, no)}>w</button>
    <button id="nested" onClick={when(ask, () => { when(not(ask), yes); }, no)}>n</button>
    <button id="call" onClick={call('start')}>c</button>
    <text id="said">{said}</text>
    <text id="off" visible={programFlag('off')}>{programText('total', { preview: '7' })}</text>
  </window>);
}
`;
const load = async () => open(renderPage(await app(APP)));

describe('given an app fed by its program, in the preview', () => {
  it('when it is shown, then it has the rows and values of the preview', async () => {
    const page = await load();
    assert.deepEqual(page.find('data-table-row', 'list').map((row) => row.children[0].textContent), ['Paused', '&lt;b&gt;']);
    assert.equal(page.byId('off').hidden, true);
    assert.equal(page.byId('off').textContent, '7');
  });
  it('when a row is clicked, then it is the selected one', async () => {
    const rows = (await load()).find('data-table-row', 'list');
    rows[1].click();
    assert.deepEqual(rows.map((row) => row.getAttribute('aria-selected')), ['false', 'true']);
  });
  it('when an action of the program is asked for, then a note says it only runs in the app', async () => {
    const page = await load();
    assert.equal(page.byId('forge-program-notice').hidden, true);
    page.byId('call').click();
    assert.equal(page.byId('forge-program-notice').hidden, false);
    page.byId('when').click();
    assert.equal(page.byId('forge-program-notice').hidden, true);
  });
  it('when an action has a condition, then only the way that holds is taken', async () => {
    const page = await load();
    page.byId('nested').click();
    assert.equal(page.byId('said').textContent, 'none');
    page.byId('when').click();
    assert.equal(page.byId('said').textContent, 'yes');
    const box = page.find('data-flag')[0];
    box.checked = false;
    box.fire('change');
    page.byId('when').click();
    assert.equal(page.byId('said').textContent, 'no');
  });
  it('when an app has no program, then its page has no note about one', async () => {
    const html = renderPage(await app(`export default function App() { return (<window title="M"><text>x</text></window>); }\n`));
    assert.doesNotMatch(html, /id="forge-program-notice"/);
  });
});

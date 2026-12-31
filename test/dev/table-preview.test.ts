// The preview's table: a click or the arrow keys pick a row, and what follows the selection follows it.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderPage } from '../../src/dev/render.ts';
import { app } from '../ir/menu-app.ts';
import { open } from './preview-dom.ts';

const APP = `const torrent = choice('none');
export default function App() {
  return (<window title="M">
    <button id="remove" enabled={not(is(torrent, 'none'))}>Remove</button>
    <button id="bee" enabled={is(torrent, 'b')}>B</button>
    <table id="list" group={torrent} contextMenu={<menu><item>Open</item></menu>}>
      <column width={200}>Name</column><column width={60} align="end">{__('Si&ze')}</column>
      <row value="a" cells={['<A>', 1]} /><row value="b" cells={['B', 2]} />
    </table>
    <table id="log"><column width={400} /><row cells={['one']} /></table>
  </window>);
}
`;

const html = renderPage(await app(APP));
const load = () => {
  const page = open(html);
  const rows = page.find('data-table-row', 'list');
  return { page, rows, enabled: () => ['remove', 'bee'].map((id) => !page.byId(id).disabled), picked: () => rows.map((row) => row.getAttribute('aria-selected')) };
};
const key = (name: string) => ({ key: name, preventDefault: () => {} });

describe('given a table in the preview', () => {
  it('when it is rendered, then it has its header, its widths and its cells, escaped', () => {
    assert.match(html, /<col style="width:200px">/);
    assert.match(html, /<th[^>]*text-align:end[^>]*>Size<\/th>/);
    assert.match(html, /<td>&lt;A&gt;<\/td>/);
    assert.equal(html.match(/<thead>/g)!.length, 1);
  });
  it('when a table has no group, then nothing in it can be selected', () => {
    assert.deepEqual(open(html).find('data-table-row', 'log'), []);
    assert.match(html, /<tr><td>one<\/td><\/tr>/);
  });
  it('when a row is clicked, then it is the selection, and what follows it follows', () => {
    const { rows, enabled, picked } = load();
    assert.deepEqual(enabled(), [false, false]);
    assert.deepEqual(picked(), ['false', 'false']);
    rows[0].click();
    assert.deepEqual(enabled(), [true, false]);
    rows[1].click();
    assert.deepEqual(enabled(), [true, true]);
    assert.deepEqual(picked(), ['false', 'true']);
  });
  it('when a row is right-clicked, then it is picked before its menu shows', () => {
    const { rows, picked } = load();
    rows[1].fire('contextmenu', { preventDefault: () => {} });
    assert.deepEqual(picked(), ['false', 'true']);
  });
  it('when the arrows are used, then the selection moves and stops at the ends', () => {
    const { rows, picked } = load();
    assert.deepEqual(rows.map((row) => row.getAttribute('tabindex')), ['0', '-1']);
    rows[0].fire('keydown', key(' '));
    assert.deepEqual(picked(), ['true', 'false']);
    rows[0].fire('keydown', key('ArrowDown'));
    rows[1].fire('keydown', key('ArrowDown'));
    assert.deepEqual(picked(), ['false', 'true']);
    assert.deepEqual(rows.map((row) => row.getAttribute('tabindex')), ['-1', '0']);
    rows[1].fire('keydown', key('ArrowUp'));
    assert.deepEqual(picked(), ['true', 'false']);
  });
});

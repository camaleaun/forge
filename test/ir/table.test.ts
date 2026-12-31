// G6: <table> with fixed columns and rows, whose selection picks a value of a choice.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { layoutOf, TABLE_HEIGHT, TABLE_WIDTH } from '../../src/gen/layout.ts';
import { tableFlags } from '../../src/gen/choices.ts';
import { asLinuxWindow, asMacWindow } from '../../src/gen/extra-windows.ts';
import { app, nodesOf, tryApp } from './menu-app.ts';

const APP = `const torrent = choice('none');
function Rows() { return ['a', 'b', 'c'].map((value) => <row value={value} cells={[value.toUpperCase(), 3]} />); }
export default function App() {
  return (<window title="M">
    <button id="remove" enabled={not(is(torrent, 'none'))}>Remove</button>
    <table id="list" group={torrent} contextMenu={<menu><item>Open</item></menu>}>
      <column width={200}>Name</column>
      <column width={60} align="end">{__('Size')}</column>
      <Rows />
    </table>
    <button id="bee" enabled={is(torrent, 'b')}>B</button>
    <table id="log"><column width={400} /><row cells={[__('Started')]} /></table>
    <text id="after">x</text>
  </window>);
}
`;

const literal = (value: string) => ({ kind: 'literal', value });

describe('given a table', () => {
  it('when the app is built, then its columns and rows are data of one node', async () => {
    const ir = await app(APP);
    const [, list, , log] = ir.root.children;
    assert.equal(list.kind, 'table');
    assert.deepEqual(list.table, {
      group: 'c0',
      picked: 'none',
      columns: [{ title: literal('Name'), width: 200 }, { title: { kind: 'message', text: 'Size' }, width: 60, align: 'end' }],
      rows: ['a', 'b', 'c'].map((value) => ({ value, cells: [literal(value.toUpperCase()), literal('3')] })),
    });
    assert.deepEqual(log.table, { columns: [{ title: literal(''), width: 400 }], rows: [{ cells: [{ kind: 'message', text: 'Started' }] }] });
    assert.deepEqual(nodesOf(list).map((node) => node.kind), ['table', 'menu', 'item']);
    assert.ok(ir.messages.some((message) => message.text === 'Size'));
    assert.ok(ir.messages.some((message) => message.text === 'Started'));
  });

  it('when rows are many, then only the values that are asked about are states', async () => {
    const ir = await app(APP);
    assert.deepEqual(ir.flags!.filter((flag) => flag.choice).map((flag) => [flag.choice!.value, flag.initial]), [['none', true], ['b', false]]);
  });

  it('when the generators ask which states follow the selection, then each has its row, or none', async () => {
    const ir = await app(APP);
    const list = layoutOf(ir.root).children[1];
    assert.equal(list.kind, 'table');
    assert.deepEqual(list.table, ir.root.children[1].table);
    assert.equal(list.contextMenu!.length, 1);
    const index = (value: string) => ir.flags!.findIndex((flag) => flag.choice?.value === value);
    assert.deepEqual(tableFlags(ir, list.table!), [{ flag: index('none'), row: -1 }, { flag: index('b'), row: 1 }]);
    assert.deepEqual(tableFlags(ir, ir.root.children[3].table!), []);
  });

  it('when it has no size of its own, then its rows do not set one', () => {
    assert.deepEqual([TABLE_WIDTH, TABLE_HEIGHT], [240, 120]);
  });

  it('when the choice starts with the value of a row, then that row starts picked', async () => {
    const ir = await app(`const t = choice('b');
export default function App() { return (<window title="M"><table group={t}><column width={1}>N</column><row value="b" cells={['x']} /></table></window>); }
`);
    assert.equal(ir.root.children[0].table!.picked, 'b');
  });

  it('when a closed window comes back, then its tables are put back as they started', async () => {
    const ir = await app(APP);
    const source = 'int forge_app::run_ui(int, char**) {\n  return 0;\n}\n';
    for (const [make, flavor] of [[asMacWindow, 'mac'], [asLinuxWindow, 'linux']] as const) {
      assert.match(make(source, ir, 'w'), /reset_tables\(\);\n +sync_flags\(\);/, flavor);
      assert.doesNotMatch(make(source, { ...ir, root: ir.root.children[3] }, 'w'), /reset_tables/, flavor);
    }
  });

  const COLUMN = '<column width={10}>N</column>';
  const wrong: [string, string, RegExp][] = [
    ['there is no column', '<table />', /<table> needs at least one <column>/],
    ['a column has no width', '<table><column>N</column></table>', /<column> needs width=\{…\}/],
    ['an alignment is unknown', '<table><column width={1} align="left">N</column></table>', /align must be "start", "center" or "end"/],
    ['something else is inside', `<table>${COLUMN}<text>x</text></table>`, /<table> can only contain <column> and <row>/],
    ['a row has another number of cells', `<table>${COLUMN}<row cells={['a', 'b']} /></table>`, /<row> needs cells=\{…\}, one for each <column> \(1\)/],
    ['a cell is not a text', `<table>${COLUMN}<row cells={[s]} /></table>`, /a cell is a text or a number/],
    ['a row of a picking table has no value', `<table group={t}>${COLUMN}<row cells={['a']} /></table>`, /<row> needs value="…"/],
    ['two rows have one value', `<table group={t}>${COLUMN}<row value="a" cells={['a']} /><row value="a" cells={['b']} /></table>`, /two <row> with the value "a"/],
    ['the group is not a choice', `<table group={s}>${COLUMN}</table>`, /<table> group must be a choice/],
    ['the choice is saved', `<table group={kept}>${COLUMN}</table>`, /the selection of a <table> is not stored/],
    ['two tables share a choice', `<table group={t}>${COLUMN}</table><table group={t}>${COLUMN}</table>`, /the choice of a <table> has no other control/],
    ['a radio shares the choice', `<table group={t}>${COLUMN}</table><radio group={t} value="none">r</radio>`, /the choice of a <table> has no other control/],
    ['is() asks about a row that is not there', `<table group={t}>${COLUMN}</table><button enabled={is(t, 'z')}>b</button>`, /is\(…, "z"\): no <row> has that value/],
    ['a row is outside a table', `<row cells={['a']} />`, /<row> is only supported in a <table>/],
  ];
  for (const [what, body, says] of wrong) {
    it(`when ${what}, then the build says so`, async () => {
      const { errors } = await tryApp(`const t = choice('none'); const kept = choice('none', { save: 'k' }); const s = state('x');
export default function App() { return (<window title="M">${body}</window>); }
`);
      assert.match(errors.join('\n'), says);
    });
  }

  it('when the selection is asked about in another window, then the build says so', async () => {
    const { errors } = await tryApp(`const t = choice('none');
export const windows = { ask: () => <window title="A"><button enabled={not(is(t, 'none'))}>Ok</button></window> };
export default function App() { return (<window title="M"><table group={t}><column width={1}>N</column></table><button onClick={() => openWindow('ask')}>o</button></window>); }
`);
    assert.match(errors.join('\n'), /the selection of a <table> is only known in its own window/);
  });
});

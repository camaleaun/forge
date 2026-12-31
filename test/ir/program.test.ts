// What the program (the C++ of the app) gives the screen and is asked to do: rows, flags, texts, actions, conditions.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { app, nodesOf, tryApp } from './menu-app.ts';

const APP = `const torrents = programRows('torrents', { onPick: 'pickTorrent', preview: [
  { id: 'a', cells: ['Alpha', 'downloading', ['left', 8, 40]] },
  { id: 'b', cells: ['downloading', 'odd', ''] },
] });
const canStart = programFlag('canStart', { preview: true });
const seeds = programText('seeds', { texts: { known: __('%s connected, %s known') }, preview: ['known', 36, 796] });
const total = programText('total', { preview: '2' });
const ask = state(true, { save: 'ask' });
const openRemove = () => { call('askRemove'); openWindow('remove'); };
function Remove() { return (<window title="R"><button onClick={() => { saveSettings(); call('remove'); closeWindow(); }}>Yes</button></window>); }
export const windows = { remove: Remove };
export default function App() {
  return (<window title="M">
    <table id="list" rows={torrents} contextMenu={<menu><item enabled={canStart} onClick={call('start')}>Start</item></menu>}>
      <column width={200}>Name</column>
      <column width={90} texts={{ downloading: _x('Downloading', 'state') }}>Status</column>
      <column width={90} texts={{ left: __('%dm %ds') }}>Left</column>
    </table>
    <button id="start" enabled={canStart} onClick={call('start')}>Start</button>
    <button id="remove" onClick={when(ask, openRemove, call('remove'))}>Remove</button>
    <checkbox checked={ask}>Ask</checkbox>
    <text id="seeds">{seeds}</text>
    <text id="total">{total}</text>
  </window>);
}
`;
const literal = (value: string) => ({ kind: 'literal', value });

describe('given an app fed by its program', () => {
  it('when it is built, then the table says whose rows it shows and what its columns call each value', async () => {
    const { table } = (await app(APP)).root.children[0];
    assert.equal(table!.program, 'torrents');
    assert.equal(table!.group, undefined);
    assert.deepEqual(table!.columns.map((column) => column.texts), [
      undefined,
      { downloading: { kind: 'message', text: 'Downloading', context: 'state' } },
      { left: { kind: 'message', text: '%dm %ds' } },
    ]);
  });

  it('when it is for the preview, then the rows, flags and texts start as the preview says', async () => {
    const ir = await app(APP);
    assert.deepEqual(ir.root.children[0].table!.rows, [
      { value: 'a', cells: [literal('Alpha'), { kind: 'message', text: 'Downloading', context: 'state' }, { kind: 'message', text: '%dm %ds', args: [8, 40] }] },
      { value: 'b', cells: [literal('downloading'), literal('odd'), literal('')] },
    ]);
    assert.equal(ir.flags!.find((flag) => flag.program)!.initial, true);
    assert.deepEqual(ir.states.map((state) => state.initial), [{ kind: 'message', text: '%s connected, %s known', args: [36, 796] }, literal('2')]);
  });

  it('when it is for a system, then nothing of the preview is in it, and the messages are the same', async () => {
    const web = await app(APP);
    for (const target of ['macos', 'linux', 'windows']) {
      const ir = await app(APP, target);
      assert.deepEqual(ir.root.children[0].table!.rows, []);
      assert.equal(ir.flags!.find((flag) => flag.program)!.initial, false);
      assert.deepEqual(ir.states.map((state) => state.initial), [literal(''), literal('')]);
      assert.doesNotMatch(JSON.stringify(ir), /Alpha|796/);
      assert.deepEqual(ir.messages, web.messages);
    }
  });

  it('when it is built, then the names the program defines are listed', async () => {
    const ir = await app(APP);
    assert.deepEqual(ir.program, { rows: [{ name: 'torrents', onPick: 'pickTorrent' }], calls: ['askRemove', 'remove', 'start'] });
    assert.deepEqual(ir.flags!.map((flag) => flag.program), ['canStart', undefined]);
    assert.deepEqual(ir.states.map((state) => state.program), [
      { name: 'seeds', texts: { known: { kind: 'message', text: '%s connected, %s known' } } }, { name: 'total' },
    ]);
  });

  it('when nothing is given, then a text can say something for that too', async () => {
    const ir = await app(`const n = programText('n', { texts: { '': '0' } });\nexport default function App() { return (<window title="M"><text>{n}</text></window>); }\n`);
    assert.deepEqual(ir.states[0].initial, literal('0'));
  });

  it('when an action is used twice, then it is one handler', async () => {
    const ir = await app(APP);
    const clicks = nodesOf(ir.root).filter((node) => node.on).map((node) => node.on!.click);
    assert.equal(clicks[0], 'call_start');
    assert.equal(clicks[1], 'call_start');
    assert.deepEqual(ir.handlers.find((handler) => handler.id === 'call_start')!.effects, [{ op: 'call', name: 'start' }]);
  });

  it('when an action has a condition, then both ways are recorded, in order, and the window it opens is part of the app', async () => {
    const ir = await app(APP);
    const ask = ir.flags!.find((flag) => flag.save === 'ask')!.id;
    const id = nodesOf(ir.root).find((node) => node.id === 'remove')!.on!.click;
    assert.deepEqual(ir.handlers.find((handler) => handler.id === id)!.effects, [
      { op: 'when', flag: ask }, { op: 'call', name: 'askRemove' }, { op: 'window', name: 'remove' }, { op: 'else' }, { op: 'call', name: 'remove' }, { op: 'end' },
    ]);
    assert.deepEqual(ir.windows!.map((window) => window.name), ['remove']);
  });

  it('when when() has no other action or is inside a handler, then it is recorded the same way', async () => {
    const ir = await app(`const on = state(true);
const both = () => { when(on, quit); call('go'); };
export default function App() { return (<window title="M"><checkbox checked={on}>x</checkbox><button onClick={both}>b</button></window>); }
`);
    assert.deepEqual(ir.handlers[0].effects, [{ op: 'when', flag: 'f0' }, { op: 'quit' }, { op: 'end' }, { op: 'call', name: 'go' }]);
  });

  it('when when() in a handler gets call() or another when() as an action, then each runs only on its own side', async () => {
    const effects = async (body: string) => {
      const ir = await app(`const on = state(true);
const go = () => { ${body} };
export default function App() { return (<window title="M"><button onClick={go}>g</button></window>); }
`);
      return ir.handlers[0].effects;
    };
    const ir = await app(`const on = state(true); const go = () => { when(on, quit); };
export default function App() { return (<window title="M"><button onClick={go}>g</button></window>); }
`);
    const flag = (ir.handlers[0].effects[0] as { flag: string }).flag;
    const [when, otherwise, end, a, b, c] = [{ op: 'when', flag }, { op: 'else' }, { op: 'end' }, ...['a', 'b', 'c'].map((name) => ({ op: 'call', name }))];
    assert.deepEqual(await effects("when(on, quit, call('b'))"), [when, { op: 'quit' }, otherwise, b, end]);
    assert.deepEqual(await effects("when(on, call('a'), call('b')); call('c')"), [when, a, otherwise, b, end, c]);
    assert.deepEqual(await effects("call('c'); when(on, call('a'))"), [c, when, a, end]);
    assert.deepEqual(await effects("when(on, quit, when(on, call('a'), call('b')))"), [when, { op: 'quit' }, otherwise, when, a, otherwise, b, end, end]);
    assert.deepEqual(await effects("const b = call('b'); when(on, quit, () => b())"), [when, { op: 'quit' }, otherwise, b, end]);
    assert.deepEqual(await effects("const a = call('a'); when(on, a); when(on, a)"), [when, a, end, when, a, end]);
    assert.deepEqual(await effects("call('a')(); call('a')"), [a, a]);
  });

  it('when an app uses none of it, then its IR has none of it', async () => {
    const ir = await app(`export default function App() { return (<window title="M"><text>x</text></window>); }\n`);
    assert.ok(!('program' in ir));
  });

  const COLUMN = '<column width={10}>N</column>';
  const wrong: [string, string, RegExp][] = [
    ['rows is not of the program', `<table rows={[1]}>${COLUMN}</table>`, /<table> rows must be programRows\('…'\)/],
    ['the table also has a group', `<table rows={r} group={c}>${COLUMN}</table>`, /<table rows> has no group/],
    ['the table also has a <row>', `<table rows={r}>${COLUMN}<row cells={['a']} /></table>`, /<table rows> has no <row>/],
    ['two tables show the same rows', `<table rows={r}>${COLUMN}</table><table rows={r}>${COLUMN}</table>`, /the rows "r" are shown by two <table>/],
    ['texts is on a table without rows', `<table><column width={1} texts={{ a: 'A' }}>N</column></table>`, /texts is only for the <column> of a <table rows>/],
    ['a preview row has another number of cells', `<table rows={r2}>${COLUMN}</table>`, /preview of "r2": a row has 2 cells and the <table> 1 <column>/],
    ['a flag of the program is in a checkbox', `<checkbox checked={f}>x</checkbox>`, /checked cannot show programFlag\("f"\)/],
    ['a text of the program is in a field', `<input value={t} />`, /<input> cannot change programText\("t"\)/],
    ['a handler sets a text of the program', `<button onClick={() => t.set('x')}>b</button>`, /programText\("t"\) is only changed by the program/],
    ['a file is chosen into a text of the program', `<button onClick={chooseFile(t)}>b</button>`, /programText\("t"\) is only changed by the program/],
    ['a handler does the other action instead of giving it to when()', `<button onClick={() => { when(f, () => s.set('a'), s.set('b')); }}>b</button>`, /when\(\) expects an action.*not already done/],
    ['a name is used for two things', `<button onClick={call('f')}>b</button>`, /"f" is already the name of/],
  ];
  for (const [what, body, says] of wrong) {
    it(`when ${what}, then the build says so`, async () => {
      const { errors } = await tryApp(`const c = choice('none'); const r = programRows('r'); const r2 = programRows('r2', { preview: [{ id: 'a', cells: ['1', '2'] }] });
const f = programFlag('f'); const t = programText('t'); const s = state('');
export default function App() { return (<window title="M">${body}</window>); }
`);
      assert.match(errors.join('\n'), says);
    });
  }

  const declared: [string, string, RegExp][] = [
    ['a name is not one of C++', "programFlag('can-start')", /programFlag\(\): the name must be/],
    ['a name is a word of C++', "programText('new')", /programText\(\): the name must be/],
    ['a name is declared twice', "programFlag('a'); programText('a')", /"a" is already the name of/],
    ['a text has a plural', "programText('a', { texts: { x: _n('%d a', '%d b', 1) } })", /cannot have a plural/],
    ['a text already has its arguments', "programText('a', { texts: { x: sprintf(__('%d a'), 1) } })", /the program gives the arguments/],
    ['a condition is not a state', "when('x', quit)", /when\(\) expects a state that is on or off/],
    ['a condition has no action', 'when(state(true))', /when\(\) expects an action/],
  ];
  for (const [what, line, says] of declared) {
    it(`when ${what}, then the build says so`, async () => {
      const { errors } = await tryApp(`${line};\nexport default function App() { return (<window title="M"><text>x</text></window>); }\n`);
      assert.match(errors.join('\n'), says);
    });
  }

  it('when a command calls the program or has a condition, then the build says so', async () => {
    for (const run of ["call('a')", 'when(state(true), quit)']) {
      const { errors } = await tryApp(`const run = ${run};\nexport const commands = { '--a': { description: 'A', run } };\nexport default function App() { return (<window title="M"><text>x</text></window>); }\n`);
      assert.match(errors.join('\n'), /command "--a" cannot use call\(\) or when\(\)/);
    }
  });

  it('when the screens of setup use the program, then the build says so', async () => {
    for (const body of ["<button onClick={call('a')}>b</button>", "<text visible={not(programFlag('f'))}>x</text>", "<text>{programText('t')}</text>", "<table rows={programRows('r')}><column width={1}>N</column></table>"]) {
      const { errors } = await tryApp(`export const setup = () => <window title="S"><steps><step id="one">${body}</step></steps></window>;\nexport default function App() { return (<window title="M"><text>x</text></window>); }\n`);
      assert.match(errors.join('\n'), /the program does not run in the screens of setup/, body);
    }
  });

  it('when a condition asks about the selection of a table in another window, then the build says so', async () => {
    const { errors } = await tryApp(`const t = choice('none');
export const windows = { ask: () => <window title="A"><button onClick={when(is(t, 'none'), closeWindow)}>Ok</button></window> };
export default function App() { return (<window title="M"><table group={t}><column width={1}>N</column></table><button onClick={() => openWindow('ask')}>o</button></window>); }
`);
    assert.match(errors.join('\n'), /the selection of a <table> is only known in its own window/);
  });
});

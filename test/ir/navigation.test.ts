// <radio row>, <select group> with <option>, not(…), and enabled inside an enabled group.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProjectIr } from '../../src/project/build.ts';
import { layoutOf } from '../../src/gen/layout.ts';

const fixture = fileURLToPath(new URL('../fixtures/hello-app', import.meta.url));
const STATES = `import gear from './gear.svg';
const page = choice('general');
const kind = choice('none', { save: 'proxy' });
const on = state(false, { save: 'on' });
const auth = state(false, { save: 'auth' });
const count = state('3');
`;

async function build(body: string, translated = false, extra = '') {
  const dir = mkdtempSync(join(tmpdir(), 'forge-navigation-'));
  try {
    cpSync(fixture, dir, { recursive: true });
    if (translated) mkdirSync(join(dir, 'languages'), { recursive: true });
    writeFileSync(join(dir, 'gear.svg'), '<svg viewBox="0 0 2 2"><path d="M0 0h2v2H0z"/></svg>');
    writeFileSync(join(dir, 'App.tsx'), `${STATES}${extra}export default function App() {\n  return (<window title="Main">${body}</window>);\n}\n`);
    writeFileSync(join(dir, 'App.css'), '');
    return await buildProjectIr(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const errorsOf = async (body: string): Promise<string> => (await build(body)).errors.join('\n');

const ROWS = '<radio row group={page} value="general" icon={gear} count={count}>General</radio><radio row group={page} value="more" count={0}>More</radio><view visible={is(page, "more")}><text>x</text></view>';
const SELECT = '<select group={kind}><option value="none">None</option><option value="http">HTTP</option></select>';

describe('given rows that pick a page', () => {
  it('when the app is built, then each is a radio drawn as a row, with its drawing and its count', async () => {
    const { ir, errors } = await build(ROWS);
    assert.deepEqual(errors, []);
    const [first, second] = ir!.root.children;
    assert.equal(first.kind, 'radio');
    assert.equal(first.row, true);
    assert.equal(first.icon, 0);
    assert.deepEqual(first.count, { kind: 'state', state: 's0' });
    assert.deepEqual(second.count, { kind: 'literal', value: '0' });
    assert.equal(ir!.icons!.length, 1);
    const [row] = layoutOf(ir!.root).children;
    assert.deepEqual([row.row, row.icon, row.count], [true, 0, { kind: 'state', state: 's0' }]);
  });
  it('when the count is a message, then it is translated like any text', async () => {
    const { ir } = await build('<radio row group={page} value="general" count={__("none")}>G</radio>', true);
    assert.ok(ir!.messages.some((message) => message.text === 'none'));
  });
  it('when row, icon or count are misused, then the build says how', async () => {
    assert.match(await errorsOf('<checkbox row checked={on}>x</checkbox>'), /row is only supported on <radio>/);
    assert.match(await errorsOf('<radio row="yes" group={page} value="general">x</radio>'), /row is a bare attribute/);
    assert.match(await errorsOf('<radio group={page} value="general" icon={gear}>x</radio>'), /icon is only supported on <button> and <radio row>/);
    assert.match(await errorsOf('<radio group={page} value="general" count={1}>x</radio>'), /count is only supported on <radio row>/);
    assert.match(await errorsOf('<radio row group={page} value="general" count={on}>x</radio>'), /count must be a number, a text or a state with a text/);
  });
});

describe('given a list to pick one value from', () => {
  it('when the app is built, then it has an option for each value of the choice', async () => {
    const { ir, errors } = await build(SELECT);
    assert.deepEqual(errors, []);
    const [select] = ir!.root.children;
    assert.equal(select.kind, 'select');
    assert.deepEqual(select.select, { group: 'c1' });
    assert.deepEqual(select.children.map((option) => [option.kind, option.content]), [['option', { kind: 'literal', value: 'None' }], ['option', { kind: 'literal', value: 'HTTP' }]]);
    assert.deepEqual(select.children.map((option) => ir!.flags!.find((flag) => flag.id === option.checked)!.choice!.value), ['none', 'http']);
    const [laid] = layoutOf(ir!.root).children;
    assert.deepEqual(laid.options!.map((option) => [option.flag, option.text]), select.children.map((option) => [option.checked, option.content]));
    assert.deepEqual(laid.children, []);
    assert.equal(laid.languages, undefined);
  });
  it('when it has translations, then its options are messages and it needs no language folder of its own', async () => {
    const { ir } = await build(SELECT, true);
    assert.ok(ir!.messages.some((message) => message.text === 'None'));
  });
  it('when it is enabled and visible by a state, then it says so', async () => {
    const { ir, errors } = await build(`<select group={kind} enabled={on} visible={auth}><option value="none">None</option></select><group title="G" enabled={on}>${SELECT.replace('kind', 'page').replace('"none"', '"general"')}</group>`);
    assert.deepEqual(errors, []);
    const [select, group] = ir!.root.children;
    assert.ok(select.enabledBy && select.visibleBy);
    assert.equal(group.children[0].enabledBy, group.enabledBy);
  });
  it('when it is misused, then the build says how', async () => {
    assert.match(await errorsOf('<select group={kind}></select>'), /<select group> needs at least one <option>/);
    assert.match(await errorsOf('<select group={kind}><text>x</text></select>'), /<select group> can only contain <option> elements/);
    assert.match(await errorsOf('<select group={on}><option value="a">A</option></select>'), /<select> needs group=\{…\}, a choice\('…'\), or the language attribute/);
    assert.match(await errorsOf('<option value="a">A</option>'), /<option> is only supported in a <select group>/);
    assert.match(await errorsOf('<select group={kind}><option>A</option></select>'), /<option> needs value="…"/);
    assert.match(await errorsOf('<select group={kind}><option value="none">A</option><option value="none">B</option></select>'), /two <radio> or <option> of the same choice with the value "none"/);
    assert.match(await errorsOf('<select group={kind}><option value="http">A</option></select>'), /choice "proxy": no <radio> or <option> has the value "none" it starts with/);
    assert.match(await errorsOf(`${SELECT}<text visible={is(kind, "socks")}>x</text>`), /is\(…, "socks"\): no <radio> or <option> has that value/);
  });
});

describe('given not() of a state', () => {
  it('when the app is built, then it is a state made of the other one, which comes first', async () => {
    const { ir, errors } = await build(`${SELECT}<checkbox checked={on}>x</checkbox><button enabled={not(is(kind, "none"))}>a</button><button visible={not(on)}>b</button><button enabled={not(on)}>c</button>`);
    assert.deepEqual(errors, []);
    const flags = ir!.flags!;
    const at = (id: string) => flags.findIndex((flag) => flag.id === id);
    const [, , first, second, third] = ir!.root.children;
    const none = flags.find((flag) => flag.choice?.value === 'none')!;
    const made = flags[at(first.enabledBy!)];
    assert.deepEqual(made.derived, { op: 'not', of: none.id });
    assert.equal(made.initial, false);
    assert.equal(made.save, undefined);
    assert.ok(at(made.id) > at(none.id));
    assert.equal(second.visibleBy, third.enabledBy, 'the same not() is one state');
    assert.equal(flags[at(second.visibleBy!)].initial, true);
  });
  it('when it is shown as a box or given something else, then the build says how', async () => {
    assert.match(await errorsOf('<checkbox checked={not(on)}>x</checkbox>'), /checked needs a state of its own, not one computed from others/);
    assert.match(await errorsOf('<button enabled={not(true)}>x</button>'), /not\(\) expects a state that is on or off/);
  });
});

describe('given a control that is enabled inside an enabled group', () => {
  const BODY = '<checkbox checked={on}>On</checkbox><checkbox checked={auth}>Auth</checkbox><group title="A" enabled={on}><input value={count} /><group title="B" enabled={auth}><button>x</button><button enabled={on}>y</button></group></group>';
  it('when the app is built, then it needs every one of them', async () => {
    const { ir, errors } = await build(BODY);
    assert.deepEqual(errors, []);
    const flags = ir!.flags!;
    const flag = (id: string) => flags.find((other) => other.id === id)!;
    const [on, auth, outer] = ir!.root.children;
    const [field, inner] = outer.children;
    const [plain, own] = inner.children;
    assert.equal(field.enabledBy, on.checked);
    assert.deepEqual(flag(inner.enabledBy!).derived, { op: 'all', of: [on.checked, auth.checked] });
    assert.equal(plain.enabledBy, inner.enabledBy);
    assert.equal(own.enabledBy, inner.enabledBy, 'a state asked for twice counts once');
  });
});

describe('given unsaved() behind not()', () => {
  it('when it is used where changes are stored at once, then the build refuses', async () => {
    assert.match(await errorsOf('<checkbox checked={on}>x</checkbox><button enabled={not(unsaved())}>a</button>'), /unsaved\(\) only works in a window of export const windows/);
  });
});

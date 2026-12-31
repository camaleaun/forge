// <menubar>, <menu>, <item>, <separator> and contextMenu={…}.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { layoutOf, macMenus } from '../../src/gen/layout.ts';
import type { MenuEntry } from '../../src/gen/layout.ts';
import { windowFlags } from '../../src/gen/extra-windows.ts';
import { app, nodesOf, tryApp } from './menu-app.ts';

const APP = `const bar = state(true, { save: 'bar' });
const action = choice('none', { save: 'action' });
const busy = state(false);
function Row() { return <menu><item onClick={() => openWindow('about')}>{__('Properties')}</item></menu>; }
function About() { return (<window title="About"><view contextMenu={<menu><item checked={state(false, { save: 'log' })}>{__('Log')}</item></menu>}><text>x</text></view></window>); }
export const windows = { about: About, add: () => <window title="Add"><text>a</text></window> };
export default function App() {
  return (<window title="M">
    <menubar>
      <menu title={__('&File')}>
        <item id="addItem" shortcut="Ctrl+O" onClick={() => openWindow('add')}>{__('&Add...')}</item>
        <separator />
        <only windows><item>Windows only</item></only>
        <separator />
        <item role="quit" onClick={quit}>{__('E&xit')}</item>
      </menu>
      <menu title={__('&Options')}>
        <item role="preferences" shortcut="Ctrl+P">{__('&Preferences')}</item>
        <separator />
        <item id="barItem" shortcut="F6" checked={bar}>{__('Status &Bar')}</item>
        <menu title={__('Auto Shutdown')}>
          <item checked={is(action, 'none')}>{__('Disabled')}</item>
          <item checked={is(action, 'quit')} enabled={not(busy)}>{__('Quit')}</item>
        </menu>
      </menu>
      <menu title={__('&Help')}>
        <item href="https://example.com/">{__('Webpage')}</item>
        <item role="about" onClick={() => openWindow('about')}>{__('About')}</item>
      </menu>
    </menubar>
    <view id="status" visible={bar}><text>s</text></view>
    <radio row group={action} value="none" contextMenu={<Row />}>None</radio>
    <text contextMenu={<except web><menu><item>x</item></menu></except>}>no menu on the web</text>
  </window>);
}
`;

const titles = (entries: MenuEntry[]): unknown[] => entries.map((entry) => (entry.kind === 'separator' ? '-' : entry.kind === 'menu' ? [(entry.title as { text: string }).text, titles(entry.items)] : (entry.text as { text?: string; value?: string }).text ?? (entry.text as { value: string }).value));

describe('given an app with menus', () => {
  it('when it is built, then the menubar and the context menus are children of their window and element', async () => {
    const ir = await app(APP);
    assert.equal(ir.root.children[0].kind, 'menubar');
    const radio = ir.root.children.find((child) => child.kind === 'radio')!;
    assert.deepEqual(radio.children.map((child) => child.kind), ['menu']);
    assert.deepEqual(ir.root.children.find((child) => child.kind === 'text')!.children, [], '<except web> leaves no menu');
  });
  it('when an item has a shortcut, then it is read into its parts', async () => {
    const nodes = nodesOf((await app(APP)).root);
    assert.deepEqual(nodes.find((node) => node.id === 'addItem')!.shortcut, { ctrl: true, key: 'O' });
    assert.deepEqual(nodes.find((node) => node.id === 'barItem')!.shortcut, { key: 'F6' });
  });
  it('when an item shows a value of a choice, then it is a radio item and no <radio> is needed for that value', async () => {
    const ir = await app(APP);
    const items = nodesOf(ir.root).filter((node) => node.kind === 'item' && node.radio);
    assert.deepEqual(items.map((node) => ir.flags!.find((flag) => flag.id === node.checked)!.choice!.value), ['none', 'quit']);
  });
  it('when a window is opened only from a menu or a context menu, then it is part of the app', async () => {
    assert.deepEqual((await app(APP)).windows!.map((window) => window.name).sort(), ['about', 'add']);
  });
  it('when texts are only in menus, then they are messages', async () => {
    const texts = (await app(APP)).messages.map((message) => message.text);
    for (const text of ['&File', 'Auto Shutdown', 'Status &Bar', 'Properties', 'Log']) assert.ok(texts.includes(text), text);
  });
  it('when a context menu of a second window shows a state, then the window carries it', async () => {
    const ir = await app(APP);
    const about = ir.windows!.find((window) => window.name === 'about')!;
    assert.ok(windowFlags(ir, about.root)!.some((flag) => flag.save === 'log'));
  });
});

describe('given the layout of menus', () => {
  it('when it is read, then menus are apart from the children and separators are tidy', async () => {
    const root = layoutOf((await app(APP)).root);
    assert.deepEqual(root.children.map((child) => child.kind), ['box', 'radio', 'text']);
    assert.deepEqual(titles(root.menubar!), [
      ['&File', ['&Add...', '-', 'E&xit']],
      ['&Options', ['&Preferences', '-', 'Status &Bar', ['Auto Shutdown', ['Disabled', 'Quit']]]],
      ['&Help', ['Webpage', 'About']],
    ]);
    assert.deepEqual(titles(root.children[1].contextMenu!), ['Properties']);
    assert.equal(root.children[1].children.length, 0);
  });
  it('when it is read for macOS, then About, Preferences and Exit leave for the application menu', async () => {
    const { application, menus } = macMenus(layoutOf((await app(APP)).root).menubar!);
    assert.deepEqual(Object.keys(application).sort(), ['about', 'preferences', 'quit']);
    assert.deepEqual(application.preferences!.shortcut, { ctrl: true, key: ',' });
    assert.deepEqual(application.quit!.shortcut, { ctrl: true, key: 'Q' });
    assert.deepEqual(titles(menus), [
      ['&File', ['&Add...']],
      ['&Options', ['Status &Bar', ['Auto Shutdown', ['Disabled', 'Quit']]]],
      ['&Help', ['Webpage']],
    ]);
  });
});

describe('given a link item inside an enabled group', () => {
  it('when it is built, then it stays always enabled', async () => {
    const ir = await app(`const on = state(false);
export default function App() { return (<window title="M"><group title="g" enabled={on}><text contextMenu={<menu><item href="https://example.com/">x</item></menu>}>t</text></group></window>); }
`);
    assert.equal(nodesOf(ir.root).find((node) => node.kind === 'item')!.enabledBy, undefined);
  });
});

describe('given the shortcuts that macOS gives to items with a role', () => {
  const source = `export default function App() { return (<window title="M"><menubar><menu title="F"><item shortcut="Ctrl+Q">x</item><item role="quit" onClick={quit}>q</item></menu></menubar></window>); }
`;
  it('when another item has one, then it is used twice on macOS only', async () => {
    assert.match((await tryApp(source, 'macos')).errors.join('\n'), /"Ctrl\+Q" is used twice/);
    assert.deepEqual((await tryApp(source, 'linux')).errors, []);
  });
});

const wrong = (body: string, before = '') => `const on = state(false);
${before}
export default function App() { return (<window title="M">${body}</window>); }
`;
const file = (items: string) => `<menubar><menu title="F">${items}</menu></menubar>`;

describe('given menus written wrong', () => {
  const CASES: [string, string, RegExp][] = [
    ['a menubar inside a view', `<view>${file('')}</view>`, /<menubar> is a direct child of the app's <window>/],
    ['two menubars', `${file('')}${file('')}`, /only one <menubar>/],
    ['an item outside a menu', '<item>x</item>', /<item> is only supported in a <menu>/],
    ['a separator outside a menu', '<separator />', /<separator> is only supported in a <menu>/],
    ['a menu on its own', '<menu title="m" />', /<menu> is only supported in a <menubar>, a <menu> or contextMenu/],
    ['text in a menubar', '<menubar><text>x</text></menubar>', /<menubar> can only contain <menu>/],
    ['a button in a menu', file('<button>x</button>'), /<menu> can only contain <item>, <menu> and <separator>/],
    ['a menu without a title', '<menubar><menu></menu></menubar>', /<menu> needs a title/],
    ['an item that does two things', file('<item checked={on} onClick={quit}>x</item>'), /onClick, checked or href, only one/],
    ['a link that can be disabled', file('<item href="https://example.com/" enabled={on}>x</item>'), /<item href> is always enabled/],
    ['an unknown role', file('<item role="help">x</item>'), /role must be "about", "preferences", "quit" or "show"/],
    ['the same role twice', file('<item role="about">x</item><item role="about">y</item>'), /two <item> with role="about"/],
    ['an unknown key', file('<item shortcut="Ctrl+Home">x</item>'), /unknown shortcut "Ctrl\+Home"/],
    ['a letter without Ctrl', file('<item shortcut="Shift+O">x</item>'), /"Shift\+O" needs Ctrl/],
    ['the same shortcut twice', file('<item shortcut="Ctrl+O">x</item><item shortcut="Ctrl+O">y</item>'), /shortcut "Ctrl\+O" is used twice/],
    ['a shortcut in a context menu', '<text contextMenu={<menu><item shortcut="F2">x</item></menu>}>t</text>', /shortcut is only supported in the <menubar>/],
    ['a computed state on an item', file('<item checked={not(on)}>x</item>'), /checked needs a state of its own/],
    ['visible on an item', file('<item visible={on}>x</item>'), /visible is only supported on/],
    ['a context menu that is not a menu', '<text contextMenu={<text>x</text>}>t</text>', /contextMenu takes one <menu>/],
    ['a context menu on an input', '<input value={state(\'\')} contextMenu={<menu />} />', /contextMenu is only supported on/],
  ];
  for (const [what, body, says] of CASES) {
    it(`when there is ${what}, then the error says so with line and column`, async () => {
      const { errors } = await tryApp(wrong(body));
      assert.match(errors.join('\n'), says);
      assert.match(errors[0], /^App\.tsx:\d+:\d+: /);
    });
  }
  it('when a second window has a menubar, then it is an error', async () => {
    const { errors } = await tryApp(wrong('<button onClick={() => openWindow(\'w\')}>o</button>', `export const windows = { w: () => <window title="W">${file('')}</window> };`));
    assert.match(errors.join('\n'), /<menubar> is a direct child of the app's <window>/);
  });
});

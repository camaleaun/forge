// <tray>: an icon with a menu in the system's tray.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { app, nodesOf, tryApp } from './menu-app.ts';
import { TRAY_APP } from './tray-app.ts';
import { layoutOf } from '../../src/gen/layout.ts';

const window = (body: string, head = ''): string => `${head}
export default function App() { return (<window title="Main">${body}</window>); }`;
const QUIT = '<item role="show">Show</item><item onClick={quit}>Quit</item>';

describe('given a <tray>', () => {
  it('when the app is built, then it is a child of the window that holds what a menu holds', async () => {
    const ir = await app(TRAY_APP);
    const tray = ir.root.children.find((child) => child.kind === 'tray')!;
    assert.deepEqual(tray.children.map((child) => child.kind), ['item', 'separator', 'item', 'item', 'menu', 'separator', 'item']);
    assert.equal(tray.children[0].role, 'show');
    assert.equal(tray.closeToTray, ir.flags!.find((flag) => flag.save === 'closeToTray')!.id);
    assert.ok(ir.messages.some((message) => message.text === '&Show app') || nodesOf(tray).length > 0);
  });
  it('when the layout is made, then the tray is apart from the boxes', async () => {
    const layout = layoutOf((await app(TRAY_APP)).root);
    assert.deepEqual(layout.children.map((child) => child.kind), ['text', 'checkbox']);
    assert.equal(layout.tray!.entries.length, 7);
    assert.equal(typeof layout.tray!.closeToTray, 'string');
  });
  it('when closeToTray is bare, then it is always on, and without it closing quits', async () => {
    const always = await app(window(`<tray closeToTray>${QUIT}</tray>`));
    assert.equal(always.root.children[0].closeToTray, true);
    const never = await app(window(`<tray>${QUIT}</tray>`));
    assert.equal(never.root.children[0].closeToTray, undefined);
  });

  const refused: [string, string, RegExp, string?][] = [
    ['it is inside a view', `<view><tray>${QUIT}</tray></view>`, /<tray> is a direct child of the app's <window>/],
    ['there are two', `<tray>${QUIT}</tray><tray>${QUIT}</tray>`, /only one <tray>/],
    ['it is empty', '<tray></tray>', /<tray> needs at least one <item>/],
    ['it holds something else', '<tray><text>no</text></tray>', /<tray> can only contain/],
    ['an item has a shortcut', '<tray><item shortcut="F5">x</item></tray>', /shortcut is only supported in the <menubar>/],
    ['an item has a role of the menu bar', '<tray><item role="quit" onClick={quit}>x</item></tray>', /in a <tray>, role must be "show"/],
    ['role="show" has an action', '<tray><item role="show" onClick={quit}>x</item></tray>', /<item role="show"> takes no onClick, checked or href/],
    ['role="show" is outside a tray', '<menubar><menu title="F"><item role="show">x</item></menu></menubar>', /role="show" is only supported in a <tray>/],
    ['closeToTray is not a state', `<tray closeToTray="yes">${QUIT}</tray>`, /closeToTray is a bare attribute or a state/],
    ['closeToTray is somewhere else', '<view closeToTray />', /closeToTray is only supported on <tray>/],
    ['closing hides it with no way back', '<tray closeToTray><item onClick={quit}>Quit</item></tray>', /needs an <item role="show">/],
    ['closing hides it with no way to quit', '<tray closeToTray><item role="show">Show</item></tray>', /needs an <item onClick=\{quit\}>/],
  ];
  for (const [when, body, error] of refused) {
    it(`when ${when}, then the build says so`, async () => {
      const { errors } = await tryApp(window(body));
      assert.match(errors.join('\n'), error);
    });
  }

  it('when another window has one, then the build says so', async () => {
    const { errors } = await tryApp(`function Other() { return (<window title="O"><tray>${QUIT}</tray></window>); }
export const windows = { other: Other };
${window('<button onClick={() => openWindow(\'other\')}>o</button>')}`);
    assert.match(errors.join('\n'), /<tray> is a direct child of the app's <window>/);
  });
  it('when the window has <steps>, then the build says so', async () => {
    const { errors } = await tryApp(window(`<steps><step id="one"><text>a</text></step></steps><tray>${QUIT}</tray>`));
    assert.match(errors.join('\n'), /a <window> with <steps> cannot have a <tray>/);
  });
});

// <input lines={…}> and overflow: scroll.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { layoutOf } from '../../src/gen/layout.ts';
import { checkPieces, PIECES } from '../../src/gen/pieces.ts';
import { generateProject, TARGETS } from '../../src/gen/index.ts';
import { renderPage } from '../../src/dev/render.ts';
import { app, tryApp } from '../ir/menu-app.ts';
import { browser, open } from './preview-dom.ts';

const APP = `const trackers = state('one\\ntwo');
const name = state('x');
export default function App() {
  return (<window title="M">
    <view id="page"><input id="list" value={trackers} lines={4} /><input id="name" value={name} /><text id="echo">{trackers}</text></view>
    <button id="cancel" cancel onClick={quit}>Cancel</button>
    <button id="ok" primary onClick={() => name.set('ok')}>OK</button>
  </window>);
}
`;
const CSS = '#page { overflow: scroll; flex: 1; }';

const wrong = (body: string) => `const port = state(1, { min: 1, max: 9 });
const text = state('');
export default function App() { return (<window title="M">${body}</window>); }
`;

describe('given a field of several lines and a view that scrolls', () => {
  it('when the app is built, then the IR and the layout say so, and nothing else changes', async () => {
    const root = layoutOf((await app(APP, 'web', CSS)).root);
    const page = root.children[0];
    assert.equal(page.scroll, true);
    assert.deepEqual(page.children.map((child) => child.lines), [4, undefined, undefined]);
    assert.equal('scroll' in root, false);
    assert.equal(layoutOf((await app(APP, 'web', '#page { overflow: visible; }')).root).children[0].scroll, undefined);
  });

  const CASES: [string, string, string, RegExp][] = [
    ['lines that are not a whole number of 2 or more', '<input value={text} lines={1} />', '', /App\.tsx:\d+:\d+: <input> lines must be a whole number of 2 or more/],
    ['lines on a number', '<input value={port} lines={3} />', '', /lines needs a state with a text/],
    ['lines on a text', '<text lines={3}>x</text>', '', /lines is only supported on <input>/],
    ['overflow on a group', '<group title="g"><text>x</text></group>', 'group { overflow: scroll; }', /App\.css:1:9: "overflow" is not supported on <group>/],
    ['overflow inside @media', '<view />', '@media (max-width: 300px) { view { overflow: scroll; } }', /"overflow" is not supported inside @media/],
    ['another overflow', '<view />', 'view { overflow: hidden; }', /invalid value "hidden" for "overflow"/],
  ];
  for (const [what, body, css, says] of CASES) {
    it(`when there is ${what}, then the error says so`, async () => {
      assert.match((await tryApp(wrong(body), 'web', css)).errors.join('\n'), says);
    });
  }

  for (const [piece, css, source, says] of [
    ['multiline-input', '', wrong('<input value={text} lines={2} />'), /App\.tsx:\d+:\d+: <input lines> is not available on \w+ yet/],
    ['scroll', 'view { overflow: scroll; }', wrong('<view />'), /App\.tsx:\d+:\d+: overflow: scroll is not available on \w+ yet/],
  ] as const) {
    it(`when a target lacks ${piece}, then the build stops there`, async () => {
      for (const target of TARGETS) {
        const ir = await app(source, target, css);
        assert.throws(() => checkPieces(ir, target, []), says);
        assert.doesNotThrow(() => checkPieces(ir, target, [piece]));
        if (!PIECES[target].includes(piece)) assert.throws(() => generateProject(ir, target), says);
      }
    });
  }
});

describe('given them in the preview', () => {
  // Built when first asked for: two builds at once would share the states being registered.
  let made: Promise<string> | undefined;
  const rendered = () => (made ??= app(APP, 'web', CSS).then((ir) => renderPage(ir)));
  it('when the page is rendered, then the field is a textarea and the view scrolls inside a window of fixed height', async () => {
    const page = await rendered();
    assert.match(page, /<textarea id="list" data-field="s0" rows="4"[^>]*>\none\ntwo<\/textarea>/);
    assert.match(page, /<div id="page" data-scroll[^>]*>/);
    assert.doesNotMatch(page, /overflow:scroll/);
    assert.match(page, /\[data-scroll\]\{overflow:hidden auto;min-height:0\}/);
    assert.match(page, /<div id="window_0" style="[^"]*;height:100vh;/);
  });
  it('when it is typed in, then the state follows with its lines', async () => {
    const page = open(await rendered(), browser());
    assert.equal(page.byId('list').value, 'one\ntwo');
    page.byId('list').value = 'a\nb\nc';
    page.byId('list').fire('input');
    assert.equal(page.byId('echo').textContent, 'a\nb\nc');
  });
  it('when Enter is pressed in it, then it is its own; Escape still cancels', async () => {
    const page = open(await rendered(), browser());
    const press = (key: string) => {
      let prevented = false;
      page.dispatch('document:keydown', { key, target: Object.assign(page.byId('list'), { tagName: 'TEXTAREA' }), preventDefault: () => { prevented = true; } });
      return prevented;
    };
    assert.equal(press('Enter'), false);
    assert.equal(page.byId('name').value, 'x');
    assert.equal(press('Escape'), true);
  });
});

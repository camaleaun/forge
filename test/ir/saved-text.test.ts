// G8: state('', { save: 'name' }), chooseFile() and chooseFolder().
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { layoutOf } from '../../src/gen/layout.ts';
import { savedTexts, withWindowMembers } from '../../src/gen/extra-windows.ts';
import { app, nodesOf, tryApp } from './menu-app.ts';

const APP = `const dir = state('', { save: 'dir' });
const name = state('x', { save: 'name' });
const other = state('y');
function Prefs() {
  return (<window title="P">
    <input id="dir" value={dir} />
    <button id="folder" onClick={chooseFolder(dir)}>...</button>
    <button id="file" onClick={chooseFile(name, { name: __('Torrent files'), extensions: ['torrent'] })}>...</button>
    <button id="apply" enabled={unsaved()} onClick={saveSettings}>Apply</button>
  </window>);
}
export const windows = { prefs: Prefs };
export default function App() {
  return (<window title="M"><text>{other}</text><button onClick={() => openWindow('prefs')}>O</button></window>);
}
`;

describe('given a text that is remembered', () => {
  it('when the app is built, then its state has the name it is stored under, and unsaved() is taken', async () => {
    const ir = await app(APP);
    assert.deepEqual(ir.states.map((s) => s.save), ['dir', 'name', undefined]);
    assert.equal('save' in ir.states[2], false);
  });

  const wrong: [string, string, RegExp][] = [
    ['the name is not plain', "const a = state('', { save: 'a b' });", /save must be a name of letters, digits and _/],
    ['the name is that of a box', "const b = state(false, { save: 'a' }); const a = state('', { save: 'a' });", /"a" is used by two states/],
    ['the name is that of an earlier text', "const a = state('', { save: 'a' }); const b = choice('x', { save: 'a' });", /"a" is used by two states/],
    ['the text is a translation', "const a = state(__('Home'), { save: 'a' });", /a saved text starts with a plain string/],
  ];
  for (const [what, states, says] of wrong) {
    it(`when ${what}, then the build says so`, async () => {
      const { errors } = await tryApp(`${states}\nexport default function App() { return (<window title="M" />); }\n`);
      assert.match(errors.join('\n'), says);
    });
  }

  it('when a window is read, then the saved texts it shows or changes are known', async () => {
    const ir = await app(APP);
    assert.deepEqual(savedTexts(ir, ir.windows![0].root).map((s) => s.id), ['s0', 's1']);
    assert.deepEqual(savedTexts(ir, ir.root), []);
  });
});

describe('given a button that chooses a file or a folder', () => {
  it('when the app is built, then the button says what it chooses and into which state, and has no handler', async () => {
    const ir = await app(APP);
    const nodes = nodesOf(ir.windows![0].root);
    const folder = nodes.find((n) => n.id === 'folder')!;
    assert.deepEqual(folder.choose, { what: 'folder', state: 's0' });
    assert.equal(folder.on, undefined);
    assert.deepEqual(nodes.find((n) => n.id === 'file')!.choose, { what: 'file', state: 's1', filter: { name: { kind: 'message', text: 'Torrent files' }, extensions: ['torrent'] } });
    assert.ok(ir.messages.some((message) => message.text === 'Torrent files'));
    assert.deepEqual(layoutOf(ir.windows![0].root).children[1].choose, { what: 'folder', state: 's0' });
  });

  const wrong: [string, string, RegExp][] = [
    ['it is called inside a handler', "<button onClick={() => chooseFolder(dir)}>x</button>", /chooseFolder\(\) is the whole onClick of a <button>/],
    ['the state is not a text', "<button onClick={chooseFile(on)}>x</button>", /chooseFile\(\) takes a state with a text/],
    ['it is on a menu item', "<view contextMenu={<menu><item onClick={chooseFolder(dir)}>x</item></menu>} />", /is the whole onClick of a <button>/],
    ['an extension is not plain', "<button onClick={chooseFile(dir, { name: 'T', extensions: ['.a b'] })}>x</button>", /extensions are letters and digits/],
  ];
  for (const [what, body, says] of wrong) {
    it(`when ${what}, then the build says so`, async () => {
      const { errors } = await tryApp(`const dir = state(''); const on = state(false);\nexport default function App() { return (<window title="M">${body}</window>); }\n`);
      assert.match(errors.join('\n'), says);
    });
  }
});

// What a generator writes for a window, cut down to what the shared code works on.
const SOURCE = `#include "forge_app.hpp"

class GtkSurface : public Surface {
 private:
};

void load_flags() {
}

void save_flags() {
}

void sync_flags() {
}

void activate() {
  load_flags();
  sync_flags();
  save_flags();
}
`;

describe('given a window of a macOS or Linux app that stores texts', () => {
  it('when only texts are saved, then it reads, keeps what it changed and compares them', async () => {
    const ir = await app(APP, 'linux');
    const view = { ...ir, root: ir.windows![0].root, flags: ir.flags };
    const out = withWindowMembers(SOURCE, view, 'linux', 'prefs');
    assert.match(out, /std::string g_base_text\[2\];/);
    assert.match(out, /g_base_text\[i\] = g_text\[i\];/);
    assert.match(out, /if \(mine_text\[i\] != before_text\[i\]\) g_text\[i\] = mine_text\[i\];/);
    assert.match(out, /g_text\[0\] != g_base_text\[0\] \|\| g_text\[1\] != g_base_text\[1\]/);
    assert.match(out, /void save_settings\(\) override \{ save_and_tell\(\); \}/);
    assert.doesNotMatch(out, /\[0\];/);
  });
  it('when only another window stores a text, then the app still defines what that window calls', async () => {
    const ir = await app(APP, 'linux');
    const out = withWindowMembers(`${SOURCE}\nint forge_app::run_ui(int argc, char** argv) {\n}\n`, ir, 'linux');
    assert.match(out, /void forge_app::add_saved_hook\(void \(\*hook\)\(\)\)/);
    assert.match(out, /void forge_app::saved_changed\(\)/);
  });
});

// An app with menus, a field of several lines and a view that scrolls, as a person writes it.
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { buildProjectIr } from '../../src/project/build.ts';
import type { Ir } from '../../src/ir/types.ts';

const fixture = fileURLToPath(new URL('../fixtures/hello-app', import.meta.url));

export const APP = `const log = state('-');
const notes = state('one');
const bar = state(true);
const off = state(false);
const last = state('');
const first = state('');
const mode = choice('a', { save: 'mode' });
const buttons = [1, 2, 3, 4, 5, 6, 7, 8];
function Prefs() {
  return (<window title="Prefs">
    <view class="page" contextMenu={<menu><item checked={bar}>Bar in window</item></menu>}>
      <input value={notes} lines={2} />
    </view>
    <button cancel onClick={closeWindow}>Close</button>
  </window>);
}
function Setup() {
  return (<window title="Setup"><steps><step id="one">
    <view class="page"><input value={notes} lines={3} enabled={bar} /><text contextMenu={<menu><item onClick={quit}>Leave</item></menu>}>t</text></view>
  </step></steps></window>);
}
export const windows = { prefs: Prefs };
export const setup = Setup;
export default function App() {
  return (<window title="Main">
    <menubar>
      <menu title={__('&File')}>
        <item shortcut="Ctrl+O" onClick={() => log.set('open')}>{__('&Open')}</item>
        <item shortcut="Ctrl+Shift+1" onClick={() => log.set('shift')}>Shifted</item>
        <item shortcut="Delete" onClick={() => log.set('delete')}>Remove</item>
        <item shortcut="F6" onClick={() => log.set('f6')}>Function</item>
        <item shortcut="Ctrl+K" enabled={off} onClick={() => log.set('off')}>Greyed</item>
        <separator />
        <item role="quit" onClick={quit}>{__('E&xit')}</item>
      </menu>
      <menu title="Options">
        <item role="preferences" shortcut="Ctrl+P" onClick={() => openWindow('prefs')}>Preferences</item>
        <item checked={bar} shortcut="Ctrl+B">Status bar</item>
        <menu title="Mode">
          <item checked={is(mode, 'a')}>A</item>
          <item checked={is(mode, 'b')}>B</item>
        </menu>
      </menu>
      <menu title="Help">
        <item href="https://example.com/">Webpage</item>
        <item role="about" onClick={() => log.set('about')}>About</item>
      </menu>
    </menubar>
    <text class="log" contextMenu={<menu><item onClick={() => log.set('context')}>Act</item></menu>}>{log}</text>
    <input value={first} />
    <view class="page" visible={bar}>
      <input value={notes} lines={3} />
      <group title="More" contextMenu={<menu><item checked={bar}>Bar</item></menu>}>
        <button contextMenu={<menu><item>Own</item></menu>}>Own</button>
        {buttons.map((n) => <button onClick={() => log.set('button')}>{'Button ' + n}</button>)}
      </group>
      <input value={last} />
    </view>
    <view class="row"><button cancel onClick={() => log.set('cancel')}>Cancel</button><button primary onClick={() => log.set('primary')}>OK</button></view>
  </window>);
}
`;
export const CSS = `.page { overflow: scroll; flex: 1; border-radius: 4px; }
.row { flex-direction: row; }
window { width: 320px; height: 300px; }
`;

export async function menusIr(app = APP, css = CSS, translated = false): Promise<Ir> {
  const dir = mkdtempSync(join(tmpdir(), 'forge-macos-menus-'));
  try {
    cpSync(fixture, dir, { recursive: true });
    if (translated) mkdirSync(join(dir, 'languages'), { recursive: true });
    writeFileSync(join(dir, 'App.tsx'), `import './App.css';\n${app}`);
    writeFileSync(join(dir, 'App.css'), css);
    const { ir, errors } = await buildProjectIr(dir, 'macos');
    assert.deepEqual(errors, []);
    return ir!;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

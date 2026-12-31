// Apps with rows, lists of a choice and states computed from others, built from their source like any app: each target
// that lacks one of these pieces refuses them, so they are not in the IRs the targets share.
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProjectIr } from '../../src/project/build.ts';
import type { Ir } from '../../src/ir/types.ts';

const fixture = fileURLToPath(new URL('../fixtures/hello-app', import.meta.url));
const GEAR = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M4 4H20V20H4Z" fill="currentColor"/></svg>';

export async function irOf(source: string, css = ''): Promise<Ir> {
  const dir = mkdtempSync(join(tmpdir(), 'forge-windows-nav-'));
  try {
    cpSync(fixture, dir, { recursive: true });
    writeFileSync(join(dir, 'gear.svg'), GEAR);
    writeFileSync(join(dir, 'App.tsx'), `import './App.css';\n${source}`);
    writeFileSync(join(dir, 'App.css'), css);
    if (source.includes('<select language')) {
      mkdirSync(join(dir, 'languages'));
      writeFileSync(join(dir, 'languages', 'pt-BR.lang'), '');
    }
    const { ir, errors } = await buildProjectIr(dir);
    if (errors.length > 0) throw new Error(errors.join('\n'));
    return ir!;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// A sidebar of two rows with their pages, a list that enables a group inside a group, and a second window with tabs.
export const navIr = (): Promise<Ir> => irOf(`import gear from './gear.svg';
const page = choice('general');
const proxy = choice('none', { save: 'navProxy' });
const login = state(true, { save: 'navLogin' });
const found = state('3');
const tab = choice('first');
function Extra() {
  return (
    <window title="Tabs">
      <radio row group={tab} value="first">First</radio>
      <radio row group={tab} value="second">Second</radio>
      <view visible={is(tab, 'first')}><text>First tab</text></view>
      <view visible={is(tab, 'second')}><text>Second tab</text></view>
      <button cancel onClick={() => closeWindow()}>Cancel</button>
    </window>
  );
}
export const windows = { extra: Extra };
export default function App() {
  return (
    <window title="Navigation">
      <view class="side">
        <radio row group={page} value="general" icon={gear}>General</radio>
        <radio row group={page} value="network" count={found}>Network</radio>
      </view>
      <view visible={is(page, 'general')}><text>General page</text></view>
      <view visible={is(page, 'network')}><text>Network page</text></view>
      <select group={proxy}><option value="none">No proxy</option><option value="http">HTTP</option></select>
      <group title="Proxy" enabled={not(is(proxy, 'none'))}>
        <checkbox checked={login}>Login</checkbox>
        <group title="Password" enabled={login}><button onClick={() => found.set('12')}>Check</button></group>
      </group>
      <button onClick={() => openWindow('extra')}>Tabs</button>
    </window>
  );
}
`, `window { width: 320px; height: 420px; padding: 12px; gap: 8px; }
.side { gap: 2px; background: field; padding: 4px; }
`);

// A second window that keeps what is picked in its list until it is saved, as preferences do. `save`: how the choice
// is declared; `more`: what else the window has.
export const prefsIr = (save = ", { save: 'prefsProxy' }", more = ''): Promise<Ir> => irOf(`const proxy = choice('none'${save});
const kept = state(false, { save: 'prefsKept' });
function Prefs() {
  return (
    <window title="Preferences">
      ${more}
      <select group={proxy}><option value="none">No proxy</option><option value="http">HTTP</option></select>
      <button enabled={unsaved()} onClick={() => saveSettings()}>Apply</button>
      <button cancel onClick={() => closeWindow()}>Cancel</button>
    </window>
  );
}
export const windows = { prefs: Prefs };
export default function App() {
  return (<window title="Main"><button onClick={() => openWindow('prefs')}>Preferences</button></window>);
}
`);

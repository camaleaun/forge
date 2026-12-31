// An app with the pieces of navigation, built from source like a person's: in its window or in a second one.
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { buildProjectIr } from '../../src/project/build.ts';
import type { Ir } from '../../src/ir/types.ts';

const fixture = fileURLToPath(new URL('../fixtures/hello-app', import.meta.url));
export const NAVIGATION_STATES = `import gear from './gear.svg';
const page = choice('general', { save: 'page' });
const kind = choice('http', { save: 'proxy' });
const on = state(false, { save: 'on' });
const auth = state(false, { save: 'auth' });
const count = state('3');
`;

export async function navigationIr(body: string, { window = false, setup = false, css = '', states = NAVIGATION_STATES } = {}): Promise<Ir> {
  const dir = mkdtempSync(join(tmpdir(), 'forge-navigation-app-'));
  try {
    cpSync(fixture, dir, { recursive: true });
    mkdirSync(join(dir, 'languages'), { recursive: true });
    writeFileSync(join(dir, 'gear.svg'), '<svg viewBox="0 0 2 2"><path fill="currentColor" d="M0 0h2v2H0z"/></svg>');
    const app = setup
      ? `function Setup() { return (<window title="Setup"><steps><step id="one">${body}</step></steps></window>); }\nexport const setup = Setup;\nexport default function App() { return (<window title="Main"><text>x</text></window>); }\n`
      : window
      ? `function Prefs() { return (<window title="Preferences">${body}</window>); }\nexport const windows = { prefs: Prefs };\nexport default function App() { return (<window title="Main"><button onClick={() => openWindow('prefs')}>Open</button></window>); }\n`
      : `export default function App() { return (<window title="Main">${body}</window>); }\n`;
    writeFileSync(join(dir, 'App.tsx'), states + app);
    writeFileSync(join(dir, 'App.css'), css);
    const { ir, errors } = await buildProjectIr(dir);
    assert.deepEqual(errors, []);
    return ir!;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

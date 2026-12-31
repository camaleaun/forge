// unsaved(): on while a second window has something that is not what is stored, for an Apply button.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProjectIr } from '../../src/project/build.ts';
import { renderPage } from '../../src/dev/render.ts';
import { generateProject } from '../../src/gen/index.ts';

const fixture = fileURLToPath(new URL('../fixtures/hello-app', import.meta.url));
const APP = `const big = state(false, { save: 'big' });
const port = state(80, { min: 1, max: 99, save: 'port' });
function Prefs() { return (<window title="P"><checkbox checked={big}>Big</checkbox><input value={port} /><button enabled={unsaved()} onClick={saveSettings}>Apply</button></window>); }
export const windows = { prefs: Prefs };
export default function App() { return (<window title="Main"><button onClick={() => openWindow('prefs')}>Open</button></window>); }
`;

async function build(app = APP, target = 'macos') {
  const dir = mkdtempSync(join(tmpdir(), 'forge-unsaved-'));
  try {
    cpSync(fixture, dir, { recursive: true });
    writeFileSync(join(dir, 'App.tsx'), app);
    writeFileSync(join(dir, 'App.css'), '');
    return await buildProjectIr(dir, target);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('given an Apply button that waits for a change', () => {
  it('when the app is built, then unsaved() is a state of its own, off at first', async () => {
    const { ir, errors } = await build();
    assert.deepEqual(errors, []);
    assert.deepEqual(ir!.flags!.filter((flag) => flag.unsaved).map((flag) => flag.initial), [false]);
  });
  it('when it is used where changes are stored at once, then the build refuses', async () => {
    const main = APP.replace("<button onClick={() => openWindow('prefs')}>", "<button enabled={unsaved()} onClick={() => openWindow('prefs')}>");
    assert.match((await build(main)).errors.join('\n'), /unsaved\(\) only works in a window of export const windows/);
  });
  it('when the preview is rendered, then the button starts disabled and the page marks what tells it', async () => {
    const { ir } = await build();
    const page = renderPage(ir!, { window: 'prefs' });
    assert.match(page, /<button[^>]*data-enabled="(f\d+)" disabled[^>]*>Apply<\/button>/);
    assert.match(page, /data-unsaved="f\d+"/);
  });
  it('when the native windows are generated, then they compare with what was stored on every change', async () => {
    for (const [target, file] of [['macos', 'ui_window_prefs.mm'], ['linux', 'ui_window_prefs.cpp']] as const) {
      const code = generateProject((await build(APP, target)).ir!, target, {}).get(file) as string;
      assert.match(code, /void sync_flags\(\) \{\n  g_flags\[\d+\] = differs\(\);\n/, target);
      assert.match(code, /bool differs\(\) \{[\s\S]*?g_flags\[0\] != g_base\[0\]/, target);
      // A number counts as the field shows it, when it is right.
      assert.match(code, /read_number\([^;]*\) \? typed : g_number\[field\.second\]\) != g_base_number\[field\.second\]\) return true;/, target);
    }
  });
});

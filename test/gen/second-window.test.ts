// export const windows = { preferences }: a second window, opened by openWindow('preferences'), that keeps its
// changes until saveSettings() and drops them when closed without it.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProjectIr } from '../../src/project/build.ts';
import { generateProject } from '../../src/gen/index.ts';
import { renderPage } from '../../src/dev/render.ts';

const fixture = fileURLToPath(new URL('../fixtures/hello-app', import.meta.url));
const APP = `const big = state(false, { save: 'big' });
const open = () => openWindow('preferences');
const ok = () => { saveSettings(); closeWindow(); };
function Preferences() {
  return (<window title="Preferences"><link href="https://example.com/">Help</link><checkbox checked={big}>Big</checkbox><button onClick={ok}>OK</button><button cancel onClick={closeWindow}>Cancel</button></window>);
}
function Unused() { return (<window title="Unused"><text>never</text></window>); }
export const windows = { preferences: Preferences, unused: Unused };
export default function App() { return (<window title="Hi"><button onClick={open}>Preferences</button></window>); }
`;
async function build(target: string, app = APP) {
  const dir = mkdtempSync(join(tmpdir(), 'forge-window-'));
  try {
    cpSync(fixture, dir, { recursive: true });
    writeFileSync(join(dir, 'App.tsx'), app);
    writeFileSync(join(dir, 'App.css'), '');
    return await buildProjectIr(dir, target);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const files = async (target: string) => generateProject((await build(target)).ir!, target, {});

describe('given an app with a second window', () => {
  it('when it is built, then only the window something opens is part of it', async () => {
    const { ir, errors } = await build('macos');
    assert.deepEqual(errors, []);
    assert.deepEqual(ir!.windows!.map((window) => window.name), ['preferences']);
  });
  it('when it opens a window that is not there, then the build says which', async () => {
    const { errors } = await build('macos', APP.replace("openWindow('preferences')", "openWindow('about')"));
    assert.match(errors.join('\n'), /openWindow\("about"\): there is no "about" in export const windows/);
  });
  it('when the main window closes itself with closeWindow, then the build refuses', async () => {
    const { errors } = await build('macos', APP.replace('onClick={open}', 'onClick={closeWindow}'));
    assert.match(errors.join('\n'), /closeWindow and saveSettings only work in a window of export const windows/);
  });
  it('when the target is windows, then it is refused for now', async () => {
    assert.match((await build('windows')).errors.join('\n'), /a second window is not available on Windows yet/);
  });
  it('when the macOS project is generated, then the window has its own file and classes and runs in the same app', async () => {
    const out = await files('macos');
    const main = out.get('ui_macos.mm') as string;
    const second = out.get('ui_window_preferences.mm') as string;
    assert.match(out.get('CMakeLists.txt') as string, /ui_window_preferences\.mm/);
    assert.match(out.get('forge_app.hpp') as string, /void open_window_preferences\(\);/);
    assert.match(main, /void open_window\(const char\* name\) override/);
    assert.match(main, /NSWindowWillCloseNotification/);
    assert.match(second, /void forge_app::open_window_preferences\(\) \{/);
    assert.match(second, /@implementation ForgePreferencesTarget/);
    assert.match(second, /@implementation ForgePreferencesLink/);
    assert.doesNotMatch(second, /\bForge(Target|Box|Link)\b|\[app run\]|setMainMenu|run_ui/);
    assert.match(second, /setReleasedWhenClosed:NO/);
  });
  it('when a box of that window is clicked, then nothing is saved until saveSettings', async () => {
    const second = (await files('macos')).get('ui_window_preferences.mm') as string;
    assert.doesNotMatch(second, /sync_flags\(\);\n  save_flags\(\);/);
    assert.match(second, /void save_settings\(\) override \{ save_and_tell\(\); \}/);
    // Back to where each box starts, then what is saved: a box nobody ever saved must not keep the dropped tick.
    assert.match(second, /if \(!\[g_shown isVisible\]\) \{\n      g_flags\[0\] = false;\n      load_flags\(\);\n      keep_base\(\);\n      sync_flags\(\);/);
  });
  it('when the GTK project is generated, then the window is hidden on close and reloaded when opened again', async () => {
    const out = await files('linux');
    const second = out.get('ui_window_preferences.cpp') as string;
    assert.match(out.get('CMakeLists.txt') as string, /ui_window_preferences\.cpp/);
    assert.match(second, /void forge_app::open_window_preferences\(\) \{/);
    assert.match(second, /gtk_window_set_hide_on_close/);
    assert.doesNotMatch(second, /gtk_application_new|run_ui|sync_flags\(\);\n  save_flags\(\);/);
  });
  it('when the preview is asked for the window, then it shows that one', async () => {
    const { ir } = await build('web');
    assert.match(renderPage(ir!, { window: 'preferences' }), /Big/);
  });
});

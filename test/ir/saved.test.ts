// state(false, { save: 'name' }): a box that is remembered.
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

async function build(states: string, target?: string, setup = false) {
  const dir = mkdtempSync(join(tmpdir(), 'forge-saved-'));
  const screens = setup ? 'export const setup = () => (<window title="Setup"><steps><step id="one"><checkbox checked={on}>Start</checkbox><button onClick={finish}>Finish</button></step></steps></window>);\n' : '';
  try {
    cpSync(fixture, dir, { recursive: true });
    writeFileSync(join(dir, 'App.tsx'), `${states}\n${screens}export default function App() {\n  return (<window title="Main"><checkbox checked={on}>Start</checkbox></window>);\n}\n`);
    return await buildProjectIr(dir, target);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const SAVED = "const on = state(false, { save: 'startWithSystem' });";

describe('given a box that is remembered', () => {
  it('when the app is built, then its flag has the name it is stored under', async () => {
    const { ir, errors } = await build(SAVED);
    assert.deepEqual(errors, []);
    assert.deepEqual(ir!.flags, [{ id: 'f0', initial: false, save: 'startWithSystem' }]);
  });
  it('when the name is not plain, is used twice or is on a text, then the build says so', async () => {
    assert.match((await build("const on = state(false, { save: 'a b' });")).errors.join('\n'), /save must be a name of letters, digits and _/);
    assert.match((await build(`${SAVED}\nconst other = state(true, { save: 'startWithSystem' });`)).errors.join('\n'), /"startWithSystem" is used by two states/);
    assert.match((await build(`${SAVED}\nconst other = state('x', { save: 'y' });`)).errors.join('\n'), /only a state that is on or off can be saved for now/);
  });
  it('when the preview is rendered, then the box carries the name', async () => {
    assert.match(renderPage((await build(SAVED)).ir!), /data-save="startWithSystem"/);
  });
  it('when the app is generated, then the value is read at the start and written on each change', async () => {
    for (const [target, name, read, write] of [['macos', 'ui_macos.mm', /load_flags\(\);/, /standardUserDefaults/], ['linux', 'ui_linux.cpp', /load_flags\(\);/, /g_key_file_save_to_file/]] as const) {
      const source = generateProject((await build(SAVED, target)).ir!, target).get(name)!;
      assert.match(source, read, target);
      assert.match(source, write, target);
      assert.match(source, /"startWithSystem"/, target);
    }
  });
  it('when setup screens change it, then it is written only when they are finished', async () => {
    for (const [target, name] of [['macos', 'ui_setup.mm'], ['linux', 'ui_setup.cpp']] as const) {
      const source = generateProject((await build(SAVED, target, true)).ir!, target).get(name)!;
      assert.match(source, /if \(g_answer != SetupAnswer::Cancel\) save_flags\(\);/, target);
      assert.doesNotMatch(source, /sync_flags\(\);\n  save_flags\(\);/, target);
    }
  });
});

describe('given a box that starts the app with the system', () => {
  const AUTOSTART = "const on = state(true, { save: 'startWithSystem', autostart: true });";
  it('when the app is built, then its flag says so, and it must be remembered', async () => {
    const { ir, errors } = await build(AUTOSTART);
    assert.deepEqual(errors, []);
    assert.equal(ir!.flags![0].autostart, true);
    assert.match((await build('const on = state(true, { autostart: true });')).errors.join('\n'), /autostart needs save/);
  });
  it('when the app is generated, then saving the value adds or removes what starts it at login', async () => {
    for (const [target, name, place] of [['macos', 'ui_macos.mm', /Library\/LaunchAgents/], ['linux', 'ui_linux.cpp', /"autostart"/]] as const) {
      const source = generateProject((await build(AUTOSTART, target)).ir!, target).get(name)!;
      assert.match(source, place, target);
      assert.match(source, /set_autostart\(g_flags\[0\]\);/, target);
    }
  });
});

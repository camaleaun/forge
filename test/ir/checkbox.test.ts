// <checkbox checked={state(true)}> and enabled={…}: a state that is on or off.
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

async function build(body: string, target?: string) {
  const dir = mkdtempSync(join(tmpdir(), 'forge-check-'));
  try {
    cpSync(fixture, dir, { recursive: true });
    writeFileSync(join(dir, 'App.tsx'), `const on = state(true);\nconst off = state(false);\nexport default function App() {\n  return (<window title="Main">${body}</window>);\n}\n`);
    return await buildProjectIr(dir, target);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const BOXES = '<checkbox checked={on}>Start</checkbox><checkbox checked={off} enabled={on}>&amp;Hidden</checkbox><button enabled={off}>Go</button>';

describe('given checkboxes bound to states that are on or off', () => {
  it('when the app is built, then the IR has the flags and which controls they check and enable', async () => {
    const { ir, errors } = await build(BOXES);
    assert.deepEqual(errors, []);
    assert.deepEqual(ir!.flags, [{ id: 'f0', initial: true }, { id: 'f1', initial: false }]);
    assert.deepEqual(ir!.root.children.map((node) => [node.kind, node.checked, node.enabledBy]), [['checkbox', 'f0', undefined], ['checkbox', 'f1', 'f0'], ['button', undefined, 'f1']]);
  });
  it('when they are misused, then the build says how', async () => {
    assert.match((await build('<checkbox>Start</checkbox>')).errors.join('\n'), /<checkbox> needs checked=\{…\}/);
    assert.match((await build('<checkbox checked={true}>Start</checkbox>')).errors.join('\n'), /checked must be a state\(true\) or state\(false\)/);
    assert.match((await build('<text>{on}</text>')).errors.join('\n'), /is on or off: it cannot be shown as text/);
    assert.match((await build('<text enabled={on}>x</text>')).errors.join('\n'), /enabled is only supported on <button>, <checkbox>, <radio>, <input> and <group>/);
    assert.deepEqual((await build(BOXES, 'windows')).errors, []);
  });
  it('when a saved state also starts the app with the system, then Windows still refuses it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-check-'));
    try {
      cpSync(fixture, dir, { recursive: true });
      writeFileSync(join(dir, 'App.tsx'), `const on = state(false, { save: 'on', autostart: true });\nexport default function App() {\n  return (<window title="Main"><checkbox checked={on}>Start</checkbox></window>);\n}\n`);
      assert.match((await buildProjectIr(dir, 'windows')).errors.join('\n'), /unsaved\(\), autostart and associate are not available on Windows yet/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it('when the preview is rendered, then each box starts as its state and what depends on an off state is disabled', async () => {
    const page = renderPage((await build(BOXES)).ir!);
    assert.match(page, /<input type="checkbox" data-flag="f0" checked>/);
    assert.match(page, /<input type="checkbox" data-flag="f1" data-enabled="f0">/);
    assert.match(page, /<button[^>]*data-enabled="f1" disabled[^>]*>Go<\/button>/);
  });
  it('when the native projects are generated, then both keep the states and update what depends on them', async () => {
    for (const [target, name, made] of [['macos', 'ui_macos.mm', /checkboxWithTitle/], ['linux', 'ui_linux.cpp', /gtk_check_button_new_with_label/]] as const) {
      const source = generateProject((await build(BOXES, target)).ir!, target).get(name)!;
      assert.match(source, made, target);
      assert.match(source, /bool g_flags\[2\] = \{true, false\};/, target);
      assert.match(source, /sync_flags\(\);/, target);
    }
  });
});

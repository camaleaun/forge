// <group title> and <input value={state('…')}>.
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
  const dir = mkdtempSync(join(tmpdir(), 'forge-group-'));
  try {
    cpSync(fixture, dir, { recursive: true });
    writeFileSync(join(dir, 'App.tsx'), `const on = state(false);\nconst folder = state('/tmp/x');\nexport default function App() {\n  return (<window title="Main">${body}</window>);\n}\n`);
    return await buildProjectIr(dir, target);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const BODY = '<group title="Folder" enabled={on}><input value={folder} /><button>Browse</button></group><text>{folder}</text>';

describe('given a titled group with a text field', () => {
  it('when the app is built, then the field follows its state and the group enables all it has', async () => {
    const { ir, errors } = await build(BODY);
    assert.deepEqual(errors, []);
    const [group] = ir!.root.children;
    assert.equal(group.kind, 'group');
    assert.deepEqual(group.children.map((node) => [node.kind, node.value, node.enabledBy]), [['input', 's0', 'f0'], ['button', undefined, 'f0']]);
  });
  it('when they are misused, then the build says how', async () => {
    assert.match((await build('<group><text>x</text></group>')).errors.join('\n'), /<group> needs a title/);
    assert.match((await build('<input />')).errors.join('\n'), /<input> needs value=\{…\}, a state with a text/);
    assert.match((await build('<input value={on} />')).errors.join('\n'), /<input> needs value=\{…\}, a state with a text/);
    assert.match((await build(BODY, 'windows')).errors.join('\n'), /<group> and <input> are not available on Windows yet/);
  });
  it('when the preview is rendered, then the group is a fieldset and the field starts with the text', async () => {
    const page = renderPage((await build(BODY)).ir!);
    assert.match(page, /<fieldset[^>]*><legend[^>]*>Folder<\/legend>/);
    assert.match(page, /<input type="text"[^>]*data-field="s0"[^>]*value="\/tmp\/x"/);
  });
  it('when the native projects are generated, then there is a frame and a field that updates its state', async () => {
    for (const [target, name, frame, field] of [['macos', 'ui_macos.mm', /NSBox\* box_/, /controlTextDidChange/], ['linux', 'ui_linux.cpp', /gtk_frame_new/, /gtk_entry_new/]] as const) {
      const source = generateProject((await build(BODY, target)).ir!, target).get(name)!;
      assert.match(source, frame, target);
      assert.match(source, field, target);
      assert.match(source, /add_field\(StateId::s0, /, target);
    }
  });
});

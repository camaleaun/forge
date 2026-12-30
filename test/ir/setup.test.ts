// export const setup: the app's own first-run screens, a second <window> with <steps>.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProjectIr } from '../../src/project/build.ts';
import { renderPage } from '../../src/dev/render.ts';

const fixture = fileURLToPath(new URL('../fixtures/hello-app', import.meta.url));
const SETUP = `function Setup() {
  return (<window title="Setup"><steps>
    <step id="welcome"><text class="title">Welcome</text><button primary onClick={next}>Next</button></step>
    <step id="end"><button onClick={openWithoutInstalling}>Just open</button><button onClick={finish}>Finish</button></step>
  </steps></window>);
}
export const setup = Setup;`;

async function build(setup: string, app = '<text>Main</text>') {
  const dir = mkdtempSync(join(tmpdir(), 'forge-setup-'));
  try {
    cpSync(fixture, dir, { recursive: true });
    writeFileSync(join(dir, 'App.tsx'), `import './App.css';\n${setup}\nexport default function App() {\n  return (<window title="Main">${app}</window>);\n}\n`);
    writeFileSync(join(dir, 'App.css'), '.title { font-size: 20px; }\n');
    return await buildProjectIr(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('given an app that exports setup screens', () => {
  it('when it is built, then the IR has them as a second window, styled by the same CSS, with their messages', async () => {
    const { ir, errors } = await build(SETUP);
    assert.deepEqual(errors, []);
    assert.equal(ir!.setup!.kind, 'window');
    const [welcome] = ir!.setup!.children[0].children;
    assert.equal(welcome.children[0].style.fontSize, 20);
    assert.deepEqual(ir!.handlers.flatMap((handler) => handler.effects.map((effect) => effect.op)), ['go', 'open-app', 'finish']);
    assert.equal(ir!.root.children[0].kind, 'text');
    const ids = (node: typeof welcome): string[] => [node.id, ...node.children.flatMap(ids)];
    const all = [...ids(ir!.root), ...ids(ir!.setup!)];
    assert.equal(new Set(all).size, all.length, all.join(' '));
  });
  it('when an app has none, then the IR has no setup', async () => {
    assert.equal('setup' in (await build('')).ir!, false);
  });
  it('when setup is not a function, or has no <steps>, then the build fails', async () => {
    assert.match((await build('export const setup = 1;')).errors.join('\n'), /setup must be a function that returns a <window>/);
    assert.match((await build('export const setup = () => (<window><text>Hi</text></window>);')).errors.join('\n'), /the <window> of setup needs <steps>/);
  });
  it('when the app window uses finish, then the build fails: it only ends the setup', async () => {
    assert.match((await build('', '<button onClick={finish}>Done</button>')).errors.join('\n'), /finish and openWithoutInstalling only work in the screens of setup/);
  });
  it('when a setup screen names a step that only the app window has, then goTo fails', async () => {
    const setup = 'export const setup = () => (<window><steps><step id="a"><button onClick={goTo("nope")}>Go</button></step></steps></window>);';
    assert.match((await build(setup)).errors.join('\n'), /there is no <step id="nope">/);
  });
  it('when the preview is asked for the setup, then it shows those screens instead of the app', async () => {
    const { ir } = await build(SETUP);
    assert.match(renderPage(ir!, { setup: true }), /data-step="welcome"/);
    assert.doesNotMatch(renderPage(ir!), /data-step="welcome"/);
  });
});

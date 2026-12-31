// What the setup screens say about the installation: its choices, the handlers, the status and the screens of an update.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProjectIr } from '../../src/project/build.ts';

const fixture = fileURLToPath(new URL('../fixtures/hello-app', import.meta.url));

export async function build(screens: string, { head = '', app = '<text>Main</text>' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'forge-install-'));
  try {
    cpSync(fixture, dir, { recursive: true });
    writeFileSync(join(dir, 'App.tsx'), `import './App.css';\n${head}\nfunction Setup() {\n  return (<window title="Setup"><steps>${screens}</steps></window>);\n}\nexport const setup = Setup;\nexport default function App() {\n  return (<window title="Main">${app}</window>);\n}\n`);
    writeFileSync(join(dir, 'App.css'), '.title { font-size: 20px; }\n');
    return await buildProjectIr(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const errorsOf = async (screens: string, options?: { head?: string; app?: string }) => (await build(screens, options)).errors.join('\n');

describe('given setup screens that choose how the app is installed', () => {
  it('when states have install roles, then the IR says which choice each one is', async () => {
    const head = "const menu = state(true, { install: 'startMenu' });\nconst desk = state(false, { install: 'desktop' });\nconst quick = state(false, { install: 'quickLaunch' });\nconst wall = state(true, { install: 'firewall' });\nconst folder = state('', { install: 'folder' });";
    const { ir, errors } = await build('<step id="a"><checkbox checked={menu}>M</checkbox><checkbox checked={desk}>D</checkbox><checkbox checked={quick}>Q</checkbox><checkbox checked={wall}>F</checkbox><input value={folder} /><button onClick={finish}>Finish</button></step>', { head });
    assert.deepEqual(errors, []);
    assert.deepEqual(ir!.flags!.map((flag) => flag.install), ['startMenu', 'desktop', 'quickLaunch', 'firewall']);
    assert.equal(ir!.states[0].install, 'folder');
  });
  it('when a role is unknown, of the wrong kind, used twice or saved, then the build fails', async () => {
    const screen = '<step id="a"><button onClick={finish}>Finish</button></step>';
    assert.match(await errorsOf(screen, { head: "state(true, { install: 'taskbar' });" }), /install must be "startMenu", "desktop", "quickLaunch", "firewall" or "deleteSettings"/);
    assert.match(await errorsOf(screen, { head: "state('', { install: 'desktop' });" }), /a text state can only have install: 'folder'/);
    assert.match(await errorsOf(screen, { head: "state(true, { install: 'desktop' });\nstate(true, { install: 'desktop' });" }), /install "desktop" is used by two states/);
    assert.match(await errorsOf(screen, { head: "state(true, { install: 'desktop', save: 'x' });" }), /install does not take save/);
  });
  it('when the folder is not shown in an <input> of the screens, then the build fails', async () => {
    assert.match(await errorsOf('<step id="a"><text>{folder}</text><button onClick={finish}>Finish</button></step>', { head: "const folder = state('', { install: 'folder' });" }), /the install folder needs an <input value=/);
  });
  it('when the screens use install, installStatus() and installError(), then the IR has them', async () => {
    const { ir, errors } = await build(`<step id="a"><button onClick={install}>Install</button>
      <view visible={is(installStatus(), 'installing')}><progress indeterminate /></view>
      <text visible={is(installStatus(), 'failed')}>{installError()}</text><button onClick={finish}>Finish</button></step>`);
    assert.deepEqual(errors, []);
    assert.deepEqual(ir!.handlers.flatMap((handler) => handler.effects.map((effect) => effect.op)), ['install', 'finish']);
    assert.deepEqual(ir!.flags!.filter((flag) => flag.choice).map((flag) => [flag.install, flag.choice!.value, flag.initial]), [['status', 'installing', false], ['status', 'failed', false]]);
    assert.deepEqual(ir!.states.map((state) => state.install), ['error']);
  });
  it('when installStatus() is asked for a value it never has, then the build fails', async () => {
    assert.match(await errorsOf("<step id=\"a\"><text visible={is(installStatus(), 'broken')}>x</text></step>"), /installStatus\(\) is "ready", "installing", "done", "refused" or "failed"/);
  });
  it('when the app window installs, uninstalls or reads the status, then the build fails', async () => {
    const screen = '<step id="a"><button onClick={finish}>Finish</button></step>';
    assert.match(await errorsOf(screen, { app: '<button onClick={install}>I</button>' }), /install and uninstall only work in the screens of setup/);
    assert.match(await errorsOf(screen, { app: '<button onClick={uninstall}>U</button>' }), /install and uninstall only work in the screens of setup/);
    assert.match(await errorsOf(screen, { app: "<text visible={is(installStatus(), 'done')}>x</text>" }), /installStatus\(\), installError\(\) and installedVersion\(\) only work in the screens of setup/);
  });
});

describe('given setup screens for an installation that is already there', () => {
  const first = '<step id="a"><button onClick={finish}>Finish</button></step>';
  it('when steps say what they are for, then the IR keeps it', async () => {
    const { ir, errors } = await build(`${first}<step id="u" for="update"><text>{installedVersion()}</text><button onClick={install}>Update</button></step><step id="s" for="same"><button onClick={quit}>x</button></step><step id="o" for="older"><button onClick={quit}>x</button></step><step id="r" for="remove"><checkbox checked={state(false, { install: 'deleteSettings' })}>d</checkbox><button onClick={uninstall}>Remove</button></step>`);
    assert.deepEqual(errors, []);
    assert.deepEqual(ir!.setup!.children[0].children.map((step) => step.for), [undefined, 'update', 'same', 'older', 'remove']);
  });
  it('when for is unknown, used twice, or every step has one, then the build fails', async () => {
    assert.match(await errorsOf(`${first}<step id="u" for="upgrade"><text>x</text></step>`), /<step> for must be "update", "same", "older" or "remove"/);
    assert.match(await errorsOf(`${first}<step id="u" for="update"><text>x</text></step><step id="v" for="update"><text>x</text></step>`), /only one <step for="update">/);
    assert.match(await errorsOf('<step id="u" for="update"><text>x</text></step>'), /needs a <step> without for/);
    assert.match(await errorsOf('<step id="u" for="update"><text>x</text></step><step id="w"><text>x</text></step>'), /needs a <step> without for/, 'the first step is where macOS, Linux and a first installation start');
  });
  it('when next or back would go into another of those screens, then the build fails', async () => {
    assert.match(await errorsOf('<step id="a"><button onClick={next}>n</button></step><step id="u" for="update"><text>x</text></step>'), /next\(\) and back\(\) stay among steps with the same for/);
    assert.match(await errorsOf(`${first}<step id="u" for="update"><button onClick={back}>b</button></step>`), /next\(\) and back\(\) stay among steps with the same for/);
  });
  it('when the app window has for, then the build fails', async () => {
    assert.match(await errorsOf(first, { app: '<steps><step id="z" for="update"><text>x</text></step></steps>' }), /for is only supported on a <step> of the setup/);
  });
});

describe('given a button with a shield', () => {
  it('when it is a plain button, then the IR keeps it', async () => {
    const { ir, errors } = await build('<step id="a"><button shield onClick={finish}>Install</button></step>');
    assert.deepEqual(errors, []);
    assert.equal(ir!.setup!.children[0].children[0].children[0].shield, true);
  });
  it('when it is something else, or a button that forge draws, then the build fails', async () => {
    assert.match(await errorsOf('<step id="a"><text shield>x</text></step>'), /shield is only supported on <button>/);
    assert.match(await errorsOf('<step id="a"><button shield="yes">x</button></step>'), /shield is a bare attribute/);
    assert.match(await errorsOf('<step id="a"><link shield href="https://example.com/">x</link></step>'), /shield needs a button that the system draws/);
  });
});

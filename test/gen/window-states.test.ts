// Each window of export const windows carries only the states it uses: its size does not grow with every other one.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProjectIr } from '../../src/project/build.ts';
import { generateProject } from '../../src/gen/index.ts';
import { helloI18nOptions } from './helpers.ts';

const fixture = fileURLToPath(new URL('../fixtures/hello-app', import.meta.url));
const APP = `const size = choice('small', { save: 'size' });
const big = state(false, { save: 'big' });
const port = state(80, { min: 1, max: 99, save: 'port' });
function Sizes() {
  return (<window title="S"><radio group={size} value="small">Small</radio><radio group={size} value="big">Big</radio><button onClick={saveSettings}>Save</button></window>);
}
function Other() {
  return (<window title="O"><checkbox checked={big}>Big</checkbox><button onClick={saveSettings}>Save</button></window>);
}
function Asks() {
  return (<window title="A"><checkbox checked={big} enabled={is(size, 'big')}>Big</checkbox><button enabled={unsaved()} onClick={saveSettings}>Apply</button></window>);
}
function Empty() {
  return (<window title="E"><button onClick={closeWindow}>Close</button></window>);
}
export const windows = { sizes: Sizes, other: Other, asks: Asks, empty: Empty };
export default function App() {
  return (<window title="M"><input value={port} /><button onClick={() => openWindow('sizes')}>S</button><button onClick={() => openWindow('other')}>O</button><button onClick={() => openWindow('asks')}>A</button><button onClick={() => openWindow('empty')}>E</button></window>);
}
`;

async function files(target: string, app = APP) {
  const dir = mkdtempSync(join(tmpdir(), 'forge-states-'));
  try {
    cpSync(fixture, dir, { recursive: true });
    writeFileSync(join(dir, 'App.tsx'), app);
    writeFileSync(join(dir, 'App.css'), '');
    const { ir, errors } = await buildProjectIr(dir, target);
    assert.deepEqual(errors, []);
    return generateProject(ir!, target, {});
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const TARGETS = [['macos', 'mm'], ['linux', 'cpp'], ['windows', 'cpp']] as const;
const flagsOf = (source: string): number => Number(/bool g_flags\[(\d+)\]/.exec(source)?.[1] ?? 0);

describe('given an app whose windows use different states', () => {
  for (const [target, extension] of TARGETS) {
    it(`when the ${target} project is generated, then each window has only its own states`, async () => {
      const out = await files(target);
      const source = (name: string) => out.get(`ui_window_${name}.${extension}`) as string;
      assert.equal(flagsOf(source('sizes')), 3, 'both values of the choice, and unsaved() which a window with states keeps');
      assert.equal(flagsOf(source('other')), 2, 'the box and unsaved()');
      assert.equal(flagsOf(source('asks')), 4, 'the box, both values of the choice and unsaved()');
      // unsaved() alone is nothing to keep.
      assert.doesNotMatch(source('empty'), /load_flags|save_flags/);
    });

    it(`when another window saves on ${target}, then the choice it does not show is left as it is`, async () => {
      const out = await files(target);
      const source = (name: string) => out.get(`ui_window_${name}.${extension}`) as string;
      const size = target === 'macos' ? /@"size"|@"port"/ : /"size"|"port"/;
      assert.doesNotMatch(source('other'), size);
      // A window that only asks is(size, 'big') still reads the whole choice.
      assert.match(source('asks'), /small/);
      assert.match(source('asks'), /big/);
    });
  }

  it('when the main window is generated, then it still has every state', async () => {
    assert.equal(flagsOf((await files('macos')).get('ui_macos.mm') as string), 5);
  });
});

describe('given a window whose only kept thing is the language', () => {
  const LANGUAGE = `const big = state(false, { save: 'big' });
function Language() { return (<window title="L"><select language /><button onClick={saveSettings}>OK</button></window>); }
export const windows = { language: Language };
export default function App() { return (<window title="M"><checkbox checked={big}>B</checkbox><button onClick={() => openWindow('language')}>L</button></window>); }
`;
  it('when it is generated, then closing it without saving still drops the language chosen in it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-states-'));
    try {
      cpSync(fixture, dir, { recursive: true });
      writeFileSync(join(dir, 'App.tsx'), LANGUAGE);
      mkdirSync(join(dir, 'languages'), { recursive: true });
      writeFileSync(join(dir, 'App.css'), '');
      const { ir, errors } = await buildProjectIr(dir, 'macos');
      assert.deepEqual(errors, []);
      const out = generateProject(ir!, 'macos', { i18n: helloI18nOptions() });
      assert.match(out.get('ui_window_language.mm') as string, /drop_language/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('given several buttons whose handlers are written in place', () => {
  it('when the app is built, then each button keeps its own handler', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-states-'));
    try {
      cpSync(fixture, dir, { recursive: true });
      writeFileSync(join(dir, 'App.tsx'), APP);
      writeFileSync(join(dir, 'App.css'), '');
      const { ir } = await buildProjectIr(dir, 'macos');
      assert.equal(new Set(ir!.handlers.map((handler) => handler.id)).size, ir!.handlers.length);
      assert.deepEqual(ir!.windows!.map((window) => window.name), ['sizes', 'other', 'asks', 'empty']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

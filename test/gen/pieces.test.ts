// A target whose generator does not have a piece yet stops the build instead of showing something else.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProjectIr } from '../../src/project/build.ts';
import { generateProject, TARGETS } from '../../src/gen/index.ts';
import { checkPieces, PIECES } from '../../src/gen/pieces.ts';

const fixture = fileURLToPath(new URL('../fixtures/hello-app', import.meta.url));
const APP = `const page = choice('a');
const on = state(false);
const dir = state('');
`;
const KEPT = "const kept = state('', { save: 'kept' });\n";
const PIECE_BODIES = {
  'radio-row': ['<radio row group={page} value="a">A</radio>', /App\.tsx:\d+:\d+: <radio row> is not available on \w+ yet/],
  'select-group': ['<select group={page}><option value="a">A</option></select>', /App\.tsx:\d+:\d+: <select group> is not available on \w+ yet/],
  'derived-state': ['<checkbox checked={on}>x</checkbox><button enabled={not(on)}>y</button>', /App\.tsx:\d+:\d+: not\(…\) and enabled inside an enabled <group> are not available on \w+ yet/],
  'context-menu': ['<text contextMenu={<menu><item>x</item></menu>}>t</text>', /App\.tsx:\d+:\d+: contextMenu=\{…\} is not available on \w+ yet/],
  'choose-path': ['<button onClick={chooseFolder(dir)}>b</button>', /App\.tsx:\d+:\d+: chooseFile\(\) and chooseFolder\(\) are not available on \w+ yet/],
  'saved-text': ['<input value={kept} />', /App\.tsx:\d+:\d+: state\(…, \{ save \}\) of a text is not available on \w+ yet/],
  'table': ['<table><column width={1}>N</column></table>', /App\.tsx:\d+:\d+: <table> is not available on \w+ yet/],
} as const;
const MENUBAR = /App\.tsx:\d+:\d+: <menubar> is not available on \w+ yet/;

async function build(body: string, where: 'root' | 'window') {
  const declared = body.includes('kept') ? APP + KEPT : APP;
  const dir = mkdtempSync(join(tmpdir(), 'forge-pieces-'));
  try {
    cpSync(fixture, dir, { recursive: true });
    const app = where === 'root'
      ? `export default function App() { return (<window title="M">${body}</window>); }\n`
      : `function W() { return (<window title="W">${body}</window>); }\nexport const windows = { w: W };\nexport default function App() { return (<window title="M"><button onClick={() => openWindow('w')}>O</button></window>); }\n`;
    writeFileSync(join(dir, 'App.tsx'), declared + app);
    writeFileSync(join(dir, 'App.css'), '');
    const { ir, errors } = await buildProjectIr(dir);
    assert.deepEqual(errors, []);
    return ir!;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('given a piece that a generator may not have', () => {
  for (const [piece, [body, says]] of Object.entries(PIECE_BODIES)) {
    it(`when the app uses ${piece} and the target lacks it, then the error says where and what`, async () => {
      for (const where of ['root', 'window'] as const) {
        const ir = await build(body, where);
        for (const target of TARGETS) {
          assert.throws(() => checkPieces(ir, target, []), says);
          assert.doesNotThrow(() => checkPieces(ir, target, [piece as keyof typeof PIECE_BODIES]));
          if (!PIECES[target].includes(piece as keyof typeof PIECE_BODIES)) assert.throws(() => generateProject(ir, target), says);
        }
      }
    });
  }
  it('when the app has a menubar and the target lacks it, then the error says where and what', async () => {
    const ir = await build('<menubar><menu title="F"><item>x</item></menu></menubar>', 'root');
    for (const target of TARGETS) {
      assert.throws(() => checkPieces(ir, target, []), MENUBAR);
      assert.doesNotThrow(() => checkPieces(ir, target, ['menubar']));
      if (!PIECES[target].includes('menubar')) assert.throws(() => generateProject(ir, target), MENUBAR);
    }
  });
  it('when the app has a tray and the target lacks it, then the error says where and what', async () => {
    const ir = await build('<tray><item>x</item></tray>', 'root');
    const says = /App\.tsx:\d+:\d+: <tray> is not available on \w+ yet/;
    for (const target of TARGETS) {
      assert.throws(() => checkPieces(ir, target, []), says);
      assert.doesNotThrow(() => checkPieces(ir, target, ['tray']));
      if (!PIECES[target].includes('tray')) assert.throws(() => generateProject(ir, target), says);
    }
  });
  it('when the app uses none of them, then every target takes it', async () => {
    const ir = await build('<text>x</text>', 'window');
    for (const target of TARGETS) assert.doesNotThrow(() => checkPieces(ir, target, []));
  });
});

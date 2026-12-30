// <confirmClose>: the question the setup window asks before it is left.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProjectIr } from '../../src/project/build.ts';

const fixture = fileURLToPath(new URL('../fixtures/hello-app', import.meta.url));

async function build(asked: string, app = '', target?: string) {
  const dir = mkdtempSync(join(tmpdir(), 'forge-confirm-'));
  try {
    cpSync(fixture, dir, { recursive: true });
    writeFileSync(
      join(dir, 'App.tsx'),
      `export const setup = () => (<window title="Setup">${asked}<steps><step id="one"><button onClick={quit}>Cancel</button></step></steps></window>);\nexport default function App() {\n  return (<window title="Main"><text>Main</text>${app}</window>);\n}\n`,
    );
    return await buildProjectIr(dir, target);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const ASK = '<confirmClose yes="Yes" no="No">Leave?</confirmClose>';

describe('given setup screens that ask before they are left', () => {
  it('when it is built, then the setup window has the question and its two answers, and nothing else changes', async () => {
    const { ir, errors } = await build(ASK);
    assert.deepEqual(errors, []);
    const { text, yes, no } = ir!.setup!.confirmClose!;
    assert.deepEqual([text, yes, no].map((value) => (value.kind === 'literal' ? value.value : value.text)), ['Leave?', 'Yes', 'No']);
    assert.deepEqual(ir!.setup!.children.map((child) => child.kind), ['steps']);
  });
  it('when it differs by system, then <only> picks the one of the target', async () => {
    const asked = `<only windows>${ASK}</only><except windows><confirmClose yes="Y" no="N">Later?</confirmClose></except>`;
    for (const [target, question] of [['windows', 'Leave?'], ['linux', 'Later?']]) {
      const { text } = (await build(asked, '', target)).ir!.setup!.confirmClose!;
      assert.equal(text.kind === 'literal' ? text.value : text.text, question);
    }
  });
  it('when an answer or the question is missing, or there are two, then the build fails', async () => {
    assert.match((await build('<confirmClose yes="Yes">Leave?</confirmClose>')).errors.join('\n'), /<confirmClose> needs yes and no/);
    assert.match((await build('<confirmClose yes="Y" no="N"></confirmClose>')).errors.join('\n'), /<confirmClose> needs the question/);
    assert.match((await build(ASK + ASK)).errors.join('\n'), /only one <confirmClose>/);
  });
  it('when it is anywhere else, then the build says where it belongs', async () => {
    assert.match((await build('', ASK)).errors.join('\n'), /<confirmClose> is a direct child of the <window> of setup/);
  });
});

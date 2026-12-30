// What a screen does when the language download fails: when="language-failed", retryLanguage() and useEnglish().
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProjectIr } from '../../src/project/build.ts';

const fixture = fileURLToPath(new URL('../fixtures/hello-app', import.meta.url));

async function app(when = 'language-failed', translated = true) {
  const dir = mkdtempSync(join(tmpdir(), 'forge-failed-'));
  try {
    cpSync(fixture, dir, { recursive: true });
    writeFileSync(join(dir, 'App.tsx'), `import { retryLanguage, useEnglish } from 'forge';
export default function App() {
  return (<window title="Hi"><view when="${when}"><button onClick={retryLanguage}>Retry</button><button onClick={useEnglish}>English</button></view></window>);
}
`);
    writeFileSync(join(dir, 'App.css'), '');
    if (translated) {
      mkdirSync(join(dir, 'languages'));
      writeFileSync(join(dir, 'languages', 'pt-BR.lang'), 'Retry\tTentar\n');
    }
    return await buildProjectIr(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('given a screen for a failed language download', () => {
  it('when it is built, then the node is marked and each button has its effect', async () => {
    const { ir, errors } = await app();
    assert.deepEqual(errors, []);
    assert.equal(ir!.root.children[0].when, 'language-failed');
    assert.deepEqual(ir!.handlers.map((handler) => handler.effects), [[{ op: 'language', action: 'retry' }], [{ op: 'language', action: 'english' }]]);
  });
  it('when "when" names something else, then the build says what it accepts', async () => {
    assert.match((await app('sunny')).errors.join('\n'), /when must be "language-failed"/);
  });
  it('when the app has no languages, then the build says it needs them', async () => {
    assert.match((await app('language-failed', false)).errors.join('\n'), /needs an languages\/ folder/);
  });
});

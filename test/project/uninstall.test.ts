// "forge": { "uninstall": true }: the option, and forge's own translations of its texts.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProjectIr } from '../../src/project/build.ts';
import { checkProjectI18n, loadProjectI18n } from '../../src/i18n/project.ts';
import { helloIr } from '../gen/helpers.ts';

const fixture = fileURLToPath(new URL('../fixtures/hello-app', import.meta.url));

async function withSettings(forge: unknown, run: (dir: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'forge-uninstall-'));
  try {
    cpSync(fixture, dir, { recursive: true });
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ ...pkg, forge }));
    await run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('given "forge": { "uninstall" } in package.json', () => {
  it('when it is true, then the app has the feature on every target (the language packs are the same for all)', () =>
    withSettings({ uninstall: true }, async (dir) => {
      for (const target of ['macos', 'linux', 'windows']) assert.equal((await buildProjectIr(dir, target)).ir?.app.uninstall, true);
    }));
  it('when it is false or absent, then the IR says nothing', () =>
    withSettings({ uninstall: false }, async (dir) => {
      const { ir } = await buildProjectIr(dir, 'macos');
      assert.ok(ir && !('uninstall' in ir.app));
    }));
  it('when it is anything else, then the build fails and says why', () =>
    withSettings({ uninstall: 'yes' }, async (dir) => {
      assert.deepEqual((await buildProjectIr(dir, 'macos')).errors, ['package.json: forge.uninstall must be true or false, got "yes"']);
    }));
});

const pkg = { name: 'hello', version: '0.2.0', repository: 'github:camaleaun/forge-hello-world' };
const app = (uninstall: boolean) => {
  const ir = helloIr();
  ir.messages = [{ text: 'Greet' }];
  if (uninstall) ir.app.uninstall = true;
  return ir;
};

function withLang(content: string, run: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'forge-uninstall-i18n-'));
  try {
    mkdirSync(join(dir, 'languages'));
    writeFileSync(join(dir, 'languages', 'pt-BR.lang'), content);
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('given a pt-BR language pack', () => {
  it('when the app can be uninstalled, then the pack carries forge’s translations of the uninstall texts', () =>
    withLang('Greet\tCumprimentar\n', (dir) => {
      const [pack] = loadProjectI18n(dir, app(true), pkg).packs;
      assert.match(pack.text, /Uninstall %s…\tDesinstalar o %s…/);
      assert.match(pack.text, /Remove %s\?\tRemover o %s\?/);
      assert.match(pack.text, /Cancel\tCancelar/);
    }));
  it('when the app cannot, then the pack has none of them', () =>
    withLang('Greet\tCumprimentar\n', (dir) => {
      const [pack] = loadProjectI18n(dir, app(false), pkg).packs;
      assert.doesNotMatch(pack.text, /Uninstall|Remove|Cancel|Trash/);
    }));
  it('when the translator writes one of them in other words, then theirs wins and it is not an orphan', () =>
    withLang('Greet\tCumprimentar\nRemove\tApagar\n', (dir) => {
      const loaded = loadProjectI18n(dir, app(true), pkg);
      assert.deepEqual(loaded.warnings, []);
      assert.match(loaded.packs[0].text, /Remove\tApagar/);
      assert.doesNotMatch(loaded.packs[0].text, /Remove\tRemover/);
      assert.deepEqual(checkProjectI18n(dir, app(true)).locales[0].orphans, []);
      assert.deepEqual(checkProjectI18n(dir, app(false)).locales[0].orphans, ['Remove']);
    }));
});

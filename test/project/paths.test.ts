import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildProjectIr } from '../../src/project/build.ts';
import { checkProjectI18n, loadProjectI18n } from '../../src/i18n/project.ts';
import { projectPaths } from '../../src/project/paths.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
const fixture = join(root, 'test/fixtures/hello-app');
const ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="#000000"/></svg>\n';
const PT = 'Greet\tCumprimentar\nHello, forge\tOlá, forge\n';

const temps: string[] = [];
afterEach(() => { for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true }); });

// <repo>/app (the hello app), <repo>/languages and <repo>/assets, like an app whose translations and icon live outside it.
function repo(forge?: Record<string, unknown>): { repo: string; app: string } {
  const dir = mkdtempSync(join(tmpdir(), 'forge-paths-'));
  temps.push(dir);
  const app = join(dir, 'app');
  cpSync(fixture, app, { recursive: true });
  mkdirSync(join(dir, 'languages'));
  writeFileSync(join(dir, 'languages', 'pt-BR.lang'), PT);
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'assets', 'logo.svg'), ICON);
  const pkg = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8'));
  if (forge) pkg.forge = forge;
  writeFileSync(join(app, 'package.json'), JSON.stringify(pkg));
  return { repo: dir, app };
}

const OUTSIDE = { languages: '../languages', icon: '../assets/logo.svg' };

describe('given forge.languages and forge.icon pointing outside the app folder', () => {
  it('when building the IR, then literal texts are messages and the icon is taken from there', async () => {
    const { app } = repo(OUTSIDE);
    const { ir, errors, iconSvg } = await buildProjectIr(app);
    assert.deepEqual(errors, []);
    assert.deepEqual(ir!.messages.map((m) => m.text), ['Greet', 'Hello, forge']);
    assert.equal(ir!.app.icon, 'AppIcon.icns');
    assert.equal(iconSvg, ICON);
  });

  it('when loading the packs, then they are the same as with the folder beside App.tsx', async () => {
    const outside = repo(OUTSIDE);
    const beside = repo();
    cpSync(join(beside.repo, 'languages'), join(beside.app, 'languages'), { recursive: true });
    const load = async (app: string) => {
      const { ir, pkg } = await buildProjectIr(app);
      return loadProjectI18n(app, ir!, pkg!);
    };
    const [a, b] = [await load(outside.app), await load(beside.app)];
    assert.deepEqual(a.errors, []);
    assert.equal(a.packs.length, 1);
    assert.equal(a.packs[0].text, b.packs[0].text);
  });

  it('when checking the translations, then the configured folder is read and named in messages', async () => {
    const { app, repo: dir } = repo(OUTSIDE);
    writeFileSync(join(dir, 'languages', 'pt-BR.lang'), 'Greet\tCumprimentar\n');
    const { ir } = await buildProjectIr(app);
    const result = checkProjectI18n(app, ir!);
    assert.deepEqual(result.locales[0].missing, ['Hello, forge']);
    const warnings = loadProjectI18n(app, ir!, { name: 'hello', version: '1.0.0' }).warnings;
    assert.ok(warnings.some((w) => w.startsWith('../languages/pt-BR.lang: missing')), warnings.join('\n'));
  });
});

describe('given a configured path that cannot be used', () => {
  const errorsOf = async (forge: Record<string, unknown>) => (await buildProjectIr(repo(forge).app)).errors;

  it('when it does not exist, then the error names the setting and the path', async () => {
    assert.match((await errorsOf({ languages: '../nowhere' }))[0], /^package\.json: forge\.languages: "\.\.\/nowhere" was not found/);
    assert.match((await errorsOf({ icon: '../nowhere.svg' }))[0], /^package\.json: forge\.icon: "\.\.\/nowhere\.svg" was not found/);
  });

  it('when it is absolute in POSIX or Windows form, then it is refused', async () => {
    for (const path of ['/tmp/languages', 'C:\\languages', '\\\\server\\share']) {
      assert.match((await errorsOf({ languages: path }))[0], /must be a path relative to the project/, path);
    }
  });

  it('when it is not text, or is the wrong kind of entry, then it is refused', async () => {
    assert.match((await errorsOf({ languages: 3 }))[0], /must be a path relative to the project/);
    assert.match((await errorsOf({ languages: '../assets/logo.svg' }))[0], /must be a folder/);
    assert.match((await errorsOf({ icon: '../assets' }))[0], /must be a file/);
  });

  it('when it is a symbolic link, then it is refused', async (t) => {
    const { app, repo: dir } = repo({ languages: '../linked' });
    try {
      symlinkSync(join(dir, 'languages'), join(dir, 'linked'), 'junction');
    } catch {
      return t.skip('links cannot be created here');
    }
    assert.match((await buildProjectIr(app)).errors[0], /a symbolic link is not allowed/);
  });

  it('when nothing is configured, then the places next to App.tsx are used', () => {
    const { app } = repo();
    const paths = projectPaths(app);
    assert.deepEqual(paths.errors, []);
    assert.equal(paths.languages.dir, join(app, 'languages'));
    assert.equal(paths.languages.label, 'languages');
    assert.equal(paths.icon.path, join(app, 'icon.svg'));
  });
});

describe('given forge i18n extract with a configured languages folder', () => {
  const forge = (...args: string[]) =>
    spawnSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', join(root, 'src/cli/forge.ts'), ...args], { encoding: 'utf8' });

  it('when it runs, then template.lang is written there', () => {
    const { app, repo: dir } = repo(OUTSIDE);
    const result = forge('i18n', 'extract', '--project', app);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /\.\.\/languages\/template\.lang: 2 phrases/);
    assert.equal(readFileSync(join(dir, 'languages', 'template.lang'), 'utf8'), 'Greet\t\nHello, forge\t\n');
    assert.equal(existsSync(join(app, 'languages')), false);
  });

  it('when the folder is missing, then it fails and creates nothing', () => {
    const { app, repo: dir } = repo({ languages: '../nowhere' });
    const result = forge('i18n', 'extract', '--project', app);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /forge\.languages/);
    assert.equal(existsSync(join(dir, 'nowhere')), false);
    assert.equal(existsSync(join(app, 'languages')), false);
  });
});

describe('given forge.trayIcon', () => {
  it('when building the IR, then the file is read as the tray icon, beside the icon of the app', async () => {
    const { app } = repo({ ...OUTSIDE, trayIcon: '../assets/tray.svg' });
    const tray = ICON.replace('#000000', '#111111');
    writeFileSync(join(app, '..', 'assets', 'tray.svg'), tray);
    const built = await buildProjectIr(app);
    assert.deepEqual(built.errors, []);
    assert.equal(built.traySvg, tray);
    assert.equal(built.iconSvg, ICON);
  });
  it('when it is not set, then there is none', async () => {
    const { app } = repo(OUTSIDE);
    writeFileSync(join(app, 'trayIcon'), ICON);
    assert.equal((await buildProjectIr(app)).traySvg, undefined);
  });
  it('when the file is not there or is not an SVG forge draws, then the error names it', async () => {
    const missing = repo({ trayIcon: 'nothing.svg' });
    assert.match((await buildProjectIr(missing.app)).errors.join('\n'), /package\.json: forge\.trayIcon: "nothing\.svg" was not found/);
    const broken = repo({ trayIcon: 'tray.svg' });
    writeFileSync(join(broken.app, 'tray.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><text>a</text></svg>');
    assert.match((await buildProjectIr(broken.app)).errors.join('\n'), /tray\.svg/);
  });
});

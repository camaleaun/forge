// Apps with icons, built for real with their CMakeLists.txt on macOS and Linux (Windows: windows-app.test.ts),
// plain and with language packs and @media variants.
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { RUNTIME_DIR, generateProject, runtimeFilesFor, writeProjectFiles } from '../../../src/gen/index.ts';
import type { I18nGenOptions } from '../../../src/gen/i18n-options.ts';
import type { Ir } from '../../../src/ir/types.ts';
import { helloI18nIr, helloI18nOptions, helloIr, node } from '../helpers.ts';
import { iconIr } from '../icon-ir.ts';

const has = (command: string, args: string[]) => spawnSync(command, args).status === 0;
const target = process.platform === 'darwin' ? 'macos' : 'linux';
const canBuild = (process.platform === 'darwin' && has('cmake', ['--version'])) || (process.platform === 'linux' && has('cmake', ['--version']) && has('pkg-config', ['--exists', 'gtk4', 'libsoup-3.0']));

const dirs: string[] = [];
after(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

function build(ir: Ir, i18n?: I18nGenOptions): string {
  const dir = mkdtempSync(join(tmpdir(), 'forge-gen-icons-'));
  dirs.push(dir);
  writeProjectFiles(generateProject(ir, target, i18n ? { i18n } : {}), dir);
  for (const file of runtimeFilesFor(i18n, target, ir)) copyFileSync(join(RUNTIME_DIR, file), join(dir, file));
  for (const args of [['-S', dir, '-B', join(dir, 'build'), '-G', 'Unix Makefiles'], ['--build', join(dir, 'build')]]) {
    const result = spawnSync('cmake', args, { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.doesNotMatch(result.stderr, /warning:/, result.stderr);
  }
  return join(dir, target === 'macos' ? 'build/hello.app/Contents/MacOS/hello' : 'build/hello');
}

// The icon app with everything that changes an icon or its button: @media, a language menu and translated texts.
function translatedIconIr(): Ir {
  const ir = helloI18nIr();
  const icons = iconIr();
  ir.icons = icons.icons;
  const query = { minWidth: 500 };
  ir.root.children.push(node('icon', 'icon_9', { icon: 0, style: { width: 32, color: '#ff0000ff' }, variants: [{ query, style: { width: 64, color: '#00ff00ff' } }] }));
  ir.root.children[1].icon = 1;
  return ir;
}

describe('given an app with icons, built on this system', { skip: !canBuild && 'needs macOS or Linux (with GTK 4) and cmake' }, () => {
  it('when built, then it runs its commands and the icon code costs little', () => {
    const [without, withIcons] = [build(helloIr()), build(iconIr())];
    const run = spawnSync(withIcons, ['--greet'], { encoding: 'utf8' });
    assert.equal(run.stdout, 'Hello, world!\n', run.stderr);
    const [a, b] = [statSync(without).size, statSync(withIcons).size];
    console.log(`# hello on ${target}: ${a} bytes; with two icons: ${b} bytes; delta ${b - a}`);
    assert.ok(b - a < 64 * 1024, `icons add ${b - a} bytes`);
  });
  it('when built with language packs and @media variants, then it compiles without warnings', () => {
    const binary = build(translatedIconIr(), helloI18nOptions());
    assert.ok(statSync(binary).size > 0);
  });
});

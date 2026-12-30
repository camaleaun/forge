// The drawing code of each target, run for real into a bitmap (no window) and compared with forge's own rasterizer.
// macOS uses Core Graphics, Linux Cairo (needs GTK 4), Windows Direct2D (needs Visual C++).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { ICON_RUNTIME_FILES, RUNTIME_DIR } from '../../../src/gen/index.ts';
import { generateIconsHeader } from '../../../src/gen/icons-cpp.ts';
import { rasterizeSvg } from '../../../src/icon/raster.ts';
import { iconFromSvg } from '../../../src/icon/vector.ts';
import { ROOT } from '../helpers.ts';
import { MIXED_SVG, MONO_SVG } from '../icon-ir.ts';
import { compile, hasMsvc } from './msvc.ts';

const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${body}</svg>`;
const ICONS: [string, string][] = [
  ['paints', MIXED_SVG],
  ['one color', MONO_SVG],
  ['arcs, a rotation and even-odd', svg('<path fill="#3299ff" fill-rule="evenodd" transform="rotate(-45 12 12)" d="M7 8H17A4 4 0 0 1 17 16H7A4 4 0 0 1 7 8Z M7 10.4A1.6 1.6 0 0 0 7 13.6H17A1.6 1.6 0 0 0 17 10.4Z"/><polygon fill="#00853e" points="1,1 7,1 4,7"/>')],
  ['a diagonal gradient on a wide box', svg('<defs><linearGradient id="d" x2="1" y2="1"><stop stop-color="#f00"/><stop offset="1" stop-color="#00f"/></linearGradient></defs><rect x="0" y="6" width="24" height="12" fill="url(#d)"/>')],
];
const SIZE = 48;

const flags = (name: string) => spawnSync('pkg-config', [name, 'gtk4'], { encoding: 'utf8' });
const platform = process.platform;
const available = platform === 'darwin' ? spawnSync('clang++', ['--version']).status === 0 : platform === 'linux' ? flags('--exists').status === 0 : hasMsvc;

describe('given icons drawn by the code of this system', { skip: !available && 'needs the C++ compiler and libraries of this system' }, () => {
  let dir = '';
  let pixels = new Uint8Array();

  before(() => {
    dir = mkdtempSync(join(tmpdir(), 'forge-icon-draw-'));
    const target = platform === 'darwin' ? 'macos' : platform === 'linux' ? 'linux' : 'windows';
    for (const file of ICON_RUNTIME_FILES[target]) copyFileSync(join(RUNTIME_DIR, file), join(dir, file));
    const header = generateIconsHeader(ICONS.map(([name, source]) => iconFromSvg(source, `${name}.svg`)));
    writeFileSync(join(dir, 'forge_icons.hpp'), `${header}\ninline constexpr const forge_icons::Icon* forge_icons_all[] = {${ICONS.map((_, i) => `&forge_icons::icon_${i}`).join(', ')}};\n`);
    const fixtures = join(ROOT, 'test/gen/fixtures');
    let binary = join(dir, 'draw');
    if (platform === 'win32') {
      // /W4 /WX: the drawing code must build without warnings, as in an app.
      binary = compile(dir, 'draw', [join(fixtures, 'icon_driver_windows.cpp'), join(dir, 'win_icon.cpp'), join(fixtures, 'windows_stdio.cpp')], { include: [dir], libs: ['d2d1.lib', 'gdi32.lib', 'user32.lib'] });
    } else {
      const [compiler, source, extra] = platform === 'darwin'
        ? ['clang++', 'icon_driver.mm', ['-fobjc-arc', '-fno-objc-exceptions', '-framework', 'Cocoa']]
        : ['c++', 'icon_driver.cpp', flags('--cflags').stdout.trim().split(/\s+/).concat(flags('--libs').stdout.trim().split(/\s+/))];
      const built = spawnSync(compiler, ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-fno-exceptions', '-fno-rtti', '-I', dir, join(fixtures, source), ...extra, '-o', binary], { encoding: 'utf8' });
      assert.equal(built.status, 0, built.stderr);
    }
    const run = spawnSync(binary, [String(SIZE)], { maxBuffer: 1 << 24 });
    assert.equal(run.status, 0, String(run.stderr));
    pixels = new Uint8Array(run.stdout);
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  for (const [index, [name, source]] of ICONS.entries()) {
    it(`when drawing ${name}, then it matches the reference inside the shapes and covers the same area`, () => {
      assert.equal(pixels.length, ICONS.length * SIZE * SIZE * 4);
      const got = pixels.subarray(index * SIZE * SIZE * 4, (index + 1) * SIZE * SIZE * 4);
      const reference = rasterizeSvg(source.replaceAll('currentColor', '#000000'), SIZE);
      // Premultiplied, like the drawn pixels.
      const want = reference.map((v, i) => (i % 4 === 3 ? v : Math.round((v * reference[i - (i % 4) + 3]) / 255)));
      let covered = 0, expected = 0, checked = 0, worst = 0;
      for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
          const at = (y * SIZE + x) * 4;
          covered += got[at + 3];
          expected += want[at + 3];
          // Edges are smoothed differently by each system: colors are compared away from them.
          if (x < 1 || y < 1 || x >= SIZE - 1 || y >= SIZE - 1) continue;
          const flat = [-SIZE - 1, -SIZE, -SIZE + 1, -1, 1, SIZE - 1, SIZE, SIZE + 1].every((step) => [0, 1, 2, 3].every((c) => Math.abs(want[at + step * 4 + c] - want[at + c]) <= 12));
          if (!flat) continue;
          checked++;
          for (let c = 0; c < 4; c++) worst = Math.max(worst, Math.abs(got[at + c] - want[at + c]));
        }
      }
      assert.ok(checked > 400, `only ${checked} pixels are away from edges`);
      assert.ok(worst <= 8, `a pixel away from the edges differs by ${worst}`);
      assert.ok(Math.abs(covered - expected) <= expected * 0.02, `covers ${Math.round(covered / 255)} pixels, the reference ${Math.round(expected / 255)}`);
    });
  }
});

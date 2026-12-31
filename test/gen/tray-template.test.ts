// "forge": { "trayIcon": … }: on macOS a one-colour icon of its own in the menu bar, as a template image.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { ALWAYS, PLAIN, trayIr } from './tray-helpers.ts';

// A disc with a square cut out of its middle by the fill rule.
const RING = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 18 18"><path fill="#000000" fill-rule="evenodd" d="M0 9C0 4 4 0 9 0C14 0 18 4 18 9C18 14 14 18 9 18C4 18 0 14 0 9Z M6 6H12V12H6Z"/></svg>';

// The bytes of an array of the generated header: how opaque each pixel is, row by row.
function alphas(header: string, name: string): number[] {
  const found = new RegExp(`${name}\\[\\] = \\{([^}]*)\\}`).exec(header);
  assert.ok(found, `${name} is not in the header`);
  return found[1].split(',').filter((byte) => byte.trim()).map(Number);
}

describe('given a tray app with a one-colour tray icon', async () => {
  const ir = await trayIr('macos', ALWAYS);
  const files = generateProject(ir, 'macos', { traySvg: RING });
  const header = files.get('forge_tray_template.hpp') as string;
  const code = files.get('ui_macos.mm') as string;

  it('when generated for macOS, then it is drawn at both scales of the menu bar, with the hole of the fill rule', () => {
    for (const [name, size] of [['kTrayTemplate', 18], ['kTrayTemplate2x', 36]] as const) {
      const alpha = alphas(header, name);
      assert.equal(alpha.length, size * size);
      assert.equal(alpha[(size / 2) * size + size / 2], 0, 'the middle is cut out');
      assert.equal(alpha[(size / 2) * size + size / 9], 255, 'the ring is opaque');
      assert.equal(alpha[0], 0, 'outside the disc');
    }
  });
  it('when a second shape lies over the first, then the two are drawn together', () => {
    const over = RING.replace('</svg>', '<path fill="#000000" d="M0 8H12V10H0Z"/></svg>');
    const alpha = alphas(generateProject(ir, 'macos', { traySvg: over }).get('forge_tray_template.hpp') as string, 'kTrayTemplate2x');
    assert.equal(alpha[18 * 36 + 4], 255, 'where both are');
    assert.equal(alpha[18 * 36 + 18], 255, 'the second one over the hole of the first');
    assert.equal(alpha[14 * 36 + 18], 0, 'the rest of the hole');
  });
  it('when the app starts, then the status item takes it as a template image', () => {
    assert.match(code, /#include "forge_tray_template\.hpp"/);
    assert.match(code, /forge_tray::add\([^\n]*\n[ \t]*forge_tray::use_template\(kTrayTemplate, kTrayTemplate2x\);/);
    assert.match(files.get('tray_macos.hpp') as string, /setTemplate:YES/);
  });
  it('when there is no such icon, then the status item keeps the icon of the app', () => {
    const plain = generateProject(ir, 'macos');
    assert.ok(!plain.has('forge_tray_template.hpp'));
    assert.doesNotMatch(plain.get('ui_macos.mm') as string, /use_template|forge_tray_template/);
    assert.match(plain.get('tray_macos.hpp') as string, /applicationIconImage/);
  });
  it('when the app has no tray, then nothing of it is generated', async () => {
    assert.ok(!generateProject(await trayIr('macos', PLAIN), 'macos', { traySvg: RING }).has('forge_tray_template.hpp'));
  });
  for (const target of ['linux', 'windows']) {
    it(`when generated for ${target}, then nothing changes`, async () => {
      const other = await trayIr(target, ALWAYS);
      assert.deepEqual(generateProject(other, target, { traySvg: RING }), generateProject(other, target));
    });
  }
});

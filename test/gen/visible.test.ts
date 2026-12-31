// visible={…}: an element shown only while a state is on.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProjectIr } from '../../src/project/build.ts';
import { renderPage } from '../../src/dev/render.ts';
import { generateProject } from '../../src/gen/index.ts';

const fixture = fileURLToPath(new URL('../fixtures/hello-app', import.meta.url));
const BODY = '<checkbox checked={more}>More</checkbox><text visible={more}>Details</text><group title="G" visible={more}><text>in</text></group>';

async function build(body = BODY, target = 'macos') {
  const dir = mkdtempSync(join(tmpdir(), 'forge-visible-'));
  try {
    cpSync(fixture, dir, { recursive: true });
    writeFileSync(join(dir, 'App.tsx'), `const more = state(false);\nexport default function App() {\n  return (<window title="Main">${body}</window>);\n}\n`);
    writeFileSync(join(dir, 'App.css'), '');
    return await buildProjectIr(dir, target);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('given elements that are visible while a state is on', () => {
  it('when the app is built, then each says which state shows it', async () => {
    const { ir, errors } = await build();
    assert.deepEqual(errors, []);
    assert.deepEqual(ir!.root.children.map((node) => node.visibleBy), [undefined, 'f0', 'f0']);
  });
  it('when it is misused, then the build says how', async () => {
    assert.match((await build('<text visible={true}>x</text>')).errors.join('\n'), /visible must be a state\(true\) or state\(false\)/);
    assert.match((await build('<checkbox checked={more}>More</checkbox><text visible={more}>x</text>', 'windows')).errors.join('\n'), /not available on Windows yet/);
    assert.match((await build('<text visible={more}>x</text>', 'windows')).errors.join('\n'), /not available on Windows yet/);
  });
  it('when the preview is rendered, then what depends on an off state starts hidden', async () => {
    const page = renderPage((await build()).ir!);
    assert.match(page, /<span[^>]* data-visible="f0" hidden[^>]*>Details<\/span>|<p[^>]* data-visible="f0" hidden[^>]*>Details<\/p>|<div[^>]* data-visible="f0" hidden[^>]*>Details<\/div>/);
    assert.match(page, /\[data-visible\]\[hidden\]\{display:none!important\}/);
  });
  it('when the native projects are generated, then both hide and show them with their state', async () => {
    for (const [target, file, hides] of [['macos', 'ui_macos.mm', /setHidden:!g_flags\[/], ['linux', 'ui_linux.cpp', /gtk_widget_set_visible\(control\.first, g_flags\[control\.second\]\)/]] as const) {
      const code = generateProject((await build(BODY, target)).ir!, target, {}).get(file) as string;
      assert.match(code, hides, target);
      assert.equal(code.match(/g_visible\.push_back/g)?.length, 2, target);
    }
  });
});

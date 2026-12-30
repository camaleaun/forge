// forge.opens: the files and links an app opens, and the box that makes it their default.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProjectIr } from '../../src/project/build.ts';
import { generateProject } from '../../src/gen/index.ts';

const fixture = fileURLToPath(new URL('../fixtures/hello-app', import.meta.url));
const OPENS = [{ extension: 'torrent', type: 'application/x-bittorrent', name: 'BitTorrent file' }, { scheme: 'magnet' }];

async function build(opens: unknown, target?: string, state = "const on = state(true, { save: 'isDefault', associate: true });") {
  const dir = mkdtempSync(join(tmpdir(), 'forge-opens-'));
  try {
    cpSync(fixture, dir, { recursive: true });
    const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    if (opens !== undefined) manifest.forge = { ...manifest.forge, opens };
    writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest));
    writeFileSync(join(dir, 'App.tsx'), `${state}\nexport default function App() {\n  return (<window title="Main"><checkbox checked={on}>Default</checkbox></window>);\n}\n`);
    return await buildProjectIr(dir, target);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('given an app that says what it opens', () => {
  it('when it is built, then the IR has the files and links', async () => {
    const { ir, errors } = await build(OPENS);
    assert.deepEqual(errors, []);
    assert.deepEqual(ir!.app.opens, OPENS);
    assert.equal(ir!.flags![0].associate, true);
  });
  it('when an entry is not plain, then the build says what it accepts', async () => {
    for (const bad of [[{ scheme: 'https' }], [{ scheme: 'a b' }], [{ extension: '.torrent', type: 'x/y' }], [{ extension: 'torrent' }], [{ extension: 'torrent', type: 'x/y', name: '<b>' }], 'torrent']) {
      assert.match((await build(bad)).errors.join('\n'), /forge\.opens/, JSON.stringify(bad));
    }
    assert.match((await build(undefined)).errors.join('\n'), /associate needs "forge": \{ "opens": … \} in package\.json/);
  });
  it('when the macOS project is generated, then the bundle declares them, the app takes them and the box sets the default', async () => {
    const files = generateProject((await build(OPENS, 'macos')).ir!, 'macos');
    const cmake = files.get('CMakeLists.txt')!;
    assert.match(cmake, /<key>CFBundleURLSchemes<\/key><array><string>magnet<\/string>/);
    assert.match(cmake, /<key>CFBundleTypeExtensions<\/key><array><string>torrent<\/string>/);
    assert.match(cmake, /FORGE_OPENS/);
    assert.match(files.get('opens.hpp')!, /"magnet:"[\s\S]*"\.torrent"|"\.torrent"[\s\S]*"magnet:"/);
    assert.match(files.get('ui_macos.mm')!, /openURLs:/);
    assert.match(files.get('ui_macos.mm')!, /LSSetDefaultHandlerForURLScheme/);
  });
  it('when the Linux project is generated, then the desktop entry declares them and the box writes mimeapps.list', async () => {
    const files = generateProject((await build(OPENS, 'linux')).ir!, 'linux');
    const desktop = [...files].find(([name]) => name.endsWith('.desktop'))![1];
    assert.match(desktop, /^Exec=\S+ %U$/m);
    assert.match(desktop, /^MimeType=application\/x-bittorrent;x-scheme-handler\/magnet;$/m);
    assert.match(files.get('ui_linux.cpp')!, /mimeapps\.list/);
    assert.match(files.get('CMakeLists.txt')!, /FORGE_OPENS/);
  });
  it('when an app opens nothing, then its projects are as before', async () => {
    const files = generateProject((await build(undefined, 'linux', "const on = state(true);")).ir!, 'linux');
    assert.equal(files.has('opens.hpp'), false);
    assert.doesNotMatch([...files.values()].join('\n'), /FORGE_OPENS|MimeType/);
  });
});

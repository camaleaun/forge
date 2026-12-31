// "forge": { "windows": { "compress": "upx" | "xz" | "lzms" } } in package.json: the download is compressed.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateProject, runtimeFilesFor } from '../../src/gen/index.ts';
import { buildProjectIr } from '../../src/project/build.ts';
import type { Ir } from '../../src/ir/types.ts';
import { helloIr } from './helpers.ts';

type Method = 'upx' | 'xz' | 'lzms';
const withApp = (options: Partial<Ir['app']>): Ir => {
  const ir = helloIr();
  Object.assign(ir.app, options);
  return ir;
};
const project = (compress?: Method, options: Partial<Ir['app']> = {}) => generateProject(withApp({ ...(compress ? { compress } : {}), ...options }), 'windows');
const cmake = (compress?: Method, options: Partial<Ir['app']> = {}) => project(compress, options).get('CMakeLists.txt') as string;
const packed = (files: Map<string, unknown>) => [...files.keys()].filter((name) => /compress\/|forge-pack|win_stub|win_pack|win_payload|lzma\/|stub\.rc/.test(name)).sort();

describe('given forge.windows.compress in package.json', () => {
  const fixture = fileURLToPath(new URL('../fixtures/hello-app', import.meta.url));
  const withForge = async (forge: unknown, target = 'windows') => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-compress-'));
    try {
      cpSync(fixture, dir, { recursive: true });
      const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ ...pkg, forge }));
      return await buildProjectIr(dir, target);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it('when it names a method, then the IR carries it; false and absent leave the IR as before', async () => {
    for (const method of ['upx', 'xz', 'lzms']) assert.equal((await withForge({ windows: { compress: method } })).ir!.app.compress, method);
    const plain = (await withForge({})).ir!.app;
    assert.deepEqual((await withForge({ windows: { compress: false } })).ir!.app, plain);
    assert.deepEqual((await withForge({ windows: {} })).ir!.app, plain);
    assert.ok(!('compress' in plain));
  });

  it('when it is anything else, then the build says what it accepts', async () => {
    for (const bad of [true, 'zip', 'XZ', '', 1, null]) {
      const { errors } = await withForge({ windows: { compress: bad } });
      assert.match(errors[0] ?? '', /^package\.json: forge\.windows\.compress must be "upx", "xz" or "lzms"/, JSON.stringify(bad));
    }
  });

  it('when forge.windows is not an object or names something else, then the build says so', async () => {
    assert.match((await withForge({ windows: 'xz' })).errors[0] ?? '', /^package\.json: forge\.windows must be an object/);
    assert.match((await withForge({ windows: { compres: 'xz' } })).errors[0] ?? '', /^package\.json: forge\.windows has no setting "compres"/);
  });

  it('when another target is built, then it is accepted and changes nothing', async () => {
    for (const target of ['macos', 'linux']) {
      const built = await withForge({ windows: { compress: 'xz' } }, target);
      assert.deepEqual(built.errors, []);
      assert.ok(!('compress' in built.ir!.app), target);
    }
  });
});

describe('given an app that does not ask for compression', () => {
  it('when the windows target is generated, then nothing of it is there', () => {
    const files = project();
    assert.deepEqual(packed(files), []);
    assert.doesNotMatch(cmake(), /FORGE_COMPRESS|FORGE_UPX|forge-pack|forge-payload| C RC/);
  });
});

describe('given "compress": "lzms"', () => {
  it('when generated, then a packer and a stub are built with the Compression API of Windows and no other code', () => {
    const files = project('lzms');
    assert.deepEqual(packed(files), ['compress/win_pack.cpp', 'compress/win_payload.hpp', 'compress/win_stub.cpp', 'stub.rc']);
    const text = cmake('lzms');
    assert.match(text, /add_executable\(forge-pack\s+compress\/win_pack\.cpp\s*\)/);
    assert.match(text, /add_executable\(forge-stub WIN32\s+compress\/win_stub\.cpp\s+stub\.rc\s*\)/);
    assert.match(text, /\bcabinet\b/);
    assert.doesNotMatch(text, /lzma|FORGE_XZ|FORGE_UPX/);
  });

  it('when generated, then the release file is the stub, which loads its DLLs from System32 only', () => {
    const text = cmake('lzms');
    assert.match(text, /copy_if_different "\$<TARGET_FILE:forge-stub>" "\$\{CMAKE_BINARY_DIR\}\/hello-0\.1\.0-windows-/);
    assert.doesNotMatch(text, /copy_if_different "\$<TARGET_FILE:hello>"/);
    assert.match(text, /target_link_options\(forge-stub PRIVATE [^)]*\/DEPENDENTLOADFLAG:0x800/);
    assert.match(text, /install\(TARGETS hello RUNTIME/);
  });

  it('when generated, then the stub carries the icon, manifest and version of the program, and the payload', () => {
    const files = project('lzms');
    const resources = files.get('app.rc') as string;
    const stub = files.get('stub.rc') as string;
    assert.ok(stub.startsWith(resources), stub);
    assert.match(stub.slice(resources.length), /101 RCDATA "forge-payload\.bin"/);
  });

  it('when the app does not install itself, then the program inside still loads its DLLs from System32 only', () => {
    assert.match(cmake('lzms', { install: false }), /target_link_options\(hello PRIVATE [^)]*\/DEPENDENTLOADFLAG:0x800/);
    assert.match(cmake('lzms', { install: false }), /FORGE_COMPRESS/);
  });
});

describe('given "compress": "xz"', () => {
  it('when generated, then the LZMA of the public domain is compiled into the packer and the stub, and C is enabled', () => {
    const files = project('xz');
    assert.ok(files.has('lzma/LzmaEnc.c') && files.has('lzma/LzmaDec.c') && files.has('lzma/README.txt'));
    const text = cmake('xz');
    assert.match(text, /LANGUAGES C CXX RC/);
    assert.match(text, /add_executable\(forge-pack\s+compress\/win_pack\.cpp\s+lzma\/LzmaEnc\.c/);
    assert.match(text, /add_executable\(forge-stub WIN32\s+compress\/win_stub\.cpp\s+stub\.rc\s+lzma\/LzmaDec\.c/);
    assert.match(text, /FORGE_XZ/);
    assert.doesNotMatch(text, /\bcabinet\b/);
  });

  it('when the runtime files of the program are listed, then they are the ones of an app without compression', () => {
    assert.deepEqual(runtimeFilesFor(undefined, 'windows', withApp({ compress: 'xz' })), runtimeFilesFor(undefined, 'windows', helloIr()));
  });
});

describe('given "compress": "upx"', () => {
  it('when generated, then the release file is the program packed by UPX', () => {
    const files = project('upx');
    assert.deepEqual(packed(files), ['compress/upx.cmake']);
    const text = cmake('upx');
    assert.match(text, /\$\{FORGE_UPX_PROGRAM\}" --best --lzma [^\n]*"\$\{CMAKE_BINARY_DIR\}\/hello-0\.1\.0-windows-[^\n]*"\$<TARGET_FILE:hello>"/);
    assert.doesNotMatch(text, /copy_if_different|forge-pack|FORGE_COMPRESS/);
    assert.match(text, /target_link_options\(hello PRIVATE [^)]*\/DEPENDENTLOADFLAG:0x800/);
  });

  it('when generated, then without one on the machine the official release of a pinned version is downloaded, by https and SHA-256', () => {
    const text = cmake('upx');
    assert.match(text, /include\("\$\{CMAKE_CURRENT_SOURCE_DIR\}\/compress\/upx\.cmake"\)/);
    assert.match(text, /forge_upx\(FORGE_UPX_PROGRAM\s+"https:\/\/github\.com\/upx\/upx\/releases\/download\/v5\.3\.1\/upx-5\.3\.1-win64\.zip"\s+"9ff51d1646153b33e8c595b02a4f042fe76be6e7f0abcb752918373ac1f9af04"\)/);
  });

  it('when the UPX does not run on the machine that builds, then the build says so before compiling', () => {
    assert.match(cmake('upx'), /FATAL_ERROR[^\n]*does not run on this machine/);
  });
});

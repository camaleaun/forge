// "forge": { "install": false, "darkMode": false } in package.json: an app that only is the program.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateProject, runtimeFilesFor } from '../../src/gen/index.ts';
import { buildProjectIr } from '../../src/project/build.ts';
import type { Ir } from '../../src/ir/types.ts';
import { helloI18nIr, helloI18nOptions, helloIr } from './helpers.ts';

const withApp = (options: Partial<Ir['app']>, ir = helloIr()): Ir => {
  Object.assign(ir.app, options);
  return ir;
};
const file = (ir: Ir, target: string, name: string) => generateProject(ir, target).get(name) as string;

describe('given forge.install and forge.darkMode in package.json', () => {
  const fixture = fileURLToPath(new URL('../fixtures/hello-app', import.meta.url));
  const withForge = async (forge: unknown) => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-options-'));
    try {
      cpSync(fixture, dir, { recursive: true });
      const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ ...pkg, forge }));
      return await buildProjectIr(dir, 'windows');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it('when they are false, then the IR carries them; true and absent leave the IR as before', async () => {
    const off = (await withForge({ install: false, darkMode: false })).ir!.app;
    assert.deepEqual([off.install, off.darkMode], [false, false]);
    const plain = (await withForge({})).ir!.app;
    assert.deepEqual((await withForge({ install: true, darkMode: true })).ir!.app, plain);
    assert.ok(!('install' in plain) && !('darkMode' in plain));
  });

  it('when a value is not true or false, then the build names the setting', async () => {
    for (const name of ['install', 'darkMode']) {
      for (const bad of ['false', 0, null]) {
        const { errors } = await withForge({ [name]: bad });
        assert.match(errors[0] ?? '', new RegExp(`^package\\.json: forge\\.${name} must be true or false`), JSON.stringify(bad));
      }
    }
  });
});

describe('given an app that does not install itself (forge.install: false)', () => {
  const ir = () => withApp({ install: false });
  const SETUP = ['win_setup.hpp', 'win_setup.cpp', 'win_wizard.hpp', 'win_wizard.cpp'];

  it('when the windows target is generated, then there is no setup: not emitted, copied or compiled', () => {
    assert.ok(!generateProject(ir(), 'windows').has('setup.cpp'));
    const runtime = runtimeFilesFor(undefined, 'windows', ir());
    assert.deepEqual(runtime, runtimeFilesFor(undefined, 'windows', helloIr()).filter((name) => !SETUP.includes(name)));
    assert.doesNotMatch(file(ir(), 'windows', 'CMakeLists.txt'), /FORGE_SETUP|win_setup|win_wizard|setup\.cpp/);
    assert.match(file(ir(), 'windows', 'CMakeLists.txt'), /target_compile_definitions\(\w+ PRIVATE UNICODE /);
  });

  it('when macOS or Linux is generated, then nothing changes', () => {
    for (const target of ['macos', 'linux']) assert.deepEqual(generateProject(ir(), target), generateProject(helloIr(), target));
  });
});

describe('given an app without dark mode (forge.darkMode: false)', () => {
  const ir = (from = helloIr()) => withApp({ darkMode: false }, from);

  it('when the windows target is generated, then the theme is a header that answers light, and no theme code is compiled', () => {
    const header = file(ir(), 'windows', 'win_theme.hpp');
    assert.match(header, /constexpr bool dark\(\) \{ return false; \}/);
    assert.match(header, /inline COLORREF color\(int index\) \{ return GetSysColor\(index\); \}/);
    const runtime = runtimeFilesFor(undefined, 'windows', ir());
    assert.ok(!runtime.includes('win_theme.hpp') && !runtime.includes('win_theme.cpp'));
    assert.doesNotMatch(file(ir(), 'windows', 'CMakeLists.txt'), /win_theme|dwmapi/);
    assert.ok(!generateProject(helloIr(), 'windows').has('win_theme.hpp'));
  });

  it('when the header is compared with the one of the runtime, then it declares the same functions', () => {
    const names = (source: string) => [...source.matchAll(/^(?:inline |constexpr )?(?:bool|COLORREF|void) (\w+)\(/gm)].map((match) => match[1]).sort();
    const runtime = readFileSync(new URL('../../src/gen/runtime/win_theme.hpp', import.meta.url), 'utf8');
    assert.deepEqual(names(file(ir(), 'windows', 'win_theme.hpp')), names(runtime));
  });

  it('when the linux target is generated, then there is no portal code and GTK is asked for the light theme', () => {
    for (const source of [file(ir(), 'linux', 'ui_linux.cpp'), generateProject(ir(helloI18nIr()), 'linux', { i18n: helloI18nOptions() }).get('ui_linux.cpp') as string]) {
      assert.doesNotMatch(source, /color-scheme|follow_theme|set_dark|g_dbus|FORGE_APPEARANCE/);
      assert.match(source, /g_object_set\(gtk_settings_get_default\(\), "gtk-application-prefer-dark-theme", FALSE, nullptr\);/);
    }
  });

  it('when macOS is generated, then nothing changes: AppKit follows the system by itself', () => {
    assert.deepEqual(generateProject(ir(), 'macos'), generateProject(helloIr(), 'macos'));
  });
});

describe('given forge.firewall in package.json', () => {
  const fixture = fileURLToPath(new URL('../fixtures/hello-app', import.meta.url));
  const withForge = async (forge: unknown, target = 'windows') => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-options-'));
    try {
      cpSync(fixture, dir, { recursive: true });
      const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ ...pkg, forge }));
      return await buildProjectIr(dir, target);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it('when it is true, then the IR carries it; false and absent leave the IR as before', async () => {
    assert.equal((await withForge({ firewall: true })).ir!.app.firewall, true);
    const plain = (await withForge({})).ir!.app;
    assert.deepEqual((await withForge({ firewall: false })).ir!.app, plain);
    assert.ok(!('firewall' in plain));
  });

  it('when it is not true or false, then the build names the setting', async () => {
    for (const bad of ['true', 1, null]) {
      const { errors } = await withForge({ firewall: bad });
      assert.match(errors[0] ?? '', /^package\.json: forge\.firewall must be true or false/, JSON.stringify(bad));
    }
  });

  it('when the app does not install itself, then Windows refuses it: nothing would add the rule', async () => {
    const { errors } = await withForge({ firewall: true, install: false });
    assert.match(errors[0] ?? '', /^package\.json: forge\.firewall needs the installer/);
    assert.deepEqual((await withForge({ firewall: true, install: false }, 'macos')).errors, []);
  });

  it('when the windows target is generated, then only that app compiles the firewall code', () => {
    const cmake = file(withApp({ firewall: true }), 'windows', 'CMakeLists.txt');
    assert.match(cmake, /target_compile_definitions\(\w+ PRIVATE FORGE_SETUP FORGE_FIREWALL /);
    assert.match(cmake, /target_link_libraries\(\w+ PRIVATE [^)]* oleaut32\b/);
    assert.doesNotMatch(file(helloIr(), 'windows', 'CMakeLists.txt'), /FIREWALL|oleaut32/);
  });
});

describe('given a program that runs elevated from the folder where it was downloaded', () => {
  it('when it installs itself, then the DLLs it needs come from System32 only, not from beside it', () => {
    assert.match(file(helloIr(), 'windows', 'CMakeLists.txt'), /target_link_options\([^)]* \/DEPENDENTLOADFLAG:0x800/);
    assert.doesNotMatch(file(withApp({ install: false }), 'windows', 'CMakeLists.txt'), /DEPENDENTLOADFLAG/);
  });
});

describe('given forge.standardUser in package.json: what somebody who is not an administrator is offered', () => {
  const fixture = fileURLToPath(new URL('../fixtures/hello-app', import.meta.url));
  const withForge = async (forge: unknown, target = 'windows') => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-options-'));
    try {
      cpSync(fixture, dir, { recursive: true });
      const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
      writeFileSync(join(dir, 'package.json'), JSON.stringify({ ...pkg, forge }));
      return await buildProjectIr(dir, target);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const defines = (ir: Ir) => /target_compile_definitions\(\w+ PRIVATE (.*?)UNICODE /.exec(file(ir, 'windows', 'CMakeLists.txt'))![1].trim();

  it('when it is "run" or "per-user", then the IR carries it; "elevate" and absent leave the IR as before', async () => {
    assert.equal((await withForge({ standardUser: 'run' })).ir!.app.standardUser, 'run');
    assert.equal((await withForge({ standardUser: 'per-user' })).ir!.app.standardUser, 'per-user');
    const plain = (await withForge({})).ir!.app;
    assert.deepEqual((await withForge({ standardUser: 'elevate' })).ir!.app, plain);
    assert.ok(!('standardUser' in plain));
  });

  it('when it is something else, then the build names the values', async () => {
    for (const bad of ['user', true, null]) {
      const { errors } = await withForge({ standardUser: bad });
      assert.match(errors[0] ?? '', /^package\.json: forge\.standardUser must be "elevate", "run" or "per-user"/, JSON.stringify(bad));
    }
  });

  it('when the app does not install itself, then Windows refuses the choice', async () => {
    const { errors } = await withForge({ standardUser: 'run', install: false });
    assert.match(errors[0] ?? '', /^package\.json: forge\.standardUser needs the installer/);
  });

  it('when the windows target is generated, then only what the choice uses is compiled', () => {
    assert.equal(defines(helloIr()), 'FORGE_SETUP');
    assert.equal(defines(withApp({ standardUser: 'run' })), 'FORGE_SETUP FORGE_STANDARD_RUN_ONLY');
    assert.equal(defines(withApp({ standardUser: 'per-user' })), 'FORGE_SETUP FORGE_PER_USER_INSTALL');
  });
});

// What Windows generates for setup screens that drive the installation, and nothing for every other app.
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateProject, runtimeFilesFor } from '../../src/gen/index.ts';
import type { Ir } from '../../src/ir/types.ts';
import { buildProjectIr } from '../../src/project/build.ts';
import { ROOT, helloIr } from './helpers.ts';
import { optionsFor } from './native/i18n-app.ts';
import { setupIr } from './native/setup-irs.ts';
import { installerIr } from './installer-ir.ts';

const NEW = /FORGE_INSTALL_SCREENS|install_run|win_install|BCM_SETSHIELD|SETUP_SITUATIONS/;

describe('given setup screens that drive the installation, generated for Windows', () => {
  let ir: Ir;
  let ui = '';
  let files: Map<string, string | Uint8Array>;
  before(async () => {
    ir = await installerIr();
    files = generateProject(ir, 'windows', {});
    ui = files.get('ui_setup.cpp') as string;
  });
  it('then the program is built with the part of the runtime that they drive', () => {
    assert.match(files.get('CMakeLists.txt') as string, /FORGE_INSTALL_SCREENS/);
    for (const name of ['win_install.hpp', 'win_install_impl.hpp', 'win_folder.hpp']) assert.ok(runtimeFilesFor(undefined, 'windows', ir).includes(name), name);
  });
  it('then install, finish and uninstall run the installation', () => {
    assert.match(ui, /\.finish = \[\] \{ run_install\(true\); \}/);
    assert.match(ui, /\.install = \[\] \{ run_install\(false\); \}/);
    assert.match(ui, /\.uninstall = \[\] \{ install_remove\(g_window\); \}/);
    assert.match(files.get('actions.cpp') as string, /out\.install\(\);/);
    assert.match(files.get('actions.cpp') as string, /out\.uninstall\(\);/);
  });
  it('then the choices are read from the screens', () => {
    for (const member of ['start_menu', 'desktop', 'quick_launch', 'firewall', 'delete_settings', 'folder']) assert.match(ui, new RegExp(`out\\.${member} = `), member);
  });
  it('then nothing is stored until the program is installed, and then against it', () => {
    const changed = /void flags_changed\(\) \{\n[^}]*\}/.exec(ui)![0];
    assert.doesNotMatch(changed, /save_flags/);
    assert.match(/void install_apply\(bool first\) \{[\s\S]*?\n\}/.exec(ui)![0], /save_flags\(\);/);
    assert.match(ui, /if \(g_flags\[\d+\]\) choose_default\(/);
    assert.doesNotMatch(ui, /action_choose-default|g_flags\[\d+\] = IsDlgButtonChecked[^\n]*choose_default/);
  });
  it('then the buttons with a shield ask for one when an administrator will be needed', () => {
    assert.match(ui, /BCM_SETSHIELD, 0, install_needs_administrator\(\)/);
  });
  it('then the screens of an installation that is there are told to the setup', () => {
    assert.match(ui, /const unsigned forge_app::SETUP_SITUATIONS = 30;/);
    assert.match(ui, /g_step = static_cast<std::size_t>\(install_step\(kSteps\)\);/);
  });
  it('when the app does not ask for the firewall, then a choice about it is an error', () => {
    const plain = structuredClone(ir);
    delete plain.app.firewall;
    assert.throws(() => generateProject(plain, 'windows', {}), /install: 'firewall' needs "firewall": true/);
  });
  it('when a button with a shield is drawn by forge, then it is an error', () => {
    const styled = structuredClone(ir);
    const button = styled.setup!.children[0].children[0].children.find((child) => child.shield)!;
    button.style = { ...button.style, background: '#202020ff' };
    assert.throws(() => generateProject(styled, 'windows', {}), /shield needs a button that Windows draws/);
  });
});

describe('given apps that do not drive the installation', () => {
  for (const [name, make] of [['hello', helloIr], ['hello with plain setup screens', setupIr]] as const) {
    it(`when ${name} is generated for Windows, then nothing of it is there`, () => {
      const ir = make();
      for (const [file, content] of generateProject(ir, 'windows', {})) assert.doesNotMatch(String(content), NEW, file);
      assert.ok(!runtimeFilesFor(undefined, 'windows', ir).some((file) => /win_install|win_folder/.test(file)));
    });
  }
});

describe('given translated screens without a shortcut letter that ask before they are left', () => {
  it('when they are generated for Windows, then the question does not use what only shortcut letters bring', async () => {
    const project = mkdtempSync(join(tmpdir(), 'forge-asks-'));
    cpSync(join(ROOT, 'test/fixtures/installer-app'), project, { recursive: true });
    const app = readFileSync(join(project, 'App.tsx'), 'utf8').replace('<steps>', "<confirmClose yes={__('Yes')} no={__('No')}>{__('Leave?')}</confirmClose>\n      <steps>").replace('import { state,', 'import { __, state,');
    writeFileSync(join(project, 'App.tsx'), app);
    const { ir, errors } = await buildProjectIr(project, 'windows');
    rmSync(project, { recursive: true, force: true });
    assert.deepEqual(errors, []);
    const source = generateProject(ir!, 'windows', { appId: 'local.x.y', i18n: optionsFor({ appId: 'local.x.y' }) }).get('ui_setup.cpp') as string;
    assert.match(source, /bool may_leave\(\)/);
    assert.doesNotMatch(source, /render_marked/);
  });
});

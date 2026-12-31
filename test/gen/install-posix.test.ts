// macOS and Linux have no installer: in screens that drive the installation, install() is finish(), the choices do
// nothing and the screens of an installation that is there never show. It builds where it can.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { installerIr } from './installer-ir.ts';

for (const [target, file] of [['macos', 'ui_setup.mm'], ['linux', 'ui_setup.cpp']] as const) {
  describe(`given setup screens that drive the installation, generated for ${target}`, () => {
    it('then install() finishes the setup as finish() does, and there is nothing to remove or to shield', async () => {
      const files = generateProject(await installerIr(target), target, {});
      const ui = files.get(file) as string;
      assert.match(ui, /void install\(\) override \{ g_answer = SetupAnswer::Finish;/);
      assert.match(ui, /void finish\(\) override \{ g_answer = SetupAnswer::Finish;/);
      assert.doesNotMatch(ui, /uninstall\(\) override|BCM_SETSHIELD|install_run/);
      assert.match(files.get('forge_app.hpp') as string, /virtual void uninstall\(\) \{\}/);
    });
  });
}

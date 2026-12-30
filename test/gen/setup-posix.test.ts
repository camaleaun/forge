// On macOS and Linux the screens of setup show on the first run, before the app.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject, runtimeFilesFor } from '../../src/gen/index.ts';
import { helloIr } from './helpers.ts';
import { setupIr } from './native/setup-irs.ts';

for (const [target, ui] of [['macos', 'ui_setup.mm'], ['linux', 'ui_setup.cpp']] as const) {
  describe(`given an app with setup screens, generated for ${target}`, () => {
    const files = generateProject(setupIr(), target, {});
    const file = (name: string) => files.get(name) as string;
    it('then they are a second window of their own, whose answer the first run waits for', () => {
      assert.match(file(ui), /forge_app::SetupAnswer forge_app::run_setup_screens\(\)/);
      assert.match(file(ui), /void finish\(\) override \{ g_answer = SetupAnswer::Finish;/);
      assert.match(file(ui), /const char\* const forge_app::kSetupAppId = "/);
      assert.match(file('CMakeLists.txt'), new RegExp(ui.replace('.', '\\.')));
      assert.match(file('CMakeLists.txt'), /setup_screens\.cpp/);
      assert.match(file('CMakeLists.txt'), /FORGE_SETUP_SCREENS/);
      assert.deepEqual(runtimeFilesFor(undefined, target, setupIr()).filter((name) => name.startsWith('setup_screens')), ['setup_screens.hpp', 'setup_screens.cpp']);
    });
    it('when an app has no setup, then nothing about it is generated', () => {
      const plain = generateProject(helloIr(), target, {});
      assert.equal(plain.has(ui), false);
      assert.doesNotMatch([...plain.values()].filter((v) => typeof v === 'string').join('\n'), /FORGE_SETUP_SCREENS|setup_screens/);
      assert.deepEqual(runtimeFilesFor(undefined, target, helloIr()).filter((name) => name.startsWith('setup_screens')), []);
    });
  });
}

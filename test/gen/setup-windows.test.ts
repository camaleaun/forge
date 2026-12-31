// On Windows the screens of setup take the place of forge's install wizard.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { helloIr } from './helpers.ts';
import { setupIr } from './native/setup-irs.ts';

describe('given an app with setup screens, generated for Windows', () => {
  const files = generateProject(setupIr(), 'windows', {});
  const file = (name: string) => files.get(name) as string;
  it('then the screens are a second window that the installer opens', () => {
    assert.match(file('ui_setup.cpp'), /forge_app::SetupAnswer forge_app::run_setup_screens\(\)/);
    assert.match(file('ui_setup.cpp'), /\.finish = \[\] \{ g_answer = SetupAnswer::Finish;/);
    assert.match(file('ui_setup.cpp'), /L"forge-window", L"Setup"/);
    assert.doesNotMatch(file('ui_windows.cpp'), /welcome/);
    assert.match(file('CMakeLists.txt'), /ui_setup\.cpp/);
    assert.match(file('CMakeLists.txt'), /FORGE_SETUP_SCREENS/);
    assert.match(file('actions.cpp'), /out\.finish\(\);/);
    assert.match(file('actions.cpp'), /out\.open_app\(\);/);
  });
  it('then the steps of each window are numbered from zero', () => {
    assert.match(file('forge_app.hpp'), /enum class StepId \{ welcome = 0, ready = 1 \};/);
  });
  it('then only the window with screens carries what shows them', () => {
    assert.match(file('ui_setup.cpp'), /show_step/);
    assert.doesNotMatch(file('ui_windows.cpp'), /g_step/);
  });
  it('when an app has no setup, then nothing about it is generated', () => {
    const plain = generateProject(helloIr(), 'windows', {});
    assert.equal(plain.has('ui_setup.cpp'), false);
    assert.doesNotMatch([...plain.values()].join('\n'), /FORGE_SETUP_SCREENS|run_setup_screens/);
  });
  it('when the app does not install itself, then there are no screens to generate', () => {
    const ir = setupIr();
    ir.app.install = false;
    assert.equal(generateProject(ir, 'windows', {}).has('ui_setup.cpp'), false);
  });
});

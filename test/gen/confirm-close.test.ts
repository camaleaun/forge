// What each platform does with <confirmClose>.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { collectMessages } from '../../src/ir/text.ts';
import { helloI18nOptions } from './helpers.ts';
import { confirmSetupIr, translatedSetupIr } from './native/setup-irs.ts';

const file = (ir: ReturnType<typeof translatedSetupIr>, target: string, name: string): string => generateProject(ir, target, { i18n: helloI18nOptions() }).get(name)!;
const SCREENS = [['macos', 'ui_setup.mm'], ['linux', 'ui_setup.cpp'], ['windows', 'ui_setup.cpp']] as const;

describe('given setup screens that ask before they are left', () => {
  it('when the messages are collected, then the question and the answers are among them', () => {
    const texts = collectMessages(confirmSetupIr()).map((message) => message.text);
    for (const text of ['Leave?', '&Yes', '&No']) assert.ok(texts.includes(text), text);
  });
  it('when the projects are generated, then closing asks first, and only in apps that declare the question', () => {
    for (const [target, name] of SCREENS) {
      assert.match(file(confirmSetupIr(), target, name), /may_leave/, target);
      assert.doesNotMatch(file(translatedSetupIr(), target, name), /may_leave/, target);
    }
    assert.match(file(confirmSetupIr(), 'macos', 'ui_setup.mm'), /\[window setDelegate:target\]/);
    assert.match(file(confirmSetupIr(), 'linux', 'ui_setup.cpp'), /"close-request", G_CALLBACK\(may_leave\)/);
    assert.match(file(confirmSetupIr(), 'windows', 'ui_setup.cpp'), /case WM_CLOSE:\n\s+if \(!may_leave\(\)\) return 0;/);
  });
});

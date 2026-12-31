// macOS: what the windows of an app fed by its program have (the pieces are in src/gen/program.ts).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { app } from '../ir/menu-app.ts';
import { helloI18nOptions } from './helpers.ts';
import { programIr } from './program-app.ts';

const both = [['', undefined], [' with language packs', helloI18nOptions()]] as const;

describe('given an app fed by its program, for macOS', () => {
  for (const [how, i18n] of both) {
    it(`when it is generated${how}, then the window follows the program once it is built, before it shows`, async () => {
      const files = generateProject(await programIr(), 'macos', { i18n });
      const main = files.get('ui_macos.mm') as string;
      assert.match(main, /void sync_flags\(\) \{\n  g_flags\[\d\] = forge_app::program_flag\(forge_app::FlagId::f0\);\n/, 'before the states made of it');
      assert.match(main, /    forge::add_hook\(follow_program\);\n    \[window makeKeyAndOrderFront:nil\];/);
      const hook = main.slice(main.indexOf('void follow_program() {'));
      const order = ['rows_list', 'rows_inside', 'StateId::s0', 'sync_flags();'].map((part) => hook.indexOf(part));
      assert.deepEqual(order, order.toSorted((a, b) => a - b), 'the tables first: the rest can draw them again');
      assert.doesNotMatch(hook.slice(0, hook.indexOf('\n}\n')), /StateId::s1/, 'a text of another window');
      assert.doesNotMatch(main, /Made-up|g_tables/);
    });
    it(`when a window has no table and no flag of the program${how}, then it only has the rest`, async () => {
      const files = generateProject(await programIr(), 'macos', { i18n });
      const confirm = files.get('ui_window_confirm.mm') as string;
      assert.match(confirm, /void follow_program\(\) \{/);
      assert.match(confirm, /StateId::s1/);
      assert.doesNotMatch(confirm, /show_rows|program_flag/);
      assert.match(confirm, /bool is_on\(FlagId id\) override;/);
      assert.match(confirm, /bool CocoaSurface::is_on\(FlagId id\) \{\n  return /);
    });
  }

  it('when a window uses nothing of the program, then it has nothing of it', async () => {
    const ir = await app(`const f = programFlag('f'); const s = state(true);
function Other() { return (<window title="O"><checkbox checked={s}>s</checkbox><button onClick={closeWindow}>x</button></window>); }
export const windows = { other: Other };
export default function App() { return (<window title="M"><button enabled={f} onClick={when(s, () => openWindow('other'))}>b</button></window>); }
`);
    const files = generateProject(ir, 'macos');
    assert.match(files.get('ui_macos.mm') as string, /follow_program/);
    assert.doesNotMatch(files.get('ui_window_other.mm') as string, /follow_program|program_|is_on/);
  });

  for (const [how, i18n] of both) {
    it(`when an action asks about a state in an app without a program${how}, then every window answers, the screens of setup too`, async () => {
      const button = "<button onClick={when(s, () => said.set('on'), () => said.set('off'))}>b</button>";
      const ir = await app(`const s = state(true); const said = state('-');
function Other() { return (<window title="O">${button}</window>); }
function Setup() { return (<window title="S"><steps><step id="one">${button}<button onClick={finish}>Ok</button></step></steps></window>); }
export const windows = { other: Other };
export const setup = Setup;
export default function App() { return (<window title="M">${button}<button onClick={() => openWindow('other')}>o</button></window>); }
`);
      assert.equal(ir.program, undefined);
      const files = generateProject(ir, 'macos', { i18n });
      for (const name of ['ui_macos.mm', 'ui_window_other.mm', 'ui_setup.mm']) {
        const made = files.get(name) as string;
        assert.match(made, /bool is_on\(FlagId id\) override;/, name);
        assert.match(made, /::is_on\(FlagId id\) \{\n  return id == FlagId::\w+ && g_flags\[0\];\n\}/, name);
        assert.doesNotMatch(made, /follow_program|forge::/, name);
      }
    });
  }
});

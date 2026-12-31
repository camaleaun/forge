// <radio group={choice('a')} value="a">: one of several, kept as one value under one name.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProjectIr } from '../../src/project/build.ts';
import { renderPage } from '../../src/dev/render.ts';
import { generateProject } from '../../src/gen/index.ts';
import { browser, open } from '../dev/preview-dom.ts';

const fixture = fileURLToPath(new URL('../fixtures/hello-app', import.meta.url));
const TOP = `const size = choice('small', { save: 'size' });\nconst tone = choice('dark');\n`;
const BODY = '<radio group={size} value="small">Small</radio><radio group={size} value="big">&amp;Big</radio>'
  + '<radio group={tone} value="light">Light</radio><radio group={tone} value="dark">Dark</radio><button enabled={is(size, \'big\')}>Go</button>';

async function build(body = BODY, target = 'macos', top = TOP) {
  const dir = mkdtempSync(join(tmpdir(), 'forge-radio-'));
  try {
    cpSync(fixture, dir, { recursive: true });
    writeFileSync(join(dir, 'App.tsx'), `${top}export default function App() {\n  return (<window title="Main">${body}</window>);\n}\n`);
    writeFileSync(join(dir, 'App.css'), '');
    return await buildProjectIr(dir, target);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const source = async (target: string, file: string) => generateProject((await build(BODY, target)).ir!, target, {}).get(file) as string;

describe('given radios of two choices', () => {
  it('when the app is built, then each value is a flag of its choice, and one of each starts on', async () => {
    const { ir, errors } = await build();
    assert.deepEqual(errors, []);
    assert.deepEqual(ir!.flags, [
      { id: 'f0', initial: false, save: 'size', choice: { group: 'c0', value: 'big' } },  // is() asked first
      { id: 'f1', initial: true, save: 'size', choice: { group: 'c0', value: 'small' } },
      { id: 'f2', initial: false, choice: { group: 'c1', value: 'light' } },
      { id: 'f3', initial: true, choice: { group: 'c1', value: 'dark' } },
    ]);
    assert.deepEqual(ir!.root.children.map((node) => node.checked ?? node.enabledBy), ['f1', 'f0', 'f2', 'f3', 'f0']);
    assert.deepEqual(ir!.states, []);
  });
  it('when they are misused, then the build says how', async () => {
    const says = async (body: string, expected: RegExp) => assert.match((await build(body)).errors.join('\n'), expected);
    await says('<radio value="small">x</radio>', /<radio> needs group=\{…\}, a choice\('…'\)/);
    await says('<radio group={size}>x</radio>', /<radio> needs value="…"/);
    await says('<radio group={size} value="big">x</radio>', /choice "size": no <radio> has the value "small" it starts with/);
    await says('<radio group={size} value="small">x</radio><radio group={size} value="small">y</radio>', /two <radio> of the same choice with the value "small"/);
    await says(`<radio group={size} value="small">x</radio><button enabled={is(size, 'huge')}>Go</button>`, /is\(…, "huge"\): no <radio> has that value/);
    assert.match((await build(BODY, 'macos', `const size = choice('small', { save: 'size' });\nconst tone = choice('dark', { save: 'size' });\n`)).errors.join('\n'), /"size" is used by two states/);
    assert.deepEqual((await build(BODY, 'windows')).errors, []);
  });
  it('when a group is off, then its radios are off too', async () => {
    const { ir, errors } = await build('<radio group={size} value="small">x</radio><radio group={size} value="big">y</radio><group title="G" enabled={is(size, \'big\')}><radio group={tone} value="dark">d</radio></group>');
    assert.deepEqual(errors, []);
    assert.equal(ir!.root.children[2].children[0].enabledBy, 'f0');
  });
  it('when the preview is rendered, then each choice is one set of radios with its value', async () => {
    const page = renderPage((await build()).ir!);
    assert.match(page, /<input type="radio" name="c0" data-flag="f1" data-value="small" data-save="size" checked>/);
    assert.match(page, /<input type="radio" name="c1" data-flag="f3" data-value="dark" checked>/);
  });
  it('when the preview has a stored value no radio has, then it is ignored', async () => {
    const shared = browser();
    shared.storage.set('forge-save-size', 'huge');
    const page = open(renderPage((await build()).ir!), shared);
    assert.deepEqual(page.find('data-save', 'size').map((radio) => radio.checked), [true, false]);
  });
  it('when the macOS project is generated, then a click turns the others of the choice off and the value is kept', async () => {
    const code = await source('macos', 'ui_macos.mm');
    // AppKit turns off the radios beside one that goes on when they share an action: each choice has its own.
    assert.deepEqual([...code.matchAll(/radioButtonWithTitle:@"" target:target action:@selector\((\w+:)\)/g)].map((found) => found[1]), ['choose1:', 'choose1:', 'choose2:', 'choose2:']);
    assert.match(code, /const int g_choice\[4\] = \{1, 1, 2, 2\};/);
    assert.match(code, /if \(g_choice\[i\] == g_choice\[flag\]\) g_flags\[i\] = i == flag;/);
    assert.match(code, /if \(\[value isEqual:@"big"\]\) choose_flag\(0\);/);
    assert.match(code, /if \(g_flags\[0\]\) \[defaults setObject:@"big" forKey:@"size"\];/);
    assert.doesNotMatch(code, /setBool:g_flags\[0\]/);
  });
  it('when the Linux project is generated, then the radios of a choice are one GTK group', async () => {
    const code = await source('linux', 'ui_linux.cpp');
    assert.match(code, /gtk_check_button_set_group\(GTK_CHECK_BUTTON\(w_radio_\d+\), GTK_CHECK_BUTTON\(w_radio_\d+\)\);/);
    assert.match(code, /if \(g_choice\[flag\] != 0\) \{\n    if \(!active \|\| g_flags\[flag\]\) return;/);
    assert.match(code, /g_key_file_set_string\(file, "values", "size", "big"\);/);
    assert.match(code, /g_strcmp0\(value, "big"\) == 0\) choose_flag\(0\);/);
  });
  it('when the radios are in a second window, then neither a box nor a radio saves before saveSettings', async () => {
    const app = `function Prefs() { return (<window title="P"><checkbox checked={state(false, { save: 'on' })}>On</checkbox>${BODY}<button onClick={saveSettings}>OK</button></window>); }
export const windows = { prefs: Prefs };
`;
    const out = generateProject((await build(`<button onClick={() => openWindow('prefs')}>Open</button>`, 'macos', TOP + app)).ir!, 'macos', {});
    const code = out.get('ui_window_prefs.mm') as string;
    assert.match(code, /- \(void\)choose1:/);
    assert.doesNotMatch(code, /sync_flags\(\);\n  save_flags\(\);/);
  });
});

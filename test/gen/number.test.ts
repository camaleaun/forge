// <input value={state(50, { min, max })}>: a whole number in a range; what is outside it is never kept.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProjectIr } from '../../src/project/build.ts';
import { renderPage } from '../../src/dev/render.ts';
import { generateProject } from '../../src/gen/index.ts';

const fixture = fileURLToPath(new URL('../fixtures/hello-app', import.meta.url));
const TOP = `const port = state(8999, { min: 1, max: 65535, save: 'port' });\n`;
const BODY = '<input value={port} /><text visible={invalid(port)}>Type a whole number from 1 to 65535.</text>';

async function build(body = BODY, target = 'macos', top = TOP) {
  const dir = mkdtempSync(join(tmpdir(), 'forge-number-'));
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

describe('given a field for a number in a range', () => {
  it('when the app is built, then the number is a flag that is on while the field holds something else', async () => {
    const { ir, errors } = await build();
    assert.deepEqual(errors, []);
    assert.deepEqual(ir!.flags, [{ id: 'f0', initial: false, save: 'port', number: { initial: 8999, min: 1, max: 65535 } }]);
    assert.deepEqual(ir!.root.children.map((node) => node.number ?? node.visibleBy), ['f0', 'f0']);
    assert.deepEqual(ir!.states, []);
  });
  it('when it is misused, then the build says how', async () => {
    const says = async (top: string, expected: RegExp, body = BODY) => assert.match((await build(body, 'macos', top)).errors.join('\n'), expected);
    await says('const port = state(8999);\n', /state\(\): a number needs min and max/);
    await says('const port = state(0, { min: 1, max: 9 });\n', /state\(\): 0 is not between 1 and 9/);
    await says('const port = state(2, { min: -5, max: 9 });\n', /whole numbers from 0/);
    await says(TOP, /is a number: show it in an <input value=\{…\}>/, '<text>{port}</text>');
    await says('const port = state("x");\n', /invalid\(\) expects a number state/);
    assert.match((await build(BODY, 'windows')).errors.join('\n'), /not available on Windows yet/);
  });
  it('when the preview is rendered, then the field has the range and the message starts hidden', async () => {
    const page = renderPage((await build()).ir!);
    assert.match(page, /<input type="text" inputmode="numeric"[^>]* data-number="f0" data-min="1" data-max="65535" data-save="port" value="8999"/);
    assert.match(page, /data-visible="f0" hidden/);
  });
  it('when the native projects are generated, then only a number in the range is kept and stored', async () => {
    const mac = await source('macos', 'ui_macos.mm');
    assert.match(mac, /long g_number\[1\] = \{8999\};/);
    assert.match(mac, /const long g_min\[1\] = \{1\}, g_max\[1\] = \{65535\};/);
    assert.match(mac, /@interface ForgeNumber : NSObject <NSTextFieldDelegate>/);
    assert.match(mac, /\[defaults setInteger:g_number\[0\] forKey:@"port"\];/);
    assert.match(mac, /value\.integerValue >= 1 && value\.integerValue <= 65535\) g_number\[0\] = value\.integerValue;/);
    const linux = await source('linux', 'ui_linux.cpp');
    assert.match(linux, /long g_number\[1\] = \{8999\};/);
    assert.match(linux, /g_key_file_set_integer\(file, "values", "port", static_cast<int>\(g_number\[0\]\)\);/);
    assert.match(linux, /gtk_event_controller_focus_new\(\)/);
  });
  it('when the field is in a second window, then nothing is stored before saveSettings and reopening brings the value back', async () => {
    const app = `function Prefs() { return (<window title="P">${BODY}<button onClick={saveSettings}>OK</button></window>); }
export const windows = { prefs: Prefs };
`;
    const code = generateProject((await build(`<button onClick={() => openWindow('prefs')}>Open</button>`, 'macos', TOP + app)).ir!, 'macos', {}).get('ui_window_prefs.mm') as string;
    assert.match(code, /@interface ForgePrefsNumber/);
    assert.doesNotMatch(code, /sync_flags\(\);\n  save_flags\(\);/);
    assert.match(code, /g_number\[0\] = 8999;/);
  });
});

// The GTK side of <radio row>, <select group>, not() and enabled inside enabled groups.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateProject } from '../../src/gen/index.ts';
import { navigationIr } from './navigation-app.ts';

const main = async (body: string): Promise<string> => generateProject(await navigationIr(body), 'linux').get('ui_linux.cpp') as string;
const inWindow = async (body: string): Promise<string> => generateProject(await navigationIr(body, { window: true }), 'linux').get('ui_window_prefs.cpp') as string;
const syncOf = (source: string): string => source.slice(source.indexOf('void sync_flags() {'), source.indexOf('\n}\n', source.indexOf('void sync_flags() {')));

describe('given states computed from others in a GTK app', () => {
  const BODY = '<checkbox checked={on}>On</checkbox><group title="G" enabled={not(on)}><group title="H" enabled={auth}><button>x</button></group></group><checkbox checked={auth}>Auth</checkbox>';
  it('when the flags are synced, then they are computed first, each after what it is made of', async () => {
    const sync = syncOf(await main(BODY));
    assert.match(sync, /^void sync_flags\(\) \{\n  g_flags\[2\] = !g_flags\[0\];\n  g_flags\[3\] = g_flags\[2\] && g_flags\[1\];\n  for /);
  });
  it('when a window keeps its changes, then unsaved() comes before them', async () => {
    const sync = syncOf(await inWindow(`${BODY}<button enabled={not(unsaved())}>a</button><button onClick={saveSettings}>Save</button>`));
    assert.match(sync, /^void sync_flags\(\) \{\n  g_flags\[(\d)\] = differs\(\);\n  g_flags\[\d\] = !g_flags\[\d\];\n/);
  });
});

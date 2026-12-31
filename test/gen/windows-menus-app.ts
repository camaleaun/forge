// An app with a menu bar, context menus and a second window with one, built from its source like any app.
import type { Ir } from '../../src/ir/types.ts';
import { irOf } from './windows-nav-app.ts';

export const menusIr = (): Promise<Ir> => irOf(`import { __ } from 'forge';
const status = state(true, { save: 'menuStatus' });
const shutdown = choice('none');
const on = state(false);
const said = state('nothing');
function More() {
  return (<window title="More"><text contextMenu={<menu><item checked={status}>Status</item></menu>}>Right click</text></window>);
}
export const windows = { more: More };
export default function App() {
  return (
    <window title="Menus">
      <menubar>
        <menu title={__('&File')}>
          <item shortcut="Ctrl+Shift+O" onClick={() => said.set('open')}>&amp;Open</item>
          <item shortcut="Delete" enabled={on} onClick={() => said.set('gone')}>Remove</item>
          <separator />
          <item role="quit" onClick={quit}>E&amp;xit</item>
        </menu>
        <menu title="&Options">
          <item shortcut="F6" checked={status}>&amp;Status</item>
          <menu title="Auto Shutdown">
            <item checked={is(shutdown, 'none')}>Disabled</item>
            <item checked={is(shutdown, 'quit')}>Quit</item>
          </menu>
          <item onClick={() => openWindow('more')}>{__('More')}</item>
        </menu>
        <menu title="&Help"><item href="https://example.com/">&amp;Webpage</item></menu>
      </menubar>
      <view class="area" contextMenu={<menu><item checked={on}>On</item></menu>}>
        <button contextMenu={<menu><item onClick={() => said.set('button')}>Say</item></menu>} onClick={() => said.set("pressed")}>Button</button>
      </view>
      <text>{said}</text>
      <input value={said} />
    </window>
  );
}
`, 'window { width: 400px; height: 300px; } .area { flex: 1; }');

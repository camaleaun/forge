// The IR of the tray app of test/ir, for one target.
import { app } from '../ir/menu-app.ts';
import { TRAY_APP } from '../ir/tray-app.ts';

export const trayIr = (target: string, source = TRAY_APP) => app(source, target);
export const PLAIN = `export default function App() { return (<window title="M"><text>a</text></window>); }`;
export const ALWAYS = `export default function App() { return (<window title="M">
  <tray closeToTray><item role="show">Show</item><item onClick={quit}>Quit</item></tray>
</window>); }`;
// As an app has it: the option is in another window, and the window of the tray only reads it.
export const IN_SETTINGS = `const keep = state(true, { save: 'closeToTray' });
function Prefs() { return (<window title="Prefs"><checkbox checked={keep}>Keep</checkbox><button onClick={saveSettings}>OK</button></window>); }
export const windows = { prefs: Prefs };
export default function App() { return (<window title="Main">
  <tray closeToTray={keep}><item role="show">Show</item><item onClick={() => openWindow('prefs')}>Prefs</item><item onClick={quit}>Quit</item></tray>
</window>); }`;

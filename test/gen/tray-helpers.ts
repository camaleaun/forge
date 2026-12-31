// The IR of the tray app of test/ir, for one target.
import { app } from '../ir/menu-app.ts';
import { TRAY_APP } from '../ir/tray-app.ts';

export const trayIr = (target: string, source = TRAY_APP) => app(source, target);
export const PLAIN = `export default function App() { return (<window title="M"><text>a</text></window>); }`;
export const ALWAYS = `export default function App() { return (<window title="M">
  <tray closeToTray><item role="show">Show</item><item onClick={quit}>Quit</item></tray>
</window>); }`;

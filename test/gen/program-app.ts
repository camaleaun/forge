// An app fed by its program, for the tests of what is generated from it.
import { app } from '../ir/menu-app.ts';
import type { Ir } from '../../src/ir/types.ts';

export const PROGRAM_APP = `const torrents = programRows('torrents', { onPick: 'pickTorrent', preview: [{ id: 'a', cells: ['Made-up', 'paused', ''] }] });
const files = programRows('files');
const canStart = programFlag('canStart', { preview: true });
const seeds = programText('seeds', { texts: { known: __('%s of %s &known'), none: 'No 100%' } });
const total = programText('total', { preview: '2' });
const ask = state(true, { save: 'ask' });
const wide = state(false);
const yes = () => { saveSettings(); call('remove'); closeWindow(); };
const openRemove = () => openWindow('confirm');
function Confirm() { return (<window title="R"><text>{total}</text><button onClick={yes}>Yes</button><button onClick={when(wide, closeWindow)}>No</button></window>); }
export const windows = { confirm: Confirm };
export default function App() {
  return (<window title="M">
    <table id="list" rows={torrents}>
      <column width={200}>Name</column>
      <column width={90} texts={{ paused: _x('Paused', 'state'), done: raw('Done') }}>Status</column>
      <column width={90} texts={{ left: __('%dm %ds') }}>Left</column>
    </table>
    <table id="inside" rows={files}><column width={90} texts={{ paused: 'Off' }}>File</column></table>
    <button enabled={not(canStart)} onClick={call('start')}>Start</button>
    <button onClick={when(ask, openRemove, call('remove'))}>Remove</button>
    <checkbox checked={ask}>Ask</checkbox><checkbox checked={wide}>Wide</checkbox>
    <text>{seeds}</text>
  </window>);
}
`;
export const programIr = (target = 'macos'): Promise<Ir> => app(PROGRAM_APP, target);

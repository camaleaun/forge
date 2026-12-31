// An app with a tray icon, as a person writes it.
export const TRAY_APP = `const keep = state(true, { save: 'closeToTray' });
const paused = state(false);
const idle = state(false);
const log = state('-');
export default function App() {
  return (<window title="Main">
    <text>{log}</text>
    <checkbox checked={keep}>Closing keeps it in the tray</checkbox>
    <tray closeToTray={keep}>
      <item role="show">{__('&Show app')}</item>
      <separator />
      <item checked={paused}>Paused</item>
      <item enabled={idle} onClick={() => log.set('resume')}>Resume all</item>
      <menu title="More">
        <item href="https://example.com/">Webpage</item>
      </menu>
      <separator />
      <item onClick={quit}>E&amp;xit</item>
    </tray>
  </window>);
}
`;

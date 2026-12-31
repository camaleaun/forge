// Setup screens that drive the installation: the folder, the shortcuts, the firewall, what starts with the system,
// the progress, and the screens of an installation that is already there.
import { state, is, not, finish, install, uninstall, quit, openWithoutInstalling, chooseFolder, installStatus, installError, installedVersion } from 'forge';
import './App.css';

const folder = state('', { install: 'folder' });
const startMenu = state(true, { install: 'startMenu' });
const desktop = state(false, { install: 'desktop' });
const quickLaunch = state(false, { install: 'quickLaunch' });
const firewall = state(true, { install: 'firewall' });
const deleteSettings = state(false, { install: 'deleteSettings' });
const autostart = state(true, { save: 'startWithSystem', autostart: true });
const isDefault = state(true, { save: 'isDefault', associate: true });
const busy = is(installStatus(), 'installing');
const done = is(installStatus(), 'done');

function Status() {
  return (<view>
    <view visible={busy}><text>Installing...</text><progress indeterminate /></view>
    <text visible={is(installStatus(), 'refused')}>No administrator.</text>
    <text visible={is(installStatus(), 'failed')}>Failed:</text>
    <text visible={is(installStatus(), 'failed')}>{installError()}</text>
    <text visible={done}>Done.</text>
  </view>);
}

function Setup() {
  return (
    <window title="Setup">
      <steps>
        <step id="welcome" width={420} height={420}>
          <input value={folder} enabled={not(busy)} />
          <button onClick={chooseFolder(folder)}>Browse</button>
          <checkbox checked={startMenu}>Start menu</checkbox>
          <checkbox checked={desktop}>Desktop</checkbox>
          <checkbox checked={quickLaunch}>Quick Launch</checkbox>
          <checkbox checked={firewall}>Firewall</checkbox>
          <checkbox checked={autostart}>Start with the system</checkbox>
          <checkbox checked={isDefault}>Default app</checkbox>
          <Status />
          <button shield primary onClick={install} enabled={not(busy)} visible={not(done)}>Install</button>
          <button onClick={finish} visible={done}>Finish</button>
          <button onClick={openWithoutInstalling}>Just open</button>
          <button cancel onClick={quit}>Close</button>
        </step>
        <step id="update" for="update" width={420} height={300}>
          <text>Update from</text>
          <text>{installedVersion()}</text>
          <Status />
          <button shield primary onClick={install}>Update</button>
          <button onClick={finish} visible={done}>Open</button>
          <button cancel onClick={quit}>Close update</button>
        </step>
        <step id="same" for="same" width={420} height={200}>
          <text>Already installed</text>
          <button primary onClick={openWithoutInstalling}>Open it</button>
          <button cancel onClick={quit}>Close same</button>
        </step>
        <step id="older" for="older" width={420} height={200}>
          <text>A newer version is installed</text>
          <button cancel onClick={quit}>Close older</button>
        </step>
        <step id="remove" for="remove" width={420} height={300}>
          <checkbox checked={deleteSettings}>Delete settings</checkbox>
          <Status />
          <button shield onClick={uninstall} visible={not(done)}>Remove</button>
          <button cancel onClick={quit}>Close remove</button>
        </step>
      </steps>
    </window>
  );
}

export const setup = Setup;

export default function App() {
  return (
    <window title="Hello, forge">
      <text>Hello</text>
    </window>
  );
}

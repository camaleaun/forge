---
title: Writing an app
description: "The four files of a forge app, the window, view, text and button elements, and how state() and handlers work (they run once at build time)."
order: 2
---

# Writing an app

An app is a folder with four files:

| File | Purpose |
|---|---|
| `package.json` | `name` and `version` only. |
| `App.tsx` | The markup and the behavior. |
| `App.css` | The look (a small CSS subset). |
| `icon.svg` | Optional. The app icon; `forge build` turns it into `AppIcon.icns`. |
| `icon/` | Optional. Liquid Glass icon layers (`background.svg`, `foreground-1.svg`, ...); see [Packaging and releases](../packaging-and-releases/). |

```json
{ "name": "hello", "version": "0.1.0" }
```

- `name` must match `^[a-z][a-z0-9-]*$` (it becomes the app and CMake target name).
- `version` must be semver (`x.y.z`, optionally with a pre-release such as `0.1.0-rc.1`).

`languages/` and `icon.svg` can live outside the app folder, for example when a repository keeps them beside `app/`. Say where in `package.json`:

```json
"forge": { "languages": "../languages", "icon": "../assets/logo.svg" }
```

The paths are relative to the folder of `package.json`, must exist and cannot be symbolic links. `forge i18n extract` writes `template.lang` into the configured folder and never creates it, and `forge start` also reloads when a file in it changes.

`name` in `package.json` is lowercase and names the program, its files and folders. To show another spelling to people, set `displayName`:

```json
"forge": { "displayName": "fTorrent" }
```

It is used for the macOS `.app`, its menu and the `.dmg` window, the Windows file properties, installer, shortcuts and `.msi`, the Linux launcher and store pages, and as the window title when `<window>` has none.

## App options

An app gets every feature of forge by default. Two of them cost code on some systems, and an app can leave them out:

```json
"forge": { "install": false, "darkMode": false }
```

| Option | `false` means |
|---|---|
| `install` | The Windows `.exe` is only the program: it never offers to install, and `--forge-install` and `--forge-uninstall` are unknown options. It stays portable, and the `.msi` can still be built. macOS and Linux do not change. |
| `darkMode` | Windows and Linux are always light: no theme code is compiled, the Linux app does not ask the desktop for its choice, and the [system colors](../css-reference/) are the light ones (a high contrast theme of Windows is still followed). macOS follows the system as before, because AppKit does it without any code in the app. |

`"uninstall": true` adds "Uninstall ‹name›…" to the application menu on macOS, before Quit. It asks first, with a box, off by default, to delete the settings and the downloaded languages too. It gives the links and files the app opens back to the program that had them, removes the login item and the note of the first run, moves the app to the Trash and ends. From a disk image, or without permission to move the app, it explains and removes nothing. Files the person downloaded are never touched. Linux and Windows do not change: there the system removes the app.

Two more options are about the Windows installer: `"firewall": true` offers, in the install wizard, an inbound rule of the Windows Firewall, and `"standardUser"` chooses what somebody who is not an administrator is offered. See [Windows in Packaging and releases](../packaging-and-releases/#windows).

The sources of an app that sets neither do not change. [fTorrent](https://github.com/camaleaun/ftorrent) keeps both features; [forge-hello-world](https://github.com/camaleaun/forge-hello-world) leaves both out, to be compared with the same program written by hand.

## App.tsx

`App.tsx` imports its stylesheet and default-exports a component that returns a single `<window>`. Forge's functions, such as `state`, `quit` and `__`, are always available: there is nothing to import (`import { state } from 'forge'` still works):

```tsx
import './App.css';

const message = state('Press the button');

function greet() {
  message.set('Hello, world!');
}

export const commands = {
  '--greet': { description: 'Print the greeting', run: greet },
};

export default function App() {
  return (
    <window title="Hello, forge">
      <text class="message">{message}</text>
      <button onClick={greet}>Greet</button>
    </window>
  );
}
```

The TSX is transformed by a small dependency-free JSX transformer, so there is no React and no bundler. Plain function components and fragments are expanded at build time.

## Elements

| Element | What it is |
|---|---|
| `<window>` | The root. `App()` must return exactly one, and it can only be the root. Takes `title`. |
| `<view>` | A container (flex layout) for other elements. |
| `<steps>` / `<step>` | Several screens in one window, see [Screens (steps)](#screens-steps). `<steps>` is the only content of the `<window>`; each `<step id="...">` holds one screen. |
| `<text>` | A label. Its content is literal text **or** a single state, not a mix. |
| `<button>` | A button with the same content rule as `<text>`. The only element that accepts `onClick`. The bare attribute `waitsForDownload` disables the button while a language pack download is in flight (like `<progress source="language-download">`, it needs a `languages/` folder). The bare attribute `primary` makes it the default button of its screen: highlighted, and Enter presses it (a disabled button is not pressed). The bare attribute `cancel` makes Escape press it; it does not change the look. At most one `primary` and one `cancel` per `<step>` (per `<window>` without steps), only on `<button>`; with `<steps>` only the buttons of the visible screen answer the keys. macOS uses key equivalents, GTK a default widget with the `suggested-action` class and an Escape key controller, the preview an outline and a key handler. |
| `<progress>` | A progress bar (leaf, no children). `value` (0 to `max`, a number such as `value={0.4}`) with `max` (default `1`), or the bare attribute `indeterminate`, or `source="language-download"`: a bar tied to the language pack download that is only visible while a download runs. `source` needs a `languages/` folder, like `<select language>`. `value` with `indeterminate` is an error. macOS draws an `NSProgressIndicator` and Linux a `GtkProgressBar` (indeterminate bars are animated, or pulsed by a timer on Linux); the preview draws `<progress>`. A `source="language-download"` bar takes no space until a language pack download is in flight, then shows its real progress (bytes received over the pack size) and hides again when the download ends or fails. |
| `<icon>` | An imported `.svg` drawn as native vectors (leaf, no children): `<icon src={play} />`. `<button icon={play}>` puts one in a button. See [Icons](#icons). |
| `<table>` | Fixed columns and rows, one of which can be selected, see [Tables](#tables). |
| `<only>` / `<except>` | Target conditionals, resolved at build time: `<only macos linux>...</only>` keeps its children for those targets, `<except web>...</except>` for every other target. Targets are bare attributes: `macos`, `linux`, `windows`, `web`, `android`, `ios` (the last three are accepted names; nothing is generated for them yet). They work anywhere in the tree, including around `<select language />` and as the child list of `<window>`, but cannot wrap the root `<window>`. Only elements can be inside (no text or state). No targets, an unknown target, or mixing `only` and `except` is an error with `App.tsx:line:column`. `forge start` is the `web` target; a build that names no target is treated as `web`. |

Any element can have `class` and `id`. Ids must match `^[a-z][A-Za-z0-9_]*$`, must be unique, must not be a C++ keyword, and must not start with `forge_`, `s` followed by a digit, or `handler_`.

Translatable phrases (`__('...')`) inside `<only>`/`<except>` count for the language catalog of **every** target: `forge build --target X`, `forge i18n extract`, `forge i18n check` and the `forge start` pack all use the union over all targets. The language pack of one project is therefore byte-identical (same sha256, size and file name) whichever target built it, and a translation is an orphan only when no target uses its phrase. The generated binary keeps the message table of its own target.

Text that is the same in every language (a name, a unit) is written `raw('kB/s')`: it is never offered to the translator. `raw()` comes from `forge` and works as the only child of `<text>` or `<button>`, as a `title`, as a `state` value and in `set()`.

`forge i18n check` lists missing and unused (orphan) translations and ends with 0 unless a file is invalid. `--strict` makes both fail; `--missing-only` fails only on missing ones, for a catalog written ahead of the screens that will use it. For `forge build --strict-i18n` (which releases and forge-action use), set `"forge": { "i18n": { "allowUnused": true } }` in `package.json` to accept unused translations while missing ones still fail; remove it once every screen exists.

### When the language download fails

`when="language-downloading"` shows an element only while the pack is being fetched, for a line such as "Getting the translation...".

An element with `when="language-failed"` (`<view>`, `<text>` or `<button>`) is shown only while the chosen language could not be downloaded. `retryLanguage` tries again and `useEnglish` gives up:

```tsx
<view when="language-failed">
  <text>Could not get the translation.</text>
  <button onClick={retryLanguage}>Try again</button>
  <button onClick={useEnglish}>Continue in English</button>
</view>
```

The preview downloads nothing, so it stays hidden there.

### Links

`<link href="https://example.com/">Project page</link>` looks like a link and opens the address in the browser; the app stays as it is. The address is written in the source and must be `https://`. It takes what a button takes except `onClick`; style it with a class.

### Shortcut letters

In a translatable text, `&` marks the shortcut letter: `<button>&amp;Back</button>` or `"&Back"` shows **Back** with the B underlined on Windows and Linux (Alt+B presses it) and plain **Back** on macOS; the preview underlines it on buttons and links. `&&` is one `&`, and an `&` before a space stays as it is (`Save & quit`). Translators mark their own letter (`&Voltar`); languages that add a Latin letter, as in `(&N)`, show it only where there are shortcuts. Only buttons get the underline for now. `raw()` texts and the values put into `%s` are never read this way.

## Icons

Import a `.svg` file and show it:

```tsx
import play from './play.svg';

<icon src={play} />
<button icon={play} onClick={start}>Start</button>
<button icon={play} />
```

The build reads the file and writes its paths into the app; the app has no SVG reader, and only apps that show an icon
carry the drawing code (Core Graphics on macOS, Cairo on Linux, Direct2D on Windows; the preview shows inline SVG).

- `<icon>` takes `width`, `height` (24px when neither is set) and `color` from CSS. A button's icon is 16px.
- `fill="currentColor"` and `stroke="currentColor"` follow the color of the text there; a button icon that only uses
  `currentColor` also follows the disabled state on macOS and Linux.
- Read: `g`, `path` (every command), `rect`, `circle`, `ellipse`, `polygon`, transforms, `fill-rule`, strokes (caps,
  joins, miter limit), opacities and linear gradients (including `gradientTransform`).
- Not read, and reported with `file:line:column`: text, images, filters, masks, clipping, radial gradients, dashes,
  CSS style sheets, DOCTYPE and entities, references to other files, a stroke under an uneven scale or skew, and
  `opacity` on a group with more than one paint.
- Shapes that share an edge (a ring around a disc) can show a light seam when drawn as vectors. Draw full shapes on top
  of each other instead.
- Right to left layouts do not mirror icons.

## State and handlers

`state(initial)` creates a piece of text state. `<text>{message}</text>` binds the element to it, and `message.set('...')` changes it.

Handlers (`onClick` functions and command `run` functions) are **executed once at build time** and the effects they perform are recorded. The generated program replays those effects; it carries no JavaScript. That has consequences:

- Handlers can only do what forge can record: calling `set` on a state with a string value, the navigation of [steps](#screens-steps) (`next`, `back`, `goTo`, `quit`), opening and closing windows, and `call` and `when` (see [The program behind the screens](#the-program-behind-the-screens)).
- Reading a state's value is an error, and so are async handlers, exceptions and non-string values.
- A handler cannot read runtime data, such as the current time or user input. `when` picks between two actions by a state, and the rest is for the C++ of the app.

## Groups and text fields

`<group title={…}>` is a titled box around its children, laid out like a `<view>`; `enabled={…}` on it turns everything inside off. `<input value={…}>` is a one-line field bound to a text state both ways: what is typed changes the state, and every text that shows it.

```tsx
const folder = state('');

<group title={__('Program folder')}>
  <input value={folder} />
</group>
```

`<input value={…} lines={4}>` is a field of that many lines, for a text state: Enter starts a new line in it instead of pressing the primary button, long lines wrap, and it scrolls when there is more. CSS `height` overrides `lines`.

```tsx
const trackers = state('');
<input value={trackers} lines={4} />
```

## Views that scroll

`overflow: scroll` on a `<view>` scrolls its content up and down when it does not fit; its width does not scroll, and the padding scrolls with the content. The view takes the room its parent gives, so set `flex: 1` or a `height` on it. It decides how the view is built, so it cannot be set in `@media`. `overflow: visible` is the default.

```css
.page { flex: 1; overflow: scroll; }
```

> Fields of several lines and views that scroll work in the preview. A native target that does not have them yet stops the build, saying where they are used.

## Checkboxes

`state(true)` and `state(false)` are states that are on or off. `<checkbox checked={…}>` shows one and changes it, and `enabled={…}` on a `<button>` or `<checkbox>` follows one. `state(false, { save: 'startWithSystem' })` is remembered under that name, and the app writes it on each change. With `autostart: true` as well, the app starts at login while the box is on (a launch agent on macOS, an autostart entry on Linux).

In the [setup screens](#first-run-screens) this depends on the system. On macOS and Linux, `save` and `autostart` are written when the screens are finished. On Windows they are written on each change, as in the app: what was changed stays even if the screens are closed without finishing, and `autostart` names the program that is open, which is the downloaded one, not an installed copy. [Screens that drive the installation](#screens-that-drive-the-installation) are different: they write nothing until the app is installed.

`"forge": { "opens": [...] }` in `package.json` says what the app opens: `{ "scheme": "magnet" }` for links and `{ "extension": "torrent", "type": "application/x-bittorrent", "name": "BitTorrent file" }` for files. Installing does not take anything from another program; `state(false, { save: 'isDefault', associate: true })` makes the app the default while its box is on and gives the previous program back when it is turned off. The app opens when it gets such a file or link; reading it is not available yet. Windows lets only the person choose the default app, so there that box is a button: it offers the app and opens the Default apps of Windows. Handlers cannot read or set them yet.

```tsx
const autostart = state(false);

<checkbox checked={autostart}>{__('&Start with the system')}</checkbox>
<checkbox checked={state(true)} enabled={autostart}>{__('Start &minimized')}</checkbox>
```

## Radios

`choice('small', { save: 'size' })` is one of several values, starting with the one given. `<radio group={size} value="big">` shows one of them and picks it; the radios of a choice turn each other off, wherever they are. `is(size, 'big')` is on while that value is picked, for `enabled={…}`. With `save`, the value is remembered under that name; a stored value no radio has is ignored.

```tsx
const size = choice('small');

<radio group={size} value="small">{__('&Small')}</radio>
<radio group={size} value="big">{__('&Big')}</radio>
<checkbox checked={state(false)} enabled={is(size, 'big')}>{__('&Very big')}</checkbox>
```

`visible={…}` shows a `<view>`, `<text>`, `<button>`, `<checkbox>`, `<radio>`, `<input>`, `<select group>` or `<group>` only while its state is on; hidden, it takes no room, and what is inside stays hidden whatever its own state says. It takes the same states as `enabled`.

`not(state)` is on while the state is off: `enabled={not(is(proxy, 'none'))}`. It cannot be ticked, so it is not for `checked`. A control with `enabled` inside a `<group enabled={…}>`, or in groups inside groups, needs every one of them.

## Rows

> Rows, lists of a choice, `not()` and `enabled` inside an enabled group work in the preview. A native target that does not have one of them yet stops the build, saying where it is used.

`<radio row group={…} value="…">` is a radio drawn as a row, without a circle and filled while it is the picked one, for a sidebar, a list of pages or tabs. `icon={…}`, an imported `.svg`, goes before its text, and `count={…}` (a number, a text or a state with a text) after it. It is still a radio: the arrow keys move among the rows of the choice.

```tsx
const page = choice('general');

<radio row group={page} value="general" icon={gear}>{__('General')}</radio>
<radio row group={page} value="network" count={0}>{__('Network')}</radio>
<view visible={is(page, 'general')}>…</view>
<view visible={is(page, 'network')}>…</view>
```

A choice without `save` is not stored and does not turn `unsaved()` on, which is what picking a page should do.

## Lists

`<select group={choice}>` is a drop-down list that picks one value of a choice. It contains `<option value="…">` elements only, each with a text, and one of them has the value the choice starts with. `is()`, `not()`, `save`, `enabled` and `visible` work as with radios. (`<select language>` is the list of languages, and takes no options.)

```tsx
const proxy = choice('none', { save: 'proxy' });

<select group={proxy}>
  <option value="none">{__('None')}</option>
  <option value="http">{raw('HTTP')}</option>
</select>
<input value={host} enabled={not(is(proxy, 'none'))} />
```

## Tables

> Tables, stored texts and the file dialogs work in the preview. A native target that does not have one of them yet stops the build, saying where it is used.

`<table>` has fixed columns and rows and scrolls by itself. It holds `<column width={…}>` elements, with the text of the header inside (and `align="center"` or `"end"`), and `<row cells={[…]}>` elements, one value of `cells` for each column. A table whose headers are all empty shows none.

```tsx
const torrent = choice('none');

<table group={torrent} contextMenu={<TorrentMenu />}>
  <column width={200}>{__('Name')}</column>
  <column width={60} align="end">{__('Size')}</column>
  {samples.map(([id, name, size]) => <row value={id} cells={[name, size]} />)}
</table>
<button enabled={not(is(torrent, 'none'))} onClick={() => openWindow('remove')}>{__('Remove')}</button>
```

A cell is data: a string or a number is shown as written, and `__()` translates it. Header texts are translated like any text of a screen.

Without `group` nothing in a table can be selected. With `group={choice}` one row can be: every `<row>` needs its own `value`, and `is(torrent, 'a')` is on while that row is the selected one. A choice that starts with a value no row has, such as `'none'`, starts with nothing selected, and `is(torrent, 'none')` is on until a row is picked. Only the values the app asks about become states, so a long table costs no more than its data. The table is the only thing that changes its choice: it takes no `save`, no radio, list or menu item shares it, and only the window of the table can ask about it.

A right click on a row selects it and then shows the `contextMenu`. `visible` works; there is no `enabled`. Its size does not come from its rows: it is 240×120 px until `flex`, `width`, `height` or stretching say otherwise.

A table whose rows change while the app runs has `rows={…}` instead: see [The program behind the screens](#the-program-behind-the-screens).

## Stored texts and file dialogs

`state('', { save: 'downloadDir' })` is a text that is remembered under that name. It starts with a plain string (not `__()`). In the app's own window it is stored as it is typed; in a second window `saveSettings()` stores it, and `unsaved()` is on while it differs from what is stored.

`onClick={chooseFolder(dir)}` or `onClick={chooseFile(path)}` makes a button open the system's dialog. What is picked goes into the state as if it had been typed; cancelling changes nothing. It is the whole `onClick` of a `<button>`, not something a handler calls. A file dialog can offer one kind of file only:

```tsx
const dir = state('', { save: 'downloadDir' });

<input value={dir} />
<button onClick={chooseFolder(dir)}>{__('Browse...')}</button>
<button onClick={chooseFile(torrent, { name: __('Torrent files'), extensions: ['torrent'] })}>{__('Open...')}</button>
```

In the preview a prompt stands in for the dialog, since a browser does not tell where a picked file is.

## Number fields

`state(8999, { min: 1, max: 65535 })` is a whole number in a range, shown by an `<input value={…}>`. The number is taken when the field is left or on Enter; `invalid(port)` is on when it is left with anything but a number of the range, to show a message with `visible`. In a second window, `saveSettings()` with a wrong field saves nothing and keeps the window open. With `save`, the number is remembered under that name. Whole numbers from 0.

```tsx
const port = state(8999, { min: 1, max: 65535, save: 'port' });

<input value={port} />
<text visible={invalid(port)}>{__('Type a whole number from 1 to 65535.')}</text>
```

## Menus

> Menus work in the preview. A native target that does not have them yet stops the build, saying where they are used.

`<menubar>`, a direct child of the app's `<window>`, is the menu bar. It holds `<menu title={…}>` elements; a menu holds `<item>`, `<separator />` and more menus (submenus). The other windows, the setup screens and a window with `<steps>` cannot have one.

```tsx
const statusBar = state(true, { save: 'statusBar' });
const shutdown = choice('none');

<menubar>
  <menu title={__('&File')}>
    <item shortcut="Ctrl+O" onClick={() => openWindow('add')}>{__('&Add Torrent...')}</item>
    <separator />
    <item role="quit" onClick={quit}>{__('E&xit')}</item>
  </menu>
  <menu title={__('&Options')}>
    <item role="preferences" shortcut="Ctrl+P" onClick={() => openWindow('preferences')}>{__('&Preferences')}</item>
    <item shortcut="F6" checked={statusBar}>{__('Show &Status Bar')}</item>
    <menu title={__('Auto Shutdown')}>
      <item checked={is(shutdown, 'none')}>{__('Disabled')}</item>
      <item checked={is(shutdown, 'quit')}>{__('Quit when Downloads Complete')}</item>
    </menu>
  </menu>
  <menu title={__('&Help')}>
    <item href="https://example.com/">{__('&Webpage')}</item>
    <item role="about" onClick={() => openWindow('about')}>{__('&About')}</item>
  </menu>
</menubar>
```

An `<item>` has a text and at most one of:

| Attribute | The item |
|---|---|
| `onClick={…}` | runs the handler, like a button. |
| `checked={state}` | has a check mark, and using it turns the state on or off. |
| `checked={is(choice, 'x')}` | has a round mark, and using it picks that value. It counts as a control of the value, like a `<radio>`. |
| `href="https://…"` | opens the address in the browser. It is always enabled. |

`enabled={…}` works as on a button. There is no `visible` on items; `<only>` and `<except>` work anywhere in a menu. A separator that would be first, last or next to another, and a menu left empty, are not shown.

`shortcut="Ctrl+Shift+O"` is for items of the menubar only: `Ctrl`, `Alt` and `Shift` with a letter, a digit, `F1` to `F12`, `Delete`, `Insert`, `Enter`, `,` or `.`. `Ctrl` is Command on macOS. All but the F keys, `Delete` and `Insert` need `Ctrl`, and no two items may share one (on macOS, the ones it gives to `role` items count). A disabled item's shortcut does nothing.

`role="about"`, `"preferences"` or `"quit"` marks the items that macOS keeps in the application menu: one of each at most: they move there, Preferences gets Command+comma and Quit gets Command+Q, whatever `shortcut` says. The other systems ignore `role`, and it does not give the item an action.

Where forge adds its Language menu, it goes after the app's menus.

`contextMenu={<menu>…</menu>}` on a `<view>`, `<group>`, `<text>`, `<button>`, `<checkbox>`, `<radio>` or `<table>` is the menu of a right click on it (or of the menu key while it has the focus). The innermost element with one wins. Its `<menu>` needs no title, has no shortcuts, and can come from a component: `contextMenu={<TorrentMenu />}`.

```tsx
<view contextMenu={<menu><item checked={statusBar}>{__('Show &Status Bar')}</item></menu>}>…</view>
```

## Tray icon

`<tray>`, a direct child of the app's `<window>`, puts the app's icon in the system's tray (the menu bar on macOS) while the app runs, with a menu. It holds what a `<menu>` holds: `<item>`, `<separator />` and submenus. There is one per app; the other windows, the setup screens and a window with `<steps>` cannot have one.

```tsx
const closeToTray = state(true, { save: 'closeToTray' });

<tray closeToTray={closeToTray}>
  <item role="show">{__('&Show fTorrent')}</item>
  <separator />
  <item onClick={() => openWindow('preferences')}>{__('&Preferences')}</item>
  <item onClick={quit}>{__('E&xit')}</item>
</tray>
```

The items are those of a menu (`onClick`, `checked`, `href`, `enabled`), without shortcuts. `role="show"` brings the window back and takes no other action; it is the only role here.

`closeToTray` (bare, or a state, so that the person can choose) makes the close button of the window hide it and keep the app running; the app is left by an item with `quit`, which closing to the tray requires, together with a `role="show"` item. Without it, closing quits and the icon goes away. Minimizing is not changed.

A click on the icon brings the window back and a right click opens the menu, on Windows and macOS. On Linux the desktop decides what a click does: see below.

| System | The icon |
|---|---|
| Windows | In the notification area. |
| macOS | A status item in the menu bar. Clicking the Dock icon also brings the window back. |
| Linux | A StatusNotifierItem over D-Bus, which KDE shows by itself and Ubuntu shows with its AppIndicator extension, enabled by default. There a click opens the menu and a double click shows the window. |

Where no tray shows the icon (plain GNOME on Linux, for example), closing the window quits, whatever `closeToTray` says: the window is never hidden where it cannot be brought back.

### A one-colour icon for the menu bar

The icons of the macOS menu bar are of one colour, and the app's icon stands out among them. Name a drawing of its own in `package.json`:

```json
"forge": { "trayIcon": "tray.svg" }
```

On macOS it is drawn as a template image of 18 points (36 pixels on a Retina screen): only how opaque each pixel is counts, and the menu bar gives it the colour that suits it, light or dark. So draw the shape on a transparent background, with no backdrop of its own; a hole can be cut with `fill-rule="evenodd"`. The path is relative to the project, as for `icon`. Without it the status item shows the app's icon.

Windows and Linux show the app's icon whether it is set or not.

In the preview, a button in the lower corner stands for the icon and opens its menu.

## More windows

`export const windows = { preferences: Preferences }` in `App.tsx` gives the app more windows: each is a component that returns a `<window>`, styled by the same CSS. `openWindow('preferences')` shows it, on top of the one that opened it. What is ticked in it is kept until `saveSettings()`; `closeWindow()`, Escape on a `<button cancel>` and the close button drop what was not saved. A language chosen there applies at once. Closing the main window ends the app. A window nothing opens is left out. Each window carries only the states it uses, so another window adds little to the program.

In the preview, `openWindow` opens the window over the page, in a frame of its own; `closeWindow()` and its × close it, and `saveSettings()` stores what was changed there. `?window=preferences` shows one by itself.

In such a window, `unsaved()` is on while something in it differs from what is stored, for an Apply button: `<button enabled={unsaved()} onClick={saveSettings}>`. A language chosen there does not count yet, since it applies at once.

## Screens (steps)

A window can hold several screens, like an installer or a dialog flow. Put one `<steps>` directly inside the root `<window>` (it is the only content of the window) and one `<step>` per screen. Buttons move between the screens with `next`, `back`, `goTo('id')` and `quit`:

```tsx
<window title="Hello, forge">
  <steps>
    <step id="language" width={420} height={180}>
      <select language />
      <progress source="language-download" />
      <button waitsForDownload onClick={next}>OK</button>
      <button onClick={quit}>Cancel</button>
    </step>
    <step id="hello" width={600} height={440}>
      <text>Hello!</text>
      <button onClick={back}>Back</button>
      <button onClick={goTo('language')}>Language</button>
      <button onClick={quit}>Close</button>
    </step>
  </steps>
</window>
```

- The first `<step>` is shown first. Every `<step>` needs a unique `id` and at least one child element; `width` and `height` are optional numbers in px: the window size of that screen on native targets. A step without them keeps the window size from `App.css`.
- `<step title="...">` is the title of the window while that screen shows. When at least one step has a title, a step without one takes the title of the `<window>`.
- Style a screen with the `step` selector in CSS (same layout properties as `view`, except `width` and `height`, which come from the attributes).
- `next` and `back` stop at the last and first screen. `goTo('id')` names a step: an unknown id is a build error at the button. `quit` closes the app (in the preview it returns to the first step and shows a notice).
- A handler can combine them with state: `function confirm() { message.set('Done'); next(); }` runs the effects in order.
- `next`, `back` and `goTo` need a `<steps>` in the window; `quit` does not. They cannot be used in a CLI command.
- The preview shows only the current step and ignores the step sizes (it fills the page). On macOS and Linux each step is one page of the window: the first is shown, the others stay hidden, and every switch sets the window content size to the size of that screen (a missing side uses the size from `App.css`). A window with `<steps>` cannot be resized by the user.
- A `<button waitsForDownload>` is disabled while a language pack is downloading and enabled again when the download ends or fails (the same signal as `<progress source="language-download">`).
- `<steps>` and every `<step>` fill the window, so a child with `flex: 1` pushes the views after it to the bottom edge.

### One file per screen

A screen can be a component in its own file, with its own CSS and its own state; `App.tsx` only lists them. Components are expanded when the app is built, so a component that returns a `<step>` counts as a `<step>` of `<steps>`:

```tsx
// App.tsx
import './App.css';
import Language from './screens/Language.tsx';
import Hello from './screens/Hello.tsx';

export default function App() {
  return (
    <window title="Hello, forge">
      <steps>
        <Language />
        <Hello />
      </steps>
    </window>
  );
}
```

`screens/Language.tsx` exports a function that returns `<step id="language" ...>` and imports `./Language.css`; `screens/Hello.tsx` does the same (with its own `state(...)`). Imports use the file extension (`./screens/Hello.tsx`). The CSS files are **global**, not scoped to the file: all imported stylesheets are merged in import order, so give each screen's classes distinct names (for example `.language-buttons`) when they should look different.

Errors (with `App.tsx:line:column`): `<steps>` outside the window, a child of `<steps>` that is not a `<step>`, a step without `id`, duplicate ids, a size that is not a positive number, an empty step, and a `<step>` outside `<steps>`.

### First-run screens

`export const setup = Setup` in `App.tsx` gives the app screens of its own for the first run: a component that returns a `<window>` with `<steps>`, styled by the same CSS. Its last screen uses `finish` and, if it likes, `openWithoutInstalling`.

On Windows the screens take the place of the install wizard when the downloaded release file is opened: `finish` installs the app for all users, with the Start menu and desktop shortcuts, asking Windows for an administrator at that moment; `openWithoutInstalling` runs it as it is; closing the window does nothing. When no administrator comes, a question offers to try again or to run without installing. With `"standardUser": "run"`, `finish` only runs the app for an account that is not an administrator; with `"per-user"`, such an account is first asked how: for all users, only for itself, or running without installing.

On macOS and Linux, which have no installer, the screens show on the first run: `finish` notes that they are done and starts the app; closing the window or quitting leaves them, and they come back the next time. Leaving saves no language choice. Command line options skip them.

`<confirmClose>`, a direct child of that `<window>`, makes it ask before it is left: by Cancel (`quit`), Escape, the close button and Cmd+Q or Ctrl+Q. Finishing and `openWithoutInstalling` do not ask. Its content is the question and `yes` and `no` are the words of its buttons; `no` is the default.

```tsx
<window title={__('Setup')}>
  <confirmClose yes={__('&Yes')} no={__('&No')}>{__('Leave the setup? Nothing was installed.')}</confirmClose>
  <steps>…</steps>
</window>
```

The preview shows them at `/?setup`; add `&theme=light` or `&theme=dark` to see one theme, `&lang=pt-BR` a language and `&all` every screen at once.

### Screens that drive the installation

By default `finish` installs for all users with the Start menu and desktop shortcuts, and updating or removing asks a question of Windows. The screens can take all of that over. None of it changes an app that does not use it.

```tsx
const folder = state('', { install: 'folder' });
const desktop = state(true, { install: 'desktop' });
const busy = is(installStatus(), 'installing');

<input value={folder} />
<button onClick={chooseFolder(folder)}>{__('&Browse...')}</button>
<checkbox checked={desktop}>{__('&Desktop shortcut')}</checkbox>
<view visible={busy}><progress indeterminate /></view>
<text visible={is(installStatus(), 'failed')}>{installError()}</text>
<button shield primary onClick={install} enabled={not(busy)}>{__('&Install')}</button>
<button onClick={finish} visible={is(installStatus(), 'done')}>{__('&Finish')}</button>
```

**Choices.** `state(…, { install: … })`, without `save`, one of each:

| `install` | What it chooses |
|---|---|
| `'folder'` | A text state, shown in an `<input>`: where the program goes. It starts with the usual folder; `chooseFolder()` adds the app's name to the folder picked. |
| `'startMenu'`, `'desktop'` | The shortcuts. Without a state, each one is made. |
| `'quickLaunch'` | A Quick Launch shortcut, of the person who installs. |
| `'firewall'` | The inbound rule of the firewall (needs `"firewall": true`). Updates keep the answer. |
| `'deleteSettings'` | On the remove screen: the settings and downloaded languages go too. |

**The folder.** For all users it must be directly in Program Files: a folder that is not there yet, the usual one, or where the app already is. Anything else (another drive, an existing folder, a folder inside a folder) fails, saying why. The step that runs as an administrator checks this itself, because the installed program runs elevated to remove itself, so nobody but an administrator may be able to change it. With `"standardUser": "per-user"`, an installation for one account takes any full path of a drive.

**Buttons and status.** `install` installs while the screens stay open; pressing it again tries again. `finish` installs first if that was not done yet, then opens the installed app. `is(installStatus(), …)` is `'ready'`, `'installing'`, `'done'`, `'refused'` (no administrator) or `'failed'`, and `installError()` is why. While installing the window takes no command and does not close. There is no percentage: use `<progress indeterminate>`. `<button shield>` shows the shield of Windows when an administrator will be asked for; it needs a button without colors or icon.

**Settings.** In these screens nothing with `save` is stored until the program is installed, and `autostart` and `associate` then name the installed program. `associate` is a checkbox there: after installing, the app is offered and the Default apps of Windows open. Nothing is stored when the screens are left or the app is run without installing, and an update keeps what was stored.

**An installation that is there.** A `<step for="update">`, `for="same"`, `for="older"` or `for="remove"` takes the place of that question of Windows; a situation without a step keeps the question. `installedVersion()` is the version there. `install` updates or reinstalls; `uninstall` removes, from the `for="remove"` step. `--quiet` never shows screens. `next` and `back` stay among steps with the same `for`, and the first `<step>` has none.

On macOS and Linux there is no installer: `install` is `finish`, the choices and `shield` do nothing, `installStatus()` stays `'ready'` and the `for` steps never show. In the preview, `/?setup&situation=update` opens one of those screens, and `install` pretends (`&install=failed` or `&install=refused`).

## Header, content and footer with plain views

There is no special footer element: a screen is a column of plain `<view>`s with classes, styled in the screen's own CSS file. The step fills the window, and the content view takes the free space with `flex: 1`, so the footer stays at the bottom edge when the window or the screen changes size:

```tsx
<step id="hello" width={600} height={440}>
  <view class="content"><text>Hello!</text></view>
  <view class="divider" />
  <view class="footer">
    <view class="nav">
      <button onClick={back}>Back</button>
      <button onClick={goTo('language')}>Language</button>
    </view>
    <button onClick={quit}>Close</button>
  </view>
</step>
```

```css
step     { gap: 0; }
.content { flex: 1; padding: 16px; }
.divider { height: 1px; background: rgba(128, 128, 128, 0.4); }          /* neutral: works in light and dark */
.footer  { flex-direction: row; justify-content: end; gap: 16px; padding: 14px; }
.nav     { flex-direction: row; gap: 2px; }                                /* Back and Language almost touch */
button   { width: 85px; height: 24px; }
```

- The divider is a view with `height: 1px` and a translucent gray `background`; the space between the line and the buttons is the footer's top padding.
- A header band is the same idea: `<view class="header">` as the first child with `flex-direction: row` and `justify-content: space-between` (text on the left, an `<image>` later). A light header band needs its own text colour pair for dark mode, because text colours do not adapt to a fixed background.

## The program behind the screens

> All of it works on macOS, Windows and Linux, and in the preview.

What an app does besides showing windows is C++ of its own. `package.json` lists the files:

```json
"forge": { "native": ["native/engine.cpp", "native/engine.hpp", { "file": "native/simulation.cpp", "only": "prerelease" }] }
```

The paths are relative to the folder of `package.json` and may start with `../`. The `.cpp` files are compiled with the app; the headers (`.hpp`, `.h`) are copied, and the files keep their places beside each other. The app is built without exceptions and RTTI. An entry with `"only": "prerelease"` is left out of a version without a suffix such as `-rc.1`.

The screens name what they need, and the C++ defines a function for each name:

| In the screens | What it is | The C++ defines |
|---|---|---|
| `programRows('torrents', { onPick: 'pickTorrent' })` | The rows of a `<table rows={…}>` | `std::vector<forge::Row> torrents()` and `void pickTorrent(const std::string& id)` |
| `programFlag('canStart')` | A state that is on or off, for `enabled`, `visible`, `not()` and `when()` | `bool canStart()` |
| `programText('seeds')` | A text, shown like a state: `<text>{seeds}</text>`, `count={seeds}` | `forge::Value seeds()` |
| `call('start')` | An action: `onClick={call('start')}` | `void start()` |

```tsx
const torrents = programRows('torrents', { onPick: 'pickTorrent', preview: [{ id: 'a', cells: ['Sample.bin', 'paused', ['left', 8, 40]] }] });
const canStart = programFlag('canStart', { preview: true });
const seeds = programText('seeds', { texts: { known: __('%s connected, %s known') }, preview: ['known', 36, 796] });

<table rows={torrents}>
  <column width={200}>{__('Name')}</column>
  <column width={90} texts={{ paused: __('Paused'), done: __('Finished') }}>{__('Status')}</column>
  <column width={90} texts={{ left: _x('%dm %ds', 'time left') }}>{__('Time left')}</column>
</table>
<button enabled={canStart} onClick={call('start')}>{__('Start')}</button>
<text>{seeds}</text>
```

```cpp
#include "forge_program.hpp"  // generated: declares the functions, and includes rows.hpp

namespace forge_program {

std::vector<forge::Row> torrents() {
  return {{"a", {"Sample.bin", "paused", {"left", {"8", "40"}}}}};
}
void pickTorrent(const std::string& id) { picked = id; }  // "" when no row is selected
bool canStart() { return picked == "a"; }
forge::Value seeds() { return {"known", {"36", "796"}}; }
void start() { /* … */ }

}  // namespace forge_program
```

- **The words stay in the screens.** The program gives a state (`"paused"`), and `texts` has its text, which can be translated. A value can carry the arguments of its text: `{"left", {"8", "40"}}`. A value that is not in `texts` is shown as it is, and `texts: { '': '0' }` says something for an empty one. These texts have no plural yet.
- **Rows.** Each one has an `id` that is unique and never shown. One row can be selected, and the selection follows the `id` when rows move. When that row goes away nothing is selected, and `onPick` hears of it with an empty id. `onPick` is optional. A table with `rows` has no `group`, and each `programRows` is shown by one table.
- **When it is read.** forge calls these functions on the main thread: before a window shows, and after each `call()`, each selection and each `forge::changed()`. The program calls `forge::changed()` when something changes by itself. It works from any thread, and many calls make one refresh. Do not call it while holding a lock that these functions take.
- **A name that is missing in the C++ does not link.** An app or a version without any `.cpp` file gets an empty program: no rows, everything off, actions that do nothing.
- **The preview runs no C++.** It shows what `preview` says, and an action shows a note. Nothing of `preview` goes into the app.

The program does not run in the first-run screens or in `commands`.

### Actions with a condition

`when(state, action, otherAction)` does one thing while a state is on and another, or nothing, while it is off. The state is any that is on or off, such as a stored one or `is(…)`.

```tsx
const ask = state(true, { save: 'askBeforeRemoving' });

<button onClick={when(ask, () => openWindow('confirm'), call('remove'))}>{__('Remove')}</button>
```

`call()` and `when()` are also steps of a handler, done in order; a `when(programFlag(…))` after a `call()` still sees the value from before it. To ask about what was selected when a window opened, tell the program first:

```tsx
const askRemove = () => { call('askRemove'); openWindow('confirm'); };
```

## Commands (the CLI in the binary)

Each key of the exported `commands` object is a flag of the built binary: `hello --greet` prints the resulting text. Flags must start with `--`. `--version` and `--help` are provided by forge and reserved, as is anything starting with `--forge-`.

## Errors

forge reports every problem with its location, in the form `file:line:column: message`, for example `App.tsx:7:5: unknown element <div> (expected window | view | text | button)`. `forge start` shows them in the page; `forge build` prints them and exits with a non-zero code.

Known limit: JSX inside a `${}` of a top-level template literal is not transformed.

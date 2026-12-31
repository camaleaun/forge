import type { IconData } from '../icon/vector.ts';

export type MessageText = {
  kind: 'message';
  text: string;
  context?: string;
  plural?: string;
  count?: number;
  args?: (string | number)[];
};
export type TextValue = { kind: 'literal'; value: string } | MessageText;
// Navigation between the <step>s of a window: next, back or a named step; quit closes the app.
export type GoTarget = 'next' | 'back' | { step: string };
// What the program is asked, by name, is a `call`. An action with a condition is flat, so that whoever looks for an
// effect sees every one: { op: 'when' }, what is done while the flag is on, { op: 'else' } and what is done while it is
// off (or neither), { op: 'end' }. One can be inside another.
export type Effect = { op: 'set'; state: string; value: TextValue } | { op: 'go'; to: GoTarget } | { op: 'quit' } | { op: 'open'; url: string } | { op: 'window'; name: string } | { op: 'close' } | { op: 'save' } | { op: 'finish' } | { op: 'open-app' } | { op: 'install' } | { op: 'uninstall' } | { op: 'language'; action: 'retry' | 'english' } | { op: 'call'; name: string } | { op: 'when'; flag: string } | { op: 'else' } | { op: 'end' };

// A state computed from others: not(a), or all of them (enabled inside a <group> that is enabled too). What it is made
// of always comes before it in Ir.flags.
export type Derived = { op: 'not'; of: string } | { op: 'all'; of: string[] };

// `file` is set only for a file other than the entry (App.tsx or App.css), relative to the app folder.
export type Loc = [line: number, column: number, file?: string];
export type Style = Record<string, string | number | number[]>;
// A window-size query of @media: every field that is set must hold (px).
export type MediaQuery = { minWidth?: number; maxWidth?: number; minHeight?: number; maxHeight?: number };
// The style a node gets while its @media query matches (only what changes), in cascade order: a later one wins.
export type Variant = { query: MediaQuery; style: Style };
export type Binding = TextValue | { kind: 'state'; state: string };

// A key combination of a menu item. Ctrl is Command on macOS. `key` is 'A'-'Z', '0'-'9', 'F1'-'F12', 'Delete',
// 'Insert', 'Enter', ',' or '.'.
export type Shortcut = { ctrl?: true; alt?: true; shift?: true; key: string };
// An <item> that macOS moves to the application menu.
export type Role = 'about' | 'preferences' | 'quit' | 'show';  // show: of a <tray>, brings the window back

// The texts of the values a program gives by a key ("paused"): a message is a pattern, filled with the arguments of the
// value. A value that is not one of the keys is shown as it is.
export type Words = Record<string, TextValue>;

// A <table>: fixed columns and rows, all data. Cells are shown as written; __() translates one. With `group`, the
// selected row is a value of that choice: `picked` is the one it starts with (no row may have it: nothing is selected).
// Only the values the app asks about with is() are flags: picking a row turns on the flag of its value, if there is
// one, and every other flag of the group off.
// With `program`, the rows are the ones of programRows(name): `rows` has only those of the preview, there is no `group`,
// and one row can always be selected, which the program hears of. `texts` is only in the columns of such a table.
export type Table = {
  program?: string;
  group?: string;
  picked?: string;
  columns: { title: TextValue; width: number; align?: 'center' | 'end'; texts?: Words }[];
  rows: { value?: string; cells: TextValue[] }[];
};

export type Node = {
  kind: 'window' | 'view' | 'steps' | 'step' | 'text' | 'button' | 'checkbox' | 'radio' | 'input' | 'group' | 'select' | 'option' | 'progress' | 'icon' | 'menubar' | 'menu' | 'item' | 'separator' | 'table' | 'tray';
  id: string;
  classes: string[];
  title?: TextValue;
  content?: Binding;
  // An <icon>, a <button icon={…}> or a <radio row icon={…}>: which of Ir.icons it draws.
  icon?: number;
  on?: { click?: string };
  // A <select language> dropdown: its options are English plus the available language packs (known at build/runtime).
  // A <select group={choice}>: its children are the <option>s (kind 'option'), each with its `checked` flag and its
  // `content`; `group` is the choice.group of those flags.
  select?: { language: true } | { group: string };
  // A <radio row>: a row without a circle, filled while it is the picked one, with `icon` before its text and `count`
  // after it.
  row?: true;
  count?: Binding;
  // A <progress> bar: value 0..max (max defaults to 1), or indeterminate, or bound to a source.
  // `source: 'language-download'` shows the language pack download and is hidden when none is running.
  progress?: { value?: number; max?: number; indeterminate?: true; source?: 'language-download' };
  // A <step>: the window size of that screen on native targets (px); a missing side keeps the root CSS size.
  step?: { width?: number; height?: number };
  // A <step for=…> of setup: the screen of an installation that is already there, in place of forge's question.
  for?: 'update' | 'same' | 'older' | 'remove';
  // A <button shield>: Windows draws the shield of what asks for an administrator.
  shield?: true;
  // A <button waitsForDownload>: disabled while a language pack download is in flight.
  disabledDuringDownload?: true;
  // A <link href>: a button that looks like a link and opens this https address.
  link?: string;
  // when="language-failed": shown only while the chosen language could not be downloaded.
  // when="language-downloading": shown only while it is being fetched.
  when?: 'language-failed' | 'language-downloading';
  // <confirmClose> of the setup window: what it asks before it is left.
  confirmClose?: { text: TextValue; yes: TextValue; no: TextValue };
  // An <input value={…}>: the state it shows and changes.
  value?: string;
  // An <input value={…}> of a number: the flag of its range in Ir.flags.
  number?: string;
  // A <checkbox checked={…}>, <radio group value> or <option value>: which of Ir.flags it shows and changes.
  checked?: string;
  // enabled={…} on a control (or on the <group> it is in): usable only while that flag is on.
  enabledBy?: string;
  // visible={…}: shown only while that flag is on.
  visibleBy?: string;
  // A <button onClick={chooseFile(…)}> or chooseFolder(…): the system dialog it opens, instead of a handler. What is
  // picked goes into `state` as if typed there. `filter` is the only kind of file it offers.
  choose?: { what: 'file' | 'folder'; state: string; filter?: { name: TextValue; extensions: string[] } };
  // A <button primary> is the default button (Enter); a <button cancel> answers Escape. One of each per screen.
  primary?: true;
  cancel?: true;
  style: Style;
  // Set only when @media rules match this node: the base style stays in `style`.
  variants?: Variant[];
  // Menus: <menubar> is a child of the app's <window>; an element with contextMenu={…} has that <menu> as a child.
  // An <item> has `content`, and at most one of on.click, link (with on.click) or checked. `radio` says its `checked`
  // flag is one value of a choice, picked rather than toggled.
  // An <input lines={4}>: a field of that many lines, where Enter starts a new one.
  lines?: number;
  table?: Table;
  shortcut?: Shortcut;
  role?: Role;
  radio?: true;
  // <tray>: an icon with a menu in the system's tray. Closing the window keeps the app there: always, or while that flag is on.
  closeToTray?: true | string;
  children: Node[];
  loc: Loc;
};

// A kind of file or of link the app opens ("forge": { "opens": [...] } in package.json).
export type Opens = { scheme: string } | { extension: string; type: string; name?: string };

export type Ir = {
  irVersion: 2;
  // displayName is what people read ("fTorrent"); name stays the technical one (program, files, folders).
  app: { name: string; version: string; icon?: string; displayName?: string; install?: false; darkMode?: false; firewall?: true; standardUser?: 'run' | 'per-user'; opens?: Opens[]; compress?: 'upx' | 'xz' | 'lzms'; uninstall?: true };
  root: Node;
  // export const setup: the app's own first-run screens, a second <window> with <steps>. Absent when it has none.
  setup?: Node;
  // export const windows: the windows the app opens with openWindow(name). Absent when it opens none.
  windows?: { name: string; root: Node }[];
  // `save`: the name a text is stored under.
  // `program`: a text that only the program gives (programText).
  states: { id: string; initial: TextValue; save?: string; program?: { name: string; texts?: Words }; install?: 'folder' | 'error' | 'installedVersion' }[];
  // The states that are on or off; `program` is the name of one that only the program changes (programFlag). Absent when the app has none.
  flags?: { id: string; initial: boolean; save?: string; autostart?: true; associate?: true; choice?: { group: string; value: string }; number?: { initial: number; min: number; max: number }; unsaved?: true; derived?: Derived; program?: string; install?: 'startMenu' | 'desktop' | 'quickLaunch' | 'firewall' | 'deleteSettings' | 'status' }[];
  // The names that the C++ of the app defines besides those of its flags and states (see gen/program.ts). Absent when
  // the app has nothing of the kind.
  program?: { rows: { name: string; onPick?: string }[]; calls: string[] };
  // Every distinct translatable text of the app (sorted by context, then text); the IR carries no translations.
  messages: { context?: string; text: string; plural?: string }[];
  handlers: { id: string; effects: Effect[] }[];
  commands: { flag: string; description: TextValue; handler: string }[];
  // Runtime libraries the app source asks for. `remote` (the HTTP library) has no source syntax yet: a future
  // remote effect sets it, and the build then carries the library even without language packs.
  uses?: { remote?: boolean };
  // The drawings the app shows, resolved from its .svg files. Absent when it shows none.
  icons?: IconData[];
};

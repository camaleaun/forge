import { Message, Raw } from '../i18n/message.ts';
import { CPP_KEYWORDS } from './names.ts';
import { toTextValue } from './text.ts';
import type { Effect, TextValue, Words } from './types.ts';

let states: State[] = [];
let flags: Flag[] = [];
let choices: Choice[] = [];
let rowSources: ProgramRows[] = [];
let programNames = new Map<string, string>();
let calls = new Map<string, () => void>();
let recorder: Effect[] | null = null;
let tracingHandler = '';

class TraceError extends Error {}

export class State {
  id: string;
  initial: TextValue;

  // The name the text is stored under, so that it comes back the next time.
  save?: string;

  // What this text is to the installation: the folder chosen, or what the setup tells.
  install?: 'folder' | 'error' | 'installedVersion';
  // Whether this is programText(), and what the preview shows for it.
  program?: { name: string; texts?: Words };
  preview?: TextValue;

  constructor(id: string, initial: TextValue) {
    this.id = id;
    this.initial = initial;
  }

  set(value: string | Message | Raw): void {
    if (recorder === null) throw new Error('state.set() can only run inside a handler');
    if (this.program) throw new TraceError(`programText("${this.program.name}") is only changed by the program`);
    if (typeof value !== 'string' && !(value instanceof Message) && !(value instanceof Raw)) {
      throw new TraceError(`handler "${tracingHandler}": state "${this.id}".set() expects a string or a message`);
    }
    recorder.push({ op: 'set', state: this.id, value: toTextValue(value) });
  }

  toString(): string {
    throw new Error('state values cannot be read in v1; bind the state as a child instead');
  }

  valueOf(): never {
    throw new Error('state values cannot be read in v1; bind the state as a child instead');
  }
}

function record(effect: Effect): void {
  if (recorder === null) throw new Error('navigation (next, back, goTo, quit) can only run inside a handler');
  recorder.push(effect);
}

// Ready-made handlers for onClick: go to the next or previous <step>, or quit the app.
export function next(): void {
  record({ op: 'go', to: 'next' });
}
export function back(): void {
  record({ op: 'go', to: 'back' });
}
export function quit(): void {
  record({ op: 'quit' });
}

// The windows of export const windows: openWindow(name) shows one; in it, closeWindow drops what was not saved.
export function openWindow(name: string): void {
  record({ op: 'window', name });
}
export function closeWindow(): void {
  record({ op: 'close' });
}
export function saveSettings(): void {
  record({ op: 'save' });
}

// Ready-made handlers for the last screen of setup: finish it (on Windows that installs the app), or, on Windows,
// open the app without installing it.
export function finish(): void {
  record({ op: 'finish' });
}
export function openWithoutInstalling(): void {
  record({ op: 'open-app' });
}

// In the screens of setup. install() installs and stays on the screens, which follow installStatus(); uninstall()
// removes, on the <step for="remove">. macOS and Linux have no installer: install() is finish() there.
export function install(): void {
  record({ op: 'install' });
}
export function uninstall(): void {
  record({ op: 'uninstall' });
}

// Ready-made handlers for the ways out of a failed language download (see when="language-failed").
export function retryLanguage(): void {
  record({ op: 'language', action: 'retry' });
}
export function useEnglish(): void {
  record({ op: 'language', action: 'english' });
}

// The handler of a <link>: opens its address in the browser.
export function opening(url: string): () => void {
  return () => record({ op: 'open', url });
}

// A handler that goes to the <step> with this id (checked at build time).
export function goTo(id: string): () => void {
  if (typeof id !== 'string' || id === '') throw new Error('goTo() expects a step id, e.g. goTo("hello")');
  return () => record({ op: 'go', to: { step: id } });
}

// onClick={chooseFile(path)} or onClick={chooseFolder(dir)}: the button opens the system's dialog, and what is picked
// there goes into the state as if it had been typed. Cancelling changes nothing.
export type ChooseFilter = { name: string | Message | Raw; extensions: string[] };
export type Chooser = (() => void) & { choose: { what: 'file' | 'folder'; into: State; filter?: ChooseFilter } };

function chooser(what: 'file' | 'folder', into: State, filter?: ChooseFilter): Chooser {
  const name = what === 'file' ? 'chooseFile' : 'chooseFolder';
  const only = `${name}() is the whole onClick of a <button>: onClick={${name}(path)}`;
  if (recorder !== null) throw new Error(only);
  if (!(into instanceof State)) throw new Error(`${name}() takes a state with a text, e.g. state('')`);
  if (into.program) throw new Error(`programText("${into.program.name}") is only changed by the program`);
  if (filter !== undefined) {
    const { name: label, extensions } = filter;
    if (!(typeof label === 'string' || label instanceof Message || label instanceof Raw) || !Array.isArray(extensions) || extensions.length === 0 || !extensions.every((extension) => /^[a-z0-9]{1,16}$/.test(extension))) {
      throw new Error(`${name}(): a filter is { name: __('Torrent files'), extensions: ['torrent'] }, where extensions are letters and digits`);
    }
  }
  return Object.assign(() => { throw new Error(only); }, { choose: { what, into, ...(filter === undefined ? {} : { filter }) } });
}

export const chooseFile = (into: State, filter?: ChooseFilter): Chooser => chooser('file', into, filter);
export const chooseFolder = (into: State): Chooser => chooser('folder', into);

// A state that is on or off: what a checkbox shows and changes, and what enables controls.
export class Flag {
  id: string;
  initial: boolean;

  // The name the value is stored under, so that it comes back the next time.
  save?: string;

  // Whether the app starts when the person logs in, while this is on.
  autostart?: true;

  // Whether the app is the default for what it opens while this is on.
  associate?: true;

  // Whether this is programFlag(): the name of what says it, and what the preview shows.
  program?: string;
  preview?: boolean;

  // Whether this is unsaved().
  unsaved?: true;

  // What this is computed from, for one that no control changes.
  derived?: { op: 'not'; of: Flag } | { op: 'all'; of: Flag[] };

  // The number whose field this says is wrong.
  number?: { initial: number; min: number; max: number };

  // The choice this is one value of.
  choice?: { group: string; value: string };

  // What this is to the installation: one of its choices, or a value of installStatus().
  install?: InstallRole | 'status';

  constructor(id: string, initial: boolean, save?: string) {
    this.id = id;
    this.initial = initial;
    if (save !== undefined) this.save = save;
  }

  toString(): string {
    throw new Error('a state that is on or off cannot be read or shown as text: bind it with checked={…} or enabled={…}');
  }
}

// One of several: what the <radio> of a group show and change. Each of its values is a state that is on or off,
// made when a <radio> or is() first asks for it.
export class Choice {
  id: string;
  initial: string;
  save?: string;
  values = new Map<string, Flag>();
  install?: 'status';

  constructor(id: string, initial: string, save?: string) {
    this.id = id;
    this.initial = initial;
    if (save !== undefined) this.save = save;
  }

  flag(value: string): Flag {
    let flag = this.values.get(value);
    if (!flag) {
      flag = new Flag(`f${flags.length}`, value === this.initial, this.save);
      flag.choice = { group: this.id, value };
      if (this.install) flag.install = this.install;
      this.values.set(value, flag);
      flags.push(flag);
    }
    return flag;
  }

  toString(): string {
    throw new Error('a choice cannot be read or shown as text: bind it with <radio group={…}> or is(…)');
  }
}

// What an app says a state is to the installation: state(true, { install: 'desktop' }).
export type InstallRole = 'startMenu' | 'desktop' | 'quickLaunch' | 'firewall' | 'deleteSettings';
const INSTALL_ROLES: readonly string[] = ['startMenu', 'desktop', 'quickLaunch', 'firewall', 'deleteSettings'];
const INSTALL_STATUS = ['ready', 'installing', 'done', 'refused', 'failed'];

function installRole(role: unknown, text: boolean, options: object): void {
  if (text && role !== 'folder') throw new Error("state(): a text state can only have install: 'folder'");
  if (!text && !INSTALL_ROLES.includes(role as string)) {
    throw new Error(`state(): install must be ${INSTALL_ROLES.slice(0, -1).map((name) => `"${name}"`).join(', ')} or "${INSTALL_ROLES.at(-1)}"`);
  }
  if (['save', 'autostart', 'associate'].some((name) => name in options)) throw new Error('state(): install does not take save, autostart or associate');
  if ([...flags, ...states].some((other) => other.install === role)) throw new Error(`state(): install "${role}" is used by two states`);
}

// Where the installation is: for is(installStatus(), 'installing') in the screens of setup.
export function installStatus(): Choice {
  let made = choices.find((other) => other.install);
  if (!made) {
    made = new Choice(`c${choices.length}`, 'ready');
    made.install = 'status';
    choices.push(made);
  }
  return made;
}

function told(role: 'error' | 'installedVersion'): State {
  let made = states.find((other) => other.install === role);
  if (!made) {
    made = new State(`s${states.length}`, toTextValue(''));
    made.install = role;
    states.push(made);
  }
  return made;
}
// Why the last installation or removal failed, and the version that is installed: texts for the screens of setup.
export const installError = (): State => told('error');
export const installedVersion = (): State => told('installedVersion');

// A whole number in a range, typed in an <input>. Its flag is on while the field holds something else.
export class Amount {
  flag: Flag;

  constructor(flag: Flag) {
    this.flag = flag;
  }

  toString(): string {
    throw new Error('a state that is a number: show it in an <input value={…}>');
  }
}

// Whether the field of a number holds something that is not a number of its range: for visible={…}.
export function invalid(of: Amount): Flag {
  if (!(of instanceof Amount)) throw new Error('invalid() expects a number state, e.g. state(1, { min: 1, max: 9 })');
  return of.flag;
}

type NumberOptions = { min?: number; max?: number; save?: string };

function amount(initial: number, { min, max, save }: NumberOptions): Amount {
  if (min === undefined || max === undefined) throw new Error('state(): a number needs min and max, e.g. state(50, { min: 1, max: 100 })');
  if (![initial, min, max].every((value) => Number.isInteger(value) && value >= 0 && value <= 2147483647)) throw new Error('state(): only whole numbers from 0 for now');
  if (initial < min || initial > max) throw new Error(`state(): ${initial} is not between ${min} and ${max}`);
  savedName(save, 'state');
  const flag = new Flag(`f${flags.length}`, false, save);
  flag.number = { initial, min, max };
  flags.push(flag);
  return new Amount(flag);
}

// On while a window of export const windows has something that is not what is stored: for an Apply button.
export function unsaved(): Flag {
  let flag = flags.find((other) => other.unsaved);
  if (!flag) {
    flag = new Flag(`f${flags.length}`, false);
    flag.unsaved = true;
    flags.push(flag);
  }
  return flag;
}

function derived(made: NonNullable<Flag['derived']>, initial: boolean): Flag {
  const operands = (of: NonNullable<Flag['derived']>): string => `${of.op}:${(of.op === 'not' ? [of.of] : of.of).map((flag) => flag.id).sort().join()}`;
  let flag = flags.find((other) => other.derived && operands(other.derived) === operands(made));
  if (!flag) {
    flag = new Flag(`f${flags.length}`, initial);
    flag.derived = made;
    flags.push(flag);
  }
  return flag;
}

// On while a state is off: for enabled={…} and visible={…}.
export function not(of: Flag): Flag {
  if (!(of instanceof Flag)) throw new Error("not() expects a state that is on or off, e.g. not(is(proxy, 'none'))");
  return derived({ op: 'not', of }, !of.initial);
}

// On while every one of them is: what a control inside enabled <group>s needs.
export function allOf(of: Flag[]): Flag {
  const parts = [...new Set(of.flatMap((flag) => (flag.derived?.op === 'all' ? flag.derived.of : [flag])))];
  return parts.length === 1 ? parts[0] : derived({ op: 'all', of: parts }, parts.every((flag) => flag.initial));
}

const NAME = /^[A-Za-z][A-Za-z0-9_]*$/;
const VALUE = /^[A-Za-z0-9_.-]+$/;

function savedName(save: string | undefined, what: string): void {
  if (save === undefined) return;
  if (!NAME.test(save)) throw new Error(`${what}(): save must be a name of letters, digits and _, e.g. save: 'startWithSystem'`);
  if ([...flags, ...choices, ...states].some((other) => other.save === save)) throw new Error(`${what}(): "${save}" is used by two states`);
}

export function choice(initial: string, options?: { save?: string }): Choice {
  if (typeof initial !== 'string' || !VALUE.test(initial)) throw new Error("choice() expects the value it starts with, e.g. choice('small')");
  savedName(options?.save, 'choice');
  const made = new Choice(`c${choices.length}`, initial, options?.save);
  choices.push(made);
  return made;
}

// Whether a choice has this value: for enabled={…}.
export function is(of: Choice, value: string): Flag {
  if (!(of instanceof Choice) || typeof value !== 'string' || !VALUE.test(value)) throw new Error("is() expects a choice and one of its values, e.g. is(size, 'big')");
  if (of.install && !INSTALL_STATUS.includes(value)) throw new Error(`installStatus() is ${INSTALL_STATUS.slice(0, -1).map((name) => `"${name}"`).join(', ')} or "${INSTALL_STATUS.at(-1)}"`);
  return of.flag(value);
}

export function registeredChoices(): Choice[] {
  return [...choices];
}

export function registeredFlags(): Flag[] {
  return [...flags];
}

export function state(initial: boolean, options?: { save?: string; autostart?: boolean; associate?: boolean; install?: InstallRole }): Flag;
export function state(initial: number, options: NumberOptions): Amount;
export function state(initial: string | Message | Raw, options?: { save?: string; install?: 'folder' }): State;
export function state(initial: boolean | number | string | Message | Raw, options?: NumberOptions & { autostart?: boolean; associate?: boolean; install?: InstallRole | 'folder' }): State | Flag | Amount {
  if (typeof initial === 'number') return amount(initial, options ?? {});
  const save = options?.save;
  savedName(save, 'state');
  const role = options?.install;
  if (role !== undefined) installRole(role, typeof initial !== 'boolean', options!);
  if (typeof initial === 'boolean') {
    const flag = new Flag(`f${flags.length}`, initial, save);
    if (options?.autostart) {
      if (save === undefined) throw new Error("state(): autostart needs save, e.g. { save: 'startWithSystem', autostart: true }");
      flag.autostart = true;
    }
    if (options?.associate) {
      if (save === undefined) throw new Error("state(): associate needs save, e.g. { save: 'isDefault', associate: true }");
      flag.associate = true;
    }
    if (role !== undefined) flag.install = role as InstallRole;
    flags.push(flag);
    return flag;
  }
  // What is stored must not change with the language: that would look like something the person typed.
  if (save !== undefined && initial instanceof Message) throw new Error("state(): a saved text starts with a plain string, not a message, e.g. state('', { save: 'folder' })");
  const created = new State(`s${states.length}`, toTextValue(initial));
  if (save !== undefined) created.save = save;
  if (role !== undefined) created.install = 'folder';
  states.push(created);
  return created;
}

export function resetStates(): void {
  states = [];
  flags = [];
  choices = [];
  rowSources = [];
  programNames = new Map();
  calls = new Map();
}

// What the program of the app (its C++, "forge": { "native": [...] }) gives and is asked. Each name is a function that
// it defines: see src/gen/program.ts.
const FUNCTION = /^[a-z][A-Za-z0-9_]*$/;

function programName(what: string, name: unknown): string {
  if (typeof name !== 'string' || !FUNCTION.test(name) || CPP_KEYWORDS.has(name)) throw new Error(`${what}(): the name must be letters and digits, starting with a small letter, and not a word of C++, e.g. ${what}('start')`);
  const known = programNames.get(name);
  // The same action can be asked for in many places; anything else is declared once and shared.
  if (known !== undefined && !(what === 'call' && known === 'call')) throw new Error(`${what}(): "${name}" is already the name of ${known}('${name}')`);
  programNames.set(name, what);
  return name;
}

// A value as the C++ gives it: a text, or a key of `texts` with the arguments of its pattern.
export type ProgramValue = string | number | [key: string, ...args: (string | number)[]];
export type ProgramTexts = Record<string, string | Message | Raw>;

export function wordsOf(what: string, texts: unknown): Words {
  if (typeof texts !== 'object' || texts === null || Array.isArray(texts)) throw new Error(`${what}: texts is { paused: __('Paused') }, a text for each value the program gives`);
  return Object.fromEntries(Object.entries(texts).map(([key, text]) => {
    if (typeof text !== 'string' && !(text instanceof Message) && !(text instanceof Raw)) throw new Error(`${what}: the text of "${key}" must be a string or a message`);
    if (text instanceof Message && text.plural !== undefined) throw new Error(`${what}: the text of "${key}" cannot have a plural yet`);
    if (text instanceof Message && text.args.length > 0) throw new Error(`${what}: the text of "${key}" is without sprintf(): the program gives the arguments`);
    return [key, toTextValue(text)];
  }));
}

// What a value is shown as, for the preview; the app does the same as it runs.
export function shownValue(value: ProgramValue, texts: Words = {}): TextValue {
  const [key, ...args] = Array.isArray(value) ? value : [String(value)];
  const text = Object.hasOwn(texts, key) ? texts[key] : undefined;
  if (!text) return { kind: 'literal', value: key };
  return text.kind === 'message' && args.length > 0 ? { ...text, args } : text;
}

const isValue = (value: unknown): value is ProgramValue => {
  const plain = (part: unknown): boolean => typeof part === 'string' || typeof part === 'number';
  return plain(value) || (Array.isArray(value) && typeof value[0] === 'string' && value.every(plain));
};

// The rows of a <table rows={…}>. `onPick` names the function that is told which one is selected.
export class ProgramRows {
  name: string;
  onPick?: string;
  preview: { id: string; cells: ProgramValue[] }[];

  constructor(name: string, onPick: string | undefined, preview: { id: string; cells: ProgramValue[] }[]) {
    this.name = name;
    if (onPick !== undefined) this.onPick = onPick;
    this.preview = preview;
  }
}

export function programRows(name: string, options: { onPick?: string; preview?: { id: string; cells: ProgramValue[] }[] } = {}): ProgramRows {
  programName('programRows', name);
  if (options.onPick !== undefined) programName('onPick', options.onPick);
  const preview = options.preview ?? [];
  if (!Array.isArray(preview) || !preview.every((row) => typeof row?.id === 'string' && row.id !== '' && Array.isArray(row.cells) && row.cells.every(isValue))) {
    throw new Error("programRows(): preview is a list of { id: 'a', cells: ['Name', ['left', 8, 40]] }");
  }
  const made = new ProgramRows(name, options.onPick, preview);
  rowSources.push(made);
  return made;
}

// On or off as the program says: for enabled={…}, visible={…} and when().
export function programFlag(name: string, options: { preview?: boolean } = {}): Flag {
  programName('programFlag', name);
  const flag = new Flag(`f${flags.length}`, false);
  flag.program = name;
  flag.preview = options.preview === true;
  flags.push(flag);
  return flag;
}

// A text that the program gives, shown like a state.
export function programText(name: string, options: { texts?: ProgramTexts; preview?: ProgramValue } = {}): State {
  programName('programText', name);
  const texts = options.texts === undefined ? undefined : wordsOf(`programText("${name}")`, options.texts);
  if (options.preview !== undefined && !isValue(options.preview)) throw new Error("programText(): preview is a text, or a key of texts with its arguments, e.g. ['left', 8, 40]");
  const made = new State(`s${states.length}`, { kind: 'literal', value: '' });
  made.program = { name, ...(texts === undefined ? {} : { texts }) };
  made.preview = shownValue(options.preview ?? '', texts);
  states.push(made);
  return made;
}

// What call() and when() give inside a handler, where they are recorded at once. Given to when(), or run, it moves
// what was recorded to that place, so that when(ask, openQuestion, call('remove')) removes on one side only.
function recorded(run: () => void): () => void {
  const before = new Set(recorder);
  run();
  const effects = recorder!.filter((effect) => !before.has(effect));
  return () => {
    if (recorder === null) throw new Error('an action made inside a handler can only run inside a handler');
    for (const effect of effects) {
      const at = recorder.indexOf(effect);
      if (at !== -1) recorder.splice(at, 1);
    }
    recorder.push(...effects.map((effect) => ({ ...effect })));
  };
}

// Asks the program to do something: onClick={call('start')}, or call('start') as a step of a handler.
export function call(name: string): () => void {
  programName('call', name);
  if (recorder !== null) return recorded(() => record({ op: 'call', name }));
  let handler = calls.get(name);
  if (!handler) {
    handler = () => record({ op: 'call', name });
    Object.defineProperty(handler, 'name', { value: `call_${name}` });
    calls.set(name, handler);
  }
  return handler;
}

// One action while a state is on, and another (or none) while it is off. Alone or as a step of a handler.
export function when(on: Flag, action: () => void, ...rest: [otherwise?: () => void]): () => void {
  const [otherwise] = rest;
  if (!(on instanceof Flag)) throw new Error('when() expects a state that is on or off, e.g. when(ask, openQuestion, call("remove"))');
  if (typeof action !== 'function' || (otherwise !== undefined && typeof otherwise !== 'function')) throw new Error("when() expects an action, e.g. when(ask, openQuestion, call('remove'))");
  // openWindow('b') as the last argument opens it whatever the state says, and gives nothing.
  if (recorder !== null && rest.length > 0 && otherwise === undefined) throw new Error("when() expects an action, not already done: () => openWindow('name'), not openWindow('name')");
  const act = (): void => {
    record({ op: 'when', flag: on.id });
    action();
    if (otherwise) {
      record({ op: 'else' });
      otherwise();
    }
    record({ op: 'end' });
  };
  return recorder === null ? act : recorded(act);
}

export function registeredRows(): ProgramRows[] {
  return [...rowSources];
}

export function registeredStates(): State[] {
  return [...states];
}

function isThenable(value: unknown): boolean {
  return typeof (value as { then?: unknown } | undefined)?.then === 'function';
}

// Runs a handler once at build time and returns the effects it recorded.
export function traceHandler(name: string, handler: () => unknown): Effect[] {
  const effects: Effect[] = [];
  recorder = effects;
  tracingHandler = name;
  let result: unknown;
  try {
    result = handler();
  } catch (error) {
    if (error instanceof TraceError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    throw new TraceError(`handler "${name}": ${message}`, { cause: error });
  } finally {
    recorder = null;
    tracingHandler = '';
  }
  if (isThenable(result)) throw new TraceError(`handler "${name}": handlers must be synchronous in v1`);
  return effects;
}

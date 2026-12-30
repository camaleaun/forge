import { Message, Raw } from '../i18n/message.ts';
import { toTextValue } from './text.ts';
import type { Effect, TextValue } from './types.ts';

let states: State[] = [];
let flags: Flag[] = [];
let recorder: Effect[] | null = null;
let tracingHandler = '';

class TraceError extends Error {}

export class State {
  id: string;
  initial: TextValue;

  constructor(id: string, initial: TextValue) {
    this.id = id;
    this.initial = initial;
  }

  set(value: string | Message | Raw): void {
    if (recorder === null) throw new Error('state.set() can only run inside a handler');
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

// Ready-made handlers for the last screen of setup: finish it (on Windows that installs the app), or, on Windows,
// open the app without installing it.
export function finish(): void {
  record({ op: 'finish' });
}
export function openWithoutInstalling(): void {
  record({ op: 'open-app' });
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

// A state that is on or off: what a checkbox shows and changes, and what enables controls.
export class Flag {
  id: string;
  initial: boolean;

  constructor(id: string, initial: boolean) {
    this.id = id;
    this.initial = initial;
  }

  toString(): string {
    throw new Error('a state that is on or off cannot be read or shown as text: bind it with checked={…} or enabled={…}');
  }
}

export function registeredFlags(): Flag[] {
  return [...flags];
}

export function state(initial: boolean): Flag;
export function state(initial: string | Message | Raw): State;
export function state(initial: boolean | string | Message | Raw): State | Flag {
  if (typeof initial === 'boolean') {
    const flag = new Flag(`f${flags.length}`, initial);
    flags.push(flag);
    return flag;
  }
  const created = new State(`s${states.length}`, toTextValue(initial));
  states.push(created);
  return created;
}

export function resetStates(): void {
  states = [];
  flags = [];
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

// Runs a preview page's inline script against a small DOM built from the page itself. Pages of one test share a
// localStorage, and hear of each other's writes as frames of one browser do.
import vm from 'node:vm';

type Listener = (event: Record<string, unknown>) => void;

export class El {
  tag: string;
  attrs: Record<string, string>;
  children: El[] = [];
  parent?: El;
  text = '';
  listeners: Record<string, Listener[]> = {};
  style: Record<string, string> = {};
  checked: boolean;
  disabled: boolean;
  value: string;
  contentWindow = {};
  constructor(tag: string, attrs: Record<string, string> = {}) {
    this.tag = tag;
    this.attrs = attrs;
    this.checked = 'checked' in attrs;
    this.disabled = 'disabled' in attrs;
    this.value = attrs.value ?? '';
  }
  get hidden(): boolean { return 'hidden' in this.attrs; }
  set hidden(on: boolean) {
    if (on) this.attrs.hidden = '';
    else delete this.attrs.hidden;
  }
  get textContent(): string { return this.text + this.children.map((child) => child.textContent).join(''); }
  set textContent(text: string) { this.text = text; this.children = []; }
  getAttribute(name: string): string | null { return this.attrs[name] ?? null; }
  setAttribute(name: string, value: string): void { this.attrs[name] = value; }
  removeAttribute(name: string): void { delete this.attrs[name]; }
  appendChild(child: El): El { child.parent = this; this.children.push(child); return child; }
  remove(): void { if (this.parent) this.parent.children = this.parent.children.filter((child) => child !== this); }
  addEventListener(type: string, listener: Listener): void { (this.listeners[type] ??= []).push(listener); }
  fire(type: string, event: Record<string, unknown> = {}): void { for (const listener of this.listeners[type] ?? []) listener({ target: this, ...event }); }
  // Selectors made of [attr] and [attr="v"] parts, separated by commas.
  closest(selector: string): El | null {
    const found = selector.split(',').some((part) =>
      [...part.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)].every(([, name, value]) => (value === undefined ? name in this.attrs : this.attrs[name] === value)));
    return found ? this : this.parent?.closest(selector) ?? null;
  }
  click(): void { this.fire('click'); }
  focus(): void {}
  all(): El[] { return this.children.flatMap((child) => [child, ...child.all()]); }
  // Seen on the screen: neither it nor anything around it is hidden.
  get shown(): boolean { return !this.hidden && (this.parent?.shown ?? true); }
}

const VOID = ['col', 'input', 'meta', 'br', 'hr'];

function parse(html: string): El {
  const body = new El('body');
  let at = body;
  for (const [, close, tag, attributes, text] of html.matchAll(/<(\/?)([a-z0-9]+)((?:\s+[\w:-]+(?:="[^"]*")?)*)\s*\/?>([^<]*)/g)) {
    if (close) at = at.parent ?? body;
    else {
      const attrs = Object.fromEntries([...attributes.matchAll(/([\w:-]+)(?:="([^"]*)")?/g)].map(([, name, value]) => [name, value ?? '']));
      const el = at.appendChild(new El(tag, attrs));
      if (tag === 'option' && 'selected' in attrs) at.value = attrs.value;
      if (!VOID.includes(tag)) at = el;
    }
    // The text of a <textarea> is its value, without a line break right after the tag.
    if (!close && tag === 'textarea') at.value = text.replace(/^\n/, '');
    at.text += text;
  }
  return body;
}

// `answer` is what the person types in a prompt(); nothing is Cancel.
export type Browser = { storage: Map<string, string>; pages: Page[]; answer?: (message: string) => string | null };
export const browser = (): Browser => ({ storage: new Map(), pages: [] });

export type Page = {
  body: El;
  byId(id: string): El;
  find(attribute: string, value?: string): El[];
  posted: unknown[];
  location: { search: string };
  dispatch(type: string, event: Record<string, unknown>): void;
};

export function open(html: string, shared: Browser = browser(), options: { search?: string; framed?: boolean } = {}): Page {
  const json = html.match(/<script type="application\/json" id="forge-ir">([\s\S]*?)<\/script>/)![1];
  const script = html.match(/<script>([\s\S]*?)<\/script>/)![1];
  const body = parse(html.slice(html.indexOf('<body>') + 6, html.indexOf('<script type="application/json"')));
  const listeners: Record<string, Listener[]> = {};
  const posted: unknown[] = [];
  const location = { search: options.search ?? '', reload: () => {} };
  const find = (attribute: string, value?: string): El[] => body.all().filter((el) => (value === undefined ? attribute in el.attrs : el.attrs[attribute] === value));
  const byId = (id: string) => (id === 'forge-ir' ? Object.assign(new El('script'), { text: json }) : find('id', id)[0] ?? null);
  const page: Page = { body, byId: byId as Page['byId'], find, posted, location, dispatch: (type, event) => (listeners[type] ?? []).forEach((listener) => listener(event)) };
  const window: Record<string, unknown> = {
    document: {
      body,
      documentElement: { style: {} },
      getElementById: byId,
      createElement: (tag: string) => new El(tag),
      createTextNode: (text: string) => Object.assign(new El('#text'), { text }),
      querySelectorAll: (selector: string) => {
        const match = selector.match(/^\[([\w-]+)(?:="(.*)")?\]$/);
        if (!match) throw new Error(`selector not supported by the test DOM: ${selector}`);
        // Like a browser's NodeList: a length and numbers, none of the methods of an array.
        const found = find(match[1], match[2]);
        return { ...found, length: found.length };
      },
      addEventListener: (type: string, listener: Listener) => (listeners[`document:${type}`] ??= []).push(listener),
    },
    localStorage: {
      getItem: (key: string) => shared.storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        shared.storage.set(key, value);
        for (const other of shared.pages) if (other !== page) other.dispatch('storage', { key });
      },
    },
    prompt: (message: string) => shared.answer?.(message) ?? null,
    EventSource: class {},
    location,
    addEventListener: (type: string, listener: Listener) => (listeners[type] ??= []).push(listener),
    JSON,
  };
  window.window = window;
  window.parent = options.framed ? { postMessage: (data: unknown) => posted.push(data) } : window;
  vm.runInNewContext(script, window);
  shared.pages.push(page);
  return page;
}

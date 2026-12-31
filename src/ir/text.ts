import { formatPrintf } from '../i18n/format.ts';
import { plainText } from '../i18n/mnemonic.ts';
import { Raw } from '../i18n/message.ts';
import type { Message } from '../i18n/message.ts';
import type { Binding, Ir, MessageText, Node, TextValue, Words } from './types.ts';

export function toTextValue(value: string | Message | Raw): TextValue {
  if (typeof value === 'string') return { kind: 'literal', value };
  if (value instanceof Raw) return { kind: 'literal', value: value.value };
  const text: MessageText = { kind: 'message', text: value.text };
  if (value.context !== undefined) text.context = value.context;
  if (value.plural !== undefined) text.plural = value.plural;
  if (value.count !== undefined) text.count = value.count;
  if (value.args.length > 0) text.args = [...value.args];
  return text;
}

// The English text: what an app without a language pack shows (and what the generators emit today).
export function textOf(value: TextValue): string {
  if (value.kind === 'literal') return value.value;
  const pattern = value.plural !== undefined && value.count !== 1 ? value.plural : value.text;
  return formatPrintf(pattern, value.args ?? []);
}

function textValuesOf(ir: Ir): TextValue[] {
  const values: TextValue[] = [];
  const visit = (node: Node) => {
    if (node.title) values.push(node.title);
    if (node.confirmClose) values.push(node.confirmClose.text, node.confirmClose.yes, node.confirmClose.no);
    const content: Binding | undefined = node.content;
    if (content && content.kind !== 'state') values.push(content);
    if (node.count && node.count.kind !== 'state') values.push(node.count);
    if (node.choose?.filter) values.push(node.choose.filter.name);
    if (node.table) values.push(...node.table.columns.map((column) => column.title), ...node.table.columns.flatMap((column) => Object.values(column.texts ?? {})), ...node.table.rows.flatMap((row) => row.cells));
    node.children.forEach(visit);
  };
  visit(ir.root);
  if (ir.setup) visit(ir.setup);
  for (const window of ir.windows ?? []) visit(window.root);
  for (const state of ir.states) values.push(state.initial, ...Object.values(state.program?.texts ?? {}));
  for (const handler of ir.handlers) for (const effect of handler.effects) if (effect.op === 'set') values.push(effect.value);
  for (const command of ir.commands) values.push(command.description);
  return values;
}

// The same text (and context) must always have the same plural: otherwise one translation cannot serve both.
export function messageConflicts(ir: Ir): string[] {
  const plurals = new Map<string, string | undefined>();
  const errors: string[] = [];
  for (const value of textValuesOf(ir)) {
    if (value.kind !== 'message') continue;
    const key = `${value.context ?? ''}\u0004${value.text}`;
    if (!plurals.has(key)) {
      plurals.set(key, value.plural);
    } else if (plurals.get(key) !== value.plural) {
      const [first, second] = [plurals.get(key), value.plural];
      errors.push(`the text "${value.text}" is used with two different plurals: ${first === undefined ? 'none' : `"${first}"`} and ${second === undefined ? 'none' : `"${second}"`}`);
    }
  }
  return errors;
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function collectMessages(ir: Ir): Ir['messages'] {
  const byKey = new Map<string, Ir['messages'][number]>();
  for (const value of textValuesOf(ir)) {
    if (value.kind !== 'message') continue;
    const key = `${value.context ?? ''}\u0004${value.text}`;
    if (byKey.has(key)) continue;
    const entry: Ir['messages'][number] = { text: value.text };
    if (value.context !== undefined) entry.context = value.context;
    if (value.plural !== undefined) entry.plural = value.plural;
    byKey.set(key, entry);
  }
  return [...byKey.values()].sort((a, b) => compare(a.context ?? '', b.context ?? '') || compare(a.text, b.text));
}

// A copy of the IR where every text is a literal English string: what the preview embeds for its script.
export function englishIr(ir: Ir): Ir {
  const literal = (value: TextValue): TextValue => {
    if (value.kind === 'literal') return value;
    // The shortcut marks are in the pattern, never in the arguments.
    const plain = { ...value, text: plainText(value.text), ...(value.plural === undefined ? {} : { plural: plainText(value.plural) }) };
    return { kind: 'literal', value: textOf(plain) };
  };
  // These stay patterns: the program gives the arguments.
  const words = (texts: Words): Words => Object.fromEntries(Object.entries(texts).map(([key, value]) => [key, value.kind === 'literal' ? value : { ...value, text: plainText(value.text) }]));
  const node = (n: Node): Node => ({
    ...n,
    ...(n.title ? { title: literal(n.title) } : {}),
    ...(n.content && n.content.kind !== 'state' ? { content: literal(n.content) } : {}),
    ...(n.count && n.count.kind !== 'state' ? { count: literal(n.count) } : {}),
    ...(n.choose?.filter ? { choose: { ...n.choose, filter: { ...n.choose.filter, name: literal(n.choose.filter.name) } } } : {}),
    ...(n.table ? { table: { ...n.table, columns: n.table.columns.map((column) => ({ ...column, title: literal(column.title), ...(column.texts ? { texts: words(column.texts) } : {}) })), rows: n.table.rows.map((row) => ({ ...row, cells: row.cells.map(literal) })) } } : {}),
    children: n.children.map(node),
  });
  return {
    ...ir,
    root: node(ir.root),
    ...(ir.setup ? { setup: node(ir.setup) } : {}),
    ...(ir.windows ? { windows: ir.windows.map((window) => ({ name: window.name, root: node(window.root) })) } : {}),
    states: ir.states.map((s) => ({ ...s, initial: literal(s.initial), ...(s.program?.texts ? { program: { ...s.program, texts: words(s.program.texts) } } : {}) })),
    handlers: ir.handlers.map((h) => ({ id: h.id, effects: h.effects.map((e) => (e.op === 'set' ? { ...e, value: literal(e.value) } : e)) })),
    commands: ir.commands.map((c) => ({ ...c, description: literal(c.description) })),
  };
}

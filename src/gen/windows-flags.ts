// What is on or off in a Windows window: the values of its check boxes and radios, what they enable and show, and the
// ones that are kept in the registry, under a key of the app's own.
import type { Ir } from '../ir/types.ts';
import { textOf } from '../ir/text.ts';
import { savedTexts, windowFlags } from './extra-windows.ts';
import { conditions, programFlagLines } from './program.ts';
import { cppString } from './escape.ts';
import { choiceTable } from './choices.ts';
import { numberTables } from './numbers.ts';
import type { Widget } from './windows-layout.ts';

const wide = (text: string): string => `L${cppString(text)}`;

// The box that would make the app the default: Windows leaves that to the person, so it is a button there.
export const offersDefault = (ir: Ir, node: Widget['node']): boolean => node.kind === 'checkbox' && ir.flags![flagIndex(ir, node.checked!)].associate === true;

export const isToggle = (widget: Widget): boolean => widget.node.kind === 'checkbox' || widget.node.kind === 'radio';

// A <select group={choice}>: a dropdown of its values (<select language> has no options of its own).
export const isPick = (widget: Widget): boolean => widget.node.options !== undefined;

export const isRow = (widget: Widget): boolean => widget.node.row === true;

// <input lines>: a field of several lines.
export const isMultiline = (widget: Widget): boolean => widget.node.lines !== undefined;

export const isNumberField = (widget: Widget): boolean => widget.node.kind === 'input' && widget.node.number !== undefined;

export const flagIndex = (ir: Ir, id: string): number => ir.flags!.findIndex((flag) => flag.id === id);

// The choice a control is a radio of.
const choiceOf = (ir: Ir, widget: Widget | undefined): string | undefined =>
  widget?.node.kind === 'radio' ? ir.flags![flagIndex(ir, widget.node.checked!)].choice!.group : undefined;

// The arrow keys move among the radios of one choice: a group starts where one begins and where it ends.
export const startsGroup = (ir: Ir, controls: readonly Widget[], widget: Widget): boolean =>
  widget.control! > 0 && choiceOf(ir, widget) !== choiceOf(ir, controls[widget.control! - 1]);

// The states that the actions of this window ask about, from a button or an item of a menu.
export function asked(ir: Ir): Set<string> {
  const clicked = new Set<string | undefined>();
  const visit = (node: Ir['root']): void => {
    clicked.add(node.on?.click);
    node.children.forEach(visit);
  };
  visit(ir.root);
  return conditions(ir, ir.handlers.filter((handler) => clicked.has(handler.id)));
}

export function usesFlags(ir: Ir, controls: readonly Widget[], widgets: readonly Widget[]): boolean {
  if (asked(ir).size > 0 || windowFlags(ir, ir.root)?.some((flag) => flag.program !== undefined)) return true;
  return controls.some((widget) => isToggle(widget) || isPick(widget) || isNumberField(widget)) || widgets.some((widget) => widget.node.enabledBy !== undefined || widget.node.visibleBy !== undefined);
}

// `numbers`: the window has number fields. `commands`: what WM_COMMAND does besides the cases.
export type FlagCode = { globals: string; storage: string; functions: string; starts: string[]; cases: string[]; commands: string[]; numbers: boolean; saves: boolean; reload: string[] };

// Names one after the other in one literal, each ended by \0, for the loops of runtime/win_table.hpp.
const packed = (names: string[]): string => names.map((name) => `${wide(name).slice(0, -1)}\\0"`).join(' ');
// A table of flag numbers, for a loop over it.
const indices = (name: string, list: { i: number }[]): string => (list.length > 0 ? `constexpr unsigned short ${name}[] = {${list.map(({ i }) => i).join(', ')}};\n` : '');

// `primary`: the C++ of the default button. `translated`: a download may also disable a control. `held`: a second
// window, which stores nothing before saveSettings(). `shared`: the app has windows, which read what another stored.
// The flags a window can reach, by their place: what anything in its tree or its handlers names, what the ones computed
// there are made of, the whole of a choice, and those that storing acts on. Naming one too many only keeps it.
function reached(ir: Ir): Set<number> {
  const flags = ir.flags ?? [];
  const named = new Set<string>();
  const read = (value: unknown): void => {
    if (typeof value === 'string') named.add(value);
    else if (value !== null && typeof value === 'object') Object.values(value).forEach(read);
  };
  read([ir.root, ir.handlers]);
  const out = new Set(flags.flatMap((flag, i) => (named.has(flag.id) || flag.autostart || flag.unsaved ? [i] : [])));
  for (const i of out) {  // a set visits what is added while it is walked
    const { derived, choice } = flags[i];
    if (derived) for (const id of derived.op === 'not' ? [derived.of] : derived.of) out.add(flagIndex(ir, id));
    if (choice) flags.forEach((other, j) => other.choice?.group === choice.group && out.add(j));
  }
  return out;
}

export function flagCode(ir: Ir, controls: readonly Widget[], options: { appId: string; primary: string; translated: boolean; shows: boolean; menu?: { checks: boolean; radios: boolean }; held: boolean; drafting?: boolean; shared: boolean; tabled?: boolean; idOf: (widget: Widget) => string }): FlagCode {
  const flags = ir.flags ?? [];
  const tabled = options.tabled === true;
  const n = flags.length;
  // The stored texts of the window (runtime/win_texts.hpp): g_text numbers them.
  const texts = savedTexts(ir, ir.root);
  const t = texts.length;
  const textName = (i: number): string => wide(texts[i].save!);
  // A window of an app with others reads and writes only what it reaches. One that reaches nothing stored still saves,
  // for the language it keeps as a draft: it has the whole list.
  const stored = flags.flatMap((flag, i) => (flag.save === undefined ? [] : [{ flag, i, name: wide(flag.save) }]));
  const own = options.shared ? reached(ir) : undefined;
  const mine = stored.filter(({ i }) => own?.has(i) !== false);
  const saved = mine.length > 0 ? mine : stored;
  const fields = controls.filter((widget) => isNumberField(widget) && !widget.gone);
  const chosen = saved.filter(({ flag }) => flag.choice);
  const plain = saved.filter(({ flag }) => !flag.choice && !flag.number);
  // A window without the field neither reads nor changes its number.
  const numbers = fields.length > 0 ? saved.filter(({ flag }) => flag.number) : [];
  const picks = controls.filter((widget) => isPick(widget) && !widget.gone);
  // The flag of each option of a list, in the order it shows them.
  const tables = picks.map(({ name, node }) => `constexpr unsigned short of_${name}[] = {${node.options!.map((option) => flagIndex(ir, option.flag)).join(', ')}};\n`).join('');
  const list = ({ name, control, node }: Widget): string => `h[${control}], of_${name}, ${node.options!.length}`;
  const radios = controls.some((widget) => widget.node.kind === 'radio');
  const chooses = radios || options.menu?.radios === true || picks.length > 0 || chosen.length > 0;
  const stores = saved.length > 0 || t > 0;
  const shared = options.shared && stores;
  // unsaved() is off where changes are stored at once.
  const waiting = options.held ? flags.findIndex((flag) => flag.unsaved) : -1;

  // Only a condition may read what is stored: then nothing here stores it.
  const changes = controls.some((widget) => isToggle(widget) && !widget.gone) || picks.length > 0 || fields.length > 0 || options.menu?.checks === true;
  const storer = shared || changes || t > 0 ? 'void save_flags()' : '[[maybe_unused]] void save_flags()';
  const autostarts = flags.map((flag, i) => (flag.autostart ? `  set_autostart(${wide(options.appId)}, g_flags[${i}]);\n` : '')).join('');
  const held = saved.filter(({ flag }) => !flag.number);
  const loadTexts = texts.map((_, i) => `  load_text(kValues, ${textName(i)}, g_text[${i}]);\n`).join('');
  const keepTexts = texts.map((_, i) => `  keep_text(kValues, ${textName(i)}, g_text[${i}]);\n`).join('');
  const values = `constexpr wchar_t kValues[] = ${wide(`Software\\${options.appId}\\values`)};\n`;
  const call = (list: { i: number }[], text: string): string => (list.length > 0 ? `  ${text};\n` : '');
  const tabledStorage = (): string => `${values}${indices('kPlain', plain)}${indices('kChosen', chosen)}${indices('kNumbered', numbers)}${shared && waiting >= 0 ? indices('kHeld', held) : ''}
void load_flags() {
${call(plain, `load_flags_of(kValues, ${packed(plain.map(({ flag }) => flag.save!))}, kPlain, ${plain.length}, g_flags)`)}${call(chosen, `load_choices_of(kValues, ${packed(chosen.flatMap(({ flag }) => [flag.save!, flag.choice!.value]))}, kChosen, ${chosen.length}, choose_flag)`)}${call(numbers, `load_numbers_of(kValues, ${packed(numbers.map(({ flag }) => flag.save!))}, kNumbered, ${numbers.length}, g_min, g_max, g_number)`)}${loadTexts}}

${storer} {
${call(plain, `keep_flags_of(kValues, ${packed(plain.map(({ flag }) => flag.save!))}, kPlain, ${plain.length}, g_flags)`)}${call(chosen, `keep_choices_of(kValues, ${packed(chosen.flatMap(({ flag }) => [flag.save!, flag.choice!.value]))}, kChosen, ${chosen.length}, g_flags)`)}${call(numbers, `keep_numbers_of(kValues, ${packed(numbers.map(({ flag }) => flag.save!))}, kNumbered, ${numbers.length}, g_number)`)}${keepTexts}${autostarts}}
`;
  const storage = !stores ? '' : tabled ? tabledStorage() : `${values}
void load_flags() {
${plain.map(({ i, name }) => `  load_flag(kValues, ${name}, g_flags[${i}]);\n`).join('')}${chosen.map(({ flag, i, name }) => `  if (kept_value(kValues, ${name}, ${wide(flag.choice!.value)})) choose_flag(${i});\n`).join('')}${numbers.map(({ i, name }) => `  load_number(kValues, ${name}, g_min[${i}], g_max[${i}], g_number[${i}]);\n`).join('')}${loadTexts}}

${storer} {
${plain.map(({ i, name }) => `  keep_flag(kValues, ${name}, g_flags[${i}]);\n`).join('')}${chosen.map(({ flag, i, name }) => `  if (g_flags[${i}]) keep_value(kValues, ${name}, ${wide(flag.choice!.value)});\n`).join('')}${numbers.map(({ i, name }) => `  keep_number(kValues, ${name}, g_number[${i}]);\n`).join('')}${keepTexts}${autostarts}}
`;

  // Each window has its own copy of the states. Before saving, it takes what is stored now and keeps what it changed
  // itself (g_base is what it last read), so it never writes back an old copy; then the others read again.
  const each = (body: string[], count = n): string => (count === 0 ? '' : `  for (int i = 0; i < ${count}; ++i) {\n${body.map((line) => `    ${line}\n`).join('')}  }\n`);
  const counted = numbers.length > 0;
  const sharing = !shared ? '' : `${n > 0 ? `bool g_base[${n}];\n` : ''}${t > 0 ? `std::string g_base_text[${t}];\n` : ''}${counted ? `long g_base_number[${n}];\n` : ''}
void keep_base() {
${each(['g_base[i] = g_flags[i];', ...(counted ? ['g_base_number[i] = g_number[i];'] : [])])}${each(['g_base_text[i] = g_text[i];'], t)}}

void refresh_saved() {
${n > 0 ? `  bool mine[${n}], before[${n}];\n` : ''}${t > 0 ? `  std::string mine_text[${t}], before_text[${t}];\n` : ''}${counted ? `  long typed[${n}], old[${n}];\n` : ''}${each(['mine[i] = g_flags[i];', 'g_flags[i] = before[i] = g_base[i];', ...(counted ? ['typed[i] = g_number[i];', 'g_number[i] = old[i] = g_base_number[i];'] : [])])}${each(['mine_text[i] = g_text[i];', 'g_text[i] = before_text[i] = g_base_text[i];'], t)}  load_flags();
  keep_base();
${each(['if (mine[i] != before[i]) g_flags[i] = mine[i];', ...(counted ? ['if (typed[i] != old[i]) g_number[i] = typed[i];'] : [])])}${each(['if (mine_text[i] != before_text[i]) g_text[i] = mine_text[i];'], t)}${chooses ? each(['if (g_choice[i] != 0 && mine[i] && !before[i]) choose_flag(i);']) : ''}}

[[maybe_unused]] void save_and_tell() {
  refresh_saved();
  save_flags();
  keep_base();
  forge_app::saved_changed();
}
`;

  // What the program says comes before everything that is computed from it.
  const lines: string[] = programFlagLines(ir);
  // The fields first: what is unsaved is told from what they hold, and a window opened again still holds what was dropped.
  const numbered = fields.map(({ node, control }) => `{${control}, ${flagIndex(ir, node.number!)}}`);
  const fieldTable = tabled && fields.length > 0 ? `constexpr Shows kFields[] = {${numbered.join(', ')}};\n` : '';
  if (tabled && fields.length > 0) lines.push('for (const Shows& field : kFields) show_number(field.control, field.flag);');
  else for (const widget of fields) lines.push(`show_number(${widget.control}, ${flagIndex(ir, widget.node.number!)});`);
  if (waiting >= 0) lines.push(`g_flags[${waiting}] = differs();`);
  // Computed states, in the order they have: what each is made of comes before it.
  flags.forEach(({ derived }, i) => {
    if (!derived) return;
    const value = derived.op === 'not' ? `!g_flags[${flagIndex(ir, derived.of)}]` : derived.of.map((id) => `g_flags[${flagIndex(ir, id)}]`).join(' && ');
    lines.push(`g_flags[${i}] = ${value};`);
  });
  const live = controls.filter((widget) => !widget.gone);
  const shownTexts = live.flatMap((widget) => {
    const { node, control } = widget;
    const at = (id: string | undefined): number => texts.findIndex((text) => text.id === id);
    const entry = (id: string | undefined, how: string): string[] => (at(id) < 0 ? [] : [`{${control}, ${at(id)}, ${how}}`]);
    if (node.kind === 'input') return entry(node.value, isMultiline(widget) ? 'kShownLines' : 'kShownField');
    const bound = (value: typeof node.content): string | undefined => (value?.kind === 'state' ? value.state : undefined);
    if (isRow(widget)) return [...entry(bound(node.content), 'kShownRow'), ...entry(bound(node.count), 'kShownCount')];
    return entry(bound(node.content), 'kShownLabel');
  });
  if (shownTexts.length > 0) lines.push(`if (show_saved(h, kShown, ${shownTexts.length}, g_text, g_typing)) layout();`);
  if (tabled) {
    const checks = live.filter(isToggle).map(({ node, control }) => `{${control}, ${flagIndex(ir, node.checked!)}}`);
    if (checks.length > 0) lines.push(`static constexpr Shows checks[] = {${checks.join(', ')}};`, 'for (const Shows& check : checks) SendMessageW(h[check.control], BM_SETCHECK, g_flags[check.flag], 0);');
    for (const waits of [false, true]) {
      const enabled = live.filter((widget) => widget.node.enabledBy !== undefined && (options.translated && widget.node.disabledDuringDownload === true) === waits)
        .map(({ node, control }) => `{${control}, ${flagIndex(ir, node.enabledBy!)}}`);
      if (enabled.length === 0) continue;
      const name = waits ? 'waiting' : 'enabled';
      lines.push(`static constexpr Shows ${name}[] = {${enabled.join(', ')}};`, `for (const Shows& item : ${name}) set_enabled(g_window, h[item.control], g_flags[item.flag]${waits ? ' && !download_active()' : ''}, ${options.primary});`);
    }
    for (const widget of live.filter(isPick)) lines.push(`show_option(h[${widget.control}], g_flags, of_${widget.name}, ${widget.node.options!.length});`);
  } else for (const widget of controls) {
    const { node, control, gone } = widget;
    if (gone) continue;
    if (isToggle(widget)) lines.push(`SendMessageW(h[${control}], BM_SETCHECK, g_flags[${flagIndex(ir, node.checked!)}], 0);`);
    if (isPick(widget)) lines.push(`show_option(h[${control}], g_flags, of_${widget.name}, ${node.options!.length});`);
    if (node.enabledBy !== undefined) {
      const waits = options.translated && node.disabledDuringDownload ? ' && !download_active()' : '';
      lines.push(`set_enabled(g_window, h[${control}], g_flags[${flagIndex(ir, node.enabledBy)}]${waits}, ${options.primary});`);
    }
  }
  const storing = saved.length > 0 && !options.held;
  const after = ['sync_flags();', ...(storing ? [shared ? 'save_and_tell();' : 'save_flags();'] : []), ...(options.shows ? ['layout();'] : [])];
  const fn = (head: string, body: string[]): string => `${head} {\n${body.map((line) => `  ${line}\n`).join('')}}\n`;
  const toggles = controls.filter((widget) => isToggle(widget) && !widget.gone);
  // A field being typed in, or marked wrong, is left as it is.
  const shown = fields.length === 0 ? [] : [`bool number_in(HWND field, int at, long* out) {
  char text[16];
  return ascii_of(field, text, static_cast<int>(sizeof(text))) && read_number(text, at, out);
}
void show_number(int control, int flag) {
  long typed = 0;
  if (GetFocus() == h[control] || g_flags[flag] || (number_in(h[control], flag, &typed) && typed == g_number[flag])) return;
  wchar_t digits[16];
  wsprintfW(digits, L"%ld", g_number[flag]);
  put_text(h[control], digits);
}
`];
  const taking = fields.length === 0 ? [] : [
    `// What is typed is taken on leaving the field or on Enter; only the message of a wrong one goes while typing.
void typed_number(int flag, HWND field) {
  long typed = 0;${waiting >= 0 ? '\n  if (GetFocus() == field) sync_flags();  // what is being typed counts as unsaved' : ''}
  if (!g_flags[flag] || !number_in(field, flag, &typed)) return;
  g_flags[flag] = false;
  sync_flags();${options.shows ? '\n  layout();' : ''}
}
void take_number(int flag, HWND field) {
  long typed = 0;
  const bool good = number_in(field, flag, &typed);
  g_flags[flag] = !good;
  if (good) g_number[flag] = typed;
  flags_changed();
}
`,
    fn('void take_focused_number()', ['const HWND focus = GetFocus();', ...(tabled
      ? ['for (const Shows& field : kFields)', '  if (focus == h[field.control]) take_number(field.flag, focus);']
      : fields.map((widget) => `if (focus == h[${widget.control}]) take_number(${flagIndex(ir, widget.node.number!)}, focus);`))]),
  ];
  // What is stored against what the window has, including a number still being typed.
  const kept = saved.filter(({ flag }) => !flag.number).map(({ i }) => `g_flags[${i}] != g_base[${i}]`);
  const typed = !shared ? '' : tabled && fields.length > 0
    ? `  for (const Shows& field : kFields) {\n    long typed = 0;\n    if (${fields.some((widget) => flags[flagIndex(ir, widget.node.number!)].save === undefined) ? 'g_kept[field.flag] && ' : ''}(number_in(h[field.control], field.flag, &typed) ? typed : g_number[field.flag]) != g_base_number[field.flag]) return true;\n  }\n`
    : fields.map((widget) => { const at = flagIndex(ir, widget.node.number!); return flags[at].save === undefined ? '' : `  {\n    long typed = 0;\n    if ((number_in(h[${widget.control}], ${at}, &typed) ? typed : g_number[${at}]) != g_base_number[${at}]) return true;\n  }\n`; }).join('');
  const compared = !shared || kept.length === 0 ? '' : tabled ? '  for (const unsigned short i : kHeld)\n    if (g_flags[i] != g_base[i]) return true;\n' : '';
  const unkept = shared && tabled && fields.some((widget) => flags[flagIndex(ir, widget.node.number!)].save === undefined);
  const retyped = shared && t > 0 ? `  for (int i = 0; i < ${t}; ++i)\n    if (g_text[i] != g_base_text[i]) return true;\n` : '';
  const answer = tabled ? (options.drafting ? 'g_picked != g_before' : 'false') : `${(shared && kept.join(' || ')) || 'false'}${options.drafting ? ' || g_picked != g_before' : ''}`;
  const differs = waiting < 0 ? [] : [`${unkept ? `constexpr bool g_kept[] = {${flags.map((flag) => flag.save !== undefined).join(', ')}};\n` : ''}bool differs() {
${typed}${compared}${retyped}  return ${answer};
}
`];
  const byTable = tabled && toggles.length > 0;
  const toggled = !byTable ? [] : [fn('void toggled(int id)', [
    `static constexpr struct { unsigned short id, flag;${radios ? ' bool radio;' : ''} } toggles[] = {${toggles.map((widget) => `{${options.idOf(widget)}, ${flagIndex(ir, widget.node.checked!)}${radios ? `, ${widget.node.kind === 'radio'}` : ''}}`).join(', ')}};`,
    'for (const auto& toggle : toggles) {',
    '  if (toggle.id != id) continue;',
    ...(radios ? ['  if (toggle.radio) choose_flag(toggle.flag);', '  else g_flags[toggle.flag] = IsDlgButtonChecked(g_window, id) == BST_CHECKED;'] : ['  g_flags[toggle.flag] = IsDlgButtonChecked(g_window, id) == BST_CHECKED;']),
    '  flags_changed();',
    '}',
  ])];
  // A stored text has one way in: typing, set_state() and the file dialogs.
  const keep = options.held ? [] : [shared ? 'save_and_tell();' : 'save_flags();'];
  const ways = t === 0 ? [] : [
    fn('void text_set(int at, const std::string& value)', ['if (g_text[at] == value) return;', 'g_text[at] = value;', 'sync_flags();', ...keep, ...(options.shows ? ['layout();'] : [])]),
  ];
  const typing = live.some((widget) => widget.node.kind === 'input' && texts.some((text) => text.id === widget.node.value))
    ? [fn('void text_typed(int at, HWND field, bool lines)', ['g_typing = field;', 'text_set(at, field_text(field, lines));', 'g_typing = nullptr;'])]
    : [];
  const shownTable = shownTexts.length > 0 ? [`constexpr TextShown kShown[] = {${shownTexts.join(', ')}};\n`] : [];
  const functions = [...(fieldTable ? [fieldTable] : []), ...shown, ...differs, ...shownTable, fn('void sync_flags()', lines), ...(changes ? [fn('void flags_changed()', after)] : []), ...ways, ...typing, ...toggled, ...taking].join('\n');

  const cases = (byTable ? [] : toggles).map((widget) => {
    const index = flagIndex(ir, widget.node.checked!);
    const take = widget.node.kind === 'radio' ? `choose_flag(${index});` : `g_flags[${index}] = IsDlgButtonChecked(window, ${options.idOf(widget)}) == BST_CHECKED;`;
    return `    case ${options.idOf(widget)}: if (HIWORD(wparam) == BN_CLICKED) { ${take} flags_changed(); } break;`;
  });

  // Also when the list closes: what it then shows is what was picked, whatever it passed over before.
  cases.push(...picks.map((widget) => `    case ${options.idOf(widget)}: if (HIWORD(wparam) == CBN_SELCHANGE || HIWORD(wparam) == CBN_CLOSEUP) { const int flag = picked_flag(${list(widget)}); if (flag >= 0 && !g_flags[flag]) { choose_flag(flag); flags_changed(); } } break;`));

  cases.push(...fields.map((widget) => {
    const index = flagIndex(ir, widget.node.number!);
    const field = `h[${widget.control}]`;
    return `    case ${options.idOf(widget)}: if (HIWORD(wparam) == EN_CHANGE) typed_number(${index}, ${field}); else if (HIWORD(wparam) == EN_KILLFOCUS) take_number(${index}, ${field}); break;`;
  }));

  return {
    numbers: fields.length > 0,
    commands: byTable ? ['if (lparam && HIWORD(wparam) == BN_CLICKED) toggled(LOWORD(wparam));'] : [],
    saves: shared,
    // Back to where each state starts, then what is stored: what was not saved is gone.
    reload: [...texts.map((state, i) => `g_text[${i}] = ${cppString(textOf(state.initial))};`), ...(tabled && n > 0 ? [`static constexpr bool kInitial[] = {${flags.map((flag) => flag.initial).join(', ')}};`, 'memcpy(g_flags, kInitial, sizeof(kInitial));'] : []), ...flags.flatMap((flag, i) => [...(tabled ? [] : [`g_flags[${i}] = ${flag.initial};`]), ...(fields.length > 0 && flag.number ? [`g_number[${i}] = ${flag.number.initial};`] : [])]), ...(stores ? ['load_flags();'] : []), ...(shared ? ['keep_base();'] : []), 'sync_flags();'],
    globals: [
      ...(n > 0 ? [`bool g_flags[${n}] = {${flags.map((flag) => flag.initial).join(', ')}};`] : []),
      ...(t > 0 ? [`std::string g_text[${t}] = {${texts.map((state) => cppString(textOf(state.initial))).join(', ')}};`, 'HWND g_typing;  // the field being typed in'] : []),
    ].join('\n'),
    // choose_flag() only where something calls it: the compiler warns about a function that nothing does.
    storage: (fields.length > 0 ? numberTables(ir) : '') + (chooses ? choiceTable(ir) : '') + tables + storage + sharing,
    functions,
    starts: [
      ...(stores ? ['load_flags();'] : []),
      ...(shared ? ['keep_base();', `forge_app::add_saved_hook([] {\n    refresh_saved();\n    sync_flags();${options.shows ? '\n    layout();' : ''}\n  });`] : []),
      'sync_flags();',
    ],
    cases,
  };
}

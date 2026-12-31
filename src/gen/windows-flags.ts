// What is on or off in a Windows window: the values of its check boxes and radios, what they enable and show, and the
// ones that are kept in the registry, under a key of the app's own.
import type { Ir } from '../ir/types.ts';
import { cppString } from './escape.ts';
import { choiceTable } from './choices.ts';
import { numberTables } from './numbers.ts';
import type { Widget } from './windows-layout.ts';

const wide = (text: string): string => `L${cppString(text)}`;

export const isToggle = (widget: Widget): boolean => widget.node.kind === 'checkbox' || widget.node.kind === 'radio';

export const isNumberField = (widget: Widget): boolean => widget.node.kind === 'input' && widget.node.number !== undefined;

export const flagIndex = (ir: Ir, id: string): number => ir.flags!.findIndex((flag) => flag.id === id);

// The choice a control is a radio of.
const choiceOf = (ir: Ir, widget: Widget | undefined): string | undefined =>
  widget?.node.kind === 'radio' ? ir.flags![flagIndex(ir, widget.node.checked!)].choice!.group : undefined;

// The arrow keys move among the radios of one choice: a group starts where one begins and where it ends.
export const startsGroup = (ir: Ir, controls: readonly Widget[], widget: Widget): boolean =>
  widget.control! > 0 && choiceOf(ir, widget) !== choiceOf(ir, controls[widget.control! - 1]);

export function usesFlags(controls: readonly Widget[], widgets: readonly Widget[]): boolean {
  return controls.some((widget) => isToggle(widget) || isNumberField(widget)) || widgets.some((widget) => widget.node.enabledBy !== undefined || widget.node.visibleBy !== undefined);
}

// `numbers`: the window has number fields.
export type FlagCode = { globals: string; storage: string; functions: string; starts: string[]; cases: string[]; numbers: boolean };

// `primary`: the C++ of the default button. `translated`: a download may also disable a control.
export function flagCode(ir: Ir, controls: readonly Widget[], options: { appId: string; primary: string; translated: boolean; shows: boolean; idOf: (widget: Widget) => string }): FlagCode {
  const flags = ir.flags!;
  const saved = flags.flatMap((flag, i) => (flag.save === undefined ? [] : [{ flag, i, name: wide(flag.save) }]));
  const fields = controls.filter((widget) => isNumberField(widget) && !widget.gone);
  const chosen = saved.filter(({ flag }) => flag.choice);
  const plain = saved.filter(({ flag }) => !flag.choice && !flag.number);
  // A window without the field neither reads nor changes its number.
  const numbers = fields.length > 0 ? saved.filter(({ flag }) => flag.number) : [];
  const radios = controls.some((widget) => widget.node.kind === 'radio');

  const storage = saved.length === 0 ? '' : `constexpr wchar_t kValues[] = ${wide(`Software\\${options.appId}\\values`)};

void load_flags() {
${plain.map(({ i, name }) => `  load_flag(kValues, ${name}, g_flags[${i}]);\n`).join('')}${chosen.map(({ flag, i, name }) => `  if (kept_value(kValues, ${name}, ${wide(flag.choice!.value)})) choose_flag(${i});\n`).join('')}${numbers.map(({ i, name }) => `  load_number(kValues, ${name}, g_min[${i}], g_max[${i}], g_number[${i}]);\n`).join('')}}

void save_flags() {
${plain.map(({ i, name }) => `  keep_flag(kValues, ${name}, g_flags[${i}]);\n`).join('')}${chosen.map(({ flag, i, name }) => `  if (g_flags[${i}]) keep_value(kValues, ${name}, ${wide(flag.choice!.value)});\n`).join('')}${numbers.map(({ i, name }) => `  keep_number(kValues, ${name}, g_number[${i}]);\n`).join('')}}
`;

  const lines: string[] = [];
  for (const widget of controls) {
    const { node, control, gone } = widget;
    if (gone) continue;
    if (isToggle(widget)) lines.push(`SendMessageW(h[${control}], BM_SETCHECK, g_flags[${flagIndex(ir, node.checked!)}], 0);`);
    if (node.enabledBy !== undefined) {
      const waits = options.translated && node.disabledDuringDownload ? ' && !download_active()' : '';
      lines.push(`set_enabled(g_window, h[${control}], g_flags[${flagIndex(ir, node.enabledBy)}]${waits}, ${options.primary});`);
    }
  }
  for (const widget of fields) lines.push(`show_number(${widget.control}, ${flagIndex(ir, widget.node.number!)});`);
  const after = ['sync_flags();', ...(saved.length > 0 ? ['save_flags();'] : []), ...(options.shows ? ['layout();'] : [])];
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
  long typed = 0;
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
    fn('void take_focused_number()', ['const HWND focus = GetFocus();', ...fields.map((widget) => `if (focus == h[${widget.control}]) take_number(${flagIndex(ir, widget.node.number!)}, focus);`)]),
  ];
  const changes = toggles.length > 0 || fields.length > 0;
  const functions = [...shown, fn('void sync_flags()', lines), ...(changes ? [fn('void flags_changed()', after)] : []), ...taking].join('\n');

  const cases = toggles.map((widget) => {
    const index = flagIndex(ir, widget.node.checked!);
    const take = widget.node.kind === 'radio' ? `choose_flag(${index});` : `g_flags[${index}] = IsDlgButtonChecked(window, ${options.idOf(widget)}) == BST_CHECKED;`;
    return `    case ${options.idOf(widget)}: if (HIWORD(wparam) == BN_CLICKED) { ${take} flags_changed(); } break;`;
  });

  cases.push(...fields.map((widget) => {
    const index = flagIndex(ir, widget.node.number!);
    const field = `h[${widget.control}]`;
    return `    case ${options.idOf(widget)}: if (HIWORD(wparam) == EN_CHANGE) typed_number(${index}, ${field}); else if (HIWORD(wparam) == EN_KILLFOCUS) take_number(${index}, ${field}); break;`;
  }));

  return {
    numbers: fields.length > 0,
    globals: `bool g_flags[${flags.length}] = {${flags.map((flag) => flag.initial).join(', ')}};`,
    // choose_flag() only where something calls it: the compiler warns about a function that nothing does.
    storage: (fields.length > 0 ? numberTables(ir) : '') + (radios || chosen.length > 0 ? choiceTable(ir) : '') + storage,
    functions,
    starts: [...(saved.length > 0 ? ['load_flags();'] : []), 'sync_flags();'],
    cases,
  };
}

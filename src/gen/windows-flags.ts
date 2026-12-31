// What is on or off in a Windows window: the values of its check boxes and radios, what they enable and show, and the
// ones that are kept in the registry, under a key of the app's own.
import type { Ir } from '../ir/types.ts';
import { cppString } from './escape.ts';
import { choiceTable } from './choices.ts';
import type { Widget } from './windows-layout.ts';

const wide = (text: string): string => `L${cppString(text)}`;

export const isToggle = (widget: Widget): boolean => widget.node.kind === 'checkbox' || widget.node.kind === 'radio';

export const flagIndex = (ir: Ir, id: string): number => ir.flags!.findIndex((flag) => flag.id === id);

// The choice a control is a radio of.
const choiceOf = (ir: Ir, widget: Widget | undefined): string | undefined =>
  widget?.node.kind === 'radio' ? ir.flags![flagIndex(ir, widget.node.checked!)].choice!.group : undefined;

// The arrow keys move among the radios of one choice: a group starts where one begins and where it ends.
export const startsGroup = (ir: Ir, controls: readonly Widget[], widget: Widget): boolean =>
  widget.control! > 0 && choiceOf(ir, widget) !== choiceOf(ir, controls[widget.control! - 1]);

export function usesFlags(controls: readonly Widget[], widgets: readonly Widget[]): boolean {
  return controls.some(isToggle) || widgets.some((widget) => widget.node.enabledBy !== undefined || widget.node.visibleBy !== undefined);
}

export type FlagCode = { globals: string; storage: string; functions: string; starts: string[]; cases: string[] };

// `primary`: the C++ of the default button. `translated`: a download may also disable a control.
export function flagCode(ir: Ir, controls: readonly Widget[], options: { appId: string; primary: string; translated: boolean; shows: boolean; idOf: (widget: Widget) => string }): FlagCode {
  const flags = ir.flags!;
  const saved = flags.flatMap((flag, i) => (flag.save === undefined ? [] : [{ flag, i, name: wide(flag.save) }]));
  const chosen = saved.filter(({ flag }) => flag.choice);
  const plain = saved.filter(({ flag }) => !flag.choice);
  const radios = controls.some((widget) => widget.node.kind === 'radio');

  const storage = saved.length === 0 ? '' : `constexpr wchar_t kValues[] = ${wide(`Software\\${options.appId}\\values`)};

void load_flags() {
${plain.map(({ i, name }) => `  load_flag(kValues, ${name}, g_flags[${i}]);\n`).join('')}${chosen.map(({ flag, i, name }) => `  if (kept_value(kValues, ${name}, ${wide(flag.choice!.value)})) choose_flag(${i});\n`).join('')}}

void save_flags() {
${plain.map(({ i, name }) => `  keep_flag(kValues, ${name}, g_flags[${i}]);\n`).join('')}${chosen.map(({ flag, i, name }) => `  if (g_flags[${i}]) keep_value(kValues, ${name}, ${wide(flag.choice!.value)});\n`).join('')}}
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
  const after = ['sync_flags();', ...(saved.length > 0 ? ['save_flags();'] : []), ...(options.shows ? ['layout();'] : [])];
  const fn = (head: string, body: string[]): string => `${head} {\n${body.map((line) => `  ${line}\n`).join('')}}\n`;
  const toggles = controls.filter((widget) => isToggle(widget) && !widget.gone);
  const functions = [fn('void sync_flags()', lines), ...(toggles.length > 0 ? [fn('void flags_changed()', after)] : [])].join('\n');

  const cases = toggles.map((widget) => {
    const index = flagIndex(ir, widget.node.checked!);
    const take = widget.node.kind === 'radio' ? `choose_flag(${index});` : `g_flags[${index}] = IsDlgButtonChecked(window, ${options.idOf(widget)}) == BST_CHECKED;`;
    return `    case ${options.idOf(widget)}: if (HIWORD(wparam) == BN_CLICKED) { ${take} flags_changed(); } break;`;
  });

  return {
    globals: `bool g_flags[${flags.length}] = {${flags.map((flag) => flag.initial).join(', ')}};`,
    // choose_flag() only where something calls it: the compiler warns about a function that nothing does.
    storage: (radios || chosen.length > 0 ? choiceTable(ir) : '') + storage,
    functions,
    starts: [...(saved.length > 0 ? ['load_flags();'] : []), 'sync_flags();'],
    cases,
  };
}

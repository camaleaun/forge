// export const windows: each one is generated like the app, from its own <window>, and then turned from a program
// into a function of the running one. It is built the first time, shown again afterwards, and keeps what is ticked
// in it until saveSettings().
import type { Ir, Node } from '../ir/types.ts';
import { textOf } from '../ir/text.ts';
import { cppString } from './escape.ts';
import { hasChoices } from './choices.ts';
import { hasNumbers } from './numbers.ts';
import { conditions } from './program.ts';

const nodesOf = (node: Node): Node[] => [node, ...node.children.flatMap(nodesOf)];

// The states a window of export const windows carries: the ones it uses, every value of a choice it uses, what a
// derived state is made of, and unsaved(). Every window reads, stores and compares its own, so the others would cost
// code in each of them.
export function windowFlags(ir: Ir, root: Node): Ir['flags'] {
  const flags = ir.flags ?? [];
  const byId = new Map(flags.map((flag) => [flag.id, flag]));
  const used = new Set<string>();
  const use = (id: string | undefined): void => {
    if (id === undefined || used.has(id)) return;
    used.add(id);
    const { choice, derived } = byId.get(id)!;
    if (choice) flags.filter((other) => other.choice?.group === choice.group).forEach((other) => use(other.id));
    if (derived) (derived.op === 'not' ? [derived.of] : derived.of).forEach(use);
  };
  const nodes = nodesOf(root);
  for (const node of nodes) [node.checked, node.enabledBy, node.visibleBy, node.number].forEach(use);
  const clicked = new Set(nodes.map((node) => node.on?.click));
  conditions(ir, ir.handlers.filter((handler) => clicked.has(handler.id))).forEach(use);
  // The selection of a table turns the flags of its choice on and off, wherever they are used from.
  for (const node of nodes) if (node.table?.group !== undefined) flags.filter((flag) => flag.choice?.group === node.table!.group).forEach((flag) => use(flag.id));
  // A language chosen in a window that saves is put back when the window is left without saving. That is written
  // with what saving needs, so a window with no saved state of its own keeps the ones of the app.
  const saves = nodes.some((node) => ir.handlers.find((handler) => handler.id === node.on?.click)?.effects.some((effect) => effect.op === 'save'));
  if (saves && nodes.some((node) => node.select && 'language' in node.select) && ![...used].some((id) => byId.get(id)!.save !== undefined)) {
    flags.filter((flag) => flag.save !== undefined).forEach((flag) => use(flag.id));
  }
  if (used.size > 0) flags.filter((flag) => flag.unsaved).forEach((flag) => use(flag.id));
  return used.size > 0 ? flags.filter((flag) => used.has(flag.id)) : undefined;
}

// The stored texts a window shows or changes, in the order its g_text numbers them.
export function savedTexts(ir: Ir, root: Node): Ir['states'] {
  const used = new Set<string | undefined>();
  for (const node of nodesOf(root)) {
    used.add(node.value).add(node.choose?.state);
    for (const binding of [node.content, node.count]) if (binding?.kind === 'state') used.add(binding.state);
    for (const effect of ir.handlers.find((handler) => handler.id === node.on?.click)?.effects ?? []) if (effect.op === 'set') used.add(effect.state);
  }
  return ir.states.filter((state) => state.save !== undefined && used.has(state.id));
}

// Each window keeps its own copy of the states. Before saving, it takes what is stored now and keeps what it changed
// itself (g_base is what it last read), so it never writes back an old copy; then the others read again.
// Stored texts, for a generator that has 'saved-text': `std::string g_text[K]`, numbered as savedTexts() lists them,
// holds what each field holds. load_flags() and save_flags() read and write it; sync_flags() puts it in the fields,
// writing only one whose text differs (or the caret jumps). Typing, set_state and the file dialogs update it and then
// call exactly "sync_flags();\n  save_flags();", which is rewritten here (and in a second window held until saved).
function sharingSaved(source: string, ir: Ir, flavor: 'macos' | 'linux', drafting: boolean): string {
  const flags = ir.flags ?? [];
  const n = flags.length;
  const t = savedTexts(ir, ir.root).length;
  const numbers = hasNumbers(ir);
  const each = (lines: string, count = n) => (count === 0 ? '' : `  for (int i = 0; i < ${count}; ++i) {\n${lines}  }\n`);
  const helpers = `
${n ? `bool g_base[${n}];\n` : ''}${t ? `std::string g_base_text[${t}];\n` : ''}${numbers ? `long g_base_number[${n}];\n` : ''}
void keep_base() {
${each(`    g_base[i] = g_flags[i];\n${numbers ? '    g_base_number[i] = g_number[i];\n' : ''}`)}${each('    g_base_text[i] = g_text[i];\n', t)}}

void refresh_saved() {
${n ? `  bool mine[${n}], before[${n}];\n` : ''}${t ? `  std::string mine_text[${t}], before_text[${t}];\n` : ''}${numbers ? `  long typed[${n}], old[${n}];\n` : ''}${each(`    mine[i] = g_flags[i];\n    g_flags[i] = before[i] = g_base[i];\n${numbers ? '    typed[i] = g_number[i];\n    g_number[i] = old[i] = g_base_number[i];\n' : ''}`)}${each('    mine_text[i] = g_text[i];\n    g_text[i] = before_text[i] = g_base_text[i];\n', t)}  load_flags();
  keep_base();
${each(`    if (mine[i] != before[i]) g_flags[i] = mine[i];\n${numbers ? '    if (typed[i] != old[i]) g_number[i] = typed[i];\n' : ''}`)}${each('    if (mine_text[i] != before_text[i]) g_text[i] = mine_text[i];\n', t)}${hasChoices(ir) ? each('    if (g_choice[i] != 0 && mine[i] && !before[i]) choose_flag(i);\n') : ''}}

void save_and_tell() {
  refresh_saved();
  save_flags();
  keep_base();
  forge_app::saved_changed();
}
`;
  const called = source
    .replace(/^( +)load_flags\(\);\n/gm, (line, indent: string) => `${line}${indent}keep_base();\n${indent}forge_app::add_saved_hook([] {\n${indent}  refresh_saved();\n${indent}  sync_flags();\n${indent}});\n`)
    .replaceAll('sync_flags();\n  save_flags();', 'sync_flags();\n  save_and_tell();');
  const end = called.indexOf('\n}\n', called.indexOf('void save_flags() {')) + 3;
  const whole = called.slice(0, end) + helpers + called.slice(end);
  const waiting = flags.findIndex((flag) => flag.unsaved);
  if (waiting < 0 || !drafting) return whole;
  // unsaved(): what is stored against what the window has, including a number still being typed.
  const kept = flags.map((flag, i) => [flag, i] as const).filter(([flag]) => flag.save !== undefined);
  const changed = [
    ...kept.filter(([flag]) => !flag.number).map(([, i]) => `g_flags[${i}] != g_base[${i}]`),
    ...Array.from({ length: t }, (_, i) => `g_text[${i}] != g_base_text[${i}]`),
  ].join(' || ') || 'false';
  const text = flavor === 'macos' ? 'field.first.stringValue.UTF8String' : 'gtk_editable_get_text(GTK_EDITABLE(field.first))';
  const typed = kept.some(([flag]) => flag.number)
    ? `  for (const auto& field : g_number_fields) {
    long typed = 0;
    if ((read_number(${text}, field.second, &typed) ? typed : g_number[field.second]) != g_base_number[field.second]) return true;
  }
`
    : '';
  const language = whole.includes('std::string g_before, g_picked;') ? ' || g_picked != g_before' : '';
  const differs = `\nbool differs() {\n${typed}  return ${changed}${language};\n}\n`;
  const at = whole.indexOf('\nvoid save_and_tell() {');
  return (whole.slice(0, at) + differs + whole.slice(at)).replace('void sync_flags() {\n', `bool differs();\n\nvoid sync_flags() {\n  g_flags[${waiting}] = differs();\n`);
}

// Where the windows hear that something was stored.
const SAVED_HOOKS = `namespace {
std::vector<void (*)()> g_saved_hooks;
}  // namespace

void forge_app::add_saved_hook(void (*hook)()) { g_saved_hooks.push_back(hook); }
void forge_app::saved_changed() {
  for (const auto hook : g_saved_hooks) hook();
}

`;

const pascal = (name: string): string => name[0].toUpperCase() + name.slice(1);
const saves = (ir: Ir): boolean => ir.flags?.some((flag) => flag.save !== undefined) === true || savedTexts(ir, ir.root).length > 0;
const effects = (ir: Ir) => ir.handlers.flatMap((handler) => handler.effects);

// The members of a Surface for openWindow, closeWindow and saveSettings. `own` is the window the surface belongs to.
export function withWindowMembers(source: string, ir: Ir, flavor: 'macos' | 'linux', own?: string): string {
  if (!ir.windows) return source;
  const mac = flavor === 'macos';
  const used = new Set(effects(ir).map((effect) => effect.op));
  const open = ir.windows.map(({ name }) => `if (std::strcmp(name, "${name}") == 0) open_window_${name}();`).join(' else ');
  const saving = own !== undefined && used.has('save') && saves(ir);
  // A number still being typed is taken before saving; one that is wrong keeps the window, so that it is seen.
  const checked = saving && hasNumbers(ir);
  const end = mac ? '[g_shown close];' : 'gtk_window_close(GTK_WINDOW(g_shown));';
  const later = mac
    ? '    dispatch_async(dispatch_get_main_queue(), ^{ g_refused = false; });\n'
    : '    g_idle_add(+[](gpointer) -> gboolean { g_refused = false; return G_SOURCE_REMOVE; }, nullptr);\n';
  const save = checked
    ? `  void save_settings() override {\n    ${mac ? '[g_shown makeFirstResponder:nil];' : 'gtk_window_set_focus(GTK_WINDOW(g_shown), nullptr);'}\n    g_refused = wrong_number();\n${later}    if (!g_refused) save_and_tell();\n  }\n`
    : '  void save_settings() override { save_and_tell(); }\n';
  const members = [
    used.has('window') && `  void open_window(const char* name) override { ${open} }\n`,
    own !== undefined && used.has('close') && (checked ? `  void close_window() override {\n    if (!g_refused) ${end}\n  }\n` : `  void close_window() override { ${end} }\n`),
    saving && save,
  ].filter(Boolean).join('');
  // A language applies at once; in a window that keeps its changes, closing without saving puts the old one back.
  const drafting = saving && source.includes('choose_language(');
  const draft = drafting
    ? 'std::string g_before, g_picked;  // the language when the window opened, and the one chosen in it\nvoid sync_flags();\nvoid drop_language() {\n  if (g_picked == g_before) return;\n  g_picked = g_before;\n  choose_language(g_before);\n}\n'
    : '';
  const before = own === undefined ? '' : `${mac ? 'NSWindow* g_shown = nil;' : 'GtkWidget* g_shown = nullptr;'}\n${saving ? 'void save_and_tell();\n' : ''}${checked ? 'bool g_refused = false;\nbool wrong_number();\n' : ''}${draft}\n`;
  let out = source
    .replace(/\nclass (Cocoa|Gtk)Surface /, (line) => `\n${before}${line}`)
    .replace('\n private:', `${members}\n private:`)
    .replace('#include "forge_app.hpp"\n', '#include "forge_app.hpp"\n#include <cstring>\n');
  if (drafting) {
    out = out
      .replace(/^( +)choose_language\((?!g_before\))(.*)\);$/gm, (_, indent: string, value: string) => `${indent}g_picked = ${value};\n${indent}choose_language(g_picked);\n${indent}sync_flags();`)
      .replace(/save_and_tell\(\);(?= \}\n|\n  \})/, 'save_and_tell();\n    g_before = g_picked;');
  }
  // Another window that stores something calls the hooks, whether or not this one has anything stored.
  const stored = [...(ir.flags ?? []), ...ir.states].some((made) => made.save !== undefined);
  if (own === undefined && stored) out = out.replace('int forge_app::run_ui(', `${SAVED_HOOKS}int forge_app::run_ui(`);
  if (!saves(ir)) return out;
  out = sharingSaved(out, ir, flavor, own !== undefined);
  if (checked) {
    const at = out.indexOf('\nvoid save_and_tell() {');
    out = `${out.slice(0, at)}\nbool wrong_number() {\n  for (const auto& field : g_number_fields) {\n    if (g_flags[field.second]) return true;\n  }\n  return false;\n}\n${out.slice(at)}`;
  }
  return out;
}

// Closing the main window ends the app, whatever else is open.
export function endingWithMain(source: string, ir: Ir, flavor: 'macos' | 'linux'): string {
  if (!ir.windows) return source;
  return flavor === 'macos'
    ? source.replace('    [window center];\n', '    [window center];\n    [[NSNotificationCenter defaultCenter] addObserverForName:NSWindowWillCloseNotification object:window queue:nil usingBlock:^(NSNotification*) { [NSApp terminate:nil]; }];\n')
    : source.replace('  gtk_window_present(GTK_WINDOW(window));\n}', '  g_signal_connect(window, "destroy", G_CALLBACK(+[](GtkWidget*, gpointer) { g_application_quit(g_application_get_default()); }), nullptr);\n  gtk_window_present(GTK_WINDOW(window));\n}');
}

// What is read again when a window that was closed comes back: the changes it did not save are gone. A generator that
// has 'table' defines reset_tables(), which selects in each table the row of `picked`, or none.
function reload(ir: Ir, indent: string): string {
  const starts = (ir.flags ?? []).flatMap((flag, i) => [`g_flags[${i}] = ${flag.initial};`, ...(flag.number ? [`g_number[${i}] = ${flag.number.initial};`] : [])]);
  const texts = savedTexts(ir, ir.root).map((state, i) => `g_text[${i}] = ${cppString(textOf(state.initial))};`);
  const tables = nodesOf(ir.root).some((node) => node.table?.group !== undefined);
  return [...starts, ...texts, saves(ir) && 'load_flags();', saves(ir) && 'keep_base();', tables && 'reset_tables();', (ir.flags || texts.length > 0) && 'sync_flags();'].filter(Boolean).map((line) => `${indent}${line}\n`).join('');
}

const heldUntilSaved = (source: string): string => source.replaceAll('sync_flags();\n  save_and_tell();', 'sync_flags();');

export function asMacWindow(source: string, ir: Ir, name: string): string {
  return heldUntilSaved(source)
    .replace(/int forge_app::run_ui\(int(?: argc)?, char\*\*(?: argv)?\) \{\n(?:  \(void\)argc;\n)?(?:  \(void\)argv;\n)?/,
      // A function: a "$&" in a stored text is not the replacement pattern.
      () => `void forge_app::open_window_${name}() {\n${source.includes('g_picked') ? '  if (!g_shown || ![g_shown isVisible]) g_before = g_picked = stored_language();\n' : ''}  if (g_shown) {\n    if (![g_shown isVisible]) {\n${hasNumbers(ir) ? '      [g_shown makeFirstResponder:nil];\n' : ''}${reload(ir, '      ')}    }\n    [g_shown makeKeyAndOrderFront:nil];\n    return;\n  }\n`)
    .replace(/ *NSApplication\* app = \[NSApplication sharedApplication\];\n[\s\S]*?\[app setMainMenu:menubar\];\n/, '    static ForgeTarget* target;  // controls do not keep their target\n    target = [[ForgeTarget alloc] init];\n')
    .replace('    [window center];\n', `    [window center];\n    [window setReleasedWhenClosed:NO];\n    g_shown = window;\n${source.includes('g_picked') ? '    [[NSNotificationCenter defaultCenter] addObserverForName:NSWindowWillCloseNotification object:window queue:nil usingBlock:^(NSNotification*) { drop_language(); }];\n' : ''}`)
    .replace('    [app activateIgnoringOtherApps:YES];\n    [app run];\n', '')
    .replace('    start_gui_language();\n', '')
    .replace('set_refresh_hook(', 'add_refresh_hook(')
    .replace(/  return 0;\n\}\n(?![\s\S]*  return 0;\n\}\n)/, '}\n')
    .replace(/\bForge(Target|Box|Link|Number)\b/g, `Forge${pascal(name)}$1`);
}

export function asLinuxWindow(source: string, ir: Ir, name: string): string {
  const run = source.indexOf('int forge_app::run_ui(');
  const body = source.slice(run);
  const end = body.indexOf('\n}\n') + 3;
  // With translations the states start in run_ui: they start here now.
  const starting = /start_gui_language\(\);\n([\s\S]*?) *GtkApplication\* app/.exec(body)?.[1] ?? '';
  const hook = body.includes('set_refresh_hook(') ? '  add_refresh_hook([] { g_surface.refresh_all(); });\n' : '';
  const open = `void forge_app::open_window_${name}() {
${source.includes('g_picked') ? '  if (!g_shown || !gtk_widget_get_visible(g_shown)) g_before = g_picked = stored_language();\n' : ''}  if (g_shown) {
    if (!gtk_widget_get_visible(g_shown)) {
${hasNumbers(ir) ? '      gtk_window_set_focus(GTK_WINDOW(g_shown), nullptr);\n' : ''}${reload(ir, '      ')}    }
    gtk_window_present(GTK_WINDOW(g_shown));
    return;
  }
${hook}${starting}  activate(GTK_APPLICATION(g_application_get_default()), nullptr);
}
`;
  return heldUntilSaved(source.slice(0, run) + open + body.slice(end))
    .replace(/(  gtk_window_set_default_size\(GTK_WINDOW\(window\), [^\n]*\n)/, `$1  g_shown = window;\n  gtk_window_set_hide_on_close(GTK_WINDOW(window), TRUE);\n${source.includes('g_picked') ? '  g_signal_connect(window, "hide", G_CALLBACK(+[](GtkWidget*, gpointer) { drop_language(); }), nullptr);\n' : ''}`);
}

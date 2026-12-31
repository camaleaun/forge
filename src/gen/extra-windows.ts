// export const windows: each one is generated like the app, from its own <window>, and then turned from a program
// into a function of the running one. It is built the first time, shown again afterwards, and keeps what is ticked
// in it until saveSettings().
import type { Ir } from '../ir/types.ts';

const pascal = (name: string): string => name[0].toUpperCase() + name.slice(1);
const saves = (ir: Ir): boolean => ir.flags?.some((flag) => flag.save !== undefined) === true;
const effects = (ir: Ir) => ir.handlers.flatMap((handler) => handler.effects);

// The members of a Surface for openWindow, closeWindow and saveSettings. `own` is the window the surface belongs to.
export function withWindowMembers(source: string, ir: Ir, flavor: 'macos' | 'linux', own?: string): string {
  if (!ir.windows) return source;
  const mac = flavor === 'macos';
  const used = new Set(effects(ir).map((effect) => effect.op));
  const open = ir.windows.map(({ name }) => `if (std::strcmp(name, "${name}") == 0) open_window_${name}();`).join(' else ');
  const members = [
    used.has('window') && `  void open_window(const char* name) override { ${open} }\n`,
    own !== undefined && used.has('close') && `  void close_window() override { ${mac ? '[g_shown close];' : 'gtk_window_close(GTK_WINDOW(g_shown));'} }\n`,
    own !== undefined && used.has('save') && saves(ir) && '  void save_settings() override { save_flags(); }\n',
  ].filter(Boolean).join('');
  const before = own === undefined ? '' : `${mac ? 'NSWindow* g_shown = nil;' : 'GtkWidget* g_shown = nullptr;'}\n${saves(ir) ? 'void save_flags();\n' : ''}\n`;
  return source
    .replace(/\nclass (Cocoa|Gtk)Surface /, (line) => `\n${before}${line}`)
    .replace('\n private:', `${members}\n private:`)
    .replace('#include "forge_app.hpp"\n', '#include "forge_app.hpp"\n#include <cstring>\n');
}

// Closing the main window ends the app, whatever else is open.
export function endingWithMain(source: string, ir: Ir, flavor: 'macos' | 'linux'): string {
  if (!ir.windows) return source;
  return flavor === 'macos'
    ? source.replace('    [window center];\n', '    [window center];\n    [[NSNotificationCenter defaultCenter] addObserverForName:NSWindowWillCloseNotification object:window queue:nil usingBlock:^(NSNotification*) { [NSApp terminate:nil]; }];\n')
    : source.replace('  gtk_window_present(GTK_WINDOW(window));\n}', '  g_signal_connect(window, "destroy", G_CALLBACK(+[](GtkWidget*, gpointer) { g_application_quit(g_application_get_default()); }), nullptr);\n  gtk_window_present(GTK_WINDOW(window));\n}');
}

// What is read again when a window that was closed comes back: the changes it did not save are gone.
function reload(ir: Ir, indent: string): string {
  const starts = (ir.flags ?? []).flatMap((flag, i) => [`g_flags[${i}] = ${flag.initial};`, ...(flag.number ? [`g_number[${i}] = ${flag.number.initial};`] : [])]);
  return [...starts, saves(ir) && 'load_flags();', ir.flags && 'sync_flags();'].filter(Boolean).map((line) => `${indent}${line}\n`).join('');
}

const heldUntilSaved = (source: string): string => source.replaceAll('sync_flags();\n  save_flags();', 'sync_flags();');

export function asMacWindow(source: string, ir: Ir, name: string): string {
  return heldUntilSaved(source)
    .replace(/int forge_app::run_ui\(int(?: argc)?, char\*\*(?: argv)?\) \{\n(?:  \(void\)argc;\n)?(?:  \(void\)argv;\n)?/,
      `void forge_app::open_window_${name}() {\n  if (g_shown) {\n    if (![g_shown isVisible]) {\n${reload(ir, '      ')}    }\n    [g_shown makeKeyAndOrderFront:nil];\n    return;\n  }\n`)
    .replace(/ *NSApplication\* app = \[NSApplication sharedApplication\];\n[\s\S]*?\[app setMainMenu:menubar\];\n/, '    static ForgeTarget* target;  // controls do not keep their target\n    target = [[ForgeTarget alloc] init];\n')
    .replace('    [window center];\n', '    [window center];\n    [window setReleasedWhenClosed:NO];\n    g_shown = window;\n')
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
  if (g_shown) {
    if (!gtk_widget_get_visible(g_shown)) {
${reload(ir, '      ')}    }
    gtk_window_present(GTK_WINDOW(g_shown));
    return;
  }
${hook}${starting}  activate(GTK_APPLICATION(g_application_get_default()), nullptr);
}
`;
  return heldUntilSaved(source.slice(0, run) + open + body.slice(end))
    .replace(/(  gtk_window_set_default_size\(GTK_WINDOW\(window\), [^\n]*\n)/, '$1  g_shown = window;\n  gtk_window_set_hide_on_close(GTK_WINDOW(window), TRUE);\n');
}

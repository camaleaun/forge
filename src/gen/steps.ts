
// What the native generators need to know about <steps> and the navigation effects of an app.
import { textOf } from '../ir/text.ts';
import { plainText } from '../i18n/mnemonic.ts';
import { textExpr } from './text-cpp.ts';
import { savedTexts } from './extra-windows.ts';
import { cppString } from './escape.ts';
import type { Ir, Node, TextValue } from '../ir/types.ts';
export type Navigation = { next: boolean; back: boolean; step: boolean; quit: boolean; open: boolean; finish: boolean; openApp: boolean; install: boolean; uninstall: boolean };

// Whether any <step> has a title of its own: then each screen has one, its own or the window's.
export function hasStepTitles(ir: Ir): boolean {
  const titled = (node: Ir['root']): boolean => (node.kind === 'step' && node.title !== undefined) || node.children.some(titled);
  return titled(ir.root);
}

export function screenTitle(ir: Ir, step: { title?: TextValue }): TextValue {
  return step.title ?? ir.root.title ?? { kind: 'literal', value: ir.app.displayName ?? ir.app.name };
}

// The <step> ids of one window, in order: the app's, unless another is given.
export function stepIds(ir: Ir, window: Node = ir.root): string[] {
  const ids: string[] = [];
  const visit = (node: Node): void => {
    if (node.kind === 'step') ids.push(node.id);
    node.children.forEach(visit);
  };
  visit(window);
  return ids;
}

// Only the navigation the handlers use is declared, so an app without it carries no extra code.
export function navigationUsed(ir: Ir): Navigation {
  const used: Navigation = { next: false, back: false, step: false, quit: false, open: false, finish: false, openApp: false, install: false, uninstall: false };
  for (const effect of ir.handlers.flatMap((handler) => handler.effects)) {
    if (effect.op === 'quit') used.quit = true;
    else if (effect.op === 'open') used.open = true;
    else if (effect.op === 'finish') used.finish = true;
    else if (effect.op === 'open-app') used.openApp = true;
    else if (effect.op === 'install') used.install = true;
    else if (effect.op === 'uninstall') used.uninstall = true;
    else if (effect.op === 'go') {
      if (effect.to === 'next') used.next = true;
      else if (effect.to === 'back') used.back = true;
      else used.step = true;
    }
  }
  return used;
}

function hasButton(ir: Ir, flag: 'primary' | 'cancel'): boolean {
  const visit = (node: Node): boolean => node[flag] === true || node.children.some(visit);
  return visit(ir.root);
}

// The members a Surface class gets when the app has <steps>, a quit effect or a cancel button: the pages (one view
// per step, with the window size of the screen and its primary and cancel buttons), the navigation the handlers use,
// and on every switch the window resize and the keys (Enter and Escape belong to the buttons of the visible screen).
export function stepMembers(ir: Ir, flavor: 'macos' | 'linux'): string {
  const used = navigationUsed(ir);
  const hasSteps = stepIds(ir).length > 0;
  const mac = flavor === 'macos';
  const hasCancel = hasButton(ir, 'cancel');
  const view = mac ? 'NSView*' : 'GtkWidget*';
  const button = mac ? 'NSButton*' : 'GtkWidget*';
  const window = mac ? 'NSWindow*' : 'GtkWidget*';
  const quit = mac ? '[NSApp terminate:nil];' : 'g_application_quit(g_application_get_default());';
  const hide = mac ? '[steps_[i].view setHidden:i != index];' : 'gtk_widget_set_visible(steps_[i].view, i == index);';
  const keys = mac
    ? `[steps_[i].primary setKeyEquivalent:i == index ? @"\\r" : @""];
      [steps_[i].cancel setKeyEquivalent:i == index ? @"\\033" : @""];`
    : '';
  const resize = mac
    ? '[window_ setContentSize:NSMakeSize(steps_[index].width, steps_[index].height)];'
    : `gtk_window_set_default_size(GTK_WINDOW(window_), steps_[index].width, steps_[index].height);
    gtk_widget_set_size_request(gtk_window_get_child(GTK_WINDOW(window_)), steps_[index].width, steps_[index].height);
    gtk_window_set_default_widget(GTK_WINDOW(window_), steps_[index].primary);
    if (steps_[index].primary) gtk_widget_grab_focus(steps_[index].primary);  // a focused button would take Enter itself${hasCancel ? '\n    cancel_ = steps_[index].cancel;' : ''}`;
  const titled = hasStepTitles(ir);
  const retitle = mac ? '[window_ setTitle:[NSString stringWithUTF8String:steps_[current_].title.c_str()]];' : 'gtk_window_set_title(GTK_WINDOW(window_), steps_[current_].title.c_str());';
  const members: string[] = [];
  if (hasSteps) {
    members.push(`  // <steps>: one page per screen; showing one hides the others and sizes the window to it.
  void add_step(${view} page, int width, int height, ${button} primary, ${button} cancel) { steps_.push_back({page, width, height, primary, cancel}); }
  void start_steps(${window} window) {
    window_ = window;
    show(0);
  }`);
  }
  if (titled) {
    members.push(`  // The title of a screen, which the window takes while it shows that screen.
  void page_title(${view} page, const std::string& title) {
    for (std::size_t i = 0; i < steps_.size(); ++i) {
      if (steps_[i].view != page) continue;
      steps_[i].title = title;
      if (window_ && i == current_) ${retitle}
    }
  }`);
  }
  if (!mac && hasCancel) {
    members.push(`  // Escape: presses the cancel button of the visible screen (if it can be pressed).
  void set_cancel(GtkWidget* button) { cancel_ = button; }
  bool press_cancel() {
    if (!cancel_ || !gtk_widget_is_sensitive(cancel_)) return false;
    gtk_widget_activate(cancel_);
    return true;
  }`);
  }
  // The handlers are shared by the app's windows: one without <steps> has nothing to move between.
  if (hasSteps && used.next) members.push('  void go_next() override { show(current_ + 1 < steps_.size() ? current_ + 1 : current_); }');
  if (hasSteps && used.back) members.push('  void go_back() override { show(current_ > 0 ? current_ - 1 : 0); }');
  if (hasSteps && used.step) members.push('  void go_step(StepId id) override { show(static_cast<std::size_t>(id)); }');
  if (used.quit) members.push(`  void quit() override { ${quit} }`);
  if (used.open) {
    const open = mac ? '[[NSWorkspace sharedWorkspace] openURL:[NSURL URLWithString:[NSString stringWithUTF8String:url]]];' : 'g_app_info_launch_default_for_uri(url, nullptr, nullptr);';
    members.push(`  void open_url(const char* url) override { ${open} }`);
  }
  if (members.length === 0) return '';
  const fields: string[] = [];
  if (hasSteps) {
    fields.push(`  struct Step {
    ${view} view;
    int width;
    int height;
    ${button} primary;
    ${button} cancel;${titled ? '\n    std::string title{};' : ''}
  };
  void show(std::size_t index) {
    if (index >= steps_.size()) return;
    current_ = index;
    for (std::size_t i = 0; i < steps_.size(); ++i) {
      ${hide}${keys ? `\n      ${keys}` : ''}
    }
    ${resize}${titled ? `\n    ${retitle}` : ''}
  }
  std::vector<Step> steps_;
  std::size_t current_ = 0;
  ${window} window_ = nullptr;`);
  }
  if (!mac && hasCancel) fields.push('  GtkWidget* cancel_ = nullptr;');
  return `\n${members.join('\n')}\n${fields.length > 0 ? ` private:\n${fields.join('\n')}\n` : ''}`;
}

function hasWaitingButton(ir: Ir): boolean {
  const visit = (node: Node): boolean => node.disabledDuringDownload === true || node.children.some(visit);
  return visit(ir.root);
}

// A button with waitsForDownload follows the same signal as the download bar: the surface refreshes it with the texts.
function withWaitingButtons(source: string, flavor: 'macos' | 'linux'): string {
  const mac = flavor === 'macos';
  const button = mac ? 'NSButton*' : 'GtkWidget*';
  const state = mac ? '[button setEnabled:!downloading]' : 'gtk_widget_set_sensitive(button, !downloading)';
  const bars = mac ? 'std::vector<NSProgressIndicator*> bars_;\n' : 'std::vector<GtkWidget*> bars_;\n';
  const loop = mac
    ? '      if (downloading) [bar setDoubleValue:download_progress("")];\n    }\n'
    : '      if (downloading) gtk_progress_bar_set_fraction(GTK_PROGRESS_BAR(bar), download_progress(""));\n    }\n';
  const anchor = mac ? '  void bind_download(NSProgressIndicator* bar) { bars_.push_back(bar); }\n' : '  void add_download_bar(GtkWidget* bar) { bars_.push_back(bar); }\n';
  return source
    .replace(anchor, `${anchor}  // A button that waits for the download: disabled while a language pack is being fetched.\n  void bind_download_button(${button} button) { waiting_.push_back(button); }\n`)
    .replace(loop, `${loop}    for (${button} button : waiting_) ${state};\n`)
    .replace(`  ${bars}`, `  ${bars}  std::vector<${button}> waiting_;\n`);
}

export function hasView(ir: Ir, when: NonNullable<Node['when']>): boolean {
  const visit = (node: Node): boolean => node.when === when || node.children.some(visit);
  return visit(ir.root);
}

// when="language-failed" and when="language-downloading": shown or hidden with the texts.
function withViews(source: string, flavor: 'macos' | 'linux', when: NonNullable<Node['when']>): string {
  const mac = flavor === 'macos';
  const [name, list, condition] = when === 'language-failed' ? ['failed', 'failed_', 'download_failed()'] : ['downloading', 'fetching_', 'download_active()'];
  const view = mac ? 'NSView*' : 'GtkWidget*';
  const show = mac ? `[view setHidden:!shown]` : 'gtk_widget_set_visible(view, shown)';
  const anchor = mac ? '  void bind_download(NSProgressIndicator* bar) { bars_.push_back(bar); }\n' : '  void add_download_bar(GtkWidget* bar) { bars_.push_back(bar); }\n';
  const loop = mac
    ? '      if (downloading) [bar setDoubleValue:download_progress("")];\n    }\n'
    : '      if (downloading) gtk_progress_bar_set_fraction(GTK_PROGRESS_BAR(bar), download_progress(""));\n    }\n';
  const bars = mac ? '  std::vector<NSProgressIndicator*> bars_;\n' : '  std::vector<GtkWidget*> bars_;\n';
  return source
    .replace(anchor, `${anchor}  void add_${name}_view(${view} view) { ${list}.push_back(view); }\n`)
    .replace(loop, `${loop}    for (${view} view : ${list}) {\n      const bool shown = ${condition};\n      ${show};\n    }\n`)
    .replace(bars, `${bars}  std::vector<${view}> ${list};\n`);
}

// Puts the members in the Surface class: before its first private section.
// In an app with language packs the title of a screen is a bound text like any other.
function withPageTitles(source: string, flavor: 'macos' | 'linux'): string {
  const show = flavor === 'macos' ? 'page_title((NSView*)bound.object, value.UTF8String);' : 'page_title(bound.object, value);';
  // An app with one language includes nothing that brings std::string in.
  return source.replace('#include "forge_app.hpp"\n', '#include <string>\n\n#include "forge_app.hpp"\n').replace('enum class Kind { ', 'enum class Kind { Page, ').replace(/^( +)case Kind::Window: /m, (line, indent: string) => `${indent}case Kind::Page: ${show} break;\n${line}`);
}

export function withStepMembers(source: string, ir: Ir, flavor: 'macos' | 'linux'): string {
  const members = stepMembers(ir, flavor);
  const withMembers = members === '' ? source : source.replace('\n private:', `${members}\n private:`);
  const titled = hasStepTitles(ir) ? withPageTitles(withMembers, flavor) : withMembers;
  const withButtons = hasWaitingButton(ir) ? withWaitingButtons(titled, flavor) : titled;
  return (['language-failed', 'language-downloading'] as const).reduce((ui, when) => (hasView(ir, when) ? withViews(ui, flavor, when) : ui), withButtons);
}

type Asked = NonNullable<Node['confirmClose']>;

// macOS: the close button, Cmd+Q and Cancel ask first, and No is the default.
function askingMac(source: string, asked: Asked, words: (value: TextValue) => string): string {
  return source
    .replace('@implementation ForgeTarget\n', `namespace {

bool g_leaving = false;

bool may_leave() {
  if (g_leaving || g_answer != SetupAnswer::Cancel) return true;
  NSAlert* alert = [[NSAlert alloc] init];
  [alert setMessageText:[NSString stringWithUTF8String:${words(asked.text)}]];
  [alert addButtonWithTitle:[NSString stringWithUTF8String:${words(asked.no)}]];
  [alert addButtonWithTitle:[NSString stringWithUTF8String:${words(asked.yes)}]];
  g_leaving = [alert runModal] == NSAlertSecondButtonReturn;
  return g_leaving;
}

}  // namespace

@implementation ForgeTarget
- (BOOL)windowShouldClose:(NSWindow*)window {
  return may_leave();
}
`)
    .replace('    [window center];\n', '    [window center];\n    [window setDelegate:target];\n')
    .replace('@interface ForgeTarget : NSObject <NSApplicationDelegate>', '@interface ForgeTarget : NSObject <NSApplicationDelegate, NSWindowDelegate>');
}

// GTK: closing is held while a small window of our own asks (GtkAlertDialog needs a newer GTK).
function askingLinux(source: string, asked: Asked, words: (value: TextValue) => string): string {
  return source
    .replace('\nGtkSurface g_surface;\n', `\nGtkSurface g_surface;

bool g_leaving = false;
GtkWidget* g_question = nullptr;

void on_leave_yes(GtkButton*, gpointer) {
  g_leaving = true;
  g_application_quit(g_application_get_default());
}

void on_leave_no(GtkButton*, gpointer) {
  GtkWidget* question = g_question;
  g_question = nullptr;  // before destroying: the window may outlive this call
  gtk_window_destroy(GTK_WINDOW(question));
}

gboolean on_question_closed(GtkWindow*, gpointer) {
  g_question = nullptr;
  return FALSE;
}

gboolean on_question_key(GtkEventControllerKey*, guint keyval, guint, GdkModifierType, gpointer) {
  if (keyval != GDK_KEY_Escape) return FALSE;
  on_leave_no(nullptr, nullptr);
  return TRUE;
}

gboolean may_leave(GtkWindow* window, gpointer) {
  if (g_leaving || g_answer != SetupAnswer::Cancel) return FALSE;
  if (g_question) return TRUE;
  g_question = gtk_window_new();
  g_signal_connect(g_question, "close-request", G_CALLBACK(on_question_closed), nullptr);
  gtk_window_set_transient_for(GTK_WINDOW(g_question), window);
  gtk_window_set_modal(GTK_WINDOW(g_question), TRUE);
  gtk_window_set_resizable(GTK_WINDOW(g_question), FALSE);
  gtk_window_set_title(GTK_WINDOW(g_question), gtk_window_get_title(window));
  GtkWidget* box = gtk_box_new(GTK_ORIENTATION_VERTICAL, 18);
  gtk_widget_set_margin_top(box, 18);
  gtk_widget_set_margin_bottom(box, 18);
  gtk_widget_set_margin_start(box, 18);
  gtk_widget_set_margin_end(box, 18);
  GtkWidget* label = gtk_label_new(${words(asked.text)});
  gtk_label_set_wrap(GTK_LABEL(label), TRUE);
  gtk_label_set_max_width_chars(GTK_LABEL(label), 48);
  gtk_box_append(GTK_BOX(box), label);
  GtkWidget* row = gtk_box_new(GTK_ORIENTATION_HORIZONTAL, 8);
  gtk_widget_set_halign(row, GTK_ALIGN_END);
  GtkWidget* yes = gtk_button_new_with_label(${words(asked.yes)});
  GtkWidget* no = gtk_button_new_with_label(${words(asked.no)});
  g_signal_connect(yes, "clicked", G_CALLBACK(on_leave_yes), nullptr);
  g_signal_connect(no, "clicked", G_CALLBACK(on_leave_no), nullptr);
  gtk_box_append(GTK_BOX(row), yes);
  gtk_box_append(GTK_BOX(row), no);
  gtk_box_append(GTK_BOX(box), row);
  gtk_window_set_child(GTK_WINDOW(g_question), box);
  GtkEventController* keys = gtk_event_controller_key_new();
  g_signal_connect(keys, "key-pressed", G_CALLBACK(on_question_key), nullptr);
  gtk_widget_add_controller(g_question, keys);
  gtk_window_set_default_widget(GTK_WINDOW(g_question), no);
  gtk_window_present(GTK_WINDOW(g_question));
  gtk_widget_grab_focus(no);
  return TRUE;
}
`)
    // Cancel and Ctrl+Q close the window, so that both ask.
    .replace('void quit() override { g_application_quit(g_application_get_default()); }', 'void quit() override { gtk_window_close(GTK_WINDOW(window_)); }')
    .replace('{ g_application_quit(G_APPLICATION(app)); }', '{ gtk_window_close(gtk_application_get_active_window(GTK_APPLICATION(app))); }')
    .replace('  gtk_window_present(GTK_WINDOW(window));\n}', '  g_signal_connect(window, "close-request", G_CALLBACK(may_leave), nullptr);\n  gtk_window_present(GTK_WINDOW(window));\n}');
}

// Turns the window of an app into the one of its setup screens: run_setup_screens() in place of run_ui(), which
// returns how the person left it. Leaving it saves no language.
export function asSetupScreens(source: string, ir: Ir, flavor: 'macos' | 'linux', appId: string, translated: boolean): string {
  const mac = flavor === 'macos';
  const used = navigationUsed(ir);
  const leave = mac ? '[NSApp terminate:nil];' : 'g_application_quit(g_application_get_default());';
  const answer = (name: string): string => `  void ${name}() override { g_answer = SetupAnswer::Finish; ${leave} }\n`;
  let ui = source
    .replace('\n private:', `${used.finish ? answer('finish') : ''}${used.openApp ? answer('open_app') : ''}${used.install ? answer('install') : ''}\n private:`)
    .replace(/\nclass (Cocoa|Gtk)Surface /, (line) => `\nSetupAnswer g_answer = SetupAnswer::Cancel;  // closing the window leaves it\n${line}`)
    .replace('#include "forge_app.hpp"\n', `#include "forge_app.hpp"\n#include "setup_screens.hpp"\n\nconst char* const forge_app::kSetupAppId = ${cppString(appId)};\n`)
    .replace(/int forge_app::run_ui\(int(?: argc)?, char\*\*(?: argv)?\) \{\n(?:  \(void\)argc;\n)?(?:  \(void\)argv;\n)?/, 'forge_app::SetupAnswer forge_app::run_setup_screens() {\n');
  if (translated) {
    ui = ui.replace('forge_app::run_setup_screens() {\n', 'forge_app::run_setup_screens() {\n  const std::string before = stored_language();\n');
  }
  const asked = ir.setup?.confirmClose ?? ir.root.confirmClose;
  const words = (value: TextValue): string =>
    translated && value.kind !== 'literal' ? `render(${textExpr(ir, value)}).c_str()` : cppString(plainText(textOf(value)));
  if (asked) ui = mac ? askingMac(ui, asked, words) : askingLinux(ui, asked, words);
  const stores = ir.flags?.some((flag) => flag.save !== undefined) === true || savedTexts(ir, ir.root).length > 0;
  if (stores) {
    ui = ui.replaceAll('sync_flags();\n  save_flags();', 'sync_flags();');
  }
  const kept = stores ? '  if (g_answer != SetupAnswer::Cancel) save_flags();\n' : '';
  const done = `${kept}${translated ? '  if (g_answer == SetupAnswer::Cancel) restore_language(before);\n' : ''}  return g_answer;\n}\n`;
  if (!mac) return ui.replace('g_application_run(G_APPLICATION(app), 1, argv);', 'g_application_run(G_APPLICATION(app), 0, nullptr);').replace('  g_object_unref(app);\n  return status;\n}\n', `  g_object_unref(app);\n  (void)status;\n${done}`);
  // The Objective-C classes of the two windows share one program: these get names of their own. Terminating (the close
  // button, Cmd+Q, quit) only ends the run of this window.
  return ui
    .replace(/\bForge(Target|Box|Link|Number)\b/g, 'ForgeSetup$1')
    .replace('@implementation ForgeSetupTarget\n', `@implementation ForgeSetupTarget
- (NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication*)app {${asked ? '\n  if (!may_leave()) return NSTerminateCancel;' : ''}
  [app stop:nil];
  [app postEvent:[NSEvent otherEventWithType:NSEventTypeApplicationDefined location:NSZeroPoint modifierFlags:0 timestamp:0 windowNumber:0 context:nil subtype:0 data1:0 data2:0] atStart:YES];
  return NSTerminateCancel;
}
`)
    .replace(/  return 0;\n\}\n(?![\s\S]*  return 0;\n\}\n)/, done);
}

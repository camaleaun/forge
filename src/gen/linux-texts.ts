// Stored texts, and the system's dialogs of chooseFile() and chooseFolder(), with GTK.
import type { Ir } from '../ir/types.ts';
import { textOf } from '../ir/text.ts';
import { cppString } from './escape.ts';
import { textExpr } from './text-cpp.ts';
import { savedTexts } from './extra-windows.ts';
import type { LayoutNode } from './layout.ts';

// What the program writes in a field is not typing. gtk_editable_set_text() reports twice (the old text goes, then the
// new one comes), so without this the field would report "" while it is being written.
export function guardWrites(source: string): string {
  if (!source.includes('g_surface.add_field(')) return source;
  return source
    .replace('void on_typed(GtkEditable* field, gpointer data) {\n', (line) => `${line}  if (g_writing) return;\n`)
    .replace(/gtk_editable_set_text\(GTK_EDITABLE\(field\.second\), value\);/g, (write) => `{ g_writing = true; ${write} g_writing = false; }`);
}

export const WRITING = 'bool g_writing = false;  // a field is being written by the program\n';

// What load_flags() and save_flags() do for the texts.
export const loadTexts = (texts: Ir['states']): string =>
  texts.map((state, i) => `  if (g_autofree gchar* value = g_key_file_get_string(file, "values", "${state.save}", nullptr); value) g_text[${i}] = value;\n`).join('');
export const saveTexts = (texts: Ir['states']): string =>
  texts.map((state, i) => `  g_key_file_set_string(file, "values", "${state.save}", g_text[${i}].c_str());\n`).join('');

// What sync_flags() needs, declared before it: the texts and how they reach the widgets.
export function textGlobals(texts: Ir['states'], translated: boolean): string {
  if (texts.length === 0) return '';
  const n = texts.length;
  return `std::string g_text[${n}] = {${texts.map((state) => cppString(textOf(state.initial))).join(', ')}};

${translated ? `std::string g_held[${n}];  // a Text points at these

void show_texts() {
  for (int i = 0; i < ${n}; ++i) {
    g_held[i] = g_text[i];
    g_surface.hold(kTexts[i], Text(g_held[i].c_str()));
  }
  g_surface.refresh_all();
}` : `void show_texts() {
  for (int i = 0; i < ${n}; ++i) g_surface.show_state(kTexts[i], g_text[i].c_str());
}`}

`;
}

// A stored text has one way in, text_set(); the surface shows the others as before.
export function withTexts(source: string, ir: Ir, translated: boolean): string {
  const texts = savedTexts(ir, ir.root);
  if (texts.length === 0) return source;
  let out = source;
  if (!out.includes(WRITING)) out = guardWrites(out).replace('\nclass GtkSurface ', (line) => `\n${WRITING}${line}`);
  const found = `
constexpr StateId kTexts[] = {${texts.map((state) => `StateId::${state.id}`).join(', ')}};

int saved_text(StateId id) {
  for (int i = 0; i < ${texts.length}; ++i)
    if (kTexts[i] == id) return i;
  return -1;
}

void text_set(int at, const std::string& value);
`;
  out = out.replace('\nclass GtkSurface ', (line) => `${found}${line}`);
  out = translated
    ? out.replace('  void set_state(StateId id, const Text& text) override {\n', (line) => `${line}    if (const int at = saved_text(id); at >= 0) return text_set(at, render(text));
    hold(id, text);
    refresh_all();
  }
  void hold(StateId id, const Text& text) {
`).replace('    states_[index] = text;\n    refresh_all();\n', '    states_[index] = text;\n')
    : out.replace('  void set_state(StateId id, const char* text) override {\n', (line) => `${line}    if (const int at = saved_text(id); at >= 0) return text_set(at, text);
    show_state(id, text);
  }
  void show_state(StateId id, const char* text) {
`);
  return out
    .replace('void activate(', () => `void text_set(int at, const std::string& value) {
  if (g_text[at] == value) return;
  g_text[at] = value;
  sync_flags();
  save_flags();
}

void activate(`)
    .replace('#include "forge_app.hpp"\n', (line) => `${line}#include <string>\n`);
}

// The lines that give a button its dialog.
export function chooserLines(ir: Ir, node: LayoutNode, translated: boolean): string[] {
  const { state, what, filter } = node.choose!;
  const v = `w_${node.id}`;
  const name = filter === undefined ? '""' : translated ? textExpr(ir, filter.name) : cppString(textOf(filter.name));
  return [
    ...(filter === undefined ? [] : [`static const char* const extensions_${node.id}[] = {${filter.extensions.map((extension) => `"${extension}"`).join(', ')}, nullptr};`]),
    `static const Chooser chooser_${node.id} = {StateId::${state}, ${what === 'folder'}, ${name}, ${filter === undefined ? 'nullptr' : `extensions_${node.id}`}};`,
    `g_signal_connect(${v}, "clicked", G_CALLBACK(on_choose), const_cast<Chooser*>(&chooser_${node.id}));`,
  ];
}

// GtkFileChooserNative is in every GTK 4 (GtkFileDialog needs 4.10), and asks the desktop where there is a portal.
export function withChoosers(source: string, ir: Ir, translated: boolean): string {
  if (!source.includes('G_CALLBACK(on_choose)')) return source;
  const type = `
struct Chooser {
  StateId id;
  bool folder;
  ${translated ? 'Text' : 'const char*'} name;  // of the filter
  const char* const* extensions;
};
`;
  const set = translated
    ? `    const std::size_t at = static_cast<std::size_t>(chooser->id);
    g_chosen[at] = text;
    g_surface.set_state(chooser->id, Text(g_chosen[at].c_str()));
`
    : '    g_surface.set_state(chooser->id, text);\n';
  const helpers = `${translated ? `std::string g_chosen[${ir.states.length}];  // a Text points at what was picked\n\n` : ''}G_GNUC_BEGIN_IGNORE_DEPRECATIONS

void on_chosen(GtkNativeDialog* dialog, int response, gpointer data) {
  const Chooser* chooser = static_cast<const Chooser*>(data);
  if (response == GTK_RESPONSE_ACCEPT) {
    g_autoptr(GFile) file = gtk_file_chooser_get_file(GTK_FILE_CHOOSER(dialog));
    g_autofree gchar* path = file ? g_file_get_path(file) : nullptr;
    if (path) {
      g_autofree gchar* text = g_filename_display_name(path);  // a widget takes UTF-8 only
  ${set.replaceAll('\n    ', '\n      ')}    }
  }
  g_object_unref(dialog);
}

void on_choose(GtkButton* button, gpointer data) {
  const Chooser* chooser = static_cast<const Chooser*>(data);
  GtkFileChooserNative* dialog = gtk_file_chooser_native_new(nullptr, GTK_WINDOW(gtk_widget_get_root(GTK_WIDGET(button))),
      chooser->folder ? GTK_FILE_CHOOSER_ACTION_SELECT_FOLDER : GTK_FILE_CHOOSER_ACTION_OPEN, nullptr, nullptr);
  gtk_native_dialog_set_modal(GTK_NATIVE_DIALOG(dialog), TRUE);
  if (chooser->extensions) {
    GtkFileFilter* filter = gtk_file_filter_new();
    gtk_file_filter_set_name(filter, ${translated ? 'render(chooser->name).c_str()' : 'chooser->name'});
    for (const char* const* extension = chooser->extensions; *extension; ++extension) gtk_file_filter_add_suffix(filter, *extension);
    gtk_file_chooser_add_filter(GTK_FILE_CHOOSER(dialog), filter);
    g_object_unref(filter);
  }
  g_signal_connect(dialog, "response", G_CALLBACK(on_chosen), data);
  gtk_native_dialog_show(GTK_NATIVE_DIALOG(dialog));
}

G_GNUC_END_IGNORE_DEPRECATIONS
`;
  return source
    .replace('\nclass GtkSurface ', (line) => `${type}${line}`)
    .replace('void activate(', () => `${helpers}\nvoid activate(`)
    .replace('#include "forge_app.hpp"\n', (line) => `${line}#include <string>\n`);
}

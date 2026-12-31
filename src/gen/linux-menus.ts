// <menubar> and contextMenu={…} with GTK: each item is an action of its window, shown by a menu model.
import type { Ir, Node, Shortcut } from '../ir/types.ts';
import { textOf } from '../ir/text.ts';
import { hasMnemonics } from '../i18n/mnemonic.ts';
import { cppString } from './escape.ts';
import { textExpr } from './text-cpp.ts';
import { menuEntries } from './layout.ts';
import type { Menu, MenuEntry, MenuItem } from './layout.ts';

// What the menus need from the code of the window they are in.
export type MenuHost = {
  ir: Ir;
  i18n: boolean;
  emit(...lines: string[]): void;
  flag(id: string): number;
  handler(id: string): number;  // the number on_click() takes
};

const KEY_NAMES: Record<string, string> = { ',': 'comma', '.': 'period', Enter: 'Return' };

// Delete and Insert without Ctrl also edit text, so the field with the focus keeps them: they cannot be keys of the
// application, which GTK takes before the field.
const editsText = (shortcut: Shortcut): boolean => !shortcut.ctrl && !/^F\d+$/.test(shortcut.key);

function accelerators(shortcut: Shortcut): string[] {
  const modifiers = `${shortcut.ctrl ? '<Control>' : ''}${shortcut.alt ? '<Alt>' : ''}${shortcut.shift ? '<Shift>' : ''}`;
  const key = KEY_NAMES[shortcut.key] ?? (shortcut.key.length === 1 ? shortcut.key.toLowerCase() : shortcut.key);
  return (shortcut.key === 'Enter' ? [key, 'KP_Enter'] : [key]).map((name) => modifiers + name);
}

// Ctrl+Q quits every app of forge, unless an item of its menu bar takes those keys.
export function takesCtrlQ(root: Node): boolean {
  const bar = root.children.find((child) => child.kind === 'menubar');
  const visit = (node: Node): boolean => (node.shortcut !== undefined && node.shortcut.ctrl === true && !node.shortcut.alt && !node.shortcut.shift && node.shortcut.key === 'Q') || node.children.some(visit);
  return bar !== undefined && menuEntries(bar).length > 0 && visit(bar);
}

export class Menus {
  private count = 0;
  private guarded = false;
  private readonly host: MenuHost;

  constructor(host: MenuHost) {
    this.host = host;
  }

  // The menu bar, which the application shows at the top of its window. It is set while it is empty: GTK would take
  // the keys the items only show as keys of its own.
  bar(menus: Menu[]): void {
    this.host.emit(
      '',
      'GMenu* bar = g_menu_new();',
      'gtk_application_set_menubar(app, G_MENU_MODEL(bar));',
      'gtk_application_window_set_show_menubar(GTK_APPLICATION_WINDOW(window), TRUE);',
    );
    for (const menu of menus) this.submenu('bar', menu, 'bar');
  }

  // <tray>: a menu of its own, whose actions the tray runtime shows over D-Bus. Returns the model.
  tray(entries: MenuEntry[]): string {
    const model = `menu_${++this.count}`;
    this.host.emit('', `GMenu* ${model} = g_menu_new();`);
    this.fill(model, entries, 'tray');
    return model;
  }

  context(widget: string, entries: MenuEntry[]): void {
    const model = `menu_${++this.count}`;
    this.host.emit(`GMenu* ${model} = g_menu_new();`);
    this.fill(model, entries, 'menu');
    this.host.emit(`add_context_menu(window, ${widget}, ${model});`);
  }

  private submenu(into: string, menu: Menu, prefix: 'bar' | 'menu' | 'tray'): void {
    const model = `menu_${++this.count}`;
    this.host.emit(`GMenu* ${model} = g_menu_new();`);
    this.fill(model, menu.items, prefix);
    const { title } = menu;
    if (this.host.i18n && title.kind !== 'literal') {
      const item = `item_${++this.count}`;
      this.host.emit(
        `GMenuItem* ${item} = g_menu_item_new_submenu(nullptr, G_MENU_MODEL(${model}));`,
        `g_surface.add_menu_text(${into}, ${item}, ${textExpr(this.host.ir, title)});`,
      );
    } else this.host.emit(`g_menu_append_submenu(${into}, ${label(textOf(title))}, G_MENU_MODEL(${model}));`);
  }

  // GTK draws a line between the sections of a menu: a separator ends one.
  private fill(model: string, entries: MenuEntry[], prefix: 'bar' | 'menu' | 'tray'): void {
    const separated = entries.some((entry) => entry.kind === 'separator');
    let part = model;
    const section = (): void => {
      part = `part_${++this.count}`;
      this.host.emit(`GMenu* ${part} = menu_part(${model});`);
    };
    if (separated) section();
    for (const entry of entries) {
      if (entry.kind === 'separator') section();
      else if (entry.kind === 'menu') this.submenu(part, entry, prefix);
      else this.item(part, entry, prefix);
    }
  }

  private item(into: string, item: MenuItem, prefix: 'bar' | 'menu' | 'tray'): void {
    const n = ++this.count;
    const name = `${prefix}-${n}`;
    const action = `action_${n}`;
    const marked = item.checked !== undefined;
    // A round mark is an action with the value it stands for: GTK draws one whose target is its state.
    const create = `menu_action(window, "${name}", ${item.radio ? 'G_VARIANT_TYPE_BOOLEAN' : 'nullptr'}, ${marked})`;
    const shows = item.role === 'show';
    const used = marked || shows || item.handler !== undefined || item.enabledBy !== undefined;
    this.host.emit(used ? `GSimpleAction* ${action} = ${create};` : `${create};`);
    if (marked) {
      const flag = this.host.flag(item.checked!);
      this.host.emit(`g_marks.push_back({${action}, ${flag}});`, `g_signal_connect(${action}, "activate", G_CALLBACK(on_mark), GINT_TO_POINTER(${flag}));`);
    } else if (shows) {
      this.host.emit(`g_signal_connect(${action}, "activate", G_CALLBACK(forge_tray::on_show), nullptr);`);
    } else if (item.handler !== undefined) {
      this.host.emit(`g_signal_connect(${action}, "activate", G_CALLBACK(on_item), GINT_TO_POINTER(${this.host.handler(item.handler)}));`);
    }
    if (item.enabledBy !== undefined) this.host.emit(`g_usable.push_back({${action}, ${this.host.flag(item.enabledBy)}});`);

    const detailed = `"win.${name}${item.radio ? '(true)' : ''}"`;
    const shortcut = item.shortcut;
    const shown = shortcut && editsText(shortcut) ? accelerators(shortcut)[0] : undefined;
    const translated = this.host.i18n && item.text.kind !== 'literal';
    if (!translated && shown === undefined) this.host.emit(`g_menu_append(${into}, ${label(textOf(item.text))}, ${detailed});`);
    else {
      const entry = `item_${n}`;
      this.host.emit(`GMenuItem* ${entry} = g_menu_item_new(${translated ? 'nullptr' : label(textOf(item.text))}, ${detailed});`);
      if (shown !== undefined) this.host.emit(`g_menu_item_set_attribute(${entry}, "accel", "s", "${shown}");`);
      if (translated) this.host.emit(`g_surface.add_menu_text(${into}, ${entry}, ${textExpr(this.host.ir, item.text)});`);
      else this.host.emit(`g_menu_append_item(${into}, ${entry});`, `g_object_unref(${entry});`);
    }

    if (!shortcut) return;
    if (!editsText(shortcut)) {
      this.host.emit(
        '{',
        `  static const char* const keys[] = {${accelerators(shortcut).map((accel) => `"${accel}"`).join(', ')}, nullptr};`,
        `  gtk_application_set_accels_for_action(app, ${detailed}, keys);`,
        '}',
      );
      return;
    }
    if (!this.guarded) {
      this.guarded = true;
      this.host.emit(
        'GtkEventController* guarded = gtk_shortcut_controller_new();',
        'gtk_event_controller_set_propagation_phase(guarded, GTK_PHASE_CAPTURE);',
        'gtk_widget_add_controller(window, guarded);',
      );
    }
    this.host.emit(`guard_shortcut(guarded, "${shown}", ${detailed});`);
  }
}

// GTK reads "_" in the label of a menu item as the mark of its shortcut letter.
const label = (text: string): string => cppString(text.replaceAll('_', '__'));

const PART = `
GMenu* menu_part(GMenu* menu) {
  GMenu* part = g_menu_new();
  g_menu_append_section(menu, nullptr, G_MENU_MODEL(part));
  g_object_unref(part);  // the menu keeps it
  return part;
}
`;

const ACTION = `
GSimpleAction* menu_action(GtkWidget* window, const char* name, const GVariantType* value, bool marked) {
  GSimpleAction* action = marked ? g_simple_action_new_stateful(name, value, g_variant_new_boolean(FALSE)) : g_simple_action_new(name, value);
  g_action_map_add_action(G_ACTION_MAP(window), G_ACTION(action));
  g_object_unref(action);  // the window keeps it
  return action;
}
`;

const ON_ITEM = `
void on_item(GSimpleAction*, GVariant*, gpointer data) { on_click(nullptr, data); }
`;

const GUARD = `
gboolean on_guarded_key(GtkWidget* window, GVariant*, gpointer detailed) {
  GtkWidget* focus = gtk_root_get_focus(GTK_ROOT(window));
  if (focus && (GTK_IS_EDITABLE(focus) || GTK_IS_TEXT_VIEW(focus))) return FALSE;  // the key edits the text there
  g_autofree gchar* name = nullptr;
  g_autoptr(GVariant) target = nullptr;
  if (!g_action_parse_detailed_name(static_cast<const char*>(detailed), &name, &target, nullptr)) return FALSE;
  return gtk_widget_activate_action_variant(window, name, target);
}

void guard_shortcut(GtkEventController* shortcuts, const char* keys, const char* action) {
  GtkShortcutAction* call = gtk_callback_action_new(on_guarded_key, const_cast<char*>(action), nullptr);
  gtk_shortcut_controller_add_shortcut(GTK_SHORTCUT_CONTROLLER(shortcuts), gtk_shortcut_new(gtk_shortcut_trigger_parse_string(keys), call));
}
`;

// The popover is a child of the window's box, whatever it opens on: a label or a button does not place one.
const CONTEXT = `
void show_context(GtkWidget* widget, GtkPopover* popover, double x, double y) {
  const graphene_point_t on = {static_cast<float>(x), static_cast<float>(y)};
  graphene_point_t at;
  if (!gtk_widget_compute_point(widget, gtk_widget_get_parent(GTK_WIDGET(popover)), &on, &at)) return;
  const GdkRectangle point = {static_cast<int>(at.x), static_cast<int>(at.y), 1, 1};
  gtk_popover_set_pointing_to(popover, &point);
  gtk_popover_popup(popover);
}

// Claimed, so that the menu of what is around it does not open too: the innermost wins.
void on_context_click(GtkGestureClick* click, int, double x, double y, gpointer popover) {
  gtk_gesture_set_state(GTK_GESTURE(click), GTK_EVENT_SEQUENCE_CLAIMED);
  show_context(gtk_event_controller_get_widget(GTK_EVENT_CONTROLLER(click)), GTK_POPOVER(popover), x, y);
}

gboolean on_context_key(GtkWidget* widget, GVariant*, gpointer popover) {
  show_context(widget, GTK_POPOVER(popover), gtk_widget_get_width(widget) / 2.0, gtk_widget_get_height(widget) / 2.0);
  return TRUE;
}

void add_context_menu(GtkWidget* window, GtkWidget* widget, GMenu* model) {
  GtkWidget* popover = gtk_popover_menu_new_from_model_full(G_MENU_MODEL(model), GTK_POPOVER_MENU_NESTED);
  gtk_popover_set_has_arrow(GTK_POPOVER(popover), FALSE);
  gtk_widget_set_halign(popover, GTK_ALIGN_START);
  gtk_widget_set_parent(popover, gtk_window_get_child(GTK_WINDOW(window)));
  GtkGesture* click = gtk_gesture_click_new();
  gtk_gesture_single_set_button(GTK_GESTURE_SINGLE(click), GDK_BUTTON_SECONDARY);
  g_signal_connect(click, "pressed", G_CALLBACK(on_context_click), popover);
  gtk_widget_add_controller(widget, GTK_EVENT_CONTROLLER(click));
  GtkEventController* keys = gtk_shortcut_controller_new();
  GtkShortcutAction* open = gtk_callback_action_new(on_context_key, popover, nullptr);
  gtk_shortcut_controller_add_shortcut(GTK_SHORTCUT_CONTROLLER(keys), gtk_shortcut_new(gtk_shortcut_trigger_parse_string("Menu|<Shift>F10"), open));
  gtk_widget_add_controller(widget, keys);
}
`;

const HEIGHT = `
// The menu bar takes a part of the window: the window is that much higher, and what is in it keeps its size.
int menubar_height(GMenu* bar) {
  GtkWidget* probe = gtk_popover_menu_bar_new_from_model(G_MENU_MODEL(bar));
  g_object_ref_sink(probe);
  int height = 0;
  gtk_widget_measure(probe, GTK_ORIENTATION_VERTICAL, -1, nullptr, &height, nullptr, nullptr);
  g_object_unref(probe);
  return height;
}
`;

// With languages the items are written again, in their places, when the language changes.
function withLabels(source: string, ir: Ir): string {
  const words = hasMnemonics(ir.messages)
    ? 'return forge_i18n::underline_mnemonic(render_marked(text));'
    : `std::string label;
    for (const char c : render(text)) label.append(c == '_' ? 2 : 1, c);
    return label;`;
  return source
    .replace(/class GtkSurface : public Surface \{\n public:\n/, (head) => `${head}  // An item of a menu of the app: appended here, and written again in its place when its text changes.
  void add_menu_text(GMenu* menu, GMenuItem* item, const Text& text) {
    menu_texts_.push_back({menu, g_menu_model_get_n_items(G_MENU_MODEL(menu)), item, text, ""});
    g_menu_append_item(menu, item);
  }
  static std::string menu_label(const Text& text) {
    ${words}
  }
  struct MenuText {
    GMenu* menu;
    int at;
    GMenuItem* item;
    Text text;
    std::string shown;
  };
  std::vector<MenuText> menu_texts_;
`)
    .replace('    --refreshing_;\n', (line) => `    for (MenuText& entry : menu_texts_) {
      const std::string label = menu_label(entry.text);
      if (label == entry.shown) continue;
      entry.shown = label;
      g_menu_item_set_label(entry.item, label.c_str());
      g_menu_remove(entry.menu, entry.at);
      g_menu_insert_item(entry.menu, entry.at, entry.item);
    }
${line}`);
}

// The Language menu goes after the menus of the app, in their bar, whether or not their texts are translated.
function sharingBar(source: string, menus: number): string {
  return source
    .replace(
      /menu_model_ = g_menu_new\(\);\n +gtk_application_set_menubar\(app, G_MENU_MODEL\(menu_model_\)\);\n +gtk_application_window_set_show_menubar\(GTK_APPLICATION_WINDOW\(window\), TRUE\);/,
      'menu_model_ = G_MENU(gtk_application_get_menubar(app));',
    )
    .replace('g_menu_remove_all(menu_model_);', `if (g_menu_model_get_n_items(G_MENU_MODEL(menu_model_)) > ${menus}) g_menu_remove(menu_model_, ${menus});`);
}

// The helpers of the menus a window has. `menus` counts those of its menu bar.
export function withMenus(source: string, ir: Ir, menus: number): string {
  const has = (call: string): boolean => source.includes(call);
  if (menus === 0 && !has('add_context_menu(window, ') && !has('forge_tray::add(')) return source;
  const helpers = [
    has('menu_part(') && PART,
    ACTION,
    has('G_CALLBACK(on_item)') && ON_ITEM,
    has('guard_shortcut(guarded') && GUARD,
    has('add_context_menu(window, ') && CONTEXT,
    menus > 0 && HEIGHT,
  ].filter(Boolean).join('');
  const labelled = has('g_surface.add_menu_text(') ? withLabels(source, ir) : source;
  const out = menus > 0 ? sharingBar(labelled, menus) : labelled;
  return out.replace('void activate(', () => `${helpers.slice(1)}\nvoid activate(`);
}

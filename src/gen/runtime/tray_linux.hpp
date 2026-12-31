// The tray icon on Linux: an org.kde.StatusNotifierItem with a com.canonical.dbusmenu, over GDBus. KDE shows them by
// itself, Ubuntu with its AppIndicator extension. The menu is the GMenuModel of the window's "win." actions.
#pragma once
#include <gtk/gtk.h>

#include <string>
#include <vector>

namespace forge_tray {

struct State {
  GtkWindow* window = nullptr;
  GMenuModel* menu = nullptr;
  GDBusConnection* bus = nullptr;
  const char* id = nullptr;
  const char* title = nullptr;
  const unsigned char* pixels = nullptr;  // ARGB, big endian, size * size
  int size = 0;
  bool (*keeps)() = nullptr;  // whether closing the window hides it
  bool registered = false;    // the watcher took the icon
  bool hidden = false;        // the window went to the tray
  guint revision = 1;
  guint changed = 0;          // the idle call that says the menu changed
};

inline State g_tray;

constexpr const char* kWatcher = "org.kde.StatusNotifierWatcher";
constexpr const char* kItemPath = "/StatusNotifierItem";
constexpr const char* kMenuPath = "/MenuBar";

inline const char* const kInterfaces = R"xml(<node>
<interface name="org.kde.StatusNotifierItem">
<property name="Category" type="s" access="read"/><property name="Id" type="s" access="read"/>
<property name="Title" type="s" access="read"/><property name="Status" type="s" access="read"/>
<property name="IconName" type="s" access="read"/><property name="IconPixmap" type="a(iiay)" access="read"/>
<property name="ToolTip" type="(sa(iiay)ss)" access="read"/><property name="ItemIsMenu" type="b" access="read"/>
<property name="Menu" type="o" access="read"/>
<method name="Activate"><arg type="i" direction="in"/><arg type="i" direction="in"/></method>
<method name="SecondaryActivate"><arg type="i" direction="in"/><arg type="i" direction="in"/></method>
<method name="ContextMenu"><arg type="i" direction="in"/><arg type="i" direction="in"/></method>
<method name="Scroll"><arg type="i" direction="in"/><arg type="s" direction="in"/></method>
<method name="ProvideXdgActivationToken"><arg type="s" direction="in"/></method>
</interface>
<interface name="com.canonical.dbusmenu">
<property name="Version" type="u" access="read"/><property name="Status" type="s" access="read"/>
<method name="GetLayout"><arg type="i" direction="in"/><arg type="i" direction="in"/><arg type="as" direction="in"/><arg type="u" direction="out"/><arg type="(ia{sv}av)" direction="out"/></method>
<method name="GetGroupProperties"><arg type="ai" direction="in"/><arg type="as" direction="in"/><arg type="a(ia{sv})" direction="out"/></method>
<method name="GetProperty"><arg type="i" direction="in"/><arg type="s" direction="in"/><arg type="v" direction="out"/></method>
<method name="Event"><arg type="i" direction="in"/><arg type="s" direction="in"/><arg type="v" direction="in"/><arg type="u" direction="in"/></method>
<method name="EventGroup"><arg type="a(isvu)" direction="in"/><arg type="ai" direction="out"/></method>
<method name="AboutToShow"><arg type="i" direction="in"/><arg type="b" direction="out"/></method>
<method name="AboutToShowGroup"><arg type="ai" direction="in"/><arg type="ai" direction="out"/><arg type="ai" direction="out"/></method>
<signal name="LayoutUpdated"><arg type="u"/><arg type="i"/></signal>
</interface>
</node>)xml";

// --- The menu -------------------------------------------------------------------------------------

struct Entry {
  int id = 0;
  bool separator = false;
  std::string label, action;  // action: without "win."
  GVariant* target = nullptr;
  std::vector<Entry> children;
};

// The sections of a GMenuModel are its separators. Ids follow the order of the items, which never changes: only
// their texts do.
inline void read_menu(GMenuModel* model, std::vector<Entry>& into, int& next) {
  const int count = g_menu_model_get_n_items(model);
  for (int i = 0; i < count; ++i) {
    if (GMenuModel* section = g_menu_model_get_item_link(model, i, G_MENU_LINK_SECTION)) {
      if (!into.empty()) {
        Entry line;
        line.id = next++;
        line.separator = true;
        into.push_back(line);
      }
      read_menu(section, into, next);
      g_object_unref(section);
      continue;
    }
    Entry entry;
    entry.id = next++;
    char* text = nullptr;
    if (g_menu_model_get_item_attribute(model, i, G_MENU_ATTRIBUTE_LABEL, "s", &text)) entry.label = text;
    g_free(text);
    if (GMenuModel* submenu = g_menu_model_get_item_link(model, i, G_MENU_LINK_SUBMENU)) {
      read_menu(submenu, entry.children, next);
      g_object_unref(submenu);
    } else {
      char* action = nullptr;
      if (g_menu_model_get_item_attribute(model, i, G_MENU_ATTRIBUTE_ACTION, "s", &action)) {
        const std::string detailed = action;
        entry.action = detailed.rfind("win.", 0) == 0 ? detailed.substr(4) : detailed;
      }
      g_free(action);
      entry.target = g_menu_model_get_item_attribute_value(model, i, G_MENU_ATTRIBUTE_TARGET, nullptr);
    }
    into.push_back(entry);
  }
}

inline Entry read_root() {
  Entry root;
  int next = 1;
  read_menu(g_tray.menu, root.children, next);
  return root;
}

inline void free_targets(Entry& entry) {
  if (entry.target) g_variant_unref(entry.target);
  for (Entry& child : entry.children) free_targets(child);
}

inline const Entry* find_entry(const Entry& from, int id) {
  if (from.id == id) return &from;
  for (const Entry& child : from.children)
    if (const Entry* found = find_entry(child, id)) return found;
  return nullptr;
}

inline void add_property(GVariantBuilder* props, const char* name, GVariant* value) { g_variant_builder_add(props, "{sv}", name, value); }

inline GVariant* properties_of(const Entry& entry) {
  GVariantBuilder props;
  g_variant_builder_init(&props, G_VARIANT_TYPE("a{sv}"));
  if (entry.separator) {
    add_property(&props, "type", g_variant_new_string("separator"));
  } else if (entry.id == 0) {
    add_property(&props, "children-display", g_variant_new_string("submenu"));
  } else {
    add_property(&props, "label", g_variant_new_string(entry.label.c_str()));
    if (!entry.children.empty()) add_property(&props, "children-display", g_variant_new_string("submenu"));
    GActionGroup* actions = G_ACTION_GROUP(g_tray.window);
    if (!entry.action.empty() && g_action_group_has_action(actions, entry.action.c_str())) {
      add_property(&props, "enabled", g_variant_new_boolean(g_action_group_get_action_enabled(actions, entry.action.c_str())));
      if (GVariant* state = g_action_group_get_action_state(actions, entry.action.c_str())) {
        add_property(&props, "toggle-type", g_variant_new_string(entry.target ? "radio" : "checkmark"));
        const bool on = entry.target ? g_variant_equal(state, entry.target) : g_variant_get_boolean(state);
        add_property(&props, "toggle-state", g_variant_new_int32(on ? 1 : 0));
        g_variant_unref(state);
      }
    }
  }
  return g_variant_builder_end(&props);
}

inline GVariant* layout_of(const Entry& entry, int depth) {
  GVariantBuilder children;
  g_variant_builder_init(&children, G_VARIANT_TYPE("av"));
  if (depth != 0)
    for (const Entry& child : entry.children) g_variant_builder_add(&children, "v", layout_of(child, depth - 1));
  GVariant* parts[] = {g_variant_new_int32(entry.id), properties_of(entry), g_variant_builder_end(&children)};
  return g_variant_new_tuple(parts, 3);
}

inline void activate_entry(int id) {
  Entry root = read_root();
  const Entry* entry = find_entry(root, id);
  GActionGroup* actions = G_ACTION_GROUP(g_tray.window);
  if (entry && !entry->action.empty() && g_action_group_has_action(actions, entry->action.c_str()) && g_action_group_get_action_enabled(actions, entry->action.c_str()))
    g_action_group_activate_action(actions, entry->action.c_str(), entry->target);
  free_targets(root);
}

inline void menu_changed() {
  if (g_tray.changed) return;
  g_tray.changed = g_idle_add(+[](gpointer) -> gboolean {
    g_tray.changed = 0;
    g_dbus_connection_emit_signal(g_tray.bus, nullptr, kMenuPath, "com.canonical.dbusmenu", "LayoutUpdated", g_variant_new("(ui)", ++g_tray.revision, 0), nullptr);
    return G_SOURCE_REMOVE;
  }, nullptr);
}

inline void watch_menu(GMenuModel* model) {
  g_signal_connect(model, "items-changed", G_CALLBACK(+[](GMenuModel*, int, int, int, gpointer) { menu_changed(); }), nullptr);
  const int count = g_menu_model_get_n_items(model);
  for (int i = 0; i < count; ++i) {
    for (const char* link : {G_MENU_LINK_SECTION, G_MENU_LINK_SUBMENU}) {
      if (GMenuModel* inner = g_menu_model_get_item_link(model, i, link)) {
        watch_menu(inner);
        g_object_unref(inner);
      }
    }
  }
}

// --- The window -----------------------------------------------------------------------------------

inline void show_window() {
  g_tray.hidden = false;
  gtk_window_present(g_tray.window);
}

// <item role="show">
inline void on_show(GSimpleAction*, GVariant*, gpointer) { show_window(); }

// Whether somebody is showing the icon now: without that, a hidden window could not be brought back.
inline bool icon_shown() {
  if (!g_tray.registered) return false;
  GVariant* reply = g_dbus_connection_call_sync(g_tray.bus, kWatcher, "/StatusNotifierWatcher", "org.freedesktop.DBus.Properties", "Get",
                                                g_variant_new("(ss)", kWatcher, "IsStatusNotifierHostRegistered"), G_VARIANT_TYPE("(v)"),
                                                G_DBUS_CALL_FLAGS_NO_AUTO_START, 500, nullptr, nullptr);
  if (!reply) return false;
  GVariant* value = nullptr;
  g_variant_get(reply, "(v)", &value);
  const bool shown = g_variant_is_of_type(value, G_VARIANT_TYPE_BOOLEAN) && g_variant_get_boolean(value);
  g_variant_unref(value);
  g_variant_unref(reply);
  return shown;
}

inline gboolean on_close(GtkWindow* window, gpointer) {
  if (!g_tray.keeps || !g_tray.keeps() || !icon_shown()) return FALSE;
  g_tray.hidden = true;
  gtk_widget_set_visible(GTK_WIDGET(window), FALSE);
  return TRUE;
}

// --- D-Bus ----------------------------------------------------------------------------------------

inline GVariant* pixmaps() {
  GVariantBuilder list;
  g_variant_builder_init(&list, G_VARIANT_TYPE("a(iiay)"));
  if (g_tray.size > 0) {
    GVariant* bytes = g_variant_new_fixed_array(G_VARIANT_TYPE_BYTE, g_tray.pixels, static_cast<gsize>(g_tray.size) * g_tray.size * 4, 1);
    g_variant_builder_add(&list, "(ii@ay)", g_tray.size, g_tray.size, bytes);
  }
  return g_variant_builder_end(&list);
}

inline GVariant* item_property(GDBusConnection*, const gchar*, const gchar*, const gchar* interface, const gchar* name, GError**, gpointer) {
  const std::string property = name;
  if (std::string(interface) == "com.canonical.dbusmenu") return property == "Version" ? g_variant_new_uint32(3) : g_variant_new_string("normal");
  if (property == "Category") return g_variant_new_string("ApplicationStatus");
  if (property == "Id") return g_variant_new_string(g_tray.id);
  if (property == "Title") return g_variant_new_string(g_tray.title);
  if (property == "Status") return g_variant_new_string("Active");
  if (property == "IconName") return g_variant_new_string(g_tray.size > 0 ? "" : "application-x-executable");
  if (property == "IconPixmap") return pixmaps();
  if (property == "ToolTip") {
    GVariant* parts[] = {g_variant_new_string(""), g_variant_new_array(G_VARIANT_TYPE("(iiay)"), nullptr, 0), g_variant_new_string(g_tray.title), g_variant_new_string("")};
    return g_variant_new_tuple(parts, 4);
  }
  if (property == "ItemIsMenu") return g_variant_new_boolean(FALSE);
  return g_variant_new_object_path(kMenuPath);
}

inline void item_call(GDBusConnection*, const gchar*, const gchar*, const gchar*, const gchar* method, GVariant* parameters, GDBusMethodInvocation* call, gpointer) {
  const std::string name = method;
  if (name == "Activate" || name == "SecondaryActivate") show_window();
  if (name == "ProvideXdgActivationToken") {
    const char* token = nullptr;
    g_variant_get(parameters, "(&s)", &token);
    gtk_window_set_startup_id(g_tray.window, token);
  }
  g_dbus_method_invocation_return_value(call, nullptr);
}

inline void menu_call(GDBusConnection*, const gchar*, const gchar*, const gchar*, const gchar* method, GVariant* parameters, GDBusMethodInvocation* call, gpointer) {
  const std::string name = method;
  GVariant* reply = nullptr;
  if (name == "GetLayout") {
    int parent = 0, depth = 0;
    g_variant_get_child(parameters, 0, "i", &parent);
    g_variant_get_child(parameters, 1, "i", &depth);
    Entry root = read_root();
    const Entry* from = find_entry(root, parent);
    reply = g_variant_new("(u@(ia{sv}av))", g_tray.revision, layout_of(from ? *from : root, depth));
    free_targets(root);
  } else if (name == "GetGroupProperties") {
    GVariant* ids = g_variant_get_child_value(parameters, 0);
    Entry root = read_root();
    GVariantBuilder list;
    g_variant_builder_init(&list, G_VARIANT_TYPE("a(ia{sv})"));
    for (gsize i = 0; i < g_variant_n_children(ids); ++i) {
      int id = 0;
      g_variant_get_child(ids, i, "i", &id);
      if (const Entry* entry = find_entry(root, id)) g_variant_builder_add(&list, "(i@a{sv})", id, properties_of(*entry));
    }
    reply = g_variant_new("(a(ia{sv}))", &list);
    free_targets(root);
    g_variant_unref(ids);
  } else if (name == "GetProperty") {
    int id = 0;
    const char* property = nullptr;
    g_variant_get(parameters, "(i&s)", &id, &property);
    Entry root = read_root();
    const Entry* entry = find_entry(root, id);
    GVariant* all = entry ? g_variant_ref_sink(properties_of(*entry)) : nullptr;
    GVariant* value = all ? g_variant_lookup_value(all, property, nullptr) : nullptr;
    reply = g_variant_new("(v)", value ? value : g_variant_new_string(""));
    if (value) g_variant_unref(value);
    if (all) g_variant_unref(all);
    free_targets(root);
  } else if (name == "Event") {
    int id = 0;
    const char* event = nullptr;
    g_variant_get_child(parameters, 0, "i", &id);
    g_variant_get_child(parameters, 1, "&s", &event);
    if (std::string(event) == "clicked") activate_entry(id);
  } else if (name == "EventGroup") {
    GVariant* events = g_variant_get_child_value(parameters, 0);
    for (gsize i = 0; i < g_variant_n_children(events); ++i) {
      GVariant* one = g_variant_get_child_value(events, i);
      int id = 0;
      const char* event = nullptr;
      g_variant_get_child(one, 0, "i", &id);
      g_variant_get_child(one, 1, "&s", &event);
      if (std::string(event) == "clicked") activate_entry(id);
      g_variant_unref(one);
    }
    g_variant_unref(events);
    reply = g_variant_new("(@ai)", g_variant_new_array(G_VARIANT_TYPE_INT32, nullptr, 0));
  } else if (name == "AboutToShow") {
    reply = g_variant_new("(b)", FALSE);
  } else if (name == "AboutToShowGroup") {
    reply = g_variant_new("(@ai@ai)", g_variant_new_array(G_VARIANT_TYPE_INT32, nullptr, 0), g_variant_new_array(G_VARIANT_TYPE_INT32, nullptr, 0));
  }
  g_dbus_method_invocation_return_value(call, reply);
}

inline void on_watcher(GDBusConnection* bus, const gchar*, const gchar*, gpointer) {
  // The unique name: it needs no permission of its own inside a Snap or a Flatpak.
  g_dbus_connection_call(bus, kWatcher, "/StatusNotifierWatcher", kWatcher, "RegisterStatusNotifierItem",
                         g_variant_new("(s)", g_dbus_connection_get_unique_name(bus)), nullptr, G_DBUS_CALL_FLAGS_NONE, -1, nullptr,
                         +[](GObject* source, GAsyncResult* result, gpointer) {
                           GVariant* reply = g_dbus_connection_call_finish(G_DBUS_CONNECTION(source), result, nullptr);
                           g_tray.registered = reply != nullptr;
                           if (reply) g_variant_unref(reply);
                         },
                         nullptr);
}

// The tray went away (the extension was turned off, the panel crashed): a window hidden in it comes back.
inline void on_watcher_gone(GDBusConnection*, const gchar*, gpointer) {
  g_tray.registered = false;
  g_timeout_add_seconds(2, +[](gpointer) -> gboolean {
    if (g_tray.hidden && !g_tray.registered) show_window();
    return G_SOURCE_REMOVE;
  }, nullptr);
}

// `menu` holds items of "win." actions of `window`. Without a session bus there is no icon, and closing quits.
inline void add(GtkApplication* app, GtkWidget* window, GMenu* menu, const char* id, const char* title, const unsigned char* pixels, int size, bool (*keeps)()) {
  g_tray.window = GTK_WINDOW(window);
  g_tray.menu = G_MENU_MODEL(menu);
  g_tray.id = id;
  g_tray.title = title;
  g_tray.pixels = pixels;
  g_tray.size = size;
  g_tray.keeps = keeps;
  g_signal_connect(window, "close-request", G_CALLBACK(on_close), nullptr);
  g_tray.bus = g_application_get_dbus_connection(G_APPLICATION(app));
  if (!g_tray.bus) return;
  GDBusNodeInfo* node = g_dbus_node_info_new_for_xml(kInterfaces, nullptr);
  static const GDBusInterfaceVTable item = {item_call, item_property, nullptr, {nullptr}};
  static const GDBusInterfaceVTable listed = {menu_call, item_property, nullptr, {nullptr}};
  g_dbus_connection_register_object(g_tray.bus, kItemPath, node->interfaces[0], &item, nullptr, nullptr, nullptr);
  g_dbus_connection_register_object(g_tray.bus, kMenuPath, node->interfaces[1], &listed, nullptr, nullptr, nullptr);
  g_dbus_node_info_unref(node);
  watch_menu(g_tray.menu);
  g_signal_connect(window, "action-enabled-changed", G_CALLBACK(+[](GActionGroup*, const char*, gboolean, gpointer) { menu_changed(); }), nullptr);
  g_signal_connect(window, "action-state-changed", G_CALLBACK(+[](GActionGroup*, const char*, GVariant*, gpointer) { menu_changed(); }), nullptr);
  g_bus_watch_name_on_connection(g_tray.bus, kWatcher, G_BUS_NAME_WATCHER_FLAGS_NONE, on_watcher, on_watcher_gone, nullptr, nullptr);
}

}  // namespace forge_tray

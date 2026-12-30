// Runs the generated GTK UI of a steps app for real (under a virtual display): prints the content size of the window,
// then clicks the visible button whose label is each argument in turn and prints the size again
// A line "dark=0|1" tells the theme that GTK was asked for. With FORGE_PORTAL=N another process first plays the settings
// portal of the desktop with that color scheme, and "portal:N" as an argument changes it.
// ("WIDTHxHEIGHT resizable=0|1 visible-labels, a disabled button marked with !"). After a quit effect the application ends by itself.
#include <gtk/gtk.h>
#include <unistd.h>

#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

#include "forge_app.hpp"

namespace {

std::vector<std::string> g_clicks;
std::size_t g_next = 0;

// The newest window that shows: the app's, or the question it is asking.
GtkWindow* the_window() {
  GListModel* windows = gtk_window_get_toplevels();
  for (guint i = g_list_model_get_n_items(windows); i > 0; --i) {
    GtkWindow* window = GTK_WINDOW(g_list_model_get_item(windows, i - 1));
    if (gtk_widget_get_visible(GTK_WIDGET(window))) return window;
  }
  return g_list_model_get_n_items(windows) == 0 ? nullptr : GTK_WINDOW(g_list_model_get_item(windows, 0));
}

void collect(GtkWidget* widget, std::vector<GtkWidget*>& out) {
  if (GTK_IS_BUTTON(widget) && gtk_widget_get_mapped(widget)) out.push_back(widget);
  for (GtkWidget* child = gtk_widget_get_first_child(widget); child; child = gtk_widget_get_next_sibling(child)) collect(child, out);
}

// The label of a button; the toggle button inside a dropdown has none.
const char* label_of(GtkWidget* button) {
  const char* label = gtk_button_get_label(GTK_BUTTON(button));
  return label ? label : "";
}

std::vector<GtkWidget*> visible_buttons() {
  std::vector<GtkWidget*> buttons;
  collect(GTK_WIDGET(the_window()), buttons);
  return buttons;
}

// With FORGE_GEOMETRY=1 a second line gives the rectangle of every visible button and of every 1 px high widget
// (the dividers) as x,y,w,h relative to the window content.
void collect_rects(GtkWidget* widget, GtkWidget* content, std::string& out) {
  const bool button = GTK_IS_BUTTON(widget);
  if (gtk_widget_get_mapped(widget) && (button || gtk_widget_get_height(widget) == 1)) {
    graphene_rect_t b;
    if (gtk_widget_compute_bounds(widget, content, &b))
      out += " " + std::string(button ? label_of(widget) : "line") + "=" + std::to_string(static_cast<int>(b.origin.x + 0.5f)) + "," +
             std::to_string(static_cast<int>(b.origin.y + 0.5f)) + "," + std::to_string(static_cast<int>(b.size.width + 0.5f)) + "," + std::to_string(static_cast<int>(b.size.height + 0.5f));
  }
  for (GtkWidget* child = gtk_widget_get_first_child(widget); child; child = gtk_widget_get_next_sibling(child)) collect_rects(child, content, out);
}

void geometry() {
  if (!std::getenv("FORGE_GEOMETRY")) return;
  std::string out = "geometry";
  collect_rects(gtk_window_get_child(the_window()), gtk_window_get_child(the_window()), out);
  std::printf("%s\n", out.c_str());
  std::fflush(stdout);
}

constexpr const char* kPortal = R"(<node><interface name="org.freedesktop.portal.Settings">
<method name="Read"><arg type="s" direction="in"/><arg type="s" direction="in"/><arg type="v" direction="out"/></method>
<method name="Set"><arg type="u" direction="in"/></method>
<signal name="SettingChanged"><arg type="s"/><arg type="s"/><arg type="v"/></signal></interface></node>)";
guint32 g_scheme = 0;

void on_portal_call(GDBusConnection* bus, const gchar*, const gchar* path, const gchar* interface, const gchar* method, GVariant* values, GDBusMethodInvocation* call, gpointer) {
  if (g_str_equal(method, "Read")) return g_dbus_method_invocation_return_value(call, g_variant_new("(v)", g_variant_new_variant(g_variant_new_uint32(g_scheme))));
  g_variant_get(values, "(u)", &g_scheme);
  g_dbus_connection_emit_signal(bus, nullptr, path, interface, "SettingChanged", g_variant_new("(ssv)", "org.freedesktop.appearance", "color-scheme", g_variant_new_uint32(g_scheme)), nullptr);
  g_dbus_method_invocation_return_value(call, nullptr);
}

void on_portal_bus(GDBusConnection* bus, const gchar*, gpointer) {
  static const GDBusInterfaceVTable calls = {on_portal_call, nullptr, nullptr, {}};
  GDBusNodeInfo* info = g_dbus_node_info_new_for_xml(kPortal, nullptr);
  g_dbus_connection_register_object(bus, "/org/freedesktop/portal/desktop", info->interfaces[0], &calls, nullptr, nullptr, nullptr);
}

[[noreturn]] void run_portal(const char* scheme) {
  g_scheme = static_cast<guint32>(std::atoi(scheme));
  g_bus_own_name(G_BUS_TYPE_SESSION, "org.freedesktop.portal.Desktop", G_BUS_NAME_OWNER_FLAGS_NONE, on_portal_bus, nullptr, nullptr, nullptr, nullptr);
  g_timeout_add_seconds(20, [](gpointer) -> gboolean { _exit(0); }, nullptr);
  g_main_loop_run(g_main_loop_new(nullptr, FALSE));
  _exit(0);
}

void report() {
  gboolean dark = FALSE;
  g_object_get(gtk_settings_get_default(), "gtk-application-prefer-dark-theme", &dark, nullptr);
  std::printf("dark=%d\n", dark ? 1 : 0);
  const char* title = gtk_window_get_title(the_window());
  std::printf("title=%s\n", title ? title : "");
  GtkWidget* content = gtk_window_get_child(the_window());
  // The size of the whole content widget, padding included (gtk_widget_get_width leaves the CSS padding out).
  graphene_rect_t box;
  if (!gtk_widget_compute_bounds(content, content, &box)) box = GRAPHENE_RECT_INIT(0, 0, 0, 0);
  std::printf("%dx%d resizable=%d", static_cast<int>(box.size.width + 0.5f), static_cast<int>(box.size.height + 0.5f), gtk_window_get_resizable(the_window()) ? 1 : 0);
  for (GtkWidget* button : visible_buttons()) std::printf(" %s%s", gtk_widget_is_sensitive(button) ? "" : "!", label_of(button));
  std::printf("\n");
  std::fflush(stdout);
  geometry();
}

gboolean step(gpointer) {
  if (!the_window() || !gtk_window_get_child(the_window()) || gtk_widget_get_width(gtk_window_get_child(the_window())) <= 0) return G_SOURCE_CONTINUE;
  report();
  if (g_next >= g_clicks.size()) std::exit(0);
  const std::string label = g_clicks[g_next++];
  if (label == "key:Enter") gtk_widget_activate_default(GTK_WIDGET(the_window()));  // what Enter does in a window with a default widget
  if (label == "key:Escape") {
    // The window's key controller gets the Escape key press (the display server's own key delivery is GTK's job).
    GListModel* controllers = gtk_widget_observe_controllers(GTK_WIDGET(the_window()));
    for (guint i = 0; i < g_list_model_get_n_items(controllers); ++i) {
      GtkEventController* controller = GTK_EVENT_CONTROLLER(g_list_model_get_item(controllers, i));
      gboolean handled = FALSE;
      if (GTK_IS_EVENT_CONTROLLER_KEY(controller)) g_signal_emit_by_name(controller, "key-pressed", static_cast<guint>(GDK_KEY_Escape), 0u, 0, &handled);
      g_object_unref(controller);
      if (handled) break;
    }
    g_object_unref(controllers);
  }
  if (label.rfind("portal:", 0) == 0) {
    GDBusConnection* bus = g_bus_get_sync(G_BUS_TYPE_SESSION, nullptr, nullptr);
    g_dbus_connection_call(bus, "org.freedesktop.portal.Desktop", "/org/freedesktop/portal/desktop", "org.freedesktop.portal.Settings", "Set",
                           g_variant_new("(u)", static_cast<guint32>(std::atoi(label.c_str() + 7))), nullptr, G_DBUS_CALL_FLAGS_NONE, -1, nullptr, nullptr, nullptr);
  }
  int w = 0, h = 0;
  if (std::sscanf(label.c_str(), "%dx%d", &w, &h) == 2) {
    gtk_window_set_default_size(the_window(), w, h);
    gtk_widget_set_size_request(gtk_window_get_child(the_window()), w, h);
  }
  for (GtkWidget* button : visible_buttons()) {
    if (label == label_of(button)) {
      gtk_widget_activate(button);
      break;
    }
  }
  g_timeout_add(1200, step, nullptr);
  return G_SOURCE_REMOVE;
}

}  // namespace

int main(int argc, char** argv) {
  if (const char* scheme = std::getenv("FORGE_PORTAL")) {
    if (fork() == 0) run_portal(scheme);
    sleep(1);  // it takes its name on the bus
  }
  for (int i = 1; i < argc; ++i) g_clicks.push_back(argv[i]);
  g_timeout_add(500, step, nullptr);
  char* only_program[] = {argv[0], nullptr};
  return forge_app::run_ui(1, only_program);
}

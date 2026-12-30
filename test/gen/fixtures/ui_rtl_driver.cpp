// Runs the generated GTK UI of an app with a right-to-left pack for real (under a virtual display) and prints where
// the controls are, as name=x,width in the window content; a label adds the side its text is drawn at and a progress
// bar where its fill starts. Each argument is one step: "lang:<tag>" chooses a language, <w>x<h> resizes the window
// and any other text clicks the visible button with that label. A line is printed at the start and after each step.
// FORGE_SHOT=<folder> also writes a picture of the window after each step, to look at.
#include <gtk/gtk.h>

#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

#include "forge_app.hpp"

namespace {

std::vector<std::string> g_steps;
std::size_t g_next = 0;

GtkWindow* the_window() {
  GListModel* windows = gtk_window_get_toplevels();
  return g_list_model_get_n_items(windows) == 0 ? nullptr : GTK_WINDOW(g_list_model_get_item(windows, 0));
}

// The buttons, labels and bars of the window content; what is inside them is theirs.
void collect(GtkWidget* widget, std::vector<GtkWidget*>& out) {
  if (!gtk_widget_get_mapped(widget)) return;
  if (GTK_IS_BUTTON(widget) || GTK_IS_LABEL(widget) || GTK_IS_PROGRESS_BAR(widget)) {
    out.push_back(widget);
    return;
  }
  for (GtkWidget* child = gtk_widget_get_first_child(widget); child; child = gtk_widget_get_next_sibling(child)) collect(child, out);
}

std::string name_of(GtkWidget* widget) {
  if (GTK_IS_BUTTON(widget)) {  // the button inside a dropdown has no label
    const char* label = gtk_button_get_label(GTK_BUTTON(widget));
    return label ? label : "";
  }
  if (GTK_IS_LABEL(widget)) return gtk_label_get_text(GTK_LABEL(widget));
  return "bar";
}

int rounded(float value) { return static_cast<int>(value + 0.5f); }

bool bounds(GtkWidget* widget, graphene_rect_t& out) { return gtk_widget_compute_bounds(widget, GTK_WIDGET(the_window()), &out); }

std::string extra(GtkWidget* widget, const graphene_rect_t& own) {
  if (GTK_IS_LABEL(widget)) {
    int x = 0, y = 0, width = 0, height = 0;
    gtk_label_get_layout_offsets(GTK_LABEL(widget), &x, &y);
    pango_layout_get_pixel_size(gtk_label_get_layout(GTK_LABEL(widget)), &width, &height);
    return x + width / 2 > own.size.width / 2 ? ",right" : ",left";
  }
  if (!GTK_IS_PROGRESS_BAR(widget)) return "";
  // The fill is the widget inside the trough.
  for (GtkWidget* trough = gtk_widget_get_first_child(widget); trough; trough = gtk_widget_get_next_sibling(trough)) {
    graphene_rect_t fill;
    if (GtkWidget* inside = gtk_widget_get_first_child(trough); inside && bounds(inside, fill)) return "," + std::to_string(rounded(fill.origin.x / 5) * 5);  // the trough has a border of its own
  }
  return "";
}

void shoot(GtkWidget* window) {
  const char* folder = std::getenv("FORGE_SHOT");
  if (!folder) return;
  GdkPaintable* paintable = gtk_widget_paintable_new(window);
  const int width = gtk_widget_get_width(window), height = gtk_widget_get_height(window);
  GtkSnapshot* snapshot = gtk_snapshot_new();
  gdk_paintable_snapshot(paintable, snapshot, width, height);
  if (GskRenderNode* node = gtk_snapshot_free_to_node(snapshot)) {
    GdkTexture* texture = gsk_renderer_render_texture(gtk_native_get_renderer(GTK_NATIVE(window)), node, nullptr);
    gdk_texture_save_to_png(texture, (std::string(folder) + "/" + std::to_string(g_next) + ".png").c_str());
    g_object_unref(texture);
    gsk_render_node_unref(node);
  }
  g_object_unref(paintable);
}

void report() {
  std::vector<GtkWidget*> widgets;
  collect(gtk_window_get_child(the_window()), widgets);
  for (GtkWidget* widget : widgets) {
    graphene_rect_t own;
    if (bounds(widget, own))
      std::printf("%s=%d,%d%s ", name_of(widget).c_str(), rounded(own.origin.x), rounded(own.size.width), extra(widget, own).c_str());
  }
  std::printf("\n");
  std::fflush(stdout);
  shoot(GTK_WIDGET(the_window()));
}

// A window that is on screen may not be laid out yet (a slow machine): every control reads as 0 wide then.
bool laid_out() {
  if (!the_window() || !gtk_window_get_child(the_window())) return false;
  std::vector<GtkWidget*> widgets;
  collect(gtk_window_get_child(the_window()), widgets);
  for (GtkWidget* widget : widgets)
    if (gtk_widget_get_width(widget) <= 0) return false;
  return !widgets.empty();
}

gboolean step(gpointer) {
  static int waits = 0;
  if (!laid_out() && ++waits < 200) {  // at most 20 seconds, then the test reports what there is
    g_timeout_add(100, step, nullptr);
    return G_SOURCE_REMOVE;
  }
  waits = 0;
  report();
  if (g_next >= g_steps.size()) std::exit(0);
  const std::string wanted = g_steps[g_next++];
  int width = 0, height = 0;
  if (std::sscanf(wanted.c_str(), "%dx%d", &width, &height) == 2) {
    gtk_window_set_default_size(the_window(), width, height);
  } else if (wanted.rfind("lang:", 0) == 0) {
    forge_app::choose_language(wanted.substr(5));
  } else {
    std::vector<GtkWidget*> widgets;
    collect(gtk_window_get_child(the_window()), widgets);
    for (GtkWidget* widget : widgets)
      if (GTK_IS_BUTTON(widget) && name_of(widget) == wanted) gtk_widget_activate(widget);
  }
  g_timeout_add(500, step, nullptr);
  return G_SOURCE_REMOVE;
}

}  // namespace

int main(int argc, char** argv) {
  for (int i = 1; i < argc; ++i) g_steps.push_back(argv[i]);
  g_timeout_add(200, step, nullptr);
  return forge_app::run_ui(1, argv);
}

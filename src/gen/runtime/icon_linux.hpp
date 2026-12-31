// Draws the icons of the app with Cairo, which GTK 4 brings. currentColor is the CSS color of the widget.
#pragma once
#include <gtk/gtk.h>

#include <algorithm>

#include "icon_data.hpp"

namespace forge_icons {

inline double channel(std::uint32_t rgba, int shift) { return static_cast<double>((rgba >> shift) & 0xff) / 255; }

inline void add_path(cairo_t* cr, const Icon& icon, const Path& path) {
  const std::int16_t* p = path.points;
  const auto x = [&](int i) { return static_cast<double>(p[2 * i]) * icon.unit; };
  const auto y = [&](int i) { return static_cast<double>(p[2 * i + 1]) * icon.unit; };
  cairo_new_path(cr);
  for (int i = 0; i < path.command_count; ++i) {
    switch (path.commands[i]) {
      case kMove: cairo_move_to(cr, x(0), y(0)), p += 2; break;
      case kLine: cairo_line_to(cr, x(0), y(0)), p += 2; break;
      case kCubic: cairo_curve_to(cr, x(0), y(0), x(1), y(1), x(2), y(2)), p += 6; break;
      default: cairo_close_path(cr); break;
    }
  }
}

// Draws into the rectangle x, y, width, height.
inline void draw(cairo_t* cr, const Icon& icon, double x, double y, double width, double height, const GdkRGBA& current) {
  const double scale = std::min(width / icon.width, height / icon.height);
  cairo_save(cr);
  cairo_translate(cr, x + (width - icon.width * scale) / 2, y + (height - icon.height * scale) / 2);
  cairo_scale(cr, scale, scale);
  cairo_rectangle(cr, 0, 0, icon.width, icon.height);
  cairo_clip(cr);
  for (int i = 0; i < icon.path_count; ++i) {
    const Path& path = icon.paths[i];
    cairo_pattern_t* gradient = nullptr;
    if (path.paint == kLinear) {
      gradient = cairo_pattern_create_linear(path.line[0], path.line[1], path.line[2], path.line[3]);
      for (int s = 0; s < path.stop_count; ++s) {
        const std::uint32_t rgba = path.stops[s].rgba;
        cairo_pattern_add_color_stop_rgba(gradient, path.stops[s].offset, channel(rgba, 24), channel(rgba, 16), channel(rgba, 8), channel(rgba, 0));
      }
      cairo_set_source(cr, gradient);
    } else if (path.paint == kCurrent) {
      cairo_set_source_rgba(cr, current.red, current.green, current.blue, current.alpha * channel(path.rgba, 0));
    } else {
      cairo_set_source_rgba(cr, channel(path.rgba, 24), channel(path.rgba, 16), channel(path.rgba, 8), channel(path.rgba, 0));
    }
    add_path(cr, icon, path);
    if (path.stroke > 0) {
      cairo_set_line_width(cr, path.stroke);
      cairo_set_miter_limit(cr, path.miter);
      cairo_set_line_cap(cr, path.cap == 1 ? CAIRO_LINE_CAP_ROUND : path.cap == 2 ? CAIRO_LINE_CAP_SQUARE : CAIRO_LINE_CAP_BUTT);
      cairo_set_line_join(cr, path.join == 1 ? CAIRO_LINE_JOIN_ROUND : path.join == 2 ? CAIRO_LINE_JOIN_BEVEL : CAIRO_LINE_JOIN_MITER);
      cairo_stroke(cr);
    } else {
      cairo_set_fill_rule(cr, path.evenodd ? CAIRO_FILL_RULE_EVEN_ODD : CAIRO_FILL_RULE_WINDING);
      cairo_fill(cr);
    }
    if (gradient) cairo_pattern_destroy(gradient);
  }
  cairo_restore(cr);
}

inline void draw_widget(GtkDrawingArea* area, cairo_t* cr, int width, int height, gpointer data) {
  GdkRGBA color;
#if GTK_CHECK_VERSION(4, 10, 0)
  gtk_widget_get_color(GTK_WIDGET(area), &color);
#else
  gtk_style_context_get_color(gtk_widget_get_style_context(GTK_WIDGET(area)), &color);
#endif
  // On a button that does nothing now, the icon is faded as a whole.
  const bool faded = !gtk_widget_is_sensitive(GTK_WIDGET(area));
  if (faded) cairo_push_group(cr);
  draw(cr, *static_cast<const Icon*>(data), 0, 0, width, height, color);
  if (faded) {
    cairo_pop_group_to_source(cr);
    cairo_paint_with_alpha(cr, 0.4);
  }
}

// A widget that shows the icon in whatever size it gets.
inline GtkWidget* widget(const Icon& icon) {
  GtkWidget* area = gtk_drawing_area_new();
  g_signal_connect(area, "state-flags-changed", G_CALLBACK(+[](GtkWidget* changed, GtkStateFlags, gpointer) { gtk_widget_queue_draw(changed); }), nullptr);
  gtk_drawing_area_set_draw_func(GTK_DRAWING_AREA(area), draw_widget, const_cast<Icon*>(&icon), nullptr);
  return area;
}

}  // namespace forge_icons

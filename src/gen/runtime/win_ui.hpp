// The window of a generated Windows app: a tree of widgets over the standard Win32 controls, laid out by win_layout.hpp.
// The generated ui_windows.cpp builds the tree; win_surface.hpp connects it to the states of the app.
#pragma once
#include <windows.h>

#if defined(FORGE_RTL) && defined(FORGE_ICONS)
#include <commctrl.h>
#endif

#include <cstddef>
#include <cstdint>
#include <memory>
#include <string>
#include <vector>

#include "win_layout.hpp"
#ifdef FORGE_ICONS
#include "icon_data.hpp"
#endif

namespace forge::win {

enum class Kind {
  Box,
  Text,
  Button,
  Select,
  Progress,
#ifdef FORGE_ICONS
  Icon,  // drawn by the window, like a box
#endif
};

// A color of the CSS, 0xRRGGBBAA; `set` tells an absent color from a transparent one.
struct Color {
  bool set = false;
  std::uint32_t rgba = 0;
  int system = 0;  // a GetSysColor index plus one: asked at paint time, so it follows the theme
};
constexpr Color rgba(std::uint32_t value) { return {true, value}; }
constexpr Color system_color(int index) { return {true, 0x000000ff, index + 1}; }

// What the CSS decides about a widget, in 96 DPI pixels. An @media variant changes a copy of it.
struct Props {
  Style layout;
  Color color, background;
  int radius = 0;
  int font_size = 0;    // 0: the system's
  int font_weight = 0;  // 0: the system's
  Align text_align = Align::Start;
#ifdef FORGE_RTL
  bool rtl = false;  // the direction of the window, for the rules that depend on it
#endif
};

// @media: kAuto means "no limit". Later variants win.
struct Variant {
  int min_width = kAuto, max_width = kAuto, min_height = kAuto, max_height = kAuto;
  void (*apply)(Props& props) = nullptr;
};

struct Widget {
  Kind kind = Kind::Box;
  Props base;
  std::vector<Variant> variants;
  std::vector<Widget*> children;
  int handler = -1;           // button: what on_click receives
  bool primary = false;       // the default button (Enter)
  bool cancel = false;        // answers Escape
  bool custom = false;        // button: drawn with the CSS colors instead of the system's look
  bool indeterminate = false; // progress
  bool wraps = false;         // text: white-space: normal
#ifdef FORGE_MNEMONICS
  bool mnemonics = false;     // button: its text marks a shortcut letter with "&"
#endif
#ifdef FORGE_ICONS
  const forge_icons::Icon* icon = nullptr;  // Kind::Icon, or a button that shows one
  HICON image = nullptr;                    // button: the icon as the control holds it
  int image_size = 0;
  bool icon_only = false;                   // the button has no text
  std::uint32_t image_color = 0;
#endif

  // Kept by the window.
  Props now;
  Item item;
  HWND handle = nullptr;
  HFONT font = nullptr;
  int font_key[3] = {0, 0, 0};
  std::string text;
  std::vector<std::string> choices;
  int selected = 0;
  double fraction = 0;
  bool enabled = true;
  COLORREF behind = 0;  // the color the widget is drawn on
#if defined(FORGE_RTL) && defined(FORGE_ICONS)
  HIMAGELIST images = nullptr;  // button with a text: its icon, when it has to sit at the right
#endif
};

// An item of the menu of the window.
struct MenuEntry {
  std::string text;
  bool checked = false, enabled = true;
  bool operator==(const MenuEntry&) const = default;
};

class Window {
 public:
  Window();
  ~Window();
  Window(const Window&) = delete;
  Window& operator=(const Window&) = delete;

  // Building the tree, before run().
  Widget* root() { return widgets_.front().get(); }
  Widget* add(Kind kind, Widget* parent);
  void add_step(Widget* page, int width, int height);  // one page of <steps>
  void set_size(int width, int height) { width_ = width, height_ = height; }  // initial and minimum
  void (*on_click)(int handler) = nullptr;
  void (*on_select)(Widget* widget, int index) = nullptr;
  void (*on_menu)(int index) = nullptr;

  // Before or while the window is open, on the UI thread.
  void set_title(const std::string& title);
  void set_menu(const std::string& title, const std::vector<MenuEntry>& entries);  // the only menu of the menu bar
  void set_text(Widget* widget, const std::string& text);
  void set_choices(Widget* widget, const std::vector<std::string>& names, int selected);
  void set_visible(Widget* widget, bool visible);
  void set_enabled(Widget* widget, bool enabled);
  void set_fraction(Widget* widget, double fraction);
  void show_step(std::size_t index);
  std::size_t step() const { return step_; }
  std::size_t step_count() const { return steps_.size(); }
  void close();
#ifdef FORGE_RTL
  void set_rtl(bool rtl);  // the direction of the active language: the window is mirrored
#endif

  int run();  // opens the window and returns the exit code when it closes

 private:
  struct Step {
    Widget* page;
    int width, height;
  };
  static LRESULT CALLBACK procedure(HWND window, UINT message, WPARAM wparam, LPARAM lparam);
  LRESULT handle_message(HWND window, UINT message, WPARAM wparam, LPARAM lparam);
  int scaled(int value) const;
  Size outer_size(int width, int height) const;
  void create_controls(Widget& widget);
  void prepare(Widget& widget, int width, int height);
  void update_font(Widget& widget);
  Size natural_size(const Widget& widget) const;
  void place(Widget& widget, bool visible);
  void layout();
  void layout_soon();
  void find_colors(Widget& widget, COLORREF behind);
  void paint(HDC dc, Widget& widget);
  void draw_button(const DRAWITEMSTRUCT& draw);
#ifdef FORGE_ICONS
  void update_image(Widget& widget);
#endif
  void draw_menu_title(const DRAWITEMSTRUCT& draw);
  void draw_menu_border();
  HFONT menu_font() const;
  void apply_theme();
  Widget* find(Widget& from, bool Widget::*flag);
  Widget* page() { return steps_.empty() ? root() : steps_[step_].page; }
  Widget* focused() const;
  void focus_default();
  void click(Widget& widget);
  bool handle_key(const MSG& message);
  void resize_to_step();

  std::vector<std::unique_ptr<Widget>> widgets_;
  std::vector<Step> steps_;
  std::size_t step_ = 0;
  std::string title_;
  int width_ = 320, height_ = 120;
  UINT dpi_ = 96;
  HWND window_ = nullptr;
  HWND last_focus_ = nullptr;
  bool layout_pending_ = false;
  HMENU menu_bar_ = nullptr, menu_ = nullptr;  // destroyed with the window
  std::string menu_title_;
  std::vector<MenuEntry> menu_entries_;
  HBRUSH menu_brush_ = nullptr;
#ifdef FORGE_RTL
  void direct(Widget& widget);
  void mirror_window();
  void mirror_menu();
  bool rtl_ = false;
#endif
};

}  // namespace forge::win

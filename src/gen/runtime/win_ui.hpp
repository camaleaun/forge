// The window of a generated Windows app: a tree of widgets over the standard Win32 controls, laid out by win_layout.hpp.
// The generated ui_windows.cpp builds the tree; win_surface.hpp connects it to the states of the app.
#pragma once
#include <windows.h>

#if defined(FORGE_RTL) && defined(FORGE_ICONS)
#include <commctrl.h>
#endif

#include <cstddef>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <new>  // placement new only: widgets are built in static memory

#include "win_layout.hpp"
#ifdef FORGE_ICONS
#include "icon_data.hpp"
#endif

// What the app uses of the window; compiled without the definitions of CMakeLists.txt, everything.
#ifndef FORGE_HAS_SELECT
#define FORGE_HAS_SELECT 1
#endif
#ifndef FORGE_HAS_PROGRESS
#define FORGE_HAS_PROGRESS 1
#endif
#ifndef FORGE_HAS_STEPS
#define FORGE_HAS_STEPS 1
#endif
#ifndef FORGE_HAS_MENU
#define FORGE_HAS_MENU 1
#endif
#ifndef FORGE_HAS_LINK
#define FORGE_HAS_LINK 1
#endif
#ifndef FORGE_HAS_CUSTOM_BUTTON
#define FORGE_HAS_CUSTOM_BUTTON 1
#endif
#ifndef FORGE_HAS_VARIANTS
#define FORGE_HAS_VARIANTS 1
#endif
#ifndef FORGE_HAS_BACKGROUND
#define FORGE_HAS_BACKGROUND 1
#endif

namespace forge::win {

enum class Kind {
  Box,
  Text,
  Button,
#if FORGE_HAS_SELECT
  Select,
#endif
#if FORGE_HAS_PROGRESS
  Progress,
#endif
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
  Color color;
#if FORGE_HAS_BACKGROUND
  Color background;
#endif
  int radius = 0;
  int font_size = 0;    // 0: the system's
  int font_weight = 0;  // 0: the system's
  Align text_align = Align::Start;
#ifdef FORGE_RTL
  bool rtl = false;  // the direction of the window, for the rules that depend on it
#endif
};

// A UTF-8 text the window keeps a copy of. Without std::string, which would bring the exceptions of the C++ library.
class Str {
 public:
  const char* get() const { return data_ ? data_ : ""; }
  bool empty() const { return get()[0] == '\0'; }
  bool set(const char* text) {  // true when the text is another one
    if (std::strcmp(get(), text) == 0) return false;
    char* const copy = _strdup(text);
    std::free(data_);
    data_ = copy;
    return true;
  }

 private:
  char* data_ = nullptr;
};

#if FORGE_HAS_VARIANTS
// @media: kAuto means "no limit". Later variants win.
struct Variant {
  int min_width = kAuto, max_width = kAuto, min_height = kAuto, max_height = kAuto;
  void (*apply)(Props& props) = nullptr;
};

// The variants of a widget: a static table of the generated code.
struct Variants {
  const Variant* first = nullptr;
  const Variant* last = nullptr;
  Variants() = default;
  template <std::size_t N>
  Variants(const Variant (&table)[N]) : first(table), last(table + N) {}
  const Variant* begin() const { return first; }
  const Variant* end() const { return last; }
};
#endif

struct Widget {
  Kind kind = Kind::Box;
  Props base;
#if FORGE_HAS_VARIANTS
  Variants variants;
#endif
  Chain<Widget> children;
  Widget* next = nullptr;     // in the children of its parent
  int state = -1;             // the state of the app its text follows (apps without language packs)
#if FORGE_HAS_STEPS
  Widget* next_step = nullptr;  // a page of <steps>: the one after it, and the size of its window
  int step_width = 0, step_height = 0;
#endif
  int handler = -1;           // button: what on_click receives
  bool primary = false;       // the default button (Enter)
  bool cancel = false;        // answers Escape
#if FORGE_HAS_CUSTOM_BUTTON
#if FORGE_HAS_LINK
  bool link = false;          // a custom button drawn as an underlined link
#endif
  bool custom = false;        // button: drawn with the CSS colors instead of the system's look
#endif
#if FORGE_HAS_PROGRESS
  bool indeterminate = false; // progress
#endif
#if FORGE_HAS_WRAP
  bool wraps = false;         // text: white-space: normal
#endif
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
  Str text;
#if FORGE_HAS_SELECT
  Str* choices = nullptr;
  int choice_count = 0;
  int selected = 0;
#endif
#if FORGE_HAS_PROGRESS
  double fraction = 0;
#endif
  bool enabled = true;
#if FORGE_HAS_BACKGROUND
  COLORREF behind = 0;  // the color the widget is drawn on
#endif
#if defined(FORGE_RTL) && defined(FORGE_ICONS)
  HIMAGELIST images = nullptr;  // button with a text: its icon, when it has to sit at the right
#endif
};

// An item of the menu of the window.
#if FORGE_HAS_MENU
struct MenuEntry {
  const char* text;
  bool checked, enabled;
};
#endif

// Room for the widgets of an app: the generated code says how many there are.
template <std::size_t N>
struct WidgetMemory {
  alignas(Widget) unsigned char bytes[N * sizeof(Widget)];
};

class Window {
 public:
  template <std::size_t N>
  explicit Window(WidgetMemory<N>& memory) : widgets_(reinterpret_cast<Widget*>(memory.bytes)) {
    make();  // the root
  }
  ~Window();
  Window(const Window&) = delete;
  Window& operator=(const Window&) = delete;

  // Building the tree, before run().
  Widget* root() { return widgets_; }
  Widget* add(Kind kind, Widget* parent);
#if FORGE_HAS_STEPS
  void add_step(Widget* page, int width, int height);  // one page of <steps>
#endif
  void set_size(int width, int height) { width_ = width, height_ = height; }  // initial and minimum
  void (*on_click)(int handler) = nullptr;
  bool (*on_close)() = nullptr;  // false keeps the window open
#ifdef FORGE_SETUP_SCREENS
  // A question with two buttons; the second word is the default, and Escape answers it too.
  bool confirm(const char* question, const char* yes, const char* no);
#endif
#if FORGE_HAS_SELECT
  void (*on_select)(Widget* widget, int index) = nullptr;
#endif
#if FORGE_HAS_MENU
  void (*on_menu)(int index) = nullptr;
#endif

  // Before or while the window is open, on the UI thread.
  // Every text is UTF-8 and copied.
  void set_title(const char* title);
#if FORGE_HAS_MENU
  void set_menu(const char* title, const MenuEntry* entries, int count);  // the only menu of the menu bar
#endif
  void set_text(Widget* widget, const char* text);
  void set_state_text(int state, const char* text);  // the widgets that follow `state`
#if FORGE_HAS_SELECT
  void set_choices(Widget* widget, const char* const* names, int count, int selected);
#endif
  void set_visible(Widget* widget, bool visible);
  void set_enabled(Widget* widget, bool enabled);
#if FORGE_HAS_PROGRESS
  void set_fraction(Widget* widget, double fraction);
#endif
#if FORGE_HAS_STEPS
  const Widget* shown_step() const;  // its text, if any, is the title of the window
  void show_step(std::size_t index);
  std::size_t step() const { return step_; }
  std::size_t step_count() const { return step_count_; }
#else
  void show_step(std::size_t) {}  // without <steps> there is nowhere to go
  std::size_t step() const { return 0; }
  std::size_t step_count() const { return 0; }
#endif
  void close();
#ifdef FORGE_RTL
  void set_rtl(bool rtl);  // the direction of the active language: the window is mirrored
#endif

  int run();  // opens the window and returns the exit code when it closes

 private:
#if FORGE_HAS_MENU
  struct ShownEntry {  // an item as the menu has it
    Str text;
    bool checked, enabled;
  };
#endif
  Widget* make();
#if FORGE_HAS_STEPS
  Widget* step_page(std::size_t index) const;
#endif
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
#if FORGE_HAS_BACKGROUND
  void find_colors(Widget& widget, COLORREF behind);
#endif
  COLORREF behind_of(const Widget& widget) const;  // the color the widget is drawn on
  void paint(HDC dc, Widget& widget);
#if FORGE_HAS_CUSTOM_BUTTON
  void draw_button(const DRAWITEMSTRUCT& draw);
#endif
#ifdef FORGE_ICONS
  void update_image(Widget& widget);
#endif
#if FORGE_HAS_MENU
  void draw_menu_title(const DRAWITEMSTRUCT& draw);
  void draw_menu_border();
  HFONT menu_font() const;
#endif
  void apply_theme();
  Widget* find(Widget& from, bool Widget::*flag);
  Widget* page() {
#if FORGE_HAS_STEPS
    if (step_count_ > 0) return step_page(step_);
#endif
    return root();
  }
  Widget* focused() const;
  void focus_default();
  void click(Widget& widget);
  bool handle_key(const MSG& message);
#if FORGE_HAS_STEPS
  void resize_to_step();
#endif

  Widget* widgets_;  // the memory of the app, the first one is the root
  std::size_t count_ = 0;
#if FORGE_HAS_STEPS
  Widget* steps_ = nullptr;  // the pages of <steps>, linked by next_step
  std::size_t step_count_ = 0;
  std::size_t step_ = 0;
#endif
  Str title_;
  int width_ = 320, height_ = 120;
  UINT dpi_ = 96;
  HWND window_ = nullptr;
  HWND last_focus_ = nullptr;
  bool layout_pending_ = false;
#if FORGE_HAS_MENU
  HMENU menu_bar_ = nullptr, menu_ = nullptr;  // destroyed with the window
  Str menu_title_;
  ShownEntry* menu_entries_ = nullptr;
  int menu_count_ = 0;
  HBRUSH menu_brush_ = nullptr;
#endif
#ifdef FORGE_RTL
  void direct(Widget& widget);
  void mirror_window();
#if FORGE_HAS_MENU
  void mirror_menu();
#endif
  bool rtl_ = false;
#endif
};

}  // namespace forge::win

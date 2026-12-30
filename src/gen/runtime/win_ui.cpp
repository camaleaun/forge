#include "win_ui.hpp"

#include <commctrl.h>
#include <uxtheme.h>

#include <algorithm>
#include <cstdlib>
#include <cstring>

#include "win_theme.hpp"
#ifdef FORGE_ICONS
#include "win_icon.hpp"
#endif

namespace forge::win {
namespace {

constexpr UINT kLayoutMessage = WM_APP + 1;
constexpr int kFirstId = 100;  // control ids: above IDOK and IDCANCEL, which the dialog keys send
#if FORGE_HAS_MENU
constexpr UINT kFirstMenuItem = 0x4000;  // above the ids of the controls
#endif
#if FORGE_HAS_PROGRESS
constexpr int kProgressRange = 1000;
#endif

// UTF-8 as UTF-16, for one call into Windows. Without std::wstring, which brings the exceptions of the C++ library.
class Wide {
 public:
  explicit Wide(const char* text) {
    const int size = MultiByteToWideChar(CP_UTF8, 0, text, -1, nullptr, 0);
    reserve(size);
    if (data_ == small_ && size > kSmall) return;  // no memory: empty
    MultiByteToWideChar(CP_UTF8, 0, text, -1, data_, size);
#ifdef FORGE_RTL
    const std::wstring shown = shown_isolates(data_);
    reserve(static_cast<int>(shown.size()) + 1);
    if (data_ != small_ || shown.size() < static_cast<std::size_t>(kSmall)) std::memcpy(data_, shown.c_str(), (shown.size() + 1) * sizeof(wchar_t));
#endif
  }
  ~Wide() { reserve(0); }
  Wide(const Wide&) = delete;
  Wide& operator=(const Wide&) = delete;
  wchar_t* c_str() { return data_; }
  bool empty() const { return data_[0] == L'\0'; }

 private:
  static constexpr int kSmall = 96;
  void reserve(int size) {  // the content is lost
    if (data_ != small_) std::free(data_);
    data_ = small_;
    if (size > kSmall)
      if (void* memory = std::malloc(static_cast<std::size_t>(size) * sizeof(wchar_t))) data_ = static_cast<wchar_t*>(memory);
    data_[0] = L'\0';
  }
  wchar_t small_[kSmall];
  wchar_t* data_ = small_;
};

// The color painted over `behind` (GDI has no alpha for plain fills).
COLORREF over(Color color, COLORREF behind) {
  if (color.system) return theme::color(color.system - 1);
  const int alpha = static_cast<int>(color.rgba & 0xff);
  const auto mix = [alpha](int front, int back) { return (front * alpha + back * (255 - alpha) + 127) / 255; };
  return RGB(mix(static_cast<int>(color.rgba >> 24), GetRValue(behind)), mix(static_cast<int>(color.rgba >> 16 & 0xff), GetGValue(behind)),
             mix(static_cast<int>(color.rgba >> 8 & 0xff), GetBValue(behind)));
}

void fill(HDC dc, const RECT& area, COLORREF color, int radius) {
  SetDCBrushColor(dc, color);
#if FORGE_HAS_BACKGROUND || FORGE_HAS_CUSTOM_BUTTON
  if (radius > 0) {  // the only shapes with rounded corners
    const HGDIOBJ brush = SelectObject(dc, GetStockObject(DC_BRUSH)), pen = SelectObject(dc, GetStockObject(NULL_PEN));
    RoundRect(dc, area.left, area.top, area.right + 1, area.bottom + 1, 2 * radius, 2 * radius);
    SelectObject(dc, pen);
    SelectObject(dc, brush);
    return;
  }
#endif
  FillRect(dc, &area, static_cast<HBRUSH>(GetStockObject(DC_BRUSH)));
}

#if FORGE_HAS_BACKGROUND || defined(FORGE_ICONS)
RECT to_rect(const Rect& rect) { return {rect.x, rect.y, rect.x + rect.w, rect.y + rect.h}; }
#endif

#ifdef FORGE_ICONS
constexpr int kButtonIcon = 16, kButtonIconGap = 6;

std::uint32_t opaque(COLORREF color) {
  return static_cast<std::uint32_t>(GetRValue(color)) << 24 | static_cast<std::uint32_t>(GetGValue(color)) << 16 |
         static_cast<std::uint32_t>(GetBValue(color)) << 8 | 0xff;
}
#endif

#if FORGE_HAS_VARIANTS
bool matches(const Variant& variant, int width, int height) {
  return (variant.min_width == kAuto || width >= variant.min_width) && (variant.max_width == kAuto || width <= variant.max_width) &&
         (variant.min_height == kAuto || height >= variant.min_height) && (variant.max_height == kAuto || height <= variant.max_height);
}
#endif

}  // namespace

Widget* Window::make() { return ::new (static_cast<void*>(widgets_ + count_++)) Widget(); }

Window::~Window() {
  for (Widget* widget = widgets_; widget != widgets_ + count_; ++widget) {
    if (widget->font) DeleteObject(widget->font);
#ifdef FORGE_ICONS
    if (widget->image) DestroyIcon(widget->image);
#ifdef FORGE_RTL
    if (widget->images) ImageList_Destroy(widget->images);
#endif
#endif
  }
#if FORGE_HAS_MENU
  if (menu_brush_) DeleteObject(menu_brush_);
#endif
}

Widget* Window::add(Kind kind, Widget* parent) {
  Widget* widget = make();
  widget->kind = kind;
  parent->children.push_back(widget);
  return widget;
}

#if FORGE_HAS_STEPS
void Window::add_step(Widget* page, int width, int height) {
  page->item.hidden = step_count_ > 0;
  page->step_width = width;
  page->step_height = height;
  Widget** link = &steps_;
  while (*link) link = &(*link)->next_step;
  *link = page;
  ++step_count_;
}

Widget* Window::step_page(std::size_t index) const {
  Widget* page = steps_;
  while (index-- > 0) page = page->next_step;
  return page;
}
#endif

// DT_NOPREFIX, except for a text that marks a shortcut letter.
static UINT literal_flag([[maybe_unused]] const Widget& widget) {
#ifdef FORGE_MNEMONICS
  if (widget.mnemonics) return 0;
#endif
  return DT_NOPREFIX;
}

#if FORGE_HAS_WRAP
static int wrapped_height(const void* context, int width);  // below, next to natural_size
#endif

int Window::scaled(int value) const { return MulDiv(value, static_cast<int>(dpi_), 96); }

// The size of the whole window for a content area of width x height.
Size Window::outer_size(int width, int height) const {
#if FORGE_HAS_STEPS
  const DWORD style = step_count_ == 0 ? WS_OVERLAPPEDWINDOW : WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX;
#else
  const DWORD style = WS_OVERLAPPEDWINDOW;
#endif
#if FORGE_HAS_MENU
  const BOOL menu = menu_bar_ != nullptr;
#else
  const BOOL menu = FALSE;
#endif
  RECT area = {0, 0, scaled(width), scaled(height)};
  AdjustWindowRectExForDpi(&area, style, menu, 0, dpi_);
  return {area.right - area.left, area.bottom - area.top};
}

// --- State ----------------------------------------------------------------------------------------

void Window::set_title(const char* title) {
  title_.set(title);
  if (window_) SetWindowTextW(window_, Wide(title).c_str());
}

#if FORGE_HAS_MENU
void Window::set_menu(const char* title, const MenuEntry* entries, int count) {
  if (!menu_bar_) {
    menu_bar_ = CreateMenu();
    menu_ = CreatePopupMenu();
    AppendMenuW(menu_bar_, MF_POPUP, reinterpret_cast<UINT_PTR>(menu_), L"");
  }
  const auto put = [](HMENU menu, UINT position, const char* text, UINT mask, UINT state) {
    Wide plain(text);
    std::size_t length = 0;
    for (const wchar_t* c = plain.c_str(); *c; ++c) length += *c == L'&' ? 2 : 1;  // a single & underlines the next letter
    wchar_t* const shown = static_cast<wchar_t*>(std::malloc((length + 1) * sizeof(wchar_t)));
    if (!shown) return;
    wchar_t* at = shown;
    for (const wchar_t* c = plain.c_str(); *c; ++c) {
      *at++ = *c;
      if (*c == L'&') *at++ = L'&';
    }
    *at = L'\0';
    MENUITEMINFOW info = {};
    info.cbSize = sizeof(info);
    info.fMask = MIIM_STRING | mask;
    info.fState = state;
    info.dwTypeData = shown;
    SetMenuItemInfoW(menu, position, TRUE, &info);
    std::free(shown);
  };
  if (menu_title_.set(title)) {
    put(menu_bar_, 0, title, 0, 0);
    if (window_) DrawMenuBar(window_);
  }
  if (count > menu_count_) {
    void* const memory = std::realloc(menu_entries_, static_cast<std::size_t>(count) * sizeof(ShownEntry));
    if (!memory) return;
    menu_entries_ = static_cast<ShownEntry*>(memory);
    std::memset(static_cast<void*>(menu_entries_ + menu_count_), 0, static_cast<std::size_t>(count - menu_count_) * sizeof(ShownEntry));
    menu_count_ = count;
  }
  for (UINT i = 0; i < static_cast<UINT>(count); ++i) {
    const MenuEntry& entry = entries[i];
    ShownEntry& shown = menu_entries_[i];
    const bool added = static_cast<int>(i) >= GetMenuItemCount(menu_);
    if (added) AppendMenuW(menu_, MF_STRING, kFirstMenuItem + i, L"");
    const bool renamed = shown.text.set(entry.text);
    if (!added && !renamed && shown.checked == entry.checked && shown.enabled == entry.enabled) continue;
    shown.checked = entry.checked;
    shown.enabled = entry.enabled;
    put(menu_, i, entry.text, MIIM_STATE, static_cast<UINT>((entry.checked ? MFS_CHECKED : 0) | (entry.enabled ? 0 : MFS_DISABLED)));
  }
#ifdef FORGE_RTL
  mirror_menu();  // new items have no direction yet
#endif
}
#endif

void Window::set_text(Widget* widget, const char* text) {
  const bool changed = widget->text.set(text);
#if FORGE_HAS_STEPS
  if (changed && widget == shown_step()) set_title(text);  // the title of the screen
#endif
  if (!changed || !widget->handle) return;
  SetWindowTextW(widget->handle, Wide(text).c_str());
  layout_soon();
}

void Window::set_state_text(int state, const char* text) {
  for (Widget* widget = widgets_; widget != widgets_ + count_; ++widget)
    if (widget->state == state) set_text(widget, text);
}

#if FORGE_HAS_SELECT
void Window::set_choices(Widget* widget, const char* const* names, int count, int selected) {
  bool changed = count != widget->choice_count;
  if (changed) {
    for (int i = 0; i < widget->choice_count; ++i) widget->choices[i].set("");
    std::free(widget->choices);
    widget->choices = static_cast<Str*>(std::calloc(static_cast<std::size_t>(count), sizeof(Str)));
    widget->choice_count = widget->choices ? count : 0;
  }
  for (int i = 0; i < widget->choice_count; ++i)
    if (widget->choices[i].set(names[i])) changed = true;
  widget->selected = selected;
  if (!widget->handle) return;
  if (changed) {
    SendMessageW(widget->handle, CB_RESETCONTENT, 0, 0);
    for (int i = 0; i < widget->choice_count; ++i)
      SendMessageW(widget->handle, CB_ADDSTRING, 0, reinterpret_cast<LPARAM>(Wide(widget->choices[i].get()).c_str()));
    layout_soon();
  }
  SendMessageW(widget->handle, CB_SETCURSEL, static_cast<WPARAM>(selected), 0);
}
#endif

void Window::set_visible(Widget* widget, bool visible) {
  if (widget->item.hidden == !visible) return;
  widget->item.hidden = !visible;
  layout_soon();
}

void Window::set_enabled(Widget* widget, bool enabled) {
  if (widget->enabled == enabled) return;
  widget->enabled = enabled;
  if (!widget->handle) return;
  // A disabled control that keeps the focus would swallow the keys: the window holds it meanwhile.
  if (!enabled && GetFocus() == widget->handle) SetFocus(window_);
  EnableWindow(widget->handle, enabled);
  if (enabled && GetFocus() == window_) focus_default();
}

#if FORGE_HAS_PROGRESS
void Window::set_fraction(Widget* widget, double fraction) {
  widget->fraction = fraction;
  if (widget->handle) SendMessageW(widget->handle, PBM_SETPOS, static_cast<WPARAM>(fraction * kProgressRange + 0.5), 0);
}
#endif

#if FORGE_HAS_STEPS
const Widget* Window::shown_step() const {
  const Widget* page = steps_;
  for (std::size_t i = 0; page && i < step_; ++i) page = page->next_step;
  return page;
}

void Window::show_step(std::size_t index) {
  if (index >= step_count_) return;
  step_ = index;
  std::size_t i = 0;
  for (Widget* each = steps_; each; each = each->next_step) each->item.hidden = i++ != index;
  if (const Widget* page = shown_step(); page && !page->text.empty()) set_title(page->text.get());
  if (!window_) return;
  resize_to_step();
  layout();
  focus_default();
}
#endif

void Window::close() {
  if (window_) PostMessageW(window_, WM_CLOSE, 0, 0);
}

// --- Layout ---------------------------------------------------------------------------------------

void Window::layout_soon() {
  if (!window_ || layout_pending_) return;
  layout_pending_ = true;
  PostMessageW(window_, kLayoutMessage, 0, 0);
}

// Applies the @media variants for a window of width x height (96 DPI pixels) and measures the controls.
void Window::prepare(Widget& widget, int width, int height) {
  widget.now = widget.base;
#ifdef FORGE_RTL
  widget.now.rtl = rtl_;
#endif
#if FORGE_HAS_VARIANTS
  for (const Variant& variant : widget.variants)
    if (matches(variant, width, height)) variant.apply(widget.now);
#endif
  Style style = widget.now.layout;
  const auto fixed = [this](int value) { return value == kAuto ? kAuto : std::max(value > 0 ? 1 : 0, scaled(value)); };
  style.gap = scaled(style.gap);
  style.padding = {scaled(style.padding.top), scaled(style.padding.right), scaled(style.padding.bottom), scaled(style.padding.left)};
  style.width = fixed(style.width);
  style.height = fixed(style.height);
  widget.item.style = style;
  widget.item.children.clear();
  if (widget.handle) {
    update_font(widget);
    widget.item.content = natural_size(widget);
#if FORGE_HAS_WRAP
    if (widget.wraps) {
      widget.item.wrap = wrapped_height;
      widget.item.wrap_context = &widget;
    }
#endif
  }
#ifdef FORGE_ICONS
  if (widget.kind == Kind::Icon) widget.item.content = {scaled(24), scaled(24)};  // without CSS both sides are set
  if (widget.icon && widget.kind == Kind::Button && widget.handle) update_image(widget);
#endif
  for (Widget* child : widget.children) {
    prepare(*child, width, height);
    widget.item.children.push_back(&child->item);
  }
}

void Window::update_font(Widget& widget) {
  const int key[3] = {static_cast<int>(dpi_), widget.now.font_size, widget.now.font_weight};
  if (widget.font && key[0] == widget.font_key[0] && key[1] == widget.font_key[1] && key[2] == widget.font_key[2]) return;
  NONCLIENTMETRICSW metrics = {};
  metrics.cbSize = sizeof(metrics);
  SystemParametersInfoForDpi(SPI_GETNONCLIENTMETRICS, sizeof(metrics), &metrics, 0, dpi_);
  LOGFONTW& font = metrics.lfMessageFont;
  if (widget.now.font_size > 0) font.lfHeight = -scaled(widget.now.font_size);
  if (widget.now.font_weight > 0) font.lfWeight = widget.now.font_weight;
  const HFONT previous = widget.font;
  widget.font = CreateFontIndirectW(&font);
  std::memcpy(widget.font_key, key, sizeof key);
  SendMessageW(widget.handle, WM_SETFONT, reinterpret_cast<WPARAM>(widget.font), TRUE);
  if (previous) DeleteObject(previous);
}

#if FORGE_HAS_WRAP
// The height of a text that wraps, `width` pixels wide.
static int wrapped_height(const void* context, int width) {
  const Widget& widget = *static_cast<const Widget*>(context);
  if (!widget.handle) return 0;
  const HDC dc = GetDC(widget.handle);
  const HGDIOBJ previous = SelectObject(dc, widget.font);
  RECT area = {0, 0, width, 0};
  Wide text(widget.text.get());
  DrawTextW(dc, text.empty() ? L" " : text.c_str(), -1, &area, DT_CALCRECT | DT_WORDBREAK | literal_flag(widget));
  SelectObject(dc, previous);
  ReleaseDC(widget.handle, dc);
  return static_cast<int>(area.bottom);
}
#endif

Size Window::natural_size(const Widget& widget) const {
#if FORGE_HAS_PROGRESS
  if (widget.kind == Kind::Progress) return {scaled(150), scaled(15)};
#endif
  const HDC dc = GetDC(widget.handle);
  const HGDIOBJ previous = SelectObject(dc, widget.font);
  Size size;
  const auto grow_to = [&](const Str& text) {
    Wide line(text.get());
    RECT area = {};
    DrawTextW(dc, line.empty() ? L" " : line.c_str(), -1, &area, DT_CALCRECT | literal_flag(widget));
    size.w = std::max(size.w, static_cast<int>(line.empty() ? 0 : area.right));
    size.h = std::max(size.h, static_cast<int>(area.bottom));
  };
#if FORGE_HAS_SELECT
  if (widget.kind == Kind::Select) {
    for (int i = 0; i < widget.choice_count; ++i) grow_to(widget.choices[i]);
    size = {size.w + scaled(34), std::max(size.h + scaled(8), scaled(23))};
  } else
#endif
  {
    grow_to(widget.text);
    if (widget.kind == Kind::Button) size = {std::max(size.w + scaled(24), scaled(75)), std::max(size.h + scaled(8), scaled(23))};
#ifdef FORGE_ICONS
    if (widget.kind == Kind::Button && widget.icon) {
      const int image = scaled(kButtonIcon);
      if (widget.text.empty()) size = {image + scaled(14), std::max(image + scaled(8), scaled(23))};
      else size = {std::max(size.w + image + scaled(kButtonIconGap), scaled(75)), std::max(size.h, image + scaled(8))};
    }
#endif
  }
  SelectObject(dc, previous);
  ReleaseDC(widget.handle, dc);
  return size;
}

void Window::place(Widget& widget, bool visible) {
  visible = visible && !widget.item.hidden;
  if (widget.handle) {
    Rect rect = widget.item.rect;
    if (widget.kind == Kind::Text) {  // the padding is painted by the window; the line sits in the middle of the height
      const Sides& padding = widget.item.style.padding;
      rect.x += padding.left;
      rect.w = std::max(0, rect.w - padding.left - padding.right);
      // A text that wraps has as many lines as the layout gave it room for.
      const int room = std::max(0, rect.h - padding.top - padding.bottom);
#if FORGE_HAS_WRAP
      const int line = widget.wraps ? room : std::min(room, widget.item.content.h);
#else
      const int line = std::min(room, widget.item.content.h);
#endif
      rect.y += padding.top + (room - line) / 2;
      rect.h = line;
#ifdef FORGE_RTL
      const bool right = (widget.now.text_align == Align::End) != rtl_;  // start and end follow the direction
#else
      const bool right = widget.now.text_align == Align::End;
#endif
      const LONG_PTR align = widget.now.text_align == Align::Center ? SS_CENTER : right ? SS_RIGHT : SS_LEFT;
      const LONG_PTR style = GetWindowLongPtrW(widget.handle, GWL_STYLE);
      if ((style & SS_TYPEMASK) != align) SetWindowLongPtrW(widget.handle, GWL_STYLE, (style & ~static_cast<LONG_PTR>(SS_TYPEMASK)) | align);
    }
#if FORGE_HAS_SELECT
    // The closed height of a dropdown is its selection field plus the frame.
    if (widget.kind == Kind::Select) SendMessageW(widget.handle, CB_SETITEMHEIGHT, static_cast<WPARAM>(-1), std::max(1, rect.h - 6));
#endif
    SetWindowPos(widget.handle, nullptr, rect.x, rect.y, rect.w, rect.h, SWP_NOZORDER | SWP_NOACTIVATE);
    ShowWindow(widget.handle, visible ? SW_SHOWNA : SW_HIDE);
  }
  for (Widget* child : widget.children) place(*child, visible);
}

void Window::layout() {
  layout_pending_ = false;
  RECT area;
  GetClientRect(window_, &area);
  if (area.right <= 0 || area.bottom <= 0) return;  // minimized
  prepare(*root(), MulDiv(area.right, 96, static_cast<int>(dpi_)), MulDiv(area.bottom, 96, static_cast<int>(dpi_)));
#ifdef FORGE_RTL
  if (rtl_) mirror_padding(root()->item);
  arrange(root()->item, {0, 0, area.right, area.bottom});
  if (rtl_) mirror(root()->item, area.right);
#else
  arrange(root()->item, {0, 0, area.right, area.bottom});
#endif
#if FORGE_HAS_BACKGROUND
  find_colors(*root(), theme::color(COLOR_3DFACE));
#endif
  place(*root(), true);
  RedrawWindow(window_, nullptr, nullptr, RDW_INVALIDATE | RDW_ERASE | RDW_ALLCHILDREN);
}

#if FORGE_HAS_STEPS
// Sizes the window to the current page, and moves it only as much as needed to keep it on the screen.
void Window::resize_to_step() {
  const Widget& page_now = *step_page(step_);
  const Size size = outer_size(page_now.step_width, page_now.step_height);
  RECT now;
  GetWindowRect(window_, &now);
  MONITORINFO monitor = {};
  monitor.cbSize = sizeof(monitor);
  GetMonitorInfoW(MonitorFromWindow(window_, MONITOR_DEFAULTTONEAREST), &monitor);
  const int x = std::max(static_cast<int>(monitor.rcWork.left), std::min(static_cast<int>(now.left), static_cast<int>(monitor.rcWork.right) - size.w));
  const int y = std::max(static_cast<int>(monitor.rcWork.top), std::min(static_cast<int>(now.top), static_cast<int>(monitor.rcWork.bottom) - size.h));
  SetWindowPos(window_, nullptr, x, y, size.w, size.h, SWP_NOZORDER | SWP_NOACTIVATE);
}
#endif

#ifdef FORGE_RTL
// --- Right to left --------------------------------------------------------------------------------
// The layout is mirrored by layout() itself, so that the window and what forge paints stay as they are: an app's icon
// is never flipped. Each control then gets the direction of its own.

void Window::set_rtl(bool rtl) {
  if (rtl_ == rtl) return;
  rtl_ = rtl;
  if (!window_) return;  // create_controls() does it
  for (Widget* widget = widgets_; widget != widgets_ + count_; ++widget) direct(*widget);
  mirror_window();
  layout();
}

// A dropdown and a progress bar are mirrored as a whole (the arrow, the side the bar fills from); labels and buttons
// only read from right to left, which leaves their images alone.
void Window::direct(Widget& widget) {
  if (!widget.handle) return;
  bool whole = false;
#if FORGE_HAS_SELECT
  whole = widget.kind == Kind::Select;
#endif
#if FORGE_HAS_PROGRESS
  whole = whole || widget.kind == Kind::Progress;
#endif
  const LONG_PTR flag = whole ? WS_EX_LAYOUTRTL : WS_EX_RTLREADING;
  const LONG_PTR style = GetWindowLongPtrW(widget.handle, GWL_EXSTYLE);
  SetWindowLongPtrW(widget.handle, GWL_EXSTYLE, rtl_ ? style | flag : style & ~flag);
  SetWindowPos(widget.handle, nullptr, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
  InvalidateRect(widget.handle, nullptr, TRUE);
}

void Window::mirror_window() {
  const LONG_PTR style = GetWindowLongPtrW(window_, GWL_EXSTYLE);
  SetWindowLongPtrW(window_, GWL_EXSTYLE, rtl_ ? style | WS_EX_RTLREADING : style & ~static_cast<LONG_PTR>(WS_EX_RTLREADING));
#if FORGE_HAS_MENU
  mirror_menu();
#endif
}

#if FORGE_HAS_MENU
// The title of the menu goes to the right end of the bar, and it and its items read from right to left.
void Window::mirror_menu() {
  if (!menu_bar_) return;
  const auto set = [this](HMENU menu, UINT position, UINT flags) {
    MENUITEMINFOW item = {};
    item.cbSize = sizeof(item);
    item.fMask = MIIM_FTYPE;
    GetMenuItemInfoW(menu, position, TRUE, &item);
    item.fType = rtl_ ? item.fType | flags : item.fType & ~flags;
    SetMenuItemInfoW(menu, position, TRUE, &item);
  };
  set(menu_bar_, 0, MFT_RIGHTJUSTIFY | MFT_RIGHTORDER);
  for (int i = 0; i < GetMenuItemCount(menu_); ++i) set(menu_, static_cast<UINT>(i), MFT_RIGHTORDER);
  if (window_) DrawMenuBar(window_);
}
#endif
#endif

// --- Painting -------------------------------------------------------------------------------------

#if FORGE_HAS_BACKGROUND
// What each widget is drawn on, worked out by layout(): a control may paint before the window does.
void Window::find_colors(Widget& widget, COLORREF behind) {
  const bool painted = widget.kind == Kind::Box || widget.kind == Kind::Text;
  if (painted && widget.now.background.set) behind = over(widget.now.background, behind);
  widget.behind = behind;
  for (Widget* child : widget.children) find_colors(*child, behind);
}

COLORREF Window::behind_of(const Widget& widget) const { return widget.behind; }
#else
COLORREF Window::behind_of(const Widget&) const { return theme::color(COLOR_3DFACE); }
#endif

// Boxes and the background of texts have no window of their own.
void Window::paint(HDC dc, Widget& widget) {
  if (widget.item.hidden) return;
#if FORGE_HAS_BACKGROUND
  const bool painted = widget.kind == Kind::Box || widget.kind == Kind::Text;
  if (painted && widget.now.background.set) fill(dc, to_rect(widget.item.rect), widget.behind, scaled(widget.now.radius));
#endif
#ifdef FORGE_ICONS
  if (widget.kind == Kind::Icon && widget.icon) {
    const std::uint32_t current = opaque(widget.now.color.set ? over(widget.now.color, behind_of(widget)) : theme::color(COLOR_BTNTEXT));
    draw_icon(dc, to_rect(widget.item.rect), *widget.icon, current);
  }
#endif
  for (Widget* child : widget.children) paint(dc, *child);
}
#if FORGE_HAS_CUSTOM_BUTTON
void Window::draw_button(const DRAWITEMSTRUCT& draw) {
  const Widget* widget = reinterpret_cast<const Widget*>(GetWindowLongPtrW(draw.hwndItem, GWLP_USERDATA));
  if (!widget) return;
  RECT area = draw.rcItem;
  const COLORREF behind = behind_of(*widget);
  fill(draw.hDC, area, behind, 0);
#if FORGE_HAS_BACKGROUND
  COLORREF face = widget->now.background.set ? over(widget->now.background, behind) : theme::color(COLOR_BTNFACE);
#else
  COLORREF face = theme::color(COLOR_BTNFACE);
#endif
  if (draw.itemState & ODS_SELECTED) face = over(rgba(0x00000030), face);
#if FORGE_HAS_LINK
  if (widget->link) face = behind;  // a link has no face of its own
#endif
  fill(draw.hDC, area, face, scaled(widget->now.radius));
  SetBkMode(draw.hDC, TRANSPARENT);
  COLORREF text = widget->now.color.set ? over(widget->now.color, face) : theme::color(COLOR_BTNTEXT);
#if FORGE_HAS_LINK
  if (widget->link && !widget->now.color.set) text = theme::color(COLOR_HOTLIGHT);
#endif
  SetTextColor(draw.hDC, draw.itemState & ODS_DISABLED ? theme::color(COLOR_GRAYTEXT) : text);
  const HGDIOBJ previous = SelectObject(draw.hDC, widget->font);
  RECT label = area;
#ifdef FORGE_ICONS
  if (widget->icon) {  // the icon and the text, centered together
    RECT measured = {};
    DrawTextW(draw.hDC, Wide(widget->text.get()).c_str(), -1, &measured, DT_CALCRECT | DT_SINGLELINE | literal_flag(*widget));
    const int image = scaled(kButtonIcon), words = widget->text.empty() ? 0 : static_cast<int>(measured.right) + scaled(kButtonIconGap);
    const int left = area.left + (area.right - area.left - image - words) / 2, top = area.top + (area.bottom - area.top - image) / 2;
    const COLORREF tint = GetTextColor(draw.hDC);
#ifdef FORGE_RTL
    const int icon_left = rtl_ ? left + words : left;  // the icon starts the line, unmirrored
#else
    const int icon_left = left;
#endif
    draw_icon(draw.hDC, {icon_left, top, icon_left + image, top + image}, *widget->icon, opaque(tint));
    label.left = left + image + (words > 0 ? scaled(kButtonIconGap) : 0);
    label.right = left + image + words;
#ifdef FORGE_RTL
    if (rtl_) label.left = left, label.right = left + words - (words > 0 ? scaled(kButtonIconGap) : 0);
#endif
  }
  const UINT align = widget->icon ? DT_LEFT | DT_NOCLIP : DT_CENTER;
#else
  const UINT align = DT_CENTER;
#endif
#ifdef FORGE_RTL
  const UINT reading = rtl_ ? DT_RTLREADING : 0;
#else
  const UINT reading = 0;
#endif
  UINT letters = literal_flag(*widget);
  if (!letters && (draw.itemState & ODS_NOACCEL)) letters = DT_HIDEPREFIX;  // underlined only once Alt is used
  DrawTextW(draw.hDC, Wide(widget->text.get()).c_str(), -1, &label, align | reading | DT_VCENTER | DT_SINGLELINE | letters);
#if FORGE_HAS_LINK
  if (widget->link) {  // the underline, under the words
    RECT words = label;
    DrawTextW(draw.hDC, Wide(widget->text.get()).c_str(), -1, &words, DT_CALCRECT | DT_SINGLELINE | letters);
    const int width = static_cast<int>(words.right - words.left), height = static_cast<int>(words.bottom - words.top);
    const int left = static_cast<int>(label.left) + std::max(0, (static_cast<int>(label.right - label.left) - width) / 2);
    const int bottom = static_cast<int>(label.top) + (static_cast<int>(label.bottom - label.top) + height) / 2;
    fill(draw.hDC, {left, bottom - 1, left + width, bottom - 1 + std::max(1, scaled(1))}, text, 0);
  }
#endif
  SelectObject(draw.hDC, previous);
  if ((draw.itemState & ODS_FOCUS) && !(draw.itemState & ODS_NOFOCUSRECT)) {
    InflateRect(&area, -scaled(2), -scaled(2));
    DrawFocusRect(draw.hDC, &area);
  }
}
#endif

#if FORGE_HAS_MENU
HFONT Window::menu_font() const {
  NONCLIENTMETRICSW metrics = {};
  metrics.cbSize = sizeof(metrics);
  SystemParametersInfoForDpi(SPI_GETNONCLIENTMETRICS, sizeof(metrics), &metrics, 0, dpi_);
  return CreateFontIndirectW(&metrics.lfMenuFont);
}

// Windows draws the menu itself in dark, but not the bar with its title: forge does, only then.
void Window::draw_menu_title(const DRAWITEMSTRUCT& draw) {
  const bool active = (draw.itemState & (ODS_SELECTED | ODS_HOTLIGHT)) != 0;
  fill(draw.hDC, draw.rcItem, theme::color(active ? COLOR_MENUHILIGHT : COLOR_3DFACE), 0);
  SetBkMode(draw.hDC, TRANSPARENT);
  SetTextColor(draw.hDC, theme::color(draw.itemState & ODS_INACTIVE ? COLOR_GRAYTEXT : COLOR_BTNTEXT));
  const HFONT font = menu_font();
  const HGDIOBJ previous = SelectObject(draw.hDC, font);
  RECT area = draw.rcItem;
#ifdef FORGE_RTL
  const UINT reading = rtl_ ? DT_RTLREADING : 0;
#else
  const UINT reading = 0;
#endif
  DrawTextW(draw.hDC, Wide(menu_title_.get()).c_str(), -1, &area, reading | DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX);
  SelectObject(draw.hDC, previous);
  DeleteObject(font);
}

// The white line that Windows leaves under the menu bar.
void Window::draw_menu_border() {
  RECT frame, line;
  GetWindowRect(window_, &frame);
  GetClientRect(window_, &line);
  MapWindowPoints(window_, nullptr, reinterpret_cast<POINT*>(&line), 2);
  OffsetRect(&line, -frame.left, -frame.top);
  line.bottom = line.top;
  line.top -= 1;
  const HDC dc = GetWindowDC(window_);
  fill(dc, line, theme::color(COLOR_3DFACE), 0);
  ReleaseDC(window_, dc);
}
#endif

void Window::apply_theme() {
  theme::apply(window_);
#if FORGE_HAS_MENU
  if (menu_bar_) {
    if (menu_brush_) DeleteObject(menu_brush_);
    menu_brush_ = theme::dark() ? CreateSolidBrush(theme::color(COLOR_3DFACE)) : nullptr;
    MENUINFO bar = {};
    bar.cbSize = sizeof(bar);
    bar.fMask = MIM_BACKGROUND;
    bar.hbrBack = menu_brush_;
    SetMenuInfo(menu_bar_, &bar);
    MENUITEMINFOW title = {};
    title.cbSize = sizeof(title);
    title.fMask = MIIM_FTYPE;
    title.fType = theme::dark() ? MFT_OWNERDRAW : MFT_STRING;
    SetMenuItemInfoW(menu_bar_, 0, TRUE, &title);
#ifdef FORGE_RTL
    mirror_menu();
#endif
    DrawMenuBar(window_);
  }
#endif
}

#ifdef FORGE_ICONS
// A system button shows its icon beside the text by itself (common controls 6): forge hands it over, drawn at the
// scale of the monitor and in the color of the button's text. A button with CSS colors is drawn in draw_button().
void Window::update_image(Widget& widget) {
#if FORGE_HAS_CUSTOM_BUTTON
  if (widget.custom) return;
#endif
  const int size = scaled(kButtonIcon);
  const std::uint32_t current = opaque(theme::color(COLOR_BTNTEXT));
#ifdef FORGE_RTL
  // Beside a text the system puts BM_SETIMAGE at the left: right to left it takes an image list aligned to the right.
  const bool at_right = rtl_ && !widget.icon_only;
  if (widget.image && widget.image_size == size && widget.image_color == current && at_right == (widget.images != nullptr)) return;
#else
  if (widget.image && widget.image_size == size && widget.image_color == current) return;
#endif
  const HICON previous = widget.image;
  widget.image = make_icon(*widget.icon, size, size, current);
  widget.image_size = size;
  widget.image_color = current;
#ifdef FORGE_RTL
  const HIMAGELIST list = widget.images;
  widget.images = at_right ? ImageList_Create(size, size, ILC_COLOR32, 1, 0) : nullptr;
  if (at_right) ImageList_ReplaceIcon(widget.images, -1, widget.image);
  BUTTON_IMAGELIST beside = {at_right ? widget.images : BCCL_NOGLYPH, {scaled(kButtonIconGap), 0, scaled(kButtonIconGap), 0}, BUTTON_IMAGELIST_ALIGN_RIGHT};
  if (at_right) SendMessageW(widget.handle, BM_SETIMAGE, IMAGE_ICON, 0);
  if (at_right || list) SendMessageW(widget.handle, BCM_SETIMAGELIST, 0, reinterpret_cast<LPARAM>(&beside));
  if (!at_right) SendMessageW(widget.handle, BM_SETIMAGE, IMAGE_ICON, reinterpret_cast<LPARAM>(widget.image));
  if (list) ImageList_Destroy(list);
#else
  SendMessageW(widget.handle, BM_SETIMAGE, IMAGE_ICON, reinterpret_cast<LPARAM>(widget.image));
#endif
  if (previous) DestroyIcon(previous);
}
#endif

// --- Keys and clicks ------------------------------------------------------------------------------

Widget* Window::find(Widget& from, bool Widget::*flag) {
  if (from.item.hidden) return nullptr;
  if (from.*flag) return &from;
  for (Widget* child : from.children)
    if (Widget* found = find(*child, flag)) return found;
  return nullptr;
}

Widget* Window::focused() const {
  const HWND focus = GetFocus();
  for (Widget* widget = widgets_; widget != widgets_ + count_; ++widget)
    if (widget->handle && widget->handle == focus) return widget;
  return nullptr;
}

// The default button of the page, or its first control.
void Window::focus_default() {
  const Widget* primary = find(*page(), &Widget::primary);
  if (primary && primary->enabled) SetFocus(primary->handle);
  else if (const HWND first = GetNextDlgTabItem(window_, nullptr, FALSE)) SetFocus(first);
  else SetFocus(window_);
}

void Window::click(Widget& widget) {
  if (widget.enabled && widget.handler >= 0 && on_click) on_click(widget.handler);
}

// Enter presses the focused button or else the default one, Escape the cancel button. An open dropdown keeps its keys.
bool Window::handle_key(const MSG& message) {
  if (message.message != WM_KEYDOWN || (message.wParam != VK_RETURN && message.wParam != VK_ESCAPE)) return false;
  Widget* focus = focused();
#if FORGE_HAS_SELECT
  if (focus && focus->kind == Kind::Select && SendMessageW(focus->handle, CB_GETDROPPEDSTATE, 0, 0)) return false;
#endif
  Widget* target = nullptr;
  if (message.wParam == VK_ESCAPE) target = find(*page(), &Widget::cancel);
  else target = focus && focus->kind == Kind::Button ? focus : find(*page(), &Widget::primary);
  const bool repeated = (message.lParam & (1 << 30)) != 0;  // a key held down must not walk through the screens
  if (target && !repeated) click(*target);
  return true;
}

// --- Window ---------------------------------------------------------------------------------------

void Window::create_controls(Widget& widget) {
  const wchar_t* type = nullptr;
  DWORD style = WS_CHILD | WS_CLIPSIBLINGS;
  switch (widget.kind) {
    case Kind::Box: break;
#ifdef FORGE_ICONS
    case Kind::Icon: break;
#endif
    case Kind::Text: type = L"STATIC", style |= SS_LEFT | SS_NOPREFIX; break;
    case Kind::Button:
      type = L"BUTTON", style |= WS_TABSTOP | (widget.primary ? BS_DEFPUSHBUTTON : BS_PUSHBUTTON);
#if FORGE_HAS_CUSTOM_BUTTON
      if (widget.custom) style = (style & ~static_cast<DWORD>(BS_TYPEMASK)) | BS_OWNERDRAW;
#endif
      break;
#if FORGE_HAS_SELECT
    case Kind::Select: type = L"COMBOBOX", style |= WS_TABSTOP | WS_VSCROLL | CBS_DROPDOWNLIST | CBS_HASSTRINGS; break;
#endif
#if FORGE_HAS_PROGRESS
    case Kind::Progress: type = PROGRESS_CLASSW, style |= widget.indeterminate ? PBS_MARQUEE : 0; break;
#endif
  }
  if (type) {
    const std::ptrdiff_t index = &widget - widgets_;
    Wide text(widget.kind == Kind::Text || widget.kind == Kind::Button ? widget.text.get() : "");
    if (!widget.enabled) style |= WS_DISABLED;
#ifdef FORGE_ICONS
#if FORGE_HAS_CUSTOM_BUTTON
    if (widget.icon_only && !widget.custom) style |= BS_ICON;
#else
    if (widget.icon_only) style |= BS_ICON;
#endif
#endif
    widget.handle = CreateWindowExW(0, type, text.c_str(), style, 0, 0, 0, 0, window_, reinterpret_cast<HMENU>(static_cast<INT_PTR>(kFirstId + index)),
                                    GetModuleHandleW(nullptr), nullptr);
    SetWindowLongPtrW(widget.handle, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(&widget));
#ifdef FORGE_RTL
    if (rtl_) direct(widget);
#endif
  }
#if FORGE_HAS_SELECT
  if (widget.kind == Kind::Select) {
    for (int i = 0; i < widget.choice_count; ++i) SendMessageW(widget.handle, CB_ADDSTRING, 0, reinterpret_cast<LPARAM>(Wide(widget.choices[i].get()).c_str()));
    SendMessageW(widget.handle, CB_SETCURSEL, static_cast<WPARAM>(widget.selected), 0);
  }
#endif
#if FORGE_HAS_PROGRESS
  if (widget.kind == Kind::Progress) {
    if (widget.base.color.set) {  // the themed bar ignores colors
      SetWindowTheme(widget.handle, L"", L"");
      SendMessageW(widget.handle, PBM_SETBARCOLOR, 0, static_cast<LPARAM>(over(widget.base.color, theme::color(COLOR_3DFACE))));
    }
    SendMessageW(widget.handle, PBM_SETRANGE32, 0, kProgressRange);
    if (widget.indeterminate) SendMessageW(widget.handle, PBM_SETMARQUEE, TRUE, 30);
    else set_fraction(&widget, widget.fraction);
  }
#endif
  for (Widget* child : widget.children) create_controls(*child);
}

LRESULT CALLBACK Window::procedure(HWND window, UINT message, WPARAM wparam, LPARAM lparam) {
  if (message == WM_NCCREATE) SetWindowLongPtrW(window, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(reinterpret_cast<const CREATESTRUCTW*>(lparam)->lpCreateParams));
  Window* self = reinterpret_cast<Window*>(GetWindowLongPtrW(window, GWLP_USERDATA));
  return self ? self->handle_message(window, message, wparam, lparam) : DefWindowProcW(window, message, wparam, lparam);
}

LRESULT Window::handle_message(HWND window, UINT message, WPARAM wparam, LPARAM lparam) {
  const auto widget_of = [](LPARAM control) { return reinterpret_cast<Widget*>(GetWindowLongPtrW(reinterpret_cast<HWND>(control), GWLP_USERDATA)); };
  switch (message) {
    case WM_CREATE:
      window_ = window;
      create_controls(*root());
      apply_theme();
#ifdef FORGE_RTL
      if (rtl_) mirror_window();
#endif
      return 0;
    case WM_SIZE:
      if (wparam != SIZE_MINIMIZED) layout();
      return 0;
    case kLayoutMessage:
      if (layout_pending_) layout();
      return 0;
    case WM_GETMINMAXINFO:
#if FORGE_HAS_STEPS
      if (step_count_ > 0) return 0;
#endif
      {
        const Size size = outer_size(width_, height_);
        reinterpret_cast<MINMAXINFO*>(lparam)->ptMinTrackSize = {size.w, size.h};
      }
      return 0;
    case WM_DPICHANGED: {  // another scale: Windows suggests the rectangle that keeps the window under the pointer
      dpi_ = HIWORD(wparam);
      const RECT* area = reinterpret_cast<const RECT*>(lparam);
      SetWindowPos(window, nullptr, area->left, area->top, area->right - area->left, area->bottom - area->top, SWP_NOZORDER | SWP_NOACTIVATE);
#if FORGE_HAS_STEPS
      if (step_count_ > 0) resize_to_step();
#endif
      layout();
      return 0;
    }
    case WM_ERASEBKGND: return 1;  // WM_PAINT covers everything
    case WM_PAINT: {
      PAINTSTRUCT info;
      const HDC target = BeginPaint(window, &info);
      RECT area;
      GetClientRect(window, &area);
      HDC dc = nullptr;
      const HPAINTBUFFER buffer = BeginBufferedPaint(target, &area, BPBF_COMPATIBLEBITMAP, nullptr, &dc);
      fill(buffer ? dc : target, area, theme::color(COLOR_3DFACE), 0);
      paint(buffer ? dc : target, *root());
      if (buffer) EndBufferedPaint(buffer, TRUE);
      EndPaint(window, &info);
      return 0;
    }
    case WM_CTLCOLORSTATIC:
    case WM_CTLCOLORBTN:
      if (const Widget* widget = widget_of(lparam)) {
        const HDC dc = reinterpret_cast<HDC>(wparam);
        const COLORREF behind = behind_of(*widget);
        SetTextColor(dc, widget->now.color.set ? over(widget->now.color, behind) : theme::color(COLOR_BTNTEXT));
        SetBkColor(dc, behind);
        SetDCBrushColor(dc, behind);
        return reinterpret_cast<LRESULT>(GetStockObject(DC_BRUSH));
      }
      break;
#if FORGE_HAS_MENU
    case WM_MEASUREITEM: {  // the title of the menu, in dark
      auto& item = *reinterpret_cast<MEASUREITEMSTRUCT*>(lparam);
      if (item.CtlType != ODT_MENU) break;
      const HDC dc = GetDC(window);
      const HFONT font = menu_font();
      const HGDIOBJ previous = SelectObject(dc, font);
      RECT area = {};
      DrawTextW(dc, Wide(menu_title_.get()).c_str(), -1, &area, DT_CALCRECT | DT_SINGLELINE | DT_NOPREFIX);
      SelectObject(dc, previous);
      DeleteObject(font);
      ReleaseDC(window, dc);
      item.itemWidth = static_cast<UINT>(area.right);  // Windows adds the margins
      item.itemHeight = static_cast<UINT>(area.bottom);
      return TRUE;
    }
    case WM_NCPAINT:
    case WM_NCACTIVATE: {
      const LRESULT result = DefWindowProcW(window, message, wparam, lparam);
      if (menu_bar_ && theme::dark()) draw_menu_border();
      return result;
    }
#endif
    case WM_SETTINGCHANGE:
    case WM_SYSCOLORCHANGE:
    case WM_THEMECHANGED:
      if (!theme::changes(message, lparam)) break;
      if (theme::update()) apply_theme();
      layout();
      break;
#if FORGE_HAS_SELECT
    case WM_CTLCOLORLISTBOX: {  // the open dropdown
      if (!theme::dark()) break;
      const HDC dc = reinterpret_cast<HDC>(wparam);
      SetTextColor(dc, theme::color(COLOR_WINDOWTEXT));
      SetBkColor(dc, theme::color(COLOR_WINDOW));
      SetDCBrushColor(dc, theme::color(COLOR_WINDOW));
      return reinterpret_cast<LRESULT>(GetStockObject(DC_BRUSH));
    }
#endif
#if FORGE_HAS_MENU || FORGE_HAS_CUSTOM_BUTTON
    case WM_DRAWITEM:
#if FORGE_HAS_MENU
      if (reinterpret_cast<const DRAWITEMSTRUCT*>(lparam)->CtlType == ODT_MENU) {
        draw_menu_title(*reinterpret_cast<const DRAWITEMSTRUCT*>(lparam));
        return TRUE;
      }
#endif
#if FORGE_HAS_CUSTOM_BUTTON
      draw_button(*reinterpret_cast<const DRAWITEMSTRUCT*>(lparam));
#endif
      return TRUE;
#endif
    case WM_COMMAND:
      if (Widget* widget = lparam ? widget_of(lparam) : nullptr) {
        if (widget->kind == Kind::Button && HIWORD(wparam) == BN_CLICKED) click(*widget);
#if FORGE_HAS_SELECT
        if (widget->kind == Kind::Select && HIWORD(wparam) == CBN_SELCHANGE && on_select)
          on_select(widget, static_cast<int>(SendMessageW(widget->handle, CB_GETCURSEL, 0, 0)));
#endif
      }
#if FORGE_HAS_MENU
      else if (!lparam && static_cast<UINT>(LOWORD(wparam)) >= kFirstMenuItem && static_cast<UINT>(LOWORD(wparam)) < kFirstMenuItem + static_cast<UINT>(menu_count_) && on_menu) {
        on_menu(LOWORD(wparam) - static_cast<int>(kFirstMenuItem));
      }
#endif
      return 0;
    case DM_GETDEFID:  // the dialog keys ask which button looks like the default one
      if (const Widget* primary = find(*page(), &Widget::primary)) return MAKELRESULT(GetDlgCtrlID(primary->handle), DC_HASDEFID);
      return 0;
    case WM_ACTIVATE:  // coming back to the window returns the focus to the control that had it
      if (LOWORD(wparam) == WA_INACTIVE) {
        last_focus_ = GetFocus();
        return 0;
      }
      if (last_focus_ && IsWindowVisible(last_focus_) && IsWindowEnabled(last_focus_)) SetFocus(last_focus_);
      else focus_default();
      return 0;
    case WM_CLOSE:
      if (on_close && !on_close()) return 0;
      break;
    case WM_DESTROY:
      window_ = nullptr;
      for (Widget* widget = widgets_; widget != widgets_ + count_; ++widget) widget->handle = nullptr;
      PostQuitMessage(0);
      return 0;
  }
  return DefWindowProcW(window, message, wparam, lparam);
}

#ifdef FORGE_SETUP_SCREENS
bool Window::confirm(const char* question, const char* yes, const char* no) {
  Wide text(question), accept(yes), refuse(no);
  wchar_t title[128] = {};
  GetWindowTextW(window_, title, 128);
  const TASKDIALOG_BUTTON buttons[] = {{IDYES, accept.c_str()}, {IDNO, refuse.c_str()}};
  TASKDIALOGCONFIG config = {};
  config.cbSize = sizeof(config);
  config.hwndParent = window_;
  config.dwFlags = TDF_ALLOW_DIALOG_CANCELLATION | TDF_POSITION_RELATIVE_TO_WINDOW;
#ifdef FORGE_RTL
  if (rtl_) config.dwFlags |= TDF_RTL_LAYOUT;
#endif
  config.pszWindowTitle = title;
  config.pszContent = text.c_str();
  config.cButtons = 2;
  config.pButtons = buttons;
  config.nDefaultButton = IDNO;
  int pressed = 0;
  if (TaskDialogIndirect(&config, &pressed, nullptr, nullptr) != S_OK) return true;  // never trap anyone
  return pressed == IDYES;
}
#endif

int Window::run() {
  INITCOMMONCONTROLSEX controls = {sizeof(controls), ICC_STANDARD_CLASSES | ICC_PROGRESS_CLASS};
  InitCommonControlsEx(&controls);
  BufferedPaintInit();
  theme::update();
  const HINSTANCE instance = GetModuleHandleW(nullptr);
  WNDCLASSEXW type = {};
  type.cbSize = sizeof(type);
  type.lpfnWndProc = procedure;
  type.hInstance = instance;
  type.hCursor = LoadCursorW(nullptr, IDC_ARROW);
  type.hIcon = static_cast<HICON>(LoadImageW(instance, MAKEINTRESOURCEW(1), IMAGE_ICON, GetSystemMetrics(SM_CXICON), GetSystemMetrics(SM_CYICON), 0));
  type.hIconSm = static_cast<HICON>(LoadImageW(instance, MAKEINTRESOURCEW(1), IMAGE_ICON, GetSystemMetrics(SM_CXSMICON), GetSystemMetrics(SM_CYSMICON), 0));
  type.lpszClassName = L"forge-window";
  RegisterClassExW(&type);

  dpi_ = GetDpiForSystem();
#if FORGE_HAS_STEPS
  if (step_count_ > 0) width_ = step_page(step_)->step_width, height_ = step_page(step_)->step_height;
#endif
  const Size size = outer_size(width_, height_);
  // Only an app without steps can be resized.
#if FORGE_HAS_STEPS
  const DWORD style = WS_CLIPCHILDREN | (step_count_ == 0 ? WS_OVERLAPPEDWINDOW : WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX);
#else
  const DWORD style = WS_CLIPCHILDREN | WS_OVERLAPPEDWINDOW;
#endif
#if FORGE_HAS_MENU
  const HMENU menu = menu_bar_;
#else
  const HMENU menu = nullptr;
#endif
  const HWND window = CreateWindowExW(WS_EX_CONTROLPARENT, type.lpszClassName, Wide(title_.get()).c_str(), style, CW_USEDEFAULT, CW_USEDEFAULT, size.w, size.h, nullptr, menu, instance, this);
  if (!window) return 1;
  // The monitor where Windows put the window may have another scale than the main one.
  if (const UINT dpi = GetDpiForWindow(window); dpi != dpi_) {
    dpi_ = dpi;
    const Size actual = outer_size(width_, height_);
    SetWindowPos(window, nullptr, 0, 0, actual.w, actual.h, SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE);
  }
  layout();
  ShowWindow(window, SW_SHOWDEFAULT);

  MSG message;
  while (GetMessageW(&message, nullptr, 0, 0) > 0) {
    if (window_ && (message.hwnd == window_ || IsChild(window_, message.hwnd))) {
      if (handle_key(message) || (window_ && IsDialogMessageW(window_, &message))) continue;
    }
    TranslateMessage(&message);
    DispatchMessageW(&message);
  }
  BufferedPaintUnInit();
  return static_cast<int>(message.wParam);
}

}  // namespace forge::win

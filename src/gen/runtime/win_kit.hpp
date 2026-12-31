// The pieces that the window of a generated Windows app is made of. The window itself (controls, layout, messages) is
// code that forge generates for each app (ui_windows.cpp); here is only what many apps do alike. Everything is inline
// and keeps no state: an app carries what it calls, and the two windows of an app with setup screens share it.
#pragma once
#include <windows.h>

#include <commctrl.h>
#include <uxtheme.h>
#include <vssym32.h>

#include <cstddef>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#ifdef FORGE_RTL
#include <string>
#endif

#include "win_theme.hpp"
#ifdef FORGE_ICONS
#include "win_icon.hpp"
#endif

// What is called from several places and is not worth a copy in each.
#define FORGE_ONCE __declspec(noinline) inline

namespace forge::win {

inline int larger(int a, int b) { return a > b ? a : b; }
inline int smaller(int a, int b) { return a < b ? a : b; }

#ifdef FORGE_RTL
// The arguments of a right-to-left text are between U+2068 and U+2069 (see i18n.hpp), which GDI draws as missing
// glyphs. To show it, each pair becomes what GDI does know: an embedding in the direction of the first letter of the
// argument (left to right when it has none), between two right-to-left marks so that the text around it does not join it.
inline std::wstring shown_isolates(const std::wstring& text) {
  const auto right = [](wchar_t c) {
    const bool digit = (c >= 0x0660 && c <= 0x0669) || (c >= 0x06F0 && c <= 0x06F9);
    return !digit && ((c >= 0x0590 && c <= 0x08FF) || (c >= 0xFB1D && c <= 0xFDFF) || (c >= 0xFE70 && c <= 0xFEFC));
  };
  const auto left = [](wchar_t c) { return (c >= L'A' && c <= L'Z') || (c >= L'a' && c <= L'z') || (c >= 0x00C0 && c <= 0x058F); };
  std::wstring out;
  for (std::size_t i = 0; i < text.size(); ++i) {
    if (text[i] == 0x2069) out += L"\x202C\x200F";
    else if (text[i] != 0x2068) out += text[i];
    else {
      std::size_t at = i + 1;
      while (at < text.size() && text[at] != 0x2069 && !right(text[at]) && !left(text[at])) ++at;
      out += L'\x200F';
      out += at < text.size() && right(text[at]) ? L'\x202B' : L'\x202A';
    }
  }
  return out;
}
#endif

// UTF-8 as UTF-16, for one call into Windows, however long the text is.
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
    if (data_ != small_ || shown.size() < static_cast<std::size_t>(kSmall)) memcpy(data_, shown.c_str(), (shown.size() + 1) * sizeof(wchar_t));
#endif
  }
  ~Wide() { reserve(0); }
  Wide(const Wide&) = delete;
  Wide& operator=(const Wide&) = delete;
  wchar_t* c_str() { return data_; }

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

// The text of a control, however long it is.
class Text16 {
 public:
  explicit Text16(HWND control) {
    const int size = GetWindowTextLengthW(control) + 1;
    if (size > kSmall)
      if (void* memory = std::malloc(static_cast<std::size_t>(size) * sizeof(wchar_t))) data_ = static_cast<wchar_t*>(memory);
    data_[0] = L'\0';
    length_ = GetWindowTextW(control, data_, data_ == small_ ? kSmall : size);
  }
  ~Text16() {
    if (data_ != small_) std::free(data_);
  }
  Text16(const Text16&) = delete;
  Text16& operator=(const Text16&) = delete;
  const wchar_t* c_str() const { return data_; }
  int length() const { return length_; }

 private:
  static constexpr int kSmall = 96;
  wchar_t small_[kSmall];
  wchar_t* data_ = small_;
  int length_ = 0;
};

// Gives a window another text; false when it already has it (setting it again would make it blink).
inline bool put_text(HWND window, const wchar_t* text) {
  if (lstrcmpW(Text16(window).c_str(), text) == 0) return false;
  SetWindowTextW(window, text);
  return true;
}
inline bool put_text(HWND window, const char* text) { return put_text(window, Wide(text).c_str()); }

// An edit control of several lines breaks them only at a carriage return and a line feed. Writes `text` so into `out`,
// which has room for twice its length.
inline void windows_lines(const char* text, char* out) {
  for (char last = 0; *text; last = *text++) {
    if (*text == '\n' && last != '\r') *out++ = '\r';
    *out++ = *text;
  }
  *out = '\0';
}
FORGE_ONCE bool put_lines(HWND field, const char* text) {
  char* const lines = static_cast<char*>(std::malloc(2 * std::strlen(text) + 1));
  if (!lines) return false;
  windows_lines(text, lines);
  const bool changed = put_text(field, lines);
  std::free(lines);
  return changed;
}

// The room a text takes in a font; an empty one has the height of a line and no width.
FORGE_ONCE SIZE measure_text(HWND control, HFONT font, const wchar_t* text, UINT flags) {
  const HDC dc = GetDC(control);
  const HGDIOBJ previous = SelectObject(dc, font);
  RECT area = {};
  DrawTextW(dc, *text ? text : L" ", -1, &area, DT_CALCRECT | flags);
  SelectObject(dc, previous);
  ReleaseDC(control, dc);
  return {*text ? area.right : 0, area.bottom};
}
inline SIZE text_size(HWND control, HFONT font, UINT flags) { return measure_text(control, font, Text16(control).c_str(), flags); }

// A long run of labels and buttons in a column is written as data. An entry is a control: its font, the size the CSS
// gives it (-1: what its text needs), and whether its text marks a shortcut letter. Or, with no control (-1), a row of
// the next `height` entries: `width` is the gap between them and `font` their alignment. Alignments are start, center,
// end or stretch. `mirror` is the width of a right-to-left window, or -1. Returns where the next control goes; with
// `place` off it only measures.
struct Stacked {
  short control, width, height;
  unsigned char font;
  bool button, marks;
};
struct StackedSize {
  int wide, tall, text;
};
FORGE_ONCE StackedSize stacked_size(const HWND* h, const HFONT* fonts, const Stacked& entry, int (*scale)(int)) {
  const SIZE text = text_size(h[entry.control], fonts[entry.font], entry.marks ? 0 : DT_NOPREFIX);
  return {entry.width >= 0 ? scale(entry.width) : entry.button ? larger(text.cx + scale(24), scale(75)) : text.cx,
          entry.height >= 0 ? scale(entry.height) : entry.button ? larger(text.cy + scale(8), scale(23)) : text.cy, text.cy};
}
FORGE_ONCE int stack_column(const HWND* h, const HFONT* fonts, const Stacked* entries, int count, int x, int y, int room, int gap, int align, int (*scale)(int), int mirror, bool place, int* widest = nullptr) {
  const auto offset = [](int how, int free) { return how == 1 ? larger(0, free / 2) : how == 2 ? larger(0, free) : 0; };
  for (int i = 0; i < count;) {
    const bool row = entries[i].control < 0;
    const int first = row ? i + 1 : i, last = row ? first + entries[i].height : i + 1;
    const int between = row ? scale(entries[i].width) : 0, across = row ? entries[i].font : 0;
    int high = 0, width = -between;
    for (int j = first; j < last; ++j) {
      const StackedSize size = stacked_size(h, fonts, entries[j], scale);
      high = larger(high, size.tall);
      width += size.wide + between;
    }
    if (widest) *widest = larger(*widest, width);
    int at = x + (row && align != 3 ? offset(align, room - width) : 0);
    for (int j = first; j < last; ++j) {
      const Stacked& entry = entries[j];
      StackedSize size = stacked_size(h, fonts, entry, scale);
      int left = at, top = y;
      if (row) {
        if (across == 3 && entry.height < 0) size.tall = high;
        top += offset(across, high - size.tall);
      } else {
        if (align == 3 && entry.width < 0) size.wide = room;
        left += offset(align, room - size.wide);
      }
      const int line = entry.button ? size.tall : smaller(size.tall, size.text);  // a label keeps its line in the middle
      if (place) MoveWindow(h[entry.control], mirror < 0 ? left : mirror - left - size.wide, top + (size.tall - line) / 2, size.wide, line, TRUE);
      at += size.wide + between;
    }
    y += high + gap;
    i = last;
  }
  return y;
}

// What such a column needs.
FORGE_ONCE SIZE stack_size(const HWND* h, const HFONT* fonts, const Stacked* entries, int count, int gap, int (*scale)(int)) {
  int wide = 0;
  const int end = stack_column(h, fonts, entries, count, 0, 0, 0, gap, 0, scale, -1, false, &wide);
  return {wide, end - gap};
}

// The height of a text that wraps, `width` pixels wide.
FORGE_ONCE int wrapped_text_height(HWND control, HFONT font, const wchar_t* text, int width, UINT flags) {
  const HDC dc = GetDC(control);
  const HGDIOBJ previous = SelectObject(dc, font);
  RECT area = {0, 0, width, 0};
  DrawTextW(dc, *text ? text : L" ", -1, &area, DT_CALCRECT | DT_WORDBREAK | flags);
  SelectObject(dc, previous);
  ReleaseDC(control, dc);
  return static_cast<int>(area.bottom);
}
inline int wrapped_height(HWND control, HFONT font, int width, UINT flags) { return wrapped_text_height(control, font, Text16(control).c_str(), width, flags); }

// The system's message font, with the size (already in pixels) and the weight of the CSS where it gives them.
FORGE_ONCE HFONT make_font(HFONT old, UINT dpi, int size, int weight) {
  NONCLIENTMETRICSW metrics = {};
  metrics.cbSize = sizeof(metrics);
  SystemParametersInfoForDpi(SPI_GETNONCLIENTMETRICS, sizeof(metrics), &metrics, 0, dpi);
  if (size) metrics.lfMessageFont.lfHeight = -size;
  if (weight) metrics.lfMessageFont.lfWeight = weight;
  DeleteObject(old);
  return CreateFontIndirectW(&metrics.lfMessageFont);
}
inline void set_font(HWND control, HFONT font) { SendMessageW(control, WM_SETFONT, reinterpret_cast<WPARAM>(font), TRUE); }
inline void use_font(HWND control, HFONT font) {
  if (reinterpret_cast<HFONT>(SendMessageW(control, WM_GETFONT, 0, 0)) != font) set_font(control, font);
}

FORGE_ONCE HWND make_control(HWND parent, const wchar_t* type, const wchar_t* text, DWORD style, int id) {
  return CreateWindowExW(0, type, text, WS_CHILD | WS_CLIPSIBLINGS | style, 0, 0, 0, 0, parent, reinterpret_cast<HMENU>(static_cast<INT_PTR>(id)), GetModuleHandleW(nullptr), nullptr);
}

// A label aligns its own line; the style changes only when the alignment does.
inline void align_label(HWND label, LONG_PTR align) {
  const LONG_PTR style = GetWindowLongPtrW(label, GWL_STYLE);
  if ((style & SS_TYPEMASK) != align) SetWindowLongPtrW(label, GWL_STYLE, (style & ~static_cast<LONG_PTR>(SS_TYPEMASK)) | align);
}

// The size of the whole window for a content area of width x height pixels.
inline SIZE outer_size(int width, int height, DWORD style, BOOL menu, UINT dpi) {
  RECT area = {0, 0, width, height};
  AdjustWindowRectExForDpi(&area, style, menu, 0, dpi);
  return {area.right - area.left, area.bottom - area.top};
}

// The window class of the app, with its icon.
__forceinline void register_window(WNDPROC procedure, HBRUSH background, const wchar_t* name = L"forge-window") {
  const HINSTANCE instance = GetModuleHandleW(nullptr);
  WNDCLASSEXW type = {};
  type.cbSize = sizeof(type);
  type.lpfnWndProc = procedure;
  type.hInstance = instance;
  type.hCursor = LoadCursorW(nullptr, IDC_ARROW);
  type.hIcon = LoadIconW(instance, MAKEINTRESOURCEW(1));
  type.hbrBackground = background;
  type.lpszClassName = name;
  RegisterClassExW(&type);
}

// An app with more windows: the one they belong to, and the message that hands each its keys.
inline HWND g_main_window;
constexpr UINT kKeyMessage = WM_APP + 1;

// Sizes a window to another screen, and moves it only as much as needed to keep it on the monitor.
inline void resize_kept_visible(HWND window, SIZE size) {
  RECT now;
  GetWindowRect(window, &now);
  MONITORINFO monitor = {};
  monitor.cbSize = sizeof(monitor);
  GetMonitorInfoW(MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST), &monitor);
  const auto kept = [](int at, int low, int high) { return at > high ? (high > low ? high : low) : at < low ? low : at; };
  SetWindowPos(window, nullptr, kept(now.left, monitor.rcWork.left, monitor.rcWork.right - size.cx),
               kept(now.top, monitor.rcWork.top, monitor.rcWork.bottom - size.cy), size.cx, size.cy, SWP_NOZORDER | SWP_NOACTIVATE);
}

// The default button of the screen, or else its first control.
inline void focus_default(HWND window, HWND primary) {
  if (primary && IsWindowEnabled(primary)) SetFocus(primary);
  else if (const HWND first = GetNextDlgTabItem(window, nullptr, FALSE)) SetFocus(first);
  else SetFocus(window);
}
// Coming back to the window returns the focus to the control that had it.
inline void return_focus(HWND window, HWND last, HWND primary) {
  if (last && IsWindowVisible(last) && IsWindowEnabled(last)) SetFocus(last);
  else focus_default(window, primary);
}
// A disabled control that keeps the focus would swallow the keys: the window holds it meanwhile.
inline void set_enabled(HWND window, HWND control, bool enabled, HWND primary) {
  if (!IsWindowEnabled(control) == !enabled) return;
  if (!enabled && GetFocus() == control) SetFocus(window);
  EnableWindow(control, enabled);
  if (enabled && GetFocus() == window) focus_default(window, primary);
}

inline bool is_button(HWND control) {
  wchar_t type[8] = L"";
  GetClassNameW(control, type, 8);
  return lstrcmpiW(type, L"Button") == 0;
}
// A check box or a radio: Enter leaves it as it is and presses the default button.
inline bool is_toggle(HWND control) {
  const LONG kind = GetWindowLongW(control, GWL_STYLE) & BS_TYPEMASK;
  return kind == BS_AUTOCHECKBOX || kind == BS_AUTORADIOBUTTON;
}

inline bool dropped_down(HWND focus) {
  wchar_t type[16] = L"";
  GetClassNameW(focus, type, 16);
  return lstrcmpiW(type, L"ComboBox") == 0 && SendMessageW(focus, CB_GETDROPPEDSTATE, 0, 0);
}

// Enter presses the focused button or else the default one, Escape the cancel button; a key held down must not walk
// through the screens. True when the key was one of these (an open dropdown keeps them).
template <bool kToggles = false>
inline bool handle_key(const MSG& message, HWND window, HWND primary, HWND cancel) {
  if (message.message != WM_KEYDOWN || (message.wParam != VK_RETURN && message.wParam != VK_ESCAPE)) return false;
  const HWND focus = GetFocus();
  if (focus && dropped_down(focus)) return false;
  HWND target = cancel;
  if (message.wParam == VK_RETURN) target = focus && GetParent(focus) == window && is_button(focus) && !(kToggles && is_toggle(focus)) ? focus : primary;
  if (target && !(message.lParam & (1 << 30)) && IsWindowEnabled(target))
    SendMessageW(window, WM_COMMAND, MAKEWPARAM(GetDlgCtrlID(target), BN_CLICKED), reinterpret_cast<LPARAM>(target));
  return true;
}

// A field of several lines has two keys of its own, before handle_key: Enter starts a line there, and Tab leaves it.
FORGE_ONCE bool lines_key(const MSG& message, HWND window) {
  if (message.message != WM_KEYDOWN || (message.wParam != VK_RETURN && message.wParam != VK_TAB) || GetKeyState(VK_CONTROL) < 0) return false;
  const HWND focus = GetFocus();
  wchar_t type[8] = L"";
  if (!focus || GetParent(focus) != window || !GetClassNameW(focus, type, 8) || lstrcmpiW(type, L"Edit") != 0 || !(GetWindowLongW(focus, GWL_STYLE) & ES_MULTILINE)) return false;
  if (message.wParam == VK_TAB) SetFocus(GetNextDlgTabItem(window, focus, GetKeyState(VK_SHIFT) < 0));
  else {
    TranslateMessage(&message);
    DispatchMessageW(&message);
  }
  return true;
}

// --- Kept values ----------------------------------------------------------------------------------

// A value that is not there, or does not read as what it should be, leaves what the app has.
inline void load_flag(const wchar_t* key, const wchar_t* name, bool& flag) {
  DWORD on = 0, size = sizeof(on);
  if (RegGetValueW(HKEY_CURRENT_USER, key, name, RRF_RT_REG_DWORD, nullptr, &on, &size) == ERROR_SUCCESS) flag = on != 0;
}
inline void keep_flag(const wchar_t* key, const wchar_t* name, bool flag) {
  const DWORD on = flag;
  RegSetKeyValueW(HKEY_CURRENT_USER, key, name, REG_DWORD, &on, sizeof(on));
}
inline bool kept_value(const wchar_t* key, const wchar_t* name, const wchar_t* value) {
  wchar_t text[128] = L"";
  DWORD size = sizeof(text);
  return RegGetValueW(HKEY_CURRENT_USER, key, name, RRF_RT_REG_SZ, nullptr, text, &size) == ERROR_SUCCESS && lstrcmpW(text, value) == 0;
}
inline void keep_value(const wchar_t* key, const wchar_t* name, const wchar_t* value) {
  RegSetKeyValueW(HKEY_CURRENT_USER, key, name, REG_SZ, value, static_cast<DWORD>((lstrlenW(value) + 1) * sizeof(wchar_t)));
}

inline void load_number(const wchar_t* key, const wchar_t* name, long min, long max, long& number) {
  DWORD kept = 0, size = sizeof(kept);
  if (RegGetValueW(HKEY_CURRENT_USER, key, name, RRF_RT_REG_DWORD, nullptr, &kept, &size) == ERROR_SUCCESS && static_cast<long>(kept) >= min && static_cast<long>(kept) <= max)
    number = static_cast<long>(kept);
}
inline void keep_number(const wchar_t* key, const wchar_t* name, long number) {
  const DWORD kept = static_cast<DWORD>(number);
  RegSetKeyValueW(HKEY_CURRENT_USER, key, name, REG_DWORD, &kept, sizeof(kept));
}

// --- Fields ---------------------------------------------------------------------------------------

// The sunken edge of a field in a dialog, and how much can be typed in it.
inline void set_edge(HWND field, int limit) {
  SetWindowLongPtrW(field, GWL_EXSTYLE, GetWindowLongPtrW(field, GWL_EXSTYLE) | WS_EX_CLIENTEDGE);
  SetWindowPos(field, nullptr, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
  SendMessageW(field, EM_SETLIMITTEXT, static_cast<WPARAM>(limit), 0);
}
// The text of a field that holds only plain characters and fits `size`; false when it does not.
inline bool ascii_of(HWND field, char* out, int size) {
  wchar_t text[32];
  const int length = GetWindowTextLengthW(field);
  if (length >= size || length >= 32) return false;
  GetWindowTextW(field, text, 32);
  for (int i = 0; i <= length; ++i) {
    if (text[i] > 127) return false;
    out[i] = static_cast<char>(text[i]);
  }
  return true;
}

// --- Painting -------------------------------------------------------------------------------------


// 0xRRGGBBAA painted over `behind` (GDI has no alpha for plain fills).
inline COLORREF over(std::uint32_t rgba, COLORREF behind) {
  const int alpha = static_cast<int>(rgba & 0xff);
  const auto mix = [alpha](int front, int back) { return (front * alpha + back * (255 - alpha) + 127) / 255; };
  return RGB(mix(static_cast<int>(rgba >> 24), GetRValue(behind)), mix(static_cast<int>(rgba >> 16 & 0xff), GetGValue(behind)),
             mix(static_cast<int>(rgba >> 8 & 0xff), GetBValue(behind)));
}

inline void fill(HDC dc, const RECT& area, COLORREF color) {
  SetDCBrushColor(dc, color);
  FillRect(dc, &area, static_cast<HBRUSH>(GetStockObject(DC_BRUSH)));
}
inline void fill_round(HDC dc, const RECT& area, COLORREF color, int radius) {
  if (radius <= 0) return fill(dc, area, color);
  if (area.right <= area.left) return;  // hidden
  SetDCBrushColor(dc, color);
  const HGDIOBJ brush = SelectObject(dc, GetStockObject(DC_BRUSH)), pen = SelectObject(dc, GetStockObject(NULL_PEN));
  RoundRect(dc, area.left, area.top, area.right + 1, area.bottom + 1, 2 * radius, 2 * radius);
  SelectObject(dc, pen);
  SelectObject(dc, brush);
}

// The brush of what a control lies on, which its window says as for a label.
inline HBRUSH behind_brush(HWND control, HDC dc) {
  return reinterpret_cast<HBRUSH>(SendMessageW(GetParent(control), WM_CTLCOLORSTATIC, reinterpret_cast<WPARAM>(dc), reinterpret_cast<LPARAM>(control)));
}

// A group box. The window leaves what its children cover to them (WS_CLIPCHILDREN), and a group box paints only its
// frame and title: this one paints its background too, in the theme's colors. It lies under the controls inside it,
// which clip it (WS_CLIPSIBLINGS): above them it would keep them from painting.
FORGE_ONCE LRESULT CALLBACK group_procedure(HWND group, UINT message, WPARAM wparam, LPARAM lparam, UINT_PTR, DWORD_PTR) {
  if (message == WM_ERASEBKGND) return 1;
  if (message != WM_PAINT) {
    const LRESULT result = DefSubclassProc(group, message, wparam, lparam);
    if (message == WM_SETTEXT || message == WM_ENABLE || message == WM_SETFONT) InvalidateRect(group, nullptr, FALSE);
    return result;
  }
  PAINTSTRUCT info;
  const HDC dc = BeginPaint(group, &info);
  RECT area;
  GetClientRect(group, &area);
  FillRect(dc, &area, behind_brush(group, dc));
  const HGDIOBJ previous = SelectObject(dc, reinterpret_cast<HFONT>(SendMessageW(group, WM_GETFONT, 0, 0)));
  const Text16 title(group);
  RECT text = area;
  DrawTextW(dc, title.c_str(), -1, &text, DT_SINGLELINE | DT_NOPREFIX | DT_CALCRECT);
  const RECT frame = {area.left, text.bottom / 2, area.right, area.bottom};
  const HTHEME look = theme::dark() ? nullptr : OpenThemeData(group, L"Button");
  if (look) {
    DrawThemeBackground(look, dc, BP_GROUPBOX, IsWindowEnabled(group) ? GBS_NORMAL : GBS_DISABLED, &frame, nullptr);
    CloseThemeData(look);
  } else {
    SetDCBrushColor(dc, theme::color(COLOR_BTNSHADOW));
    FrameRect(dc, &frame, static_cast<HBRUSH>(GetStockObject(DC_BRUSH)));
  }
  const int indent = text.bottom / 2 + 2;
  RECT line = {indent, 0, indent + text.right + 4, text.bottom};
  FillRect(dc, &line, behind_brush(group, dc));
  line.left += 2;
  SetBkMode(dc, TRANSPARENT);
  SetTextColor(dc, theme::color(IsWindowEnabled(group) ? COLOR_BTNTEXT : COLOR_GRAYTEXT));
  DrawTextW(dc, title.c_str(), -1, &line, DT_SINGLELINE | DT_NOPREFIX);
  SelectObject(dc, previous);
  EndPaint(group, &info);
  return 0;
}
inline void frame_group(HWND group) {
  SetWindowSubclass(group, group_procedure, 1, 0);
  SetWindowPos(group, HWND_BOTTOM, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
}

// The dark look of a check box or a radio has black text: this draws the same box with the text in the theme's color.
FORGE_ONCE LRESULT draw_check(const NMCUSTOMDRAW& draw, UINT dpi) {
  const HWND control = draw.hdr.hwndFrom;
  const LONG kind = GetWindowLongW(control, GWL_STYLE) & BS_TYPEMASK;
  if (draw.dwDrawStage != CDDS_PREPAINT || (kind != BS_AUTOCHECKBOX && kind != BS_AUTORADIOBUTTON)) return CDRF_DODEFAULT;
  const int part = kind == BS_AUTOCHECKBOX ? BP_CHECKBOX : BP_RADIOBUTTON;
  const bool disabled = (draw.uItemState & CDIS_DISABLED) != 0;
  // Unchecked 1 to 4 and checked 5 to 8, the same for both: at rest, hot, pressed, disabled.
  const int state = (SendMessageW(control, BM_GETCHECK, 0, 0) == BST_CHECKED ? 5 : 1) +
                    (disabled ? 3 : draw.uItemState & CDIS_SELECTED ? 2 : draw.uItemState & CDIS_HOT ? 1 : 0);
  RECT area = draw.rc;
  FillRect(draw.hdc, &area, behind_brush(control, draw.hdc));
  const HTHEME look = OpenThemeData(control, L"Button");
  SIZE box = {MulDiv(13, static_cast<int>(dpi), 96), MulDiv(13, static_cast<int>(dpi), 96)};
  if (look) {
    GetThemePartSize(look, draw.hdc, part, state, nullptr, TS_DRAW, &box);
    const int top = (area.top + area.bottom - box.cy) / 2;
    const RECT place = {area.left, top, area.left + box.cx, top + box.cy};
    DrawThemeBackground(look, draw.hdc, part, state, &place, nullptr);
    CloseThemeData(look);
  }
  const Text16 text(control);
  area.left += box.cx + MulDiv(3, static_cast<int>(dpi), 96);
  SetBkMode(draw.hdc, TRANSPARENT);
  SetTextColor(draw.hdc, theme::color(disabled ? COLOR_GRAYTEXT : COLOR_BTNTEXT));
  const LRESULT hidden = SendMessageW(control, WM_QUERYUISTATE, 0, 0);
  const UINT format = DT_SINGLELINE | (hidden & UISF_HIDEACCEL ? DT_HIDEPREFIX : 0);
  DrawTextW(draw.hdc, text.c_str(), -1, &area, format | DT_VCENTER);
  if ((draw.uItemState & CDIS_FOCUS) && !(hidden & UISF_HIDEFOCUS)) {
    RECT around = area;
    DrawTextW(draw.hdc, text.c_str(), -1, &around, format | DT_CALCRECT);
    const int top = (area.top + area.bottom - (around.bottom - around.top)) / 2;
    around = {area.left - 1, top, around.right + 1, top + (around.bottom - around.top)};
    DrawFocusRect(draw.hdc, &around);
  }
  return CDRF_SKIPDEFAULT;
}

// The answer to WM_CTLCOLORSTATIC and WM_CTLCOLORBTN.
inline LRESULT control_colors(WPARAM dc_of_control, COLORREF text, COLORREF behind) {
  const HDC dc = reinterpret_cast<HDC>(dc_of_control);
  SetTextColor(dc, text);
  SetBkColor(dc, behind);
  SetDCBrushColor(dc, behind);
  return reinterpret_cast<LRESULT>(GetStockObject(DC_BRUSH));
}

#ifdef FORGE_ICONS
constexpr int kButtonIcon = 16, kButtonIconGap = 6;

inline std::uint32_t opaque(COLORREF color) {
  return static_cast<std::uint32_t>(GetRValue(color)) << 24 | static_cast<std::uint32_t>(GetGValue(color)) << 16 |
         static_cast<std::uint32_t>(GetBValue(color)) << 8 | 0xff;
}

// The natural size of a system button that shows an icon, alone or beside its text.
inline SIZE icon_button_size(SIZE text, UINT dpi) {
  const auto scaled = [dpi](int value) { return MulDiv(value, static_cast<int>(dpi), 96); };
  const int image = scaled(kButtonIcon);
  if (text.cx == 0) return {image + scaled(14), larger(image + scaled(8), scaled(23))};
  const int width = larger(larger(text.cx + scaled(24), scaled(75)) + image + scaled(kButtonIconGap), scaled(75));
  return {width, larger(larger(text.cy + scaled(8), scaled(23)), image + scaled(8))};
}
#endif

// --- Rows of a list -------------------------------------------------------------------------------
// A <radio row> is an auto radio that forge draws (NM_CUSTOMDRAW): no circle, filled while chosen. Its window text is
// its label and, after a tab, its count.
#ifdef FORGE_ICONS
using RowIcon = forge_icons::Icon;
#else
struct RowIcon;
#endif
constexpr int kRowPad = 8, kRowIcon = 16, kRowIconGap = 6, kRowCountGap = 12, kRowHeight = 24;

inline int label_length(const wchar_t* text) {
  int at = 0;
  while (text[at] && text[at] != L'\t') ++at;
  return at;
}
// Gives a row another label, or another count, and keeps the other. False when nothing changes.
FORGE_ONCE bool put_row(HWND row, const wchar_t* part, bool count) {
  const Text16 now(row);
  const int label = label_length(now.c_str());
  const wchar_t* const head = count ? now.c_str() : part;
  const wchar_t* const tail = count ? part : now.c_str()[label] ? now.c_str() + label + 1 : L"";
  const int head_length = count ? label : lstrlenW(part), tail_length = lstrlenW(tail);
  wchar_t* const both = static_cast<wchar_t*>(std::malloc(static_cast<std::size_t>(head_length + tail_length + 2) * sizeof(wchar_t)));
  if (!both) return false;
  memcpy(both, head, static_cast<std::size_t>(head_length) * sizeof(wchar_t));
  int end = head_length;
  if (tail_length) {
    both[end++] = L'\t';
    memcpy(both + end, tail, static_cast<std::size_t>(tail_length) * sizeof(wchar_t));
    end += tail_length;
  }
  both[end] = L'\0';
  const bool changed = put_text(row, both);
  std::free(both);
  return changed;
}
inline bool put_row(HWND row, const char* part, bool count) { return put_row(row, Wide(part).c_str(), count); }

// The room a row takes: its icon, its label and its count, side by side.
FORGE_ONCE SIZE row_size(HWND row, HFONT font, UINT flags, bool icon, UINT dpi) {
  const auto scaled = [dpi](int value) { return MulDiv(value, static_cast<int>(dpi), 96); };
  const Text16 text(row);
  const int length = label_length(text.c_str());
  const HDC dc = GetDC(row);
  const HGDIOBJ previous = SelectObject(dc, font);
  RECT label = {}, count = {};
  DrawTextW(dc, length ? text.c_str() : L" ", length ? length : 1, &label, DT_CALCRECT | DT_SINGLELINE | flags);
  if (text.c_str()[length]) DrawTextW(dc, text.c_str() + length + 1, -1, &count, DT_CALCRECT | DT_SINGLELINE | DT_NOPREFIX);
  SelectObject(dc, previous);
  ReleaseDC(row, dc);
  const int beside = (icon ? scaled(kRowIcon + kRowIconGap) : 0) + (count.right ? count.right + scaled(kRowCountGap) : 0);
  return {2 * scaled(kRowPad) + beside + (length ? label.right : 0), larger(label.bottom + scaled(8), scaled(kRowHeight))};
}

// Draws one: the count at the far end, the focus of the keyboard around the whole row. It lies on whatever is behind it.
FORGE_ONCE LRESULT draw_row(const NMCUSTOMDRAW& draw, [[maybe_unused]] const RowIcon* icon, UINT flags, UINT dpi, bool rtl) {
  if (draw.dwDrawStage != CDDS_PREPAINT) return CDRF_DODEFAULT;
  const auto scaled = [dpi](int value) { return MulDiv(value, static_cast<int>(dpi), 96); };
  const HWND row = draw.hdr.hwndFrom;
  const HDC dc = draw.hdc;
  RECT area = draw.rc;
  const HGDIOBJ previous = SelectObject(dc, reinterpret_cast<HFONT>(SendMessageW(row, WM_GETFONT, 0, 0)));
  FillRect(dc, &area, behind_brush(row, dc));
  COLORREF color = GetTextColor(dc);  // what the window says for this control
  if (SendMessageW(row, BM_GETCHECK, 0, 0) == BST_CHECKED) {
    fill(dc, area, theme::color(COLOR_BTNSHADOW));
    color = theme::color(COLOR_BTNTEXT);
  }
  if (draw.uItemState & CDIS_DISABLED) color = theme::color(COLOR_GRAYTEXT);
  SetBkMode(dc, TRANSPARENT);
  SetTextColor(dc, color);
  const LRESULT hidden = SendMessageW(row, WM_QUERYUISTATE, 0, 0);
  const Text16 text(row);
  const int length = label_length(text.c_str());
  RECT label = {area.left + scaled(kRowPad), area.top, area.right - scaled(kRowPad), area.bottom};
  const UINT line = DT_SINGLELINE | DT_VCENTER | (rtl ? DT_RIGHT | DT_RTLREADING : 0);
#ifdef FORGE_ICONS
  if (icon) {  // at the start of the line, unmirrored
    const int size = scaled(kRowIcon), top = (area.top + area.bottom - size) / 2;
    const int left = rtl ? label.right - size : label.left;
    draw_icon(dc, {left, top, left + size, top + size}, *icon, opaque(color));
    if (rtl) label.right -= size + scaled(kRowIconGap);
    else label.left += size + scaled(kRowIconGap);
  }
#endif
  if (text.c_str()[length]) {
    const wchar_t* const count = text.c_str() + length + 1;
    RECT measured = {};
    DrawTextW(dc, count, -1, &measured, DT_CALCRECT | DT_SINGLELINE | DT_NOPREFIX);
    RECT place = label;
    if (rtl) place.right = place.left + measured.right;
    else place.left = place.right - measured.right;
    DrawTextW(dc, count, -1, &place, line | DT_NOPREFIX);
    if (rtl) label.left = place.right + scaled(kRowCountGap);
    else label.right = place.left - scaled(kRowCountGap);
  }
  DrawTextW(dc, text.c_str(), length, &label, line | DT_END_ELLIPSIS | flags | (hidden & UISF_HIDEACCEL ? DT_HIDEPREFIX : 0));
  if ((draw.uItemState & CDIS_FOCUS) && !(hidden & UISF_HIDEFOCUS)) {
    InflateRect(&area, -scaled(2), -scaled(2));
    SetTextColor(dc, RGB(0, 0, 0));  // the dots invert what is under them, on any color
    SetBkColor(dc, RGB(255, 255, 255));
    DrawFocusRect(dc, &area);
  }
  SelectObject(dc, previous);
  return CDRF_SKIPDEFAULT;
}

// A button with colors of its own, or a link: what the system would not draw as the CSS says.
struct ButtonLook {
  COLORREF behind;
  COLORREF face;
  COLORREF text;
  int radius = 0;
  bool link = false;  // underlined words, no face
#ifdef FORGE_ICONS
  const forge_icons::Icon* icon = nullptr;
#endif
};

// Draws it (WM_DRAWITEM); `flags` are the DrawText flags of its text.
inline void draw_button(const DRAWITEMSTRUCT& draw, const ButtonLook& look, UINT flags, UINT dpi, [[maybe_unused]] bool rtl) {
  const auto scaled = [dpi](int value) { return MulDiv(value, static_cast<int>(dpi), 96); };
  RECT area = draw.rcItem;
  fill(draw.hDC, area, look.behind);
  COLORREF face = look.face;
  if (draw.itemState & ODS_SELECTED) face = over(0x00000030, face);
  if (look.link) face = look.behind;  // a link has no face of its own
  fill_round(draw.hDC, area, face, scaled(look.radius));
  SetBkMode(draw.hDC, TRANSPARENT);
  SetTextColor(draw.hDC, draw.itemState & ODS_DISABLED ? theme::color(COLOR_GRAYTEXT) : look.text);
  const HGDIOBJ previous = SelectObject(draw.hDC, reinterpret_cast<HFONT>(SendMessageW(draw.hwndItem, WM_GETFONT, 0, 0)));
  const Text16 text(draw.hwndItem);
  RECT label = area;
  UINT align = DT_CENTER;
#ifdef FORGE_ICONS
  if (look.icon) {  // the icon and the text, centered together
    RECT measured = {};
    DrawTextW(draw.hDC, text.c_str(), -1, &measured, DT_CALCRECT | DT_SINGLELINE | flags);
    const int image = scaled(kButtonIcon), words = text.length() == 0 ? 0 : static_cast<int>(measured.right) + scaled(kButtonIconGap);
    const int left = area.left + (area.right - area.left - image - words) / 2, top = area.top + (area.bottom - area.top - image) / 2;
    const int icon_left = rtl ? left + words : left;  // the icon starts the line, unmirrored
    draw_icon(draw.hDC, {icon_left, top, icon_left + image, top + image}, *look.icon, opaque(GetTextColor(draw.hDC)));
    label.left = left + image + (words > 0 ? scaled(kButtonIconGap) : 0);
    label.right = left + image + words;
    if (rtl) label.left = left, label.right = left + words - (words > 0 ? scaled(kButtonIconGap) : 0);
    align = DT_LEFT | DT_NOCLIP;
  }
#endif
#ifdef FORGE_RTL
  if (rtl) align |= DT_RTLREADING;
#endif
  if (!(flags & DT_NOPREFIX) && (draw.itemState & ODS_NOACCEL)) flags |= DT_HIDEPREFIX;  // underlined only once Alt is used
  DrawTextW(draw.hDC, text.c_str(), -1, &label, align | DT_VCENTER | DT_SINGLELINE | flags);
  if (look.link) {  // the underline, under the words
    RECT words = label;
    DrawTextW(draw.hDC, text.c_str(), -1, &words, DT_CALCRECT | DT_SINGLELINE | flags);
    const int width = static_cast<int>(words.right - words.left), height = static_cast<int>(words.bottom - words.top);
    const int half = (static_cast<int>(label.right - label.left) - width) / 2;
    const int left = static_cast<int>(label.left) + (half > 0 ? half : 0);
    const int bottom = static_cast<int>(label.top) + (static_cast<int>(label.bottom - label.top) + height) / 2;
    const int thick = scaled(1);
    fill(draw.hDC, {left, bottom - 1, left + width, bottom - 1 + (thick > 1 ? thick : 1)}, look.text);
  }
  SelectObject(draw.hDC, previous);
  if ((draw.itemState & ODS_FOCUS) && !(draw.itemState & ODS_NOFOCUSRECT)) {
    InflateRect(&area, -scaled(2), -scaled(2));
    DrawFocusRect(draw.hDC, &area);
  }
}

#ifdef FORGE_ICONS
// A system button shows its icon beside the text by itself (common controls 6): forge hands it over, drawn at the scale
// of the monitor and in the color of the button's text, and keeps it here.
struct ButtonImage {
  HICON image = nullptr;
  int size = 0;
  std::uint32_t color = 0;
#ifdef FORGE_RTL
  HIMAGELIST list = nullptr;  // a button with a text: its icon, when it has to sit at the right
#endif
};

inline void update_image(HWND button, ButtonImage& kept, const forge_icons::Icon& icon, UINT dpi, [[maybe_unused]] bool rtl, [[maybe_unused]] bool icon_only) {
  const int size = MulDiv(kButtonIcon, static_cast<int>(dpi), 96);
  const std::uint32_t current = opaque(theme::color(COLOR_BTNTEXT));
#ifdef FORGE_RTL
  // Beside a text the system puts BM_SETIMAGE at the left: right to left it takes an image list aligned to the right.
  const bool at_right = rtl && !icon_only;
  if (kept.image && kept.size == size && kept.color == current && at_right == (kept.list != nullptr)) return;
#else
  if (kept.image && kept.size == size && kept.color == current) return;
#endif
  const HICON previous = kept.image;
  kept.image = make_icon(icon, size, size, current);
  kept.size = size;
  kept.color = current;
#ifdef FORGE_RTL
  const HIMAGELIST list = kept.list;
  kept.list = at_right ? ImageList_Create(size, size, ILC_COLOR32, 1, 0) : nullptr;
  if (at_right) ImageList_ReplaceIcon(kept.list, -1, kept.image);
  const int gap = MulDiv(kButtonIconGap, static_cast<int>(dpi), 96);
  BUTTON_IMAGELIST beside = {at_right ? kept.list : BCCL_NOGLYPH, {gap, 0, gap, 0}, BUTTON_IMAGELIST_ALIGN_RIGHT};
  if (at_right) SendMessageW(button, BM_SETIMAGE, IMAGE_ICON, 0);
  if (at_right || list) SendMessageW(button, BCM_SETIMAGELIST, 0, reinterpret_cast<LPARAM>(&beside));
  if (!at_right) SendMessageW(button, BM_SETIMAGE, IMAGE_ICON, reinterpret_cast<LPARAM>(kept.image));
  if (list) ImageList_Destroy(list);
#else
  SendMessageW(button, BM_SETIMAGE, IMAGE_ICON, reinterpret_cast<LPARAM>(kept.image));
#endif
  if (previous) DestroyIcon(previous);
}
#endif

// --- Progress and dropdown ------------------------------------------------------------------------

constexpr int kProgressRange = 1000;
inline void set_fraction(HWND bar, double fraction) { SendMessageW(bar, PBM_SETPOS, static_cast<WPARAM>(fraction * kProgressRange + 0.5), 0); }
inline void set_bar_color(HWND bar, COLORREF color) {  // the themed bar ignores colors
  SetWindowTheme(bar, L"", L"");
  SendMessageW(bar, PBM_SETBARCOLOR, 0, static_cast<LPARAM>(color));
}

// Fills a dropdown again only when its names are others. True when they are.
inline bool set_choices(HWND box, const char* const* names, int count, int selected) {
  bool changed = static_cast<int>(SendMessageW(box, CB_GETCOUNT, 0, 0)) != count;
  for (int i = 0; !changed && i < count; ++i) {
    wchar_t item[256] = L"";
    if (SendMessageW(box, CB_GETLBTEXTLEN, static_cast<WPARAM>(i), 0) < 256) SendMessageW(box, CB_GETLBTEXT, static_cast<WPARAM>(i), reinterpret_cast<LPARAM>(item));
    changed = lstrcmpW(item, Wide(names[i]).c_str()) != 0;
  }
  if (changed) {
    SendMessageW(box, CB_RESETCONTENT, 0, 0);
    for (int i = 0; i < count; ++i) SendMessageW(box, CB_ADDSTRING, 0, reinterpret_cast<LPARAM>(Wide(names[i]).c_str()));
  }
  SendMessageW(box, CB_SETCURSEL, static_cast<WPARAM>(selected), 0);
  return changed;
}
// A list of the values of a choice: `of` has the flag of each, in the order the list shows them.
inline void add_options(HWND box, const wchar_t* const* names, int count) {
  for (int i = 0; i < count; ++i) SendMessageW(box, CB_ADDSTRING, 0, reinterpret_cast<LPARAM>(names[i]));
}
inline void show_option(HWND box, const bool* flags, const unsigned short* of, int count) {
  for (int i = 0; i < count; ++i)
    if (flags[of[i]]) SendMessageW(box, CB_SETCURSEL, static_cast<WPARAM>(i), 0);
}
// The flag of the value the list shows, or -1.
inline int picked_flag(HWND box, const unsigned short* of, int count) {
  const LRESULT at = SendMessageW(box, CB_GETCURSEL, 0, 0);
  return at >= 0 && at < count ? of[at] : -1;
}
// The natural size of a dropdown: its longest choice.
inline SIZE choices_size(HWND box, HFONT font) {
  SIZE size = {};
  const int count = static_cast<int>(SendMessageW(box, CB_GETCOUNT, 0, 0));
  for (int i = 0; i < count; ++i) {
    wchar_t item[256] = L"";
    if (SendMessageW(box, CB_GETLBTEXTLEN, static_cast<WPARAM>(i), 0) < 256) SendMessageW(box, CB_GETLBTEXT, static_cast<WPARAM>(i), reinterpret_cast<LPARAM>(item));
    const SIZE line = measure_text(box, font, item, DT_NOPREFIX);
    if (line.cx > size.cx) size.cx = line.cx;
    if (line.cy > size.cy) size.cy = line.cy;
  }
  return size;
}
// The colors of the open dropdown in dark mode (WM_CTLCOLORLISTBOX).
inline LRESULT list_colors(WPARAM dc) { return control_colors(dc, theme::color(COLOR_WINDOWTEXT), theme::color(COLOR_WINDOW)); }

// --- Right to left --------------------------------------------------------------------------------
#ifdef FORGE_RTL
inline void set_extended_style(HWND window, LONG_PTR flag, bool on) {
  const LONG_PTR style = GetWindowLongPtrW(window, GWL_EXSTYLE);
  SetWindowLongPtrW(window, GWL_EXSTYLE, on ? style | flag : style & ~flag);
}
// A dropdown and a progress bar are mirrored as a whole (the arrow, the side the bar fills from); labels and buttons
// only read from right to left, which leaves their images alone.
inline void direct(HWND control, bool whole, bool rtl) {
  set_extended_style(control, whole ? WS_EX_LAYOUTRTL : WS_EX_RTLREADING, rtl);
  SetWindowPos(control, nullptr, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
  InvalidateRect(control, nullptr, TRUE);
}
#endif

// --- The menu of the window: one title with its items ----------------------------------------------

struct MenuEntry {
  const char* text;
  bool checked, enabled;
};

// An item as the menu takes it: a single & would underline the next letter.
inline void put_menu_item(HMENU menu, UINT position, const char* text, UINT mask, UINT state) {
  Wide plain(text);
  std::size_t length = 0;
  for (const wchar_t* c = plain.c_str(); *c; ++c) length += *c == L'&' ? 2 : 1;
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
}

// The title of the menu goes to the right end of the bar, and it and its items read from right to left.
inline void mirror_menu([[maybe_unused]] HMENU bar, [[maybe_unused]] bool rtl, [[maybe_unused]] UINT at = 0) {
#ifdef FORGE_RTL
  const auto set = [rtl](HMENU menu, UINT position, UINT flags) {
    MENUITEMINFOW item = {};
    item.cbSize = sizeof(item);
    item.fMask = MIIM_FTYPE;
    GetMenuItemInfoW(menu, position, TRUE, &item);
    item.fType = rtl ? item.fType | flags : item.fType & ~flags;
    SetMenuItemInfoW(menu, position, TRUE, &item);
  };
  set(bar, at, at == 0 ? MFT_RIGHTJUSTIFY | MFT_RIGHTORDER : MFT_RIGHTORDER);
  const HMENU menu = GetSubMenu(bar, static_cast<int>(at));
  for (int i = 0; i < GetMenuItemCount(menu); ++i) set(menu, static_cast<UINT>(i), MFT_RIGHTORDER);
#endif
}

// Writes the title and the items; `first` is the command id of the first item, `at` its place in the bar.
inline void set_menu(HWND window, HMENU bar, const char* title, const MenuEntry* entries, int count, UINT first, [[maybe_unused]] bool rtl, UINT at = 0) {
  wchar_t was[128] = L"", is[128] = L"";
  GetMenuStringW(bar, at, was, 128, MF_BYPOSITION);
  put_menu_item(bar, at, title, 0, 0);
  GetMenuStringW(bar, at, is, 128, MF_BYPOSITION);
  const HMENU menu = GetSubMenu(bar, static_cast<int>(at));
  for (int i = 0; i < count; ++i) {
    if (i >= GetMenuItemCount(menu)) AppendMenuW(menu, MF_STRING, first + static_cast<UINT>(i), L"");
    put_menu_item(menu, static_cast<UINT>(i), entries[i].text, MIIM_STATE, static_cast<UINT>((entries[i].checked ? MFS_CHECKED : 0) | (entries[i].enabled ? 0 : MFS_DISABLED)));
  }
  if (lstrcmpW(was, is) != 0) {
    // A title that forge draws (in dark) keeps the size it was first measured with: the item is made anew.
    wchar_t title_text[128] = L"";
    MENUITEMINFOW item = {};
    item.cbSize = sizeof(item);
    item.fMask = MIIM_FTYPE | MIIM_STRING | MIIM_SUBMENU | MIIM_DATA;
    item.dwTypeData = title_text;
    item.cch = 128;
    GetMenuItemInfoW(bar, at, TRUE, &item);
    if (item.fType & MFT_OWNERDRAW) {
      RemoveMenu(bar, at, MF_BYPOSITION);  // the submenu lives on
      InsertMenuItemW(bar, at, TRUE, &item);
    }
  }
  mirror_menu(bar, rtl, at);  // new items have no direction yet
  if (lstrcmpW(was, is) != 0) DrawMenuBar(window);
}

inline HFONT menu_font(UINT dpi) {
  NONCLIENTMETRICSW metrics = {};
  metrics.cbSize = sizeof(metrics);
  SystemParametersInfoForDpi(SPI_GETNONCLIENTMETRICS, sizeof(metrics), &metrics, 0, dpi);
  return CreateFontIndirectW(&metrics.lfMenuFont);
}

// Windows draws the menu itself in dark, but not the bar with its title: forge does, only then.
inline void measure_menu_title(HWND window, HMENU bar, MEASUREITEMSTRUCT& item, UINT dpi) {
  wchar_t title[128] = L"";
  GetMenuStringW(bar, 0, title, 128, MF_BYPOSITION);
  const HFONT font = menu_font(dpi);
  const SIZE size = measure_text(window, font, title, DT_SINGLELINE);
  DeleteObject(font);
  item.itemWidth = static_cast<UINT>(size.cx);  // Windows adds the margins
  item.itemHeight = static_cast<UINT>(size.cy);
}
inline void draw_menu_title(HMENU bar, const DRAWITEMSTRUCT& draw, UINT dpi, [[maybe_unused]] bool rtl) {
  const bool active = (draw.itemState & (ODS_SELECTED | ODS_HOTLIGHT)) != 0;
  fill(draw.hDC, draw.rcItem, theme::color(active ? COLOR_MENUHILIGHT : COLOR_3DFACE));
  SetBkMode(draw.hDC, TRANSPARENT);
  SetTextColor(draw.hDC, theme::color(draw.itemState & ODS_INACTIVE ? COLOR_GRAYTEXT : COLOR_BTNTEXT));
  const HFONT font = menu_font(dpi);
  const HGDIOBJ previous = SelectObject(draw.hDC, font);
  wchar_t title[128] = L"";
  GetMenuStringW(bar, 0, title, 128, MF_BYPOSITION);
  RECT area = draw.rcItem;
  DrawTextW(draw.hDC, title, -1, &area, (rtl ? DT_RTLREADING : 0) | DT_CENTER | DT_VCENTER | DT_SINGLELINE);
  SelectObject(draw.hDC, previous);
  DeleteObject(font);
}
// The white line that Windows leaves under the menu bar.
inline void draw_menu_border(HWND window) {
  RECT frame, line;
  GetWindowRect(window, &frame);
  GetClientRect(window, &line);
  MapWindowPoints(window, nullptr, reinterpret_cast<POINT*>(&line), 2);
  OffsetRect(&line, -frame.left, -frame.top);
  line.bottom = line.top;
  line.top -= 1;
  const HDC dc = GetWindowDC(window);
  fill(dc, line, theme::color(COLOR_3DFACE));
  ReleaseDC(window, dc);
}
inline void theme_menu(HWND window, HMENU bar, HBRUSH& brush, [[maybe_unused]] bool rtl) {
  if (brush) DeleteObject(brush);
  brush = theme::dark() ? CreateSolidBrush(theme::color(COLOR_3DFACE)) : nullptr;
  MENUINFO info = {};
  info.cbSize = sizeof(info);
  info.fMask = MIM_BACKGROUND;
  info.hbrBack = brush;
  SetMenuInfo(bar, &info);
  MENUITEMINFOW title = {};
  title.cbSize = sizeof(title);
  title.fMask = MIIM_FTYPE;
  title.fType = theme::dark() ? MFT_OWNERDRAW : MFT_STRING;
  SetMenuItemInfoW(bar, 0, TRUE, &title);
  mirror_menu(bar, rtl);
  DrawMenuBar(window);
}

#ifdef FORGE_SETUP_SCREENS
// A question with two buttons; the second word is the default, and Escape answers it too.
inline bool confirm(HWND window, const char* question, const char* yes, const char* no, [[maybe_unused]] bool rtl) {
  Wide text(question), accept(yes), refuse(no);
  const Text16 title(window);
  const TASKDIALOG_BUTTON buttons[] = {{IDYES, accept.c_str()}, {IDNO, refuse.c_str()}};
  TASKDIALOGCONFIG config = {};
  config.cbSize = sizeof(config);
  config.hwndParent = window;
  config.dwFlags = TDF_ALLOW_DIALOG_CANCELLATION | TDF_POSITION_RELATIVE_TO_WINDOW;
#ifdef FORGE_RTL
  if (rtl) config.dwFlags |= TDF_RTL_LAYOUT;
#endif
  config.pszWindowTitle = title.c_str();
  config.pszContent = text.c_str();
  config.cButtons = 2;
  config.pButtons = buttons;
  config.nDefaultButton = IDNO;
  int pressed = 0;
  if (TaskDialogIndirect(&config, &pressed, nullptr, nullptr) != S_OK) return true;  // never trap anyone
  return pressed == IDYES;
}
#endif

}  // namespace forge::win

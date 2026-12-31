// What a large window repeats for every control, as tables and one loop each: making the controls, showing what is on
// or off, keeping the values and filling the boxes. A small window has these written out (windows.ts). Include it
// after win_kit.hpp. Names are packed one after another, each ended by \0.
#pragma once
#include <string>
#include <vector>

namespace forge::win {

enum : unsigned char { kButtonClass, kStaticClass, kEditClass, kComboClass, kProgressClass, kScrollClass, kListClass };
struct ControlRow {
  DWORD style;
  unsigned char type;
};
struct ControlText {  // only of the controls made with a text, in their order
  unsigned short control;
  const wchar_t* text;
};
FORGE_ONCE void make_controls(HWND window, HWND* h, const ControlRow* rows, int count, const ControlText* texts, int texts_count, int first_id) {
  const wchar_t* const types[] = {L"BUTTON", L"STATIC", L"EDIT", L"COMBOBOX", PROGRESS_CLASSW, L"SCROLLBAR", WC_LISTVIEWW};
  for (int i = 0, t = 0; i < count; ++i) {
    const wchar_t* text = t < texts_count && texts[t].control == i ? texts[t++].text : L"";
    h[i] = make_control(window, types[rows[i].type], text, rows[i].style, first_id + i);
  }
}

// A control and the flag it shows.
struct Shows {
  unsigned short control, flag;
};

// The text of a field as UTF-8; of a field of several lines, with lines that end as the app writes them.
FORGE_ONCE std::string utf8_of(HWND field, bool lines) {
  const Text16 text(field);
  std::string out(static_cast<std::size_t>(WideCharToMultiByte(CP_UTF8, 0, text.c_str(), -1, nullptr, 0, nullptr, nullptr)), '\0');
  WideCharToMultiByte(CP_UTF8, 0, text.c_str(), -1, out.data(), static_cast<int>(out.size()), nullptr, nullptr);
  out.pop_back();
  if (lines) {
    std::size_t kept = 0;
    for (const char c : out)
      if (c != '\r') out[kept++] = c;
    out.resize(kept);
  }
  return out;
}

// --- The texts, in the language in use ----------------------------------------------------------
// Templates: an app without language packs has no Text, and makes none of these.

enum : unsigned char { kTextMarked = 1, kTextInRow = 2, kTextCount = 4, kTextState = 8 };
struct ShownText {
  unsigned short control, message;  // the message, or the place of the state
  unsigned char how;
};
struct FilledText {  // a message with up to two arguments
  unsigned short control, message;
  bool marked;
  long count;
  const char* args[2];
};
struct ListValue {
  short message;  // -1: the text as it is
  const char* text;  // else the argument of the message
  long count;
};
struct ListOf {
  unsigned short control, count;
  const unsigned short* of;  // the flag each value is
};

// Each returns whether a text changed, which lays the window out again.
template <class Text>
bool show_texts(const HWND* h, const ShownText* items, int count, const Text* states) {
  bool changed = false;
  for (int i = 0; i < count; ++i) {
    const ShownText& item = items[i];
    const Text message = item.how & kTextState ? states[item.message] : Text::msg(item.message);
#ifdef FORGE_MNEMONICS
    const auto shown = item.how & kTextMarked ? render_marked(message) : render(message);
#else
    const auto shown = render(message);
#endif
    if (item.how & kTextInRow) changed |= put_row(h[item.control], shown.c_str(), (item.how & kTextCount) != 0);
    else changed |= put_text(h[item.control], shown.c_str());
  }
  return changed;
}
template <class Text>
Text filled_message(int message, long count, const char* first, const char* second) {
  std::vector<std::string> args;
  if (first) args.emplace_back(first);
  if (second) args.emplace_back(second);
  return Text::msg(message, count, args);
}
template <class Text>
bool show_filled(const HWND* h, const FilledText* items, int count) {
  bool changed = false;
  for (int i = 0; i < count; ++i) {
    const Text message = filled_message<Text>(items[i].message, items[i].count, items[i].args[0], items[i].args[1]);
#ifdef FORGE_MNEMONICS
    const auto shown = items[i].marked ? render_marked(message) : render(message);
#else
    const auto shown = render(message);
#endif
    changed |= put_text(h[items[i].control], shown.c_str());
  }
  return changed;
}
// The values of the lists, one list after the other; then the chosen one again.
template <class Text>
bool show_lists(const HWND* h, const ListValue* values, const ListOf* lists, int count, const bool* flags) {
  bool changed = false;
  for (int at = 0, l = 0; l < count; ++l) {
    const ListOf& list = lists[l];
    std::vector<std::string> names;
    std::vector<const char*> shown;
    for (int i = 0; i < list.count; ++i, ++at)
      names.push_back(values[at].message < 0 ? std::string(values[at].text) : render(filled_message<Text>(values[at].message, values[at].count, values[at].text, nullptr)));
    for (const std::string& name : names) shown.push_back(name.c_str());
    changed |= set_choices(h[list.control], shown.data(), list.count, 0);
    show_option(h[list.control], flags, list.of, list.count);
  }
  return changed;
}

// What is typed in a field is its state from then on; a Text points at what was typed.
template <class Text>
void take_typed(HWND field, std::string& typed, Text& state, bool lines) {
  typed = utf8_of(field, lines);
  state = Text(typed.c_str());
}
// {control, font}
FORGE_ONCE void set_fonts(const HWND* h, const HFONT* fonts, const unsigned short (*of)[2], int count) {
  for (int i = 0; i < count; ++i) set_font(h[of[i][0]], fonts[of[i][1]]);
}

inline const wchar_t* next_name(const wchar_t* name) { return name + lstrlenW(name) + 1; }

FORGE_ONCE void load_flags_of(const wchar_t* key, const wchar_t* names, const unsigned short* of, int count, bool* flags) {
  for (int i = 0; i < count; ++i, names = next_name(names)) load_flag(key, names, flags[of[i]]);
}
FORGE_ONCE void keep_flags_of(const wchar_t* key, const wchar_t* names, const unsigned short* of, int count, const bool* flags) {
  for (int i = 0; i < count; ++i, names = next_name(names)) keep_flag(key, names, flags[of[i]]);
}
// Of a choice: each flag has the name of the choice and its own value.
FORGE_ONCE void load_choices_of(const wchar_t* key, const wchar_t* names, const unsigned short* of, int count, void (*choose)(int)) {
  for (int i = 0; i < count; ++i, names = next_name(next_name(names)))
    if (kept_value(key, names, next_name(names))) choose(of[i]);
}
FORGE_ONCE void keep_choices_of(const wchar_t* key, const wchar_t* names, const unsigned short* of, int count, const bool* flags) {
  for (int i = 0; i < count; ++i, names = next_name(next_name(names)))
    if (flags[of[i]]) keep_value(key, names, next_name(names));
}
FORGE_ONCE void load_numbers_of(const wchar_t* key, const wchar_t* names, const unsigned short* of, int count, const long* min, const long* max, long* numbers) {
  for (int i = 0; i < count; ++i, names = next_name(names)) load_number(key, names, min[of[i]], max[of[i]], numbers[of[i]]);
}
FORGE_ONCE void keep_numbers_of(const wchar_t* key, const wchar_t* names, const unsigned short* of, int count, const long* numbers) {
  for (int i = 0; i < count; ++i, names = next_name(names)) keep_number(key, names, numbers[of[i]]);
}

struct BoxFill {
  unsigned short box;
  unsigned char color, radius;  // in the colors; CSS pixels
};
FORGE_ONCE void fill_boxes(HDC dc, const RECT* boxes, const BoxFill* fills, int count, const COLORREF* colors, int (*scale)(int)) {
  for (int i = 0; i < count; ++i) fill_round(dc, boxes[fills[i].box], colors[fills[i].color], scale(fills[i].radius));
}

// --- What every window does alike -----------------------------------------------------------------

enum : unsigned {
  kWindowSize = 1,      // laid out again when its size changes
  kWindowMinimum = 2,   // never smaller than it opens
  kWindowStepped = 4,   // another scale may take it out of the monitor
  kWindowColors = 8,    // its texts have the window's colors
  kWindowErase = 16,    // erased with the window's color
  kWindowDark = 32,     // follows light and dark
  kWindowShared = 64,   // another window may have seen the change of colors first
  kWindowChecks = 128,  // has check boxes or radios that the dark draws
  kWindowDefault = 256,  // its dialog keys ask for the default button
  kWindowHides = 512,   // another window of the app: closed by hiding it, and it reads its keys when asked
  kWindowToggles = 1024,  // Enter ticks a box or radio
  kWindowReturns = 2048,  // coming back to it returns the focus
};

// What one window has of its own: where it keeps itself, and what draws and measures it.
struct WindowParts {
  HWND* window;
  UINT* dpi;
  HWND* focus;          // the control that had it when the window was left
  void (*layout)();
  void (*fonts)();      // null without a text
  void (*theme)();      // null for one that stays light
  void (*paint)(HDC, const RECT&);  // null when nothing is painted
  SIZE (*size)();
  HWND (*primary)();    // the default button now, or null
  const HWND* cancel;   // the button Esc presses, or null
  unsigned flags;
};

FORGE_ONCE LRESULT common_message(const WindowParts& parts, HWND window, UINT message, WPARAM wparam, LPARAM lparam) {
  const unsigned flags = parts.flags;
  const HWND primary = parts.primary ? parts.primary() : nullptr;
  switch (message) {
    case WM_SIZE:
      if (!(flags & kWindowSize)) break;
      if (wparam != SIZE_MINIMIZED) parts.layout();
      return 0;
    case WM_GETMINMAXINFO: {
      if (!(flags & kWindowMinimum)) break;
      const SIZE size = parts.size();
      reinterpret_cast<MINMAXINFO*>(lparam)->ptMinTrackSize = {size.cx, size.cy};
      return 0;
    }
    case WM_DPICHANGED: {
      // Another scale: Windows suggests the rectangle that keeps the window under the pointer.
      *parts.dpi = HIWORD(wparam);
      const RECT* area = reinterpret_cast<const RECT*>(lparam);
      if (parts.fonts) parts.fonts();
      SetWindowPos(window, nullptr, area->left, area->top, area->right - area->left, area->bottom - area->top, SWP_NOZORDER | SWP_NOACTIVATE);
      if (flags & kWindowStepped) resize_kept_visible(window, parts.size());
      parts.layout();
      return 0;
    }
    case WM_CTLCOLORSTATIC:
    case WM_CTLCOLORBTN:
      if (!(flags & kWindowColors)) break;
      return control_colors(wparam, theme::color(COLOR_BTNTEXT), theme::color(COLOR_3DFACE));
    case WM_CTLCOLOREDIT:
    case WM_CTLCOLORLISTBOX:
      if (!(flags & kWindowDark) || !theme::dark()) break;
      return list_colors(wparam);
    case WM_NOTIFY: {
      const NMCUSTOMDRAW& draw = *reinterpret_cast<const NMCUSTOMDRAW*>(lparam);
      if ((flags & kWindowChecks) && draw.hdr.code == static_cast<UINT>(NM_CUSTOMDRAW) && theme::dark()) return draw_check(draw, *parts.dpi);
      break;
    }
    case WM_ERASEBKGND: {
      if (parts.paint) return 1;  // WM_PAINT covers everything
      if (!(flags & kWindowErase)) break;
      RECT area;
      GetClientRect(window, &area);
      fill(reinterpret_cast<HDC>(wparam), area, theme::color(COLOR_3DFACE));
      return 1;
    }
    case WM_PAINT: {
      if (!parts.paint) break;
      PAINTSTRUCT info;
      const HDC target = BeginPaint(window, &info);
      RECT area;
      GetClientRect(window, &area);
      HDC dc = nullptr;
      const HPAINTBUFFER buffer = BeginBufferedPaint(target, &area, BPBF_COMPATIBLEBITMAP, nullptr, &dc);
      parts.paint(buffer ? dc : target, area);
      if (buffer) EndBufferedPaint(buffer, TRUE);
      EndPaint(window, &info);
      return 0;
    }
    case WM_SETTINGCHANGE:
    case WM_SYSCOLORCHANGE:
    case WM_THEMECHANGED:
      if (!(flags & kWindowDark) || !theme::changes(message, lparam)) break;
      if (theme::update() || (flags & kWindowShared)) parts.theme();
      parts.layout();
      RedrawWindow(window, nullptr, nullptr, RDW_INVALIDATE | RDW_ERASE | RDW_ALLCHILDREN);
      break;
    case DM_GETDEFID:
      if (!(flags & kWindowDefault)) break;
      return primary ? MAKELRESULT(GetDlgCtrlID(primary), DC_HASDEFID) : 0;
    case WM_ACTIVATE:
      if (!(flags & kWindowReturns)) break;
      if (LOWORD(wparam) == WA_INACTIVE) *parts.focus = GetFocus();
      else return_focus(window, *parts.focus, primary);
      return 0;
    case WM_CLOSE:
      // Hidden, not destroyed: it is read again when it is opened. The window it came from gets the keyboard back.
      if (!(flags & kWindowHides)) break;
      SetActiveWindow(g_main_window);
      ShowWindow(window, SW_HIDE);
      return 0;
    case kKeyMessage: {
      if (!(flags & kWindowHides)) break;
      MSG& key = *reinterpret_cast<MSG*>(lparam);
      const HWND cancel = parts.cancel ? *parts.cancel : nullptr;
      const bool taken = flags & kWindowToggles ? handle_key<true>(key, window, primary, cancel) : handle_key(key, window, primary, cancel);
      return taken || IsDialogMessageW(window, &key);
    }
    default: break;
  }
  return DefWindowProcW(window, message, wparam, lparam);
}

// A window that exists is shown instead of made: true then. `reload` reads again what it shows, when it was hidden.
FORGE_ONCE bool shown_again(const WindowParts& parts, void (*reload)()) {
  const HWND window = *parts.window;
  if (!window) return false;
  if (!IsWindowVisible(window)) {
    if (reload) reload();
    parts.layout();
    ShowWindow(window, SW_SHOW);
  }
  SetActiveWindow(window);
  return true;
}

// Another window of the app, made for the scale of the monitor it is on. False when it cannot be made.
FORGE_ONCE bool open_window(const WindowParts& parts, WNDPROC procedure, HBRUSH background, const wchar_t* name, const wchar_t* title, DWORD style, HMENU bar) {
  theme::update();
  register_window(procedure, background, name);
  *parts.dpi = GetDpiForSystem();
  const SIZE size = parts.size();
  const UINT assumed = *parts.dpi;
  if (!CreateWindowExW(WS_EX_CONTROLPARENT, name, title, style | WS_CLIPCHILDREN, CW_USEDEFAULT, CW_USEDEFAULT, size.cx, size.cy, g_main_window, bar, GetModuleHandleW(nullptr), nullptr)) return false;
  if (*parts.dpi != assumed) {  // WM_CREATE found another scale than the one the window was sized for
    const SIZE actual = parts.size();
    SetWindowPos(*parts.window, nullptr, 0, 0, actual.cx, actual.cy, SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE);
  }
  return true;
}

}  // namespace forge::win

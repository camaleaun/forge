// The menus of a window: its menu bar, the menus of a right click and their shortcuts, from one table. Include it after
// win_kit.hpp. Only in a window that has one.
#pragma once

namespace forge::win {

enum : unsigned char { kMenuItem, kMenuCheck, kMenuRadio, kMenuTitle, kMenuSeparator };
struct MenuRow {
  unsigned short end;  // the index after what it holds: the next one beside it
  unsigned char kind;
  unsigned char mods;  // of its shortcut: 1 Ctrl, 2 Alt, 4 Shift
  unsigned short key;  // the virtual key of its shortcut, or 0
  short flag;          // its check mark, in the flags, or -1
  short enabled;       // the flag it needs, or -1
  const wchar_t* text;  // nullptr: the app says it, in the language in use
};
// The text of row `row`, in a buffer of `size`.
using MenuWords = void (*)(int row, wchar_t* out, int size);
constexpr UINT kFirstCommand = 0x5000;  // the command of row 0: above the ids of the controls and of the languages
constexpr int kMenuText = 256;

// The item that these keys are the shortcut of, or -1. In a text field only Ctrl and the F keys (0x70 to 0x7b) are not
// typing; the right Alt with Ctrl (AltGr) is typing too.
inline int shortcut_row(const MenuRow* rows, int count, unsigned key, unsigned mods, bool field, bool alt_gr) {
  if (field && (mods & 3) == 3 && alt_gr) return -1;
  if (field && !(mods & 1) && (key < 0x70 || key > 0x7b)) return -1;
  for (int i = 0; i < count; ++i)
    if (rows[i].key == key && rows[i].mods == mods) return i;
  return -1;
}

#ifdef _WINDOWS_
// The text of a row and, after a tab, its shortcut.
FORGE_ONCE void menu_text_of(const MenuRow* rows, int row, MenuWords words, wchar_t (&out)[kMenuText + 32]) {
  const MenuRow& item = rows[row];
  if (item.text) lstrcpynW(out, item.text, kMenuText);
  else words(row, out, kMenuText);
  if (!item.key) return;
  wchar_t* at = out + lstrlenW(out);
  const auto add = [&at](const wchar_t* text) {
    while (*text) *at++ = *text++;
  };
  add(L"\t");
  if (item.mods & 1) add(L"Ctrl+");
  if (item.mods & 2) add(L"Alt+");
  if (item.mods & 4) add(L"Shift+");
  if (item.key >= VK_F1 && item.key <= VK_F12) wsprintfW(at, L"F%d", item.key - VK_F1 + 1);
  else {
    wchar_t one[2] = {static_cast<wchar_t>(item.key == VK_OEM_COMMA ? L',' : item.key == VK_OEM_PERIOD ? L'.' : item.key), L'\0'};
    add(item.key == VK_DELETE ? L"Del" : item.key == VK_INSERT ? L"Ins" : item.key == VK_RETURN ? L"Enter" : one);
    *at = L'\0';
  }
}

// Puts the rows from `first` to `end` into `menu`, from position `at` on.
FORGE_ONCE void fill_menu(HMENU menu, UINT at, const MenuRow* rows, int first, int end, MenuWords words) {
  for (int i = first; i < end; i = rows[i].end, ++at) {
    wchar_t text[kMenuText + 32] = L"";
    MENUITEMINFOW item = {};
    item.cbSize = sizeof(item);
    if (rows[i].kind == kMenuSeparator) {
      item.fMask = MIIM_FTYPE;
      item.fType = MFT_SEPARATOR;
    } else {
      menu_text_of(rows, i, words, text);
      item.fMask = MIIM_STRING | MIIM_FTYPE | MIIM_ID;
      item.fType = rows[i].kind == kMenuRadio ? MFT_RADIOCHECK : MFT_STRING;
      item.wID = kFirstCommand + static_cast<UINT>(i);
      item.dwTypeData = text;
      if (rows[i].kind == kMenuTitle) {
        item.fMask |= MIIM_SUBMENU;
        item.hSubMenu = CreatePopupMenu();
        fill_menu(item.hSubMenu, 0, rows, i + 1, rows[i].end, words);
      }
    }
    InsertMenuItemW(menu, at, TRUE, &item);
  }
}
// The menus of the bar, which are the rows up to `end`, before what the bar already has (the Language menu).
inline void fill_bar(HMENU bar, const MenuRow* rows, int end, MenuWords words) { fill_menu(bar, 0, rows, 0, end, words); }
// The same menus in another language.
FORGE_ONCE void refill_bar(HMENU bar, const MenuRow* rows, int end, MenuWords words) {
  for (int i = 0; i < end; i = rows[i].end) DeleteMenu(bar, 0, MF_BYPOSITION);
  fill_bar(bar, rows, end, words);
}

// WM_INITMENUPOPUP: the marks and what is disabled, as the flags are now.
FORGE_ONCE void update_menu(HMENU menu, const MenuRow* rows, int count, const bool* flags) {
  for (int at = GetMenuItemCount(menu) - 1; at >= 0; --at) {
    const UINT id = GetMenuItemID(menu, at);  // -1 for a submenu
    if (id < kFirstCommand || id >= kFirstCommand + static_cast<UINT>(count)) continue;
    const MenuRow& row = rows[id - kFirstCommand];
    CheckMenuItem(menu, static_cast<UINT>(at), MF_BYPOSITION | (row.flag >= 0 && flags[row.flag] ? MF_CHECKED : MF_UNCHECKED));
    EnableMenuItem(menu, static_cast<UINT>(at), MF_BYPOSITION | (row.enabled >= 0 && !flags[row.enabled] ? MF_GRAYED : MF_ENABLED));
  }
}

// A shortcut of the menu bar, before the dialog keys. True when the keys were one: `row` is then its item, or -1 when
// that one is disabled or the key is held down.
FORGE_ONCE bool menu_key(const MSG& message, const MenuRow* rows, int count, const bool* flags, int& row) {
  if (message.message != WM_KEYDOWN && message.message != WM_SYSKEYDOWN) return false;
  const HWND focus = GetFocus();
  wchar_t type[8] = L"";
  if (focus && dropped_down(focus)) return false;
  const bool field = focus && GetClassNameW(focus, type, 8) && lstrcmpiW(type, L"Edit") == 0;
  const unsigned mods = (GetKeyState(VK_CONTROL) < 0 ? 1u : 0u) | (GetKeyState(VK_MENU) < 0 ? 2u : 0u) | (GetKeyState(VK_SHIFT) < 0 ? 4u : 0u);
  row = shortcut_row(rows, count, static_cast<unsigned>(message.wParam), mods, field, GetKeyState(VK_RMENU) < 0);
  if (row < 0) return false;
  if ((message.lParam & (1 << 30)) || (rows[row].enabled >= 0 && !flags[rows[row].enabled])) row = -1;
  return true;
}

// --- Right click ----------------------------------------------------------------------------------

// The menu of an element: the rows from `first` to `end`, on its control in h[] or else its rectangle in boxes[].
struct MenuPlace {
  unsigned short first, end;
  short control, box;
};
// WM_CONTEXTMENU: the innermost element under the pointer, or around the control with the focus for the keys, and where
// its menu opens. -1 when there is none.
FORGE_ONCE int context_at(HWND window, const HWND* h, const RECT* boxes, const MenuPlace* places, int count, LPARAM lparam, POINT& at) {
  at = {static_cast<short>(LOWORD(lparam)), static_cast<short>(HIWORD(lparam))};
  POINT point = at;
  if (lparam == -1) {
    const HWND focus = GetFocus();
    RECT around;
    if (!focus || !GetWindowRect(focus, &around)) return -1;
    point = {(around.left + around.right) / 2, (around.top + around.bottom) / 2};
    at = {around.left, around.bottom};
  }
  POINT inside = point;
  ScreenToClient(window, &inside);
  int found = -1;  // the elements are in the order of the tree: the last one is the innermost
  for (int i = 0; i < count; ++i) {
    RECT area = {};
    if (places[i].control < 0) {
      if (PtInRect(&boxes[places[i].box], inside)) found = i;
    } else if (IsWindowVisible(h[places[i].control]) && GetWindowRect(h[places[i].control], &area) && PtInRect(&area, point)) found = i;
  }
  return found;
}
// Shows the menu there; the row of the item picked, or -1.
FORGE_ONCE int popup_menu(HWND window, const MenuRow* rows, const MenuPlace& place, MenuWords words, POINT at, bool rtl) {
  const HMENU menu = CreatePopupMenu();
  fill_menu(menu, 0, rows, place.first, place.end, words);
  const int id = TrackPopupMenu(menu, TPM_RETURNCMD | TPM_RIGHTBUTTON | (rtl ? TPM_LAYOUTRTL : 0), at.x, at.y, 0, window, nullptr);
  DestroyMenu(menu);
  return id ? id - static_cast<int>(kFirstCommand) : -1;
}

// --- The bar --------------------------------------------------------------------------------------

// Windows draws the menus themselves in dark, but not the bar with its titles: forge does, only then. Right to left the
// titles go to the right end and read from there.
FORGE_ONCE void style_bar(HWND window, HMENU bar, HBRUSH& brush, [[maybe_unused]] bool rtl) {
  if (brush) DeleteObject(brush);
  brush = theme::dark() ? CreateSolidBrush(theme::color(COLOR_3DFACE)) : nullptr;
  MENUINFO info = {};
  info.cbSize = sizeof(info);
  info.fMask = MIM_BACKGROUND;
  info.hbrBack = brush;
  SetMenuInfo(bar, &info);
  for (int i = GetMenuItemCount(bar) - 1; i >= 0; --i) {
    MENUITEMINFOW title = {};
    title.cbSize = sizeof(title);
    title.fMask = MIIM_FTYPE | MIIM_DATA;
    title.fType = theme::dark() ? MFT_OWNERDRAW : MFT_STRING;
    title.dwItemData = static_cast<ULONG_PTR>(i);
#ifdef FORGE_RTL
    if (rtl) title.fType |= i == 0 ? MFT_RIGHTJUSTIFY | MFT_RIGHTORDER : MFT_RIGHTORDER;
#endif
    SetMenuItemInfoW(bar, static_cast<UINT>(i), TRUE, &title);
  }
  DrawMenuBar(window);
}
inline void bar_title(HMENU bar, ULONG_PTR position, wchar_t (&title)[128]) { GetMenuStringW(bar, static_cast<UINT>(position), title, 128, MF_BYPOSITION); }
inline void measure_bar_title(HWND window, HMENU bar, MEASUREITEMSTRUCT& item, UINT dpi) {
  wchar_t title[128] = L"";
  bar_title(bar, item.itemData, title);
  const HFONT font = menu_font(dpi);
  const SIZE size = measure_text(window, font, title, DT_SINGLELINE);
  DeleteObject(font);
  item.itemWidth = static_cast<UINT>(size.cx);  // Windows adds the margins
  item.itemHeight = static_cast<UINT>(size.cy);
}
FORGE_ONCE void draw_bar_title(HMENU bar, const DRAWITEMSTRUCT& draw, UINT dpi, [[maybe_unused]] bool rtl) {
  const bool active = (draw.itemState & (ODS_SELECTED | ODS_HOTLIGHT)) != 0;
  fill(draw.hDC, draw.rcItem, theme::color(active ? COLOR_MENUHILIGHT : COLOR_3DFACE));
  SetBkMode(draw.hDC, TRANSPARENT);
  SetTextColor(draw.hDC, theme::color(draw.itemState & ODS_INACTIVE ? COLOR_GRAYTEXT : COLOR_BTNTEXT));
  const HFONT font = menu_font(dpi);
  const HGDIOBJ previous = SelectObject(draw.hDC, font);
  wchar_t title[128] = L"";
  bar_title(bar, draw.itemData, title);
  RECT area = draw.rcItem;
  DrawTextW(draw.hDC, title, -1, &area, (rtl ? DT_RTLREADING : 0) | (draw.itemState & ODS_NOACCEL ? DT_HIDEPREFIX : 0) | DT_CENTER | DT_VCENTER | DT_SINGLELINE);
  SelectObject(draw.hDC, previous);
  DeleteObject(font);
}
// WM_MENUCHAR: Windows does not look for the letter of a title it does not draw.
FORGE_ONCE LRESULT bar_letter(HMENU bar, wchar_t key) {
  CharUpperBuffW(&key, 1);
  for (int i = GetMenuItemCount(bar) - 1; i >= 0; --i) {
    wchar_t title[128] = L"";
    bar_title(bar, static_cast<ULONG_PTR>(i), title);
    CharUpperBuffW(title, static_cast<DWORD>(lstrlenW(title)));
    for (const wchar_t* c = title; *c; ++c) {
      if (*c != L'&') continue;
      if (c[1] == key) return MAKELRESULT(i, MNC_EXECUTE);
      if (c[1]) ++c;
    }
  }
  return MAKELRESULT(0, MNC_IGNORE);
}
#endif

}  // namespace forge::win

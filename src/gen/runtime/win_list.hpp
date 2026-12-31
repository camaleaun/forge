// <table>: a list view in report mode. Its columns, its rows and which flag follows which row are data, read by one
// loop each. Include it after win_kit.hpp. Only in a window that has one.
#pragma once
#include <string>
#include <vector>

namespace forge::win {

struct TableColumn {
  short width;  // CSS pixels
  unsigned char align;  // LVCFMT_*
};
struct TableFlag {
  unsigned short flag;
  short row;  // on while this row is the selected one; -1: while none is
};

// Sets the flags to what `row` (-1: none) says; true when one changed.
inline bool picked_flags(bool* flags, const TableFlag* list, int count, int row) {
  bool changed = false;
  for (int i = 0; i < count; ++i) {
    const bool on = list[i].row == row;
    changed |= flags[list[i].flag] != on;
    flags[list[i].flag] = on;
  }
  return changed;
}

#ifdef _WINDOWS_
struct Table {
  const TableColumn* columns;
  const TableFlag* flags;
  unsigned short column_count, row_count, flag_count;
  short picked;     // the row it starts with, or -1
  bool selectable;  // without, nothing in it can be selected
#ifdef FORGE_PROGRAM
  Listing* rows;  // what the program gives, for a list that asks for the texts it shows (LVS_OWNERDATA), or null
#endif
  // Given when the window is made.
  bool* values;
  void (*changed)();
  UINT dpi;  // its columns are sized for
};
constexpr UINT kTableMessage = WM_APP + 3;  // the tray has WM_APP + 2: the table must not take its clicks

FORGE_ONCE void theme_list(HWND list) {
  SetWindowTheme(list, theme::dark() ? L"DarkMode_Explorer" : L"Explorer", nullptr);
  SetWindowTheme(ListView_GetHeader(list), theme::dark() ? L"DarkMode_ItemsView" : nullptr, nullptr);
  ListView_SetBkColor(list, theme::color(COLOR_WINDOW));
  ListView_SetTextBkColor(list, theme::color(COLOR_WINDOW));
  ListView_SetTextColor(list, theme::color(COLOR_WINDOWTEXT));
}

FORGE_ONCE void select_row(HWND list, const Table& table) {
  ListView_SetItemState(list, -1, 0, LVIS_SELECTED);
  if (table.picked < 0) return;
  ListView_SetItemState(list, table.picked, LVIS_SELECTED | LVIS_FOCUSED, LVIS_SELECTED | LVIS_FOCUSED);
}

FORGE_ONCE void size_list(HWND list, Table& table, UINT dpi) {
  if (table.dpi == dpi) return;
  table.dpi = dpi;
  for (int i = 0; i < table.column_count; ++i) ListView_SetColumnWidth(list, i, MulDiv(table.columns[i].width, static_cast<int>(dpi), 96));
}

FORGE_ONCE LRESULT CALLBACK list_procedure(HWND list, UINT message, WPARAM wparam, LPARAM lparam, UINT_PTR, DWORD_PTR data) {
  const Table& table = *reinterpret_cast<const Table*>(data);
  // The dark header has black text: it asks its parent, which is the list, how to draw.
  if (message == WM_NOTIFY && theme::dark()) {
    NMCUSTOMDRAW& draw = *reinterpret_cast<NMCUSTOMDRAW*>(lparam);
    if (draw.hdr.code == static_cast<UINT>(NM_CUSTOMDRAW)) {
      if (draw.dwDrawStage == CDDS_PREPAINT) return CDRF_NOTIFYITEMDRAW;
      SetTextColor(draw.hdc, theme::color(COLOR_BTNTEXT));
      return CDRF_DODEFAULT;
    }
  }
  // A press on no row would take the selection away: it only gives the keyboard. The right button still asks for the
  // menu of the table.
  const bool press = message == WM_LBUTTONDOWN || message == WM_LBUTTONDBLCLK || message == WM_RBUTTONDOWN || message == WM_RBUTTONDBLCLK;
  if (table.selectable && (press || message == WM_RBUTTONUP)) {
    LVHITTESTINFO hit = {};
    hit.pt = {static_cast<short>(LOWORD(lparam)), static_cast<short>(HIWORD(lparam))};
    if (ListView_HitTest(list, &hit) < 0) {
      if (!press) return DefWindowProcW(list, message, wparam, lparam);
      SetFocus(list);
      return 0;
    }
  }
  return DefSubclassProc(list, message, wparam, lparam);
}

// The flags follow the row that is selected now.
FORGE_ONCE void follow_list(HWND list) {
  DWORD_PTR data = 0;
  if (!GetWindowSubclass(list, list_procedure, 1, &data)) return;
  const Table& table = *reinterpret_cast<const Table*>(data);
#ifdef FORGE_PROGRAM
  if (table.rows) return table.rows->select(ListView_GetNextItem(list, -1, LVNI_SELECTED));
#endif
  if (table.values && picked_flags(table.values, table.flags, table.flag_count, ListView_GetNextItem(list, -1, LVNI_SELECTED))) table.changed();
}

// In dark the selection of the theme can hardly be told from the rows around it: forge colors the selected row.
FORGE_ONCE LRESULT draw_dark_list(NMLVCUSTOMDRAW& draw) {
  if (draw.nmcd.dwDrawStage == CDDS_PREPAINT) return CDRF_NOTIFYITEMDRAW;
  const HWND list = draw.nmcd.hdr.hwndFrom;
  if (draw.nmcd.dwDrawStage != CDDS_ITEMPREPAINT || !ListView_GetItemState(list, static_cast<int>(draw.nmcd.dwItemSpec), LVIS_SELECTED)) return CDRF_DODEFAULT;
  const bool focused = GetFocus() == list;
  draw.clrText = focused ? GetSysColor(COLOR_HIGHLIGHTTEXT) : theme::color(COLOR_WINDOWTEXT);
  draw.clrTextBk = focused ? GetSysColor(COLOR_HIGHLIGHT) : RGB(0x50, 0x50, 0x50);
  draw.nmcd.uItemState &= ~static_cast<UINT>(CDIS_SELECTED | CDIS_FOCUS | CDIS_HOT);
  return CDRF_NEWFONT;
}

#ifdef FORGE_PROGRAM
// In the hook of the window: the list keeps no texts of its own, so it only has to draw again. Its scroll position and
// the keyboard stay; the selection goes where the selected row is now.
FORGE_ONCE void show_rows(HWND list, Listing& rows) {
  if (rows.change == Change::None) return;
  if (rows.change == Change::Rows) {
    rows.busy = true;
    ListView_SetItemCountEx(list, rows.size(), LVSICF_NOINVALIDATEALL | LVSICF_NOSCROLL);
    ListView_SetItemState(list, -1, 0, LVIS_SELECTED);
    const int picked = rows.picked_row();
    if (picked >= 0) ListView_SetItemState(list, picked, LVIS_SELECTED | LVIS_FOCUSED, LVIS_SELECTED | LVIS_FOCUSED);
    rows.busy = false;
  }
  InvalidateRect(list, nullptr, TRUE);
}

// The row whose first cell starts with what is being typed, or -1.
FORGE_ONCE int find_row(const Listing& rows, const NMLVFINDITEMW& asked) {
  if (!(asked.lvfi.flags & (LVFI_STRING | LVFI_PARTIAL))) return -1;
  const int count = rows.size(), length = lstrlenW(asked.lvfi.psz);
  for (int i = 0; i < count; ++i) {
    const int row = ((asked.iStart < 0 ? 0 : asked.iStart) + i) % count;
    Wide text(rows.cell(row, 0).c_str());
    if (lstrlenW(text.c_str()) >= length && CompareStringOrdinal(text.c_str(), length, asked.lvfi.psz, length, TRUE) == CSTR_EQUAL) return row;
  }
  return -1;
}
#endif

// What the window hears of its tables, which none of its own code sees.
FORGE_ONCE LRESULT CALLBACK lists_procedure(HWND window, UINT message, WPARAM wparam, LPARAM lparam, UINT_PTR, DWORD_PTR) {
  if (message == kTableMessage) {
    follow_list(reinterpret_cast<HWND>(lparam));
    return 0;
  }
  DWORD_PTR data = 0;
  if (message == WM_NOTIFY && GetWindowSubclass(reinterpret_cast<const NMHDR*>(lparam)->hwndFrom, list_procedure, 1, &data)) {
    if (reinterpret_cast<const NMHDR*>(lparam)->code == static_cast<UINT>(NM_CUSTOMDRAW))
      return theme::dark() ? draw_dark_list(*reinterpret_cast<NMLVCUSTOMDRAW*>(lparam)) : CDRF_DODEFAULT;
#ifdef FORGE_PROGRAM
    if (const Listing* const rows = reinterpret_cast<const Table*>(data)->rows) {
      const UINT code = reinterpret_cast<const NMHDR*>(lparam)->code;
      if (code == static_cast<UINT>(LVN_ODFINDITEMW)) return find_row(*rows, *reinterpret_cast<const NMLVFINDITEMW*>(lparam));
      if (code == static_cast<UINT>(LVN_GETDISPINFOW)) {
        const LVITEMW& asked = reinterpret_cast<const NMLVDISPINFOW*>(lparam)->item;
        if ((asked.mask & LVIF_TEXT) && asked.iItem < rows->size()) lstrcpynW(asked.pszText, Wide(rows->cell(asked.iItem, asked.iSubItem).c_str()).c_str(), asked.cchTextMax);
        return 0;
      }
    }
#endif
    const NMLISTVIEW& item = *reinterpret_cast<const NMLISTVIEW*>(lparam);
    const bool selecting = (item.uNewState & LVIS_SELECTED) != 0;
    if (item.hdr.code == static_cast<UINT>(LVN_ITEMCHANGING)) return selecting && !reinterpret_cast<const Table*>(data)->selectable;
    if (item.hdr.code == static_cast<UINT>(LVN_ITEMCHANGED) && (item.uChanged & LVIF_STATE) && ((item.uOldState ^ item.uNewState) & LVIS_SELECTED)) {
      // Going from one row to another first leaves none: that is read later, when the other one is selected.
      if (selecting) follow_list(item.hdr.hwndFrom);
      else PostMessageW(window, kTableMessage, 0, reinterpret_cast<LPARAM>(item.hdr.hwndFrom));
    }
    return 0;
  }
  return DefSubclassProc(window, message, wparam, lparam);
}

// The columns and rows of a list view just made. `titles` and `cells` (row by row) are null in an app with language
// packs, which gives them in the language in use.
FORGE_ONCE void make_list(HWND list, Table& table, bool* flags, void (*changed)(), const wchar_t* const* titles, const wchar_t* const* cells) {
  const INITCOMMONCONTROLSEX common = {sizeof(common), ICC_LISTVIEW_CLASSES};
  InitCommonControlsEx(&common);
  ListView_SetExtendedListViewStyle(list, LVS_EX_FULLROWSELECT | LVS_EX_DOUBLEBUFFER);
  LVCOLUMNW column = {};
  column.mask = LVCF_FMT | LVCF_TEXT;
  wchar_t none[] = L"";
  // The first column of a list view is always aligned left: one that is not comes after one that is then taken away.
  const int shift = table.columns[0].align != LVCFMT_LEFT;
  column.pszText = none;
  if (shift) ListView_InsertColumn(list, 0, &column);
  for (int i = 0; i < table.column_count; ++i) {
    column.fmt = table.columns[i].align;
    column.pszText = titles ? const_cast<wchar_t*>(titles[i]) : none;
    ListView_InsertColumn(list, i + shift, &column);
  }
  if (shift) ListView_DeleteColumn(list, 0);
  const HWND header = ListView_GetHeader(list);
  SetWindowLongPtrW(header, GWL_STYLE, GetWindowLongPtrW(header, GWL_STYLE) | HDS_NOSIZING);
  LVITEMW item = {};
  item.mask = LVIF_TEXT;
  for (int row = 0; row < table.row_count; ++row) {
    item.iItem = row;
    item.pszText = none;
    ListView_InsertItem(list, &item);
    for (int i = 0; cells && i < table.column_count; ++i) ListView_SetItemText(list, row, i, const_cast<wchar_t*>(cells[row * table.column_count + i]));
  }
  table.values = flags;
  table.changed = changed;
  theme_list(list);
  select_row(list, table);
  SetWindowSubclass(list, list_procedure, 1, reinterpret_cast<DWORD_PTR>(&table));
  SetWindowSubclass(GetParent(list), lists_procedure, 2, 0);
}

// A title or a cell in an app with language packs.
struct TableWords {
  short message;  // -1: the text as it is, in args[0]
  short count;
  const char* args[2];
};
template <class Text>
void table_words(const TableWords& words, wchar_t* out, int size) {
  std::string text;
  if (words.message < 0) text = words.args[0];
  else {
    std::vector<std::string> args;
    for (const char* arg : words.args)
      if (arg) args.emplace_back(arg);
    text = render(Text::msg(words.message, words.count, args));
  }
  lstrcpynW(out, Wide(text.c_str()).c_str(), size);
}
template <class Text>
void fill_list(HWND list, const Table& table, const TableWords* titles, const TableWords* cells) {
  wchar_t text[512];
  LVCOLUMNW column = {};
  column.mask = LVCF_TEXT;
  column.pszText = text;
  for (int i = 0; i < table.column_count; ++i) {
    table_words<Text>(titles[i], text, 512);
    ListView_SetColumn(list, i, &column);
  }
  for (int row = 0; cells && row < table.row_count; ++row) {
    for (int i = 0; i < table.column_count; ++i) {
      table_words<Text>(cells[row * table.column_count + i], text, 512);
      ListView_SetItemText(list, row, i, text);
    }
  }
}
#endif

}  // namespace forge::win

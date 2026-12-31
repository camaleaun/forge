// Drives the window of a generated Windows app from outside, without needing the foreground.
// Usage: win_probe PID COMMAND...  Commands, run in order, each printing its result:
//   dump            the title, the client size in 96 DPI pixels and every visible control: type x y w h state text
//   click TEXT      presses the visible button with that text
//   tick TEXT       clicks the visible check box with that text
//   type TEXT       replaces the text of the visible edit field
//   fill N TEXT     replaces the text of the Nth visible edit field (from 0)
//   field N         gives the keyboard to the Nth visible edit field
//   title TEXT      the commands that follow go to the window with that title
//   key NAME        sends enter, escape, tab, up or down to the focused control
//   select INDEX    picks an item of the visible dropdown, as the user would
//   resize W H      gives the client area that size (96 DPI pixels)
//   dpi N           tells the window that it is now on a monitor of N dots per inch, keeping the size it has in DIPs;
//                   dump counts in that scale from then on
//   wait MS         waits
//   until TEXT MS   waits until a visible control or the title has that text
//   list N          the Nth visible list view (from 0): how many rows it has and which one is selected (-1: none)
//   rows N COUNT    its first visible row, the one the keys start from, and the texts of COUNT rows from the first
//   showrow N ROW   scrolls it until that row can be seen
//   letter C        types a letter into the focused control
//   menu            the first menu of the menu bar: its title, then each item (* the checked one, - a disabled one)
//   choose INDEX    picks an item of that menu
//   bar             the titles of the menu bar
//   keys MODS VK    presses a key with modifiers held (1 Ctrl, 4 Shift), as a shortcut; VK is the virtual key, in hex
//   context X Y N   right clicks that place (96 DPI pixels): prints the menu that opens (* checked, - disabled), then
//                   picks its item N, or none when N is -1
//   wheel N         turns the mouse wheel N notches down over the middle of the window
//   menuwidth       the width of the title of the menu bar
//   pixel X Y       the color at that place of the client area (96 DPI pixels), as rrggbb
//   shot FILE       saves the window as a .bmp
//   close           closes the window
//   directions      each visible control: type, "right" or "left" for a label, then "reading" (WS_EX_RTLREADING) and
//                   "mirrored" (WS_EX_LAYOUTRTL); then the window itself
//   physical        each visible control as "type x w": where it is on the screen, from the left edge of the client area
//   textstart       where the first character of each edit is drawn, from the left of the edit
//   menuflags       the title of the menu bar and the first item: "right" when they read from right to left
//   isolates        the width of a letter, alone and embedded as the app shows an argument (U+200F U+202A .. U+202C U+200F)
// win_probe PID setup COMMAND... takes the same commands to the install wizard.
// win_probe PID admin prints "yes" when that process can act as an administrator, else "no".
// win_probe 0 limited PROGRAM ARG... runs the program as an administrator runs it before elevating: with a token where
//   the Administrators group only denies. Prints "pid N", waits for it and ends with its exit code.
// win_probe PID dialog COMMAND... does the same with the question of the setup (a task dialog):
//   dump            the title and the text of each button
//   press ID        presses the button with that id
//   check           ticks its check box
//   shot FILE       saves it as a .bmp
#include <windows.h>
#include <shellapi.h>
#pragma comment(lib, "shell32.lib")

#include <commctrl.h>

#pragma comment(lib, "advapi32.lib")  // the tokens of admin and limited

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

// Whether an icon can be put in the notification area here at all, from a window of the probe's own.
bool tray_works() {
  NOTIFYICONDATAW data = {};
  data.cbSize = sizeof(data);
  data.hWnd = CreateWindowExW(0, L"Static", L"", WS_POPUP, 0, 0, 0, 0, nullptr, nullptr, nullptr, nullptr);
  data.uID = 1;
  data.uFlags = NIF_ICON;
  data.hIcon = LoadIconW(nullptr, MAKEINTRESOURCEW(32512));
  const bool added = Shell_NotifyIconW(NIM_ADD, &data) != FALSE;
  if (added) Shell_NotifyIconW(NIM_DELETE, &data);
  DestroyWindow(data.hWnd);
  return added;
}

// The arguments as UTF-8, whatever the code page of the machine: texts are compared in it.

namespace {

const wchar_t* g_class = L"forge-window";

DWORD g_pid = 0;
HWND g_window = nullptr;

std::string utf8(const wchar_t* text) {
  std::string out(static_cast<std::size_t>(WideCharToMultiByte(CP_UTF8, 0, text, -1, nullptr, 0, nullptr, nullptr)), '\0');
  WideCharToMultiByte(CP_UTF8, 0, text, -1, out.data(), static_cast<int>(out.size()), nullptr, nullptr);
  out.pop_back();
  return out;
}

std::string text_of(HWND window) {
  wchar_t buffer[512] = L"";
  wchar_t type[64] = L"";
  GetClassNameW(window, type, 64);
  if (lstrcmpiW(type, L"ComboBox") == 0) SendMessageW(window, CB_GETLBTEXT, static_cast<WPARAM>(SendMessageW(window, CB_GETCURSEL, 0, 0)), reinterpret_cast<LPARAM>(buffer));
  else SendMessageW(window, WM_GETTEXT, 512, reinterpret_cast<LPARAM>(buffer));
  return utf8(buffer);
}

BOOL CALLBACK find_window(HWND window, LPARAM) {
  DWORD pid = 0;
  wchar_t type[64] = L"";
  GetWindowThreadProcessId(window, &pid);
  GetClassNameW(window, type, 64);
  if (pid != g_pid || !IsWindowVisible(window) || lstrcmpW(type, g_class) != 0) return TRUE;
  g_window = window;
  return FALSE;
}

std::vector<HWND> controls() {
  std::vector<HWND> out;
  for (HWND child = GetWindow(g_window, GW_CHILD); child; child = GetWindow(child, GW_HWNDNEXT))
    if (IsWindowVisible(child)) out.push_back(child);
  return out;
}

// The scale the dpi command simulated, kept on the window: each command line is another run of the probe.
UINT window_dpi() {
  const UINT simulated = static_cast<UINT>(reinterpret_cast<UINT_PTR>(GetPropW(g_window, L"probe-dpi")));
  return simulated ? simulated : GetDpiForWindow(g_window);
}

int dips(int value) { return MulDiv(value, 96, static_cast<int>(window_dpi())); }

HWND focus() {
  GUITHREADINFO info = {};
  info.cbSize = sizeof(info);
  GetGUIThreadInfo(GetWindowThreadProcessId(g_window, nullptr), &info);
  return info.hwndFocus;
}

void dump() {
  RECT area;
  GetClientRect(g_window, &area);
  std::printf("window %d %d %s\n", dips(area.right), dips(area.bottom), text_of(g_window).c_str());
  const HWND focused = focus();
  for (const HWND child : controls()) {
    char type[64] = "";
    GetClassNameA(child, type, 64);
    RECT r;
    GetWindowRect(child, &r);
    MapWindowPoints(nullptr, g_window, reinterpret_cast<POINT*>(&r), 2);
    std::string state = IsWindowEnabled(child) ? "on" : "off";
    if (child == focused) state += "+focus";
    const LONG kind = GetWindowLongW(child, GWL_STYLE) & BS_TYPEMASK;
    if (lstrcmpiA(type, "Button") == 0 && (kind == BS_AUTOCHECKBOX || kind == BS_AUTORADIOBUTTON) && SendMessageW(child, BM_GETCHECK, 0, 0) == BST_CHECKED) state += "+checked";
    std::string text = lstrcmpiA(type, PROGRESS_CLASSA) == 0 ? std::to_string(SendMessageW(child, PBM_GETPOS, 0, 0)) : text_of(child);
    std::printf("%s %d %d %d %d %s %s\n", type, dips(r.left), dips(r.top), dips(r.right - r.left), dips(r.bottom - r.top), state.c_str(), text.c_str());
  }
}

bool shows(const std::string& text) {
  if (text_of(g_window) == text) return true;
  for (const HWND child : controls())
    if (text_of(child) == text) return true;
  return false;
}

std::string menu_text(HMENU menu, UINT position) {
  wchar_t text[256] = L"";
  GetMenuStringW(menu, position, text, 256, MF_BYPOSITION);
  return utf8(text);
}

void print_menu() {
  const HMENU bar = GetMenu(g_window), menu = GetSubMenu(bar, 0);
  if (!bar) return static_cast<void>(std::puts("no menu"));
  SendMessageW(g_window, WM_INITMENUPOPUP, reinterpret_cast<WPARAM>(menu), 0);  // as opening it does
  std::printf("menu %s\n", menu_text(bar, 0).c_str());
  for (int i = 0; i < GetMenuItemCount(menu); ++i) {
    const UINT state = GetMenuState(menu, static_cast<UINT>(i), MF_BYPOSITION);
    std::printf("%s%s\n", state & MF_CHECKED ? "* " : state & (MF_GRAYED | MF_DISABLED) ? "- " : "", menu_text(menu, static_cast<UINT>(i)).c_str());
  }
}

void print_bar() {
  const HMENU bar = GetMenu(g_window);
  for (int i = 0; bar && i < GetMenuItemCount(bar); ++i) std::printf("bar %s\n", menu_text(bar, static_cast<UINT>(i)).c_str());
}

void press_keys(int mods, UINT key) {
  const HWND target = focus() ? focus() : g_window;
  const DWORD theirs = GetWindowThreadProcessId(g_window, nullptr), ours = GetCurrentThreadId();
  AttachThreadInput(ours, theirs, TRUE);
  BYTE before[256] = {}, held[256] = {};
  GetKeyboardState(before);
  memcpy(held, before, sizeof(held));
  held[VK_CONTROL] = mods & 1 ? 0x80 : 0;
  held[VK_SHIFT] = mods & 4 ? 0x80 : 0;
  held[VK_MENU] = 0;
  SetKeyboardState(held);
  PostMessageW(target, WM_KEYDOWN, key, 1);
  Sleep(200);
  SetKeyboardState(before);
  AttachThreadInput(ours, theirs, FALSE);
}

void context(int x, int y, int item) {
  const int dpi = static_cast<int>(GetDpiForWindow(g_window));
  POINT at = {MulDiv(x, dpi, 96), MulDiv(y, dpi, 96)};
  ClientToScreen(g_window, &at);
  PostMessageW(g_window, WM_CONTEXTMENU, reinterpret_cast<WPARAM>(g_window), MAKELPARAM(at.x, at.y));
  HWND popup = nullptr;
  for (int left = 2000; left > 0 && !popup; left -= 20) Sleep(20), popup = FindWindowW(L"#32768", nullptr);
  if (!popup) return static_cast<void>(std::puts("no menu"));
  const HMENU menu = reinterpret_cast<HMENU>(SendMessageW(popup, 0x01E1 /* MN_GETHMENU */, 0, 0));
  for (int i = 0; i < GetMenuItemCount(menu); ++i) {
    const UINT state = GetMenuState(menu, static_cast<UINT>(i), MF_BYPOSITION);
    std::printf("item %s%s\n", state & MF_CHECKED ? "* " : state & (MF_GRAYED | MF_DISABLED) ? "- " : "", menu_text(menu, static_cast<UINT>(i)).c_str());
  }
  const auto key = [](WPARAM code) { PostMessageW(g_window, WM_KEYDOWN, code, 1), Sleep(50); };
  if (item < 0) key(VK_ESCAPE);
  else {
    for (int i = 0; i <= item; ++i) key(VK_DOWN);
    key(VK_RETURN);
  }
  Sleep(150);
}

void wheel(int notches) {
  RECT area;
  GetClientRect(g_window, &area);
  POINT at = {area.right / 2, area.bottom / 2};
  ClientToScreen(g_window, &at);
  SendMessageW(g_window, WM_MOUSEWHEEL, MAKEWPARAM(0, -notches * WHEEL_DELTA), MAKELPARAM(at.x, at.y));
  Sleep(150);
}

// How wide the menu bar draws its title, in 96 DPI pixels.
void menu_width() {
  RECT title = {};
  GetMenuItemRect(g_window, GetMenu(g_window), 0, &title);
  std::printf("menuwidth %d\n", MulDiv(title.right - title.left, 96, static_cast<int>(GetDpiForWindow(g_window))));
}

void pixel(int x, int y) {
  RECT r;
  GetWindowRect(g_window, &r);
  POINT at = {MulDiv(x, static_cast<int>(GetDpiForWindow(g_window)), 96), MulDiv(y, static_cast<int>(GetDpiForWindow(g_window)), 96)};
  ClientToScreen(g_window, &at);
  const HDC screen = GetDC(nullptr), dc = CreateCompatibleDC(screen);
  SelectObject(dc, CreateCompatibleBitmap(screen, r.right - r.left, r.bottom - r.top));
  PrintWindow(g_window, dc, 2 /* PW_RENDERFULLCONTENT */);
  const COLORREF color = GetPixel(dc, at.x - r.left, at.y - r.top);
  std::printf("%02x%02x%02x\n", GetRValue(color), GetGValue(color), GetBValue(color));
}

// The Nth visible list view (<table>), from 0.
HWND list_at(int index) {
  for (const HWND child : controls()) {
    char type[64] = "";
    GetClassNameA(child, type, 64);
    if (lstrcmpiA(type, WC_LISTVIEWA) == 0 && IsWindowVisible(child) && index-- == 0) return child;
  }
  return nullptr;
}
void print_list(int index) {
  const HWND list = list_at(index);
  if (!list) return static_cast<void>(std::puts("no list"));
  std::printf("list %d %d\n", static_cast<int>(SendMessageW(list, LVM_GETITEMCOUNT, 0, 0)), static_cast<int>(SendMessageW(list, LVM_GETNEXTITEM, static_cast<WPARAM>(-1), LVNI_SELECTED)));
}
// Its first visible row and the one the arrow keys start from, and the texts of its rows from the first visible one on:
// they are read in the memory of the program, as a list view asks.
void print_rows(int index, int wanted) {
  const HWND list = list_at(index);
  if (!list) return static_cast<void>(std::puts("no list"));
  const int top = static_cast<int>(SendMessageW(list, LVM_GETTOPINDEX, 0, 0));
  std::printf("top %d focused %d\n", top, static_cast<int>(SendMessageW(list, LVM_GETNEXTITEM, static_cast<WPARAM>(-1), LVNI_FOCUSED)));
  const HANDLE program = OpenProcess(PROCESS_VM_OPERATION | PROCESS_VM_READ | PROCESS_VM_WRITE, FALSE, g_pid);
  struct Asked {
    LVITEMW item;
    wchar_t text[256];
  };
  Asked* const theirs = static_cast<Asked*>(VirtualAllocEx(program, nullptr, sizeof(Asked), MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE));
  const int count = static_cast<int>(SendMessageW(list, LVM_GETITEMCOUNT, 0, 0));
  const int columns = static_cast<int>(SendMessageW(reinterpret_cast<HWND>(SendMessageW(list, LVM_GETHEADER, 0, 0)), HDM_GETITEMCOUNT, 0, 0));
  for (int row = top; row < count && row < top + wanted; ++row) {
    std::printf("row");
    for (int column = 0; column < columns; ++column) {
      Asked ours = {};
      ours.item.iSubItem = column;
      ours.item.pszText = theirs->text;
      ours.item.cchTextMax = 256;
      WriteProcessMemory(program, theirs, &ours, sizeof(ours), nullptr);
      SendMessageW(list, LVM_GETITEMTEXTW, static_cast<WPARAM>(row), reinterpret_cast<LPARAM>(&theirs->item));
      ReadProcessMemory(program, theirs, &ours, sizeof(ours), nullptr);
      std::printf("|%s", utf8(ours.text).c_str());
    }
    std::puts("");
  }
  VirtualFreeEx(program, theirs, 0, MEM_RELEASE);
  CloseHandle(program);
}
// A press on row `row` of it (past the last one: on no row), with the left or the right button.
void press_row(int index, int row, bool right) {
  const HWND list = list_at(index), header = reinterpret_cast<HWND>(SendMessageW(list, LVM_GETHEADER, 0, 0));
  RECT top = {};
  if (header && IsWindowVisible(header)) GetWindowRect(header, &top);
  const auto tall = [list](int rows) { return static_cast<int>(HIWORD(SendMessageW(list, LVM_APPROXIMATEVIEWRECT, static_cast<WPARAM>(rows), MAKELPARAM(-1, -1)))); };
  const int height = tall(2) - tall(1);
  const LPARAM at = MAKELPARAM(height, top.bottom - top.top + height * row + height / 2);
  // The pointer goes there too: a list view asks for its menu at the position of the message, which for a posted one is
  // where the pointer is. In front, as far as the system allows: a menu closes when another program takes the front.
  SetForegroundWindow(g_window);
  POINT pointer = {static_cast<short>(LOWORD(at)), static_cast<short>(HIWORD(at))};
  ClientToScreen(list, &pointer);
  SetCursorPos(pointer.x, pointer.y);
  PostMessageW(list, right ? WM_RBUTTONDOWN : WM_LBUTTONDOWN, right ? MK_RBUTTON : MK_LBUTTON, at);
  PostMessageW(list, right ? WM_RBUTTONUP : WM_LBUTTONUP, 0, at);
  Sleep(300);
  // A right press opens the menu of the table: its items are said, and it is closed again.
  if (!right) return;
  HWND popup = FindWindowW(L"#32768", nullptr);
  for (int left = 3000; left > 0 && !popup; left -= 20) Sleep(20), popup = FindWindowW(L"#32768", nullptr);  // a slow runner
  if (!popup) {
    char front[64] = "";
    DWORD owner = 0;
    const HWND window = GetForegroundWindow();
    GetClassNameA(window, front, 64);
    GetWindowThreadProcessId(window, &owner);
    std::printf("no menu (in front: %s of %lu, the program: %lu)\n", front, owner, g_pid);
    return;
  }
  const HMENU menu = reinterpret_cast<HMENU>(SendMessageW(popup, 0x01E1 /* MN_GETHMENU */, 0, 0));
  for (int i = 0; i < GetMenuItemCount(menu); ++i) {
    const UINT state = GetMenuState(menu, static_cast<UINT>(i), MF_BYPOSITION);
    std::printf("item %s%s\n", state & (MF_GRAYED | MF_DISABLED) ? "- " : "", menu_text(menu, static_cast<UINT>(i)).c_str());
  }
  PostMessageW(g_window, WM_KEYDOWN, VK_ESCAPE, 1), Sleep(150);
}

// The system dialog the program has open: `text` goes into its field, then it is accepted or left.
// What a dialog holds that could take the name, so a failure says which one was written to.
void print_edits(HWND dialog) {
  static HWND focused;
  GUITHREADINFO info{sizeof(info)};
  focused = GetGUIThreadInfo(GetWindowThreadProcessId(dialog, nullptr), &info) ? info.hwndFocus : nullptr;
  EnumChildWindows(dialog, [](HWND child, LPARAM) -> BOOL {
    char type[16] = "", parent[32] = "", text[512] = "";
    GetClassNameA(child, type, 16);
    if (lstrcmpiA(type, "Edit") != 0) return TRUE;
    GetClassNameA(GetParent(child), parent, 32);
    SendMessageA(child, WM_GETTEXT, 512, reinterpret_cast<LPARAM>(text));
    std::printf("edit id=%d in=%s:%d visible=%d focus=%d text=%s\n", GetDlgCtrlID(child), parent,
                GetDlgCtrlID(GetParent(child)), IsWindowVisible(child) ? 1 : 0, child == focused ? 1 : 0, text);
    return TRUE;
  }, 0);
}

void answer_dialog(const char* text, int button) {
  static HWND found;
  found = nullptr;
  for (int left = 10000; left > 0 && !found; left -= 50) {
    Sleep(50);
    EnumWindows([](HWND window, LPARAM) -> BOOL {
      DWORD pid = 0;
      GetWindowThreadProcessId(window, &pid);
      char type[16] = "";
      GetClassNameA(window, type, 16);
      if (pid != g_pid || !IsWindowVisible(window) || lstrcmpA(type, "#32770") != 0) return TRUE;
      found = window;
      return FALSE;
    }, 0);
  }
  if (!found) return static_cast<void>(std::puts("no dialog"));
  Sleep(1000);  // it fills itself after it shows
  static HWND field;
  field = nullptr;
  for (int left = 10000; *text && left > 0 && !field; left -= 50) {
    // The box for the name, which a slow runner may not have made yet.
    EnumChildWindows(found, [](HWND child, LPARAM) -> BOOL {
      if (GetDlgCtrlID(child) != 1148 || !IsWindowVisible(child) || !IsWindowEnabled(child)) return TRUE;
      char type[16] = "";
      GetClassNameA(child, type, 16);
      if (lstrcmpiA(type, "Edit") != 0) return TRUE;
      field = child;
      return FALSE;
    }, 0);
    if (!field) Sleep(50);
  }
  if (*text && !field) {
    print_edits(found);
    return static_cast<void>(std::puts("no name field"));
  }
  // Asked again only while the dialog stays: once it closes, what the app did with it is what counts.
  for (int tries = 0; tries < 3 && IsWindow(found) && IsWindowVisible(found); tries++) {
    if (tries) std::puts("asked again");
    if (field) {
      SendMessageA(field, WM_SETTEXT, 0, reinterpret_cast<LPARAM>(text));
      print_edits(found);
    }
    PostMessageW(found, WM_COMMAND, MAKEWPARAM(button, BN_CLICKED), 0);
    for (int left = 3000; left > 0 && IsWindow(found) && IsWindowVisible(found); left -= 50) Sleep(50);
  }
  std::puts(IsWindow(found) && IsWindowVisible(found) ? "dialog open" : "dialog closed");
}

// Presses a button without waiting for what it does, which may be a dialog.
void push(const std::string& text) {
  for (const HWND child : controls())
    if (text_of(child) == text) {
      // BM_CLICK may do nothing in a window that is not active, as after a dialog or beside another test.
      const DWORD theirs = GetWindowThreadProcessId(g_window, nullptr), ours = GetCurrentThreadId();
      AttachThreadInput(ours, theirs, TRUE);
      SetActiveWindow(g_window);
      AttachThreadInput(ours, theirs, FALSE);
      PostMessageW(child, BM_CLICK, 0, 0);
    }
}

void shot(const char* file) {
  RECT r;
  GetWindowRect(g_window, &r);
  const int width = r.right - r.left, height = r.bottom - r.top;
  const HDC screen = GetDC(nullptr), dc = CreateCompatibleDC(screen);
  BITMAPINFO info = {};
  info.bmiHeader = {sizeof(BITMAPINFOHEADER), width, -height, 1, 32, BI_RGB, 0, 0, 0, 0, 0};
  void* bits = nullptr;
  const HBITMAP bitmap = CreateDIBSection(dc, &info, DIB_RGB_COLORS, &bits, nullptr, 0);
  SelectObject(dc, bitmap);
  PrintWindow(g_window, dc, 2 /* PW_RENDERFULLCONTENT */);
  GdiFlush();
  const DWORD size = static_cast<DWORD>(width * height * 4);
  BITMAPFILEHEADER header = {0x4d42, static_cast<DWORD>(sizeof header + sizeof(BITMAPINFOHEADER)) + size, 0, 0, sizeof header + sizeof(BITMAPINFOHEADER)};
  if (FILE* out = std::fopen(file, "wb")) {
    std::fwrite(&header, sizeof header, 1, out);
    std::fwrite(&info.bmiHeader, sizeof(BITMAPINFOHEADER), 1, out);
    std::fwrite(bits, 1, size, out);
    std::fclose(out);
  }
}

void directions() {
  std::vector<HWND> all = controls();
  all.push_back(g_window);
  for (const HWND child : all) {
    char type[64] = "";
    GetClassNameA(child, type, 64);
    const LONG_PTR extra = GetWindowLongPtrW(child, GWL_EXSTYLE);
    std::printf("%s", type);
    if (lstrcmpiA(type, "Static") == 0) std::printf(" %s", (GetWindowLongPtrW(child, GWL_STYLE) & SS_TYPEMASK) == SS_RIGHT ? "right" : "left");
    std::printf("%s%s\n", extra & WS_EX_RTLREADING ? " reading" : "", extra & WS_EX_LAYOUTRTL ? " mirrored" : "");
  }
}

// Unlike dump, which counts from the start of a mirrored window: from its left edge.
void physical() {
  RECT area;
  GetClientRect(g_window, &area);
  MapWindowPoints(g_window, nullptr, reinterpret_cast<POINT*>(&area), 2);
  for (const HWND child : controls()) {
    char type[64] = "";
    GetClassNameA(child, type, 64);
    RECT r;
    GetWindowRect(child, &r);
    std::printf("%s %d %d\n", type, dips(r.left - area.left), dips(r.right - r.left));
  }
}

void menu_flags() {
  const HMENU bar = GetMenu(g_window);
  const auto flag = [](HMENU menu) {
    MENUITEMINFOW item = {};
    item.cbSize = sizeof(item);
    item.fMask = MIIM_FTYPE;
    GetMenuItemInfoW(menu, 0, TRUE, &item);
    return item.fType & MFT_RIGHTORDER ? "right" : "left";
  };
  std::printf("menuflags %s %s\n", flag(bar), flag(GetSubMenu(bar, 0)));
}

void text_start() {
  for (const HWND child : controls()) {
    char type[64] = "";
    GetClassNameA(child, type, 64);
    if (lstrcmpiA(type, "Edit") == 0) std::printf("textstart %d\n", static_cast<short>(LOWORD(SendMessageW(child, EM_POSFROMCHAR, 0, 0))));
  }
}

void isolates() {
  NONCLIENTMETRICSW metrics = {};
  metrics.cbSize = sizeof(metrics);
  SystemParametersInfoW(SPI_GETNONCLIENTMETRICS, sizeof(metrics), &metrics, 0);
  const HDC screen = GetDC(nullptr);
  const HGDIOBJ previous = SelectObject(screen, CreateFontIndirectW(&metrics.lfMessageFont));
  const auto width = [screen](const wchar_t* text) {
    RECT area = {};
    DrawTextW(screen, text, -1, &area, DT_CALCRECT | DT_SINGLELINE | DT_NOPREFIX);
    return static_cast<int>(area.right);
  };
  std::printf("isolates %d %d\n", width(L"a"), width(L"\x200F\x202A" L"a" L"\x202C\x200F"));
  DeleteObject(SelectObject(screen, previous));
  ReleaseDC(nullptr, screen);
}

BOOL CALLBACK print_button(HWND window, LPARAM) {
  char type[64] = "";
  GetClassNameA(window, type, 64);
  if (lstrcmpiA(type, "Button") == 0 && IsWindowVisible(window) && !text_of(window).empty()) std::printf("Button %s\n", text_of(window).c_str());
  return TRUE;
}

int drive_dialog(int argc, char** argv) {
  Sleep(200);  // its controls appear after it
  for (int i = 3; i < argc; ++i) {
    const std::string command = argv[i];
    if (command == "dump") {
      std::printf("dialog %s\n", text_of(g_window).c_str());
      EnumChildWindows(g_window, print_button, 0);
    } else if (command == "press") PostMessageW(g_window, TDM_CLICK_BUTTON, static_cast<WPARAM>(std::atoi(argv[++i])), 0);
    else if (command == "check") SendMessageW(g_window, TDM_CLICK_VERIFICATION, TRUE, FALSE);
    else if (command == "shot") shot(argv[++i]);
    else return std::printf("unknown command: %s\n", command.c_str()), 2;
  }
  return 0;
}

int print_admin(DWORD pid) {
  const HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
  HANDLE token = nullptr, copy = nullptr;
  if (!process || !OpenProcessToken(process, TOKEN_DUPLICATE | TOKEN_QUERY, &token) || !DuplicateToken(token, SecurityIdentification, &copy)) return std::printf("error %lu\n", GetLastError()), 1;
  SID_IDENTIFIER_AUTHORITY authority = SECURITY_NT_AUTHORITY;
  PSID administrators = nullptr;
  BOOL member = FALSE;
  AllocateAndInitializeSid(&authority, 2, SECURITY_BUILTIN_DOMAIN_RID, DOMAIN_ALIAS_RID_ADMINS, 0, 0, 0, 0, 0, 0, &administrators);
  CheckTokenMembership(copy, administrators, &member);
  std::puts(member ? "yes" : "no");
  return 0;
}

int run_limited(int argc, wchar_t** argv) {
  HANDLE token = nullptr, limited = nullptr;
  if (!OpenProcessToken(GetCurrentProcess(), TOKEN_DUPLICATE | TOKEN_QUERY | TOKEN_ASSIGN_PRIMARY, &token) ||
      !CreateRestrictedToken(token, LUA_TOKEN, 0, nullptr, 0, nullptr, 0, nullptr, &limited)) {
    return std::printf("limited: error %lu\n", GetLastError()), 1;
  }
  std::wstring command;
  for (int i = 0; i < argc; ++i) command += std::wstring(i ? L" \"" : L"\"") + argv[i] + L"\"";
  STARTUPINFOW startup = {};
  startup.cb = sizeof(startup);
  startup.dwFlags = STARTF_USESTDHANDLES;
  startup.hStdInput = GetStdHandle(STD_INPUT_HANDLE);
  startup.hStdOutput = GetStdHandle(STD_OUTPUT_HANDLE);
  startup.hStdError = GetStdHandle(STD_ERROR_HANDLE);
  PROCESS_INFORMATION process = {};
  if (!CreateProcessAsUserW(limited, argv[0], command.data(), nullptr, nullptr, TRUE, 0, nullptr, nullptr, &startup, &process)) return std::printf("limited: error %lu\n", GetLastError()), 1;
  std::printf("pid %lu\n", process.dwProcessId);
  std::fflush(stdout);
  WaitForSingleObject(process.hProcess, INFINITE);
  DWORD code = 1;
  GetExitCodeProcess(process.hProcess, &code);
  return static_cast<int>(code);
}

int drive(int argc, char** argv) {
  SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
  if (argc < 3) return 2;
  g_pid = static_cast<DWORD>(std::strtoul(argv[1], nullptr, 10));
  if (std::strcmp(argv[2], "admin") == 0) return print_admin(g_pid);
  const bool dialog = std::strcmp(argv[2], "dialog") == 0;
  const bool setup = std::strcmp(argv[2], "setup") == 0;
  if (dialog) g_class = L"#32770";
  if (setup) g_class = L"forge-setup";
  for (int tries = 0; tries < 200 && !g_window; ++tries) {
    EnumWindows(find_window, 0);
    if (!g_window) Sleep(50);
  }
  if (!g_window) return std::puts("no window"), 1;
  if (dialog) return drive_dialog(argc, argv);
  for (int i = setup ? 3 : 2; i < argc; ++i) {
    const std::string command = argv[i];
    if (command == "dump") dump();
    else if (command == "tick" || command == "type") {
      const std::string text = argv[++i];
      for (const HWND child : controls()) {
        char type[64] = "";
        GetClassNameA(child, type, 64);
        if (command == "tick" && text_of(child) == text) {
          // BM_CLICK may do nothing in a window that is not active, and the window of another test may have taken that.
          const DWORD theirs = GetWindowThreadProcessId(g_window, nullptr), ours = GetCurrentThreadId();
          AttachThreadInput(ours, theirs, TRUE);
          SetActiveWindow(g_window);
          AttachThreadInput(ours, theirs, FALSE);
          SendMessageW(child, BM_CLICK, 0, 0);
        }
        if (command == "type" && lstrcmpiA(type, "Edit") == 0) SendMessageA(child, WM_SETTEXT, 0, reinterpret_cast<LPARAM>(text.c_str()));
      }
    }
    else if (command == "fill") {  // fill N TEXT: the text of the Nth visible edit field, counted from the first made
      int left = std::atoi(argv[++i]);
      const std::string text = argv[++i];
      for (const HWND child : controls()) {
        char type[64] = "";
        GetClassNameA(child, type, 64);
        if (lstrcmpiA(type, "Edit") == 0 && left-- == 0) SendMessageA(child, WM_SETTEXT, 0, reinterpret_cast<LPARAM>(text.c_str()));
      }
    }
    else if (command == "field") {  // field N: gives the keyboard to the Nth visible edit field
      int left = std::atoi(argv[++i]);
      for (const HWND child : controls()) {
        char type[64] = "";
        GetClassNameA(child, type, 64);
        if (lstrcmpiA(type, "Edit") != 0 || left-- != 0) continue;
        // The window of another test may be the active one.
        const DWORD theirs = GetWindowThreadProcessId(g_window, nullptr), ours = GetCurrentThreadId();
        AttachThreadInput(ours, theirs, TRUE);
        SetActiveWindow(g_window);
        SetFocus(child);
        AttachThreadInput(ours, theirs, FALSE);
      }
    }
    else if (command == "title") {  // the commands that follow go to the window of the app with that title
      static const char* wanted;
      wanted = argv[++i];
      g_window = nullptr;
      for (int tries = 0; tries < 100 && !g_window; ++tries) {
        EnumWindows([](HWND window, LPARAM) -> BOOL {
          DWORD pid = 0;
          GetWindowThreadProcessId(window, &pid);
          if (pid != g_pid || !IsWindowVisible(window) || text_of(window) != wanted) return TRUE;
          g_window = window;
          return FALSE;
        }, 0);
        if (!g_window) Sleep(20);
      }
      if (!g_window) return std::printf("no window: %s\n", wanted), 1;
    }
    else if (command == "wait") Sleep(static_cast<DWORD>(std::atoi(argv[++i])));
    else if (command == "until") {
      const std::string text = argv[++i];
      int left = std::atoi(argv[++i]);
      while (!shows(text) && left > 0) Sleep(20), left -= 20;
      if (left <= 0) return dump(), std::printf("never shown: %s\n", text.c_str()), 1;
    } else if (command == "click") {
      const std::string text = argv[++i];
      HWND found = nullptr;
      for (const HWND child : controls()) {
        char type[64] = "";
        GetClassNameA(child, type, 64);
        if (lstrcmpiA(type, "Button") == 0 && text_of(child) == text) found = child;
      }
      if (!found) return dump(), std::printf("no button: %s\n", text.c_str()), 1;
      if (IsWindowEnabled(found)) SendMessageW(g_window, WM_COMMAND, MAKEWPARAM(GetDlgCtrlID(found), BN_CLICKED), reinterpret_cast<LPARAM>(found));
    } else if (command == "key") {
      const std::string name = argv[++i];
      // Another window has the front: this one gets its focus back the way Windows gives it when the user returns.
      if (!focus()) SendMessageW(g_window, WM_ACTIVATE, WA_ACTIVE, 0);
      const HWND target = focus() ? focus() : g_window;
      const WPARAM key = name == "enter" ? VK_RETURN : name == "escape" ? VK_ESCAPE : name == "up" ? VK_UP : name == "down" ? VK_DOWN : VK_TAB;
      PostMessageW(target, WM_KEYDOWN, key, 1);
      PostMessageW(target, WM_KEYUP, key, static_cast<LPARAM>(0xC0000001));
      Sleep(150);
    } else if (command == "select") {
      const int index = std::atoi(argv[++i]);
      for (const HWND child : controls()) {
        char type[64] = "";
        GetClassNameA(child, type, 64);
        if (lstrcmpiA(type, "ComboBox") != 0) continue;
        SendMessageW(child, CB_SETCURSEL, static_cast<WPARAM>(index), 0);
        SendMessageW(g_window, WM_COMMAND, MAKEWPARAM(GetDlgCtrlID(child), CBN_SELCHANGE), reinterpret_cast<LPARAM>(child));
      }
    } else if (command == "resize") {
      const UINT dpi = GetDpiForWindow(g_window);
      const int width = std::atoi(argv[++i]), height = std::atoi(argv[++i]);
      RECT r = {0, 0, MulDiv(width, static_cast<int>(dpi), 96), MulDiv(height, static_cast<int>(dpi), 96)};
      AdjustWindowRectExForDpi(&r, static_cast<DWORD>(GetWindowLongPtrW(g_window, GWL_STYLE)), GetMenu(g_window) != nullptr, 0, dpi);
      SetWindowPos(g_window, nullptr, 0, 0, r.right - r.left, r.bottom - r.top, SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE);
    } else if (command == "dpi") {
      const int dpi = std::atoi(argv[++i]);
      // The monitor keeps its scale, so the frame stays as it is: only the client area follows the new one.
      RECT client, outer;
      GetClientRect(g_window, &client);
      GetWindowRect(g_window, &outer);
      const int width = MulDiv(client.right, dpi, static_cast<int>(window_dpi())) + (outer.right - outer.left - client.right);
      const int height = MulDiv(client.bottom, dpi, static_cast<int>(window_dpi())) + (outer.bottom - outer.top - client.bottom);
      // Windows carries the suggested rectangle to the program itself, like other system messages with a pointer.
      RECT now;
      GetWindowRect(g_window, &now);
      RECT suggested = {now.left, now.top, now.left + width, now.top + height};
      SetPropW(g_window, L"probe-dpi", reinterpret_cast<HANDLE>(static_cast<UINT_PTR>(dpi)));
      SetLastError(0);
      SendMessageW(g_window, WM_DPICHANGED, MAKEWPARAM(dpi, dpi), reinterpret_cast<LPARAM>(&suggested));
      if (GetLastError() != 0) std::printf("dpi: error %lu\n", GetLastError());
      // The frame did not grow with the new scale, so the smallest size the program now allows is larger than the rectangle
      // suggested for it: set it again, without the question.
      SetWindowPos(g_window, nullptr, 0, 0, width, height, SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOSENDCHANGING);
      Sleep(150);
    } else if (command == "shot") shot(argv[++i]);
    else if (command == "menu") print_menu();
    else if (command == "menuwidth") menu_width();
    else if (command == "bar") print_bar();
    else if (command == "keys") {
      const int mods = std::atoi(argv[++i]);
      press_keys(mods, static_cast<UINT>(std::strtoul(argv[++i], nullptr, 16)));
    } else if (command == "context") {
      const int x = std::atoi(argv[++i]), y = std::atoi(argv[++i]);
      context(x, y, std::atoi(argv[++i]));
    } else if (command == "push") push(argv[++i]);
    else if (command == "accept") answer_dialog(argv[++i], IDOK);
    else if (command == "leave") answer_dialog("", IDCANCEL);
    else if (command == "list") print_list(std::atoi(argv[++i]));
    else if (command == "rows") {
      const int index = std::atoi(argv[++i]);
      print_rows(index, std::atoi(argv[++i]));
    } else if (command == "showrow") {
      const int index = std::atoi(argv[++i]);
      SendMessageW(list_at(index), LVM_ENSUREVISIBLE, static_cast<WPARAM>(std::atoi(argv[++i])), FALSE);
    } else if (command == "letter") PostMessageW(focus() ? focus() : g_window, WM_CHAR, static_cast<WPARAM>(argv[++i][0]), 1), Sleep(150);
    else if (command == "row" || command == "rightrow") {
      const int index = std::atoi(argv[++i]);
      press_row(index, std::atoi(argv[++i]), command == "rightrow");
    } else if (command == "wheel") wheel(std::atoi(argv[++i]));
    else if (command == "directions") directions();
    else if (command == "menuflags") menu_flags();
    else if (command == "physical") physical();
    else if (command == "isolates") isolates();
    else if (command == "textstart") text_start();
    else if (command == "choose") SendMessageW(g_window, WM_COMMAND, GetMenuItemID(GetSubMenu(GetMenu(g_window), 0), std::atoi(argv[++i])), 0);
    else if (command == "pixel") {
      const int x = std::atoi(argv[++i]);
      pixel(x, std::atoi(argv[++i]));
    }
    else if (command == "close") PostMessageW(g_window, WM_CLOSE, 0, 0);
    // The close button and a click on the icon of the tray, as Windows sends them.
    else if (command == "syscommand-close") PostMessageW(g_window, WM_SYSCOMMAND, SC_CLOSE, 0);
    else if (command == "tray-click") PostMessageW(g_window, WM_APP + 2, 0, WM_USER);  // NIN_SELECT
    else if (command == "visible") std::printf(IsWindow(g_window) ? "visible %d\n" : "gone\n", IsWindowVisible(g_window) ? 1 : 0);
    else if (command == "trayworks") std::printf("trayworks %d\n", tray_works() ? 1 : 0);
    else return std::printf("unknown command: %s\n", command.c_str()), 2;
    std::fflush(stdout);
  }
  return 0;
}

}  // namespace

int wmain(int argc, wchar_t** wide) {
  if (argc > 3 && std::wcscmp(wide[2], L"limited") == 0) return run_limited(argc - 3, wide + 3);
  std::vector<std::string> values;
  std::vector<char*> argv;
  for (int i = 0; i < argc; ++i) values.push_back(utf8(wide[i]));
  for (std::string& value : values) argv.push_back(value.data());
  return drive(argc, argv.data());
}

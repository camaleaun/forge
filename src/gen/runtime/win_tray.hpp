// The icon in the notification area: a click brings the window back, a right click opens the menu, and the window
// hides instead of closing while the app is kept there. Include it after win_menu.hpp, in the app's window only.
#pragma once
#include <shellapi.h>

namespace forge::win {

struct TrayParts {
  const MenuRow* rows;
  MenuPlace place;  // the rows of its menu
  MenuWords words;
  void (*picked)(int row);
  bool (*keeps)();  // whether closing the window hides it
  const wchar_t* title;
};
constexpr UINT kTrayMessage = WM_APP + 2;  // after kKeyMessage
inline bool g_tray_added = false;          // the icon is there: only then may the window hide

inline NOTIFYICONDATAW tray_data(HWND window) {
  NOTIFYICONDATAW data = {};
  data.cbSize = sizeof(data);
  data.hWnd = window;
  data.uID = 1;
  return data;
}

FORGE_ONCE void tray_add(HWND window, const wchar_t* title) {
  NOTIFYICONDATAW data = tray_data(window);
  data.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP | NIF_SHOWTIP;
  data.uCallbackMessage = kTrayMessage;
  // The app's icon is the first of its resources; a program without one has the icon of Windows.
  data.hIcon = static_cast<HICON>(LoadImageW(GetModuleHandleW(nullptr), MAKEINTRESOURCEW(1), IMAGE_ICON, GetSystemMetrics(SM_CXSMICON), GetSystemMetrics(SM_CYSMICON), LR_SHARED));
  if (!data.hIcon) data.hIcon = LoadIconW(nullptr, MAKEINTRESOURCEW(32512));  // IDI_APPLICATION
  lstrcpynW(data.szTip, title, 128);
  g_tray_added = Shell_NotifyIconW(NIM_ADD, &data) != FALSE;
  data.uVersion = NOTIFYICON_VERSION_4;
  if (g_tray_added) Shell_NotifyIconW(NIM_SETVERSION, &data);
}

FORGE_ONCE void tray_show(HWND window) {
  ShowWindow(window, IsIconic(window) ? SW_RESTORE : SW_SHOW);
  SetForegroundWindow(window);
}

// The messages of the window that are the tray's. True when there is nothing left to do with the message.
FORGE_ONCE bool tray_message(HWND window, UINT message, WPARAM wparam, LPARAM lparam, const TrayParts& parts, bool rtl) {
  static const UINT restarted = RegisterWindowMessageW(L"TaskbarCreated");  // Explorer came back without the icons
  if (message == WM_CREATE) {
    tray_add(window, parts.title);
    return false;
  }
  if (message == restarted) {
    tray_add(window, parts.title);
    if (!g_tray_added && !IsWindowVisible(window)) tray_show(window);
    return true;
  }
  if (message == WM_DESTROY) {
    NOTIFYICONDATAW data = tray_data(window);
    Shell_NotifyIconW(NIM_DELETE, &data);
    return false;
  }
  // The close button and Alt+F4. WM_CLOSE alone is Quit, or Windows asking the program to end.
  if (message == WM_SYSCOMMAND && (wparam & 0xfff0) == SC_CLOSE && g_tray_added && parts.keeps && parts.keeps()) {
    ShowWindow(window, SW_HIDE);
    return true;
  }
  if (message != kTrayMessage) return false;
  const UINT event = LOWORD(lparam);
  if (event == NIN_SELECT || event == NIN_KEYSELECT) tray_show(window);
  if (event == WM_CONTEXTMENU) {
    const POINT at = {static_cast<short>(LOWORD(wparam)), static_cast<short>(HIWORD(wparam))};
    SetForegroundWindow(window);  // or the menu would stay open after a click elsewhere
    const int row = popup_menu(window, parts.rows, parts.place, parts.words, at, rtl);
    PostMessageW(window, WM_NULL, 0, 0);
    if (row >= 0) parts.picked(row);
  }
  return true;
}

}  // namespace forge::win

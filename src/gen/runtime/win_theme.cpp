#include "win_theme.hpp"

#include <dwmapi.h>
#include <uxtheme.h>

namespace forge::win::theme {
namespace {

bool g_dark = false;

// Windows has no documented call for dark menus and controls. These exports of uxtheme.dll, known only by number, are
// what its own programs use since 10 1903; where they are missing the app stays light.
using SetMode = int(WINAPI*)(int mode);
using Refresh = void(WINAPI*)();
FARPROC uxtheme(WORD ordinal) {
  const HMODULE library = GetModuleHandleW(L"uxtheme.dll");
  return library ? GetProcAddress(library, MAKEINTRESOURCEA(ordinal)) : nullptr;
}

// Before 1903 the same number is another function. GetVersionEx hides the real version from old manifests; this does not.
bool recent() {
  using Version = LONG(WINAPI*)(OSVERSIONINFOW*);
  const HMODULE library = GetModuleHandleW(L"ntdll.dll");
  const FARPROC call = library ? GetProcAddress(library, "RtlGetVersion") : nullptr;
  OSVERSIONINFOW version = {};
  version.dwOSVersionInfoSize = sizeof(version);
  return call && reinterpret_cast<Version>(reinterpret_cast<void*>(call))(&version) == 0 && version.dwBuildNumber >= 18362;
}

bool wanted() {
  HIGHCONTRASTW contrast = {};
  contrast.cbSize = sizeof(contrast);
  if (SystemParametersInfoW(SPI_GETHIGHCONTRAST, sizeof(contrast), &contrast, 0) && (contrast.dwFlags & HCF_HIGHCONTRASTON)) return false;
  wchar_t forced[16] = L"";
  if (GetEnvironmentVariableW(L"FORGE_APPEARANCE", forced, 16) > 0) return lstrcmpiW(forced, L"dark") == 0;
  DWORD light = 1, size = sizeof(light);
  RegGetValueW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize", L"AppsUseLightTheme", RRF_RT_REG_DWORD, nullptr, &light, &size);
  return light == 0;
}

BOOL CALLBACK apply_to_child(HWND child, LPARAM) {
  apply_to_control(child);
  return TRUE;
}

}  // namespace

bool update() {
  const bool before = g_dark;
  const FARPROC mode = recent() ? uxtheme(135) : nullptr;
  g_dark = mode && wanted();
  if (g_dark == before) return false;
  reinterpret_cast<SetMode>(reinterpret_cast<void*>(mode))(g_dark ? 2 : 0);  // 2: dark, 0: the default of a program
  if (const FARPROC flush = uxtheme(136)) reinterpret_cast<Refresh>(reinterpret_cast<void*>(flush))();  // the menus
  return true;
}

bool changes(UINT message, LPARAM lparam) {
  if (message == WM_THEMECHANGED || message == WM_SYSCOLORCHANGE) return true;
  return message == WM_SETTINGCHANGE && lparam && lstrcmpW(reinterpret_cast<const wchar_t*>(lparam), L"ImmersiveColorSet") == 0;
}

bool dark() { return g_dark; }

COLORREF color(int index) {
  if (!g_dark) return GetSysColor(index);
  switch (index) {
    case COLOR_WINDOW: return RGB(0x2b, 0x2b, 0x2b);
    case COLOR_BTNTEXT:
    case COLOR_WINDOWTEXT: return RGB(0xff, 0xff, 0xff);
    case COLOR_GRAYTEXT: return RGB(0x9d, 0x9d, 0x9d);
    case COLOR_BTNSHADOW: return RGB(0x4a, 0x4a, 0x4a);
    case COLOR_MENUHILIGHT: return RGB(0x3d, 0x3d, 0x3d);
    case COLOR_HOTLIGHT: return RGB(0x99, 0xeb, 0xff);
    default: return RGB(0x20, 0x20, 0x20);  // COLOR_3DFACE
  }
}

void apply_to_control(HWND control) {
  wchar_t type[32] = L"";
  GetClassNameW(control, type, 32);
  const bool field = lstrcmpiW(type, L"ComboBox") == 0 || lstrcmpiW(type, L"Edit") == 0;
  if (field || lstrcmpiW(type, L"Button") == 0) SetWindowTheme(control, g_dark ? field ? L"DarkMode_CFD" : L"DarkMode_Explorer" : nullptr, nullptr);
  // The look of the bar in the copy window of Windows. A bar with a color of the app has no look: that stays.
  if (g_dark && lstrcmpiW(type, L"msctls_progress32") == 0 && GetWindowTheme(control)) SetWindowTheme(control, L"DarkMode_CopyEngine", nullptr);
  if (!g_dark && lstrcmpiW(type, L"msctls_progress32") == 0 && GetWindowTheme(control)) SetWindowTheme(control, nullptr, nullptr);
  COMBOBOXINFO combo = {};
  combo.cbSize = sizeof(combo);
  if (lstrcmpiW(type, L"ComboBox") == 0 && GetComboBoxInfo(control, &combo)) SetWindowTheme(combo.hwndList, g_dark ? L"DarkMode_Explorer" : nullptr, nullptr);
}

void apply(HWND window) {
  const BOOL dark = g_dark;
  // 19 before Windows 10 20H1.
  if (FAILED(DwmSetWindowAttribute(window, 20 /* DWMWA_USE_IMMERSIVE_DARK_MODE */, &dark, sizeof(dark)))) DwmSetWindowAttribute(window, 19, &dark, sizeof(dark));
  EnumChildWindows(window, apply_to_child, 0);
}

}  // namespace forge::win::theme

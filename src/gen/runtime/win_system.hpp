// What a Windows app tells the system about itself: that it starts with it, and what it can open. Only apps that do
// one of these include this.
#pragma once

#include <windows.h>

#include <shellapi.h>
#include <shlobj.h>
#ifdef FORGE_INSTALL_SCREENS
#include "win_install.hpp"  // the program that was just installed
#endif

namespace forge::win {

// The program, quoted, followed by `rest`.
inline void own_command(wchar_t (&out)[MAX_PATH + 8], const wchar_t* rest) {
  wchar_t program[MAX_PATH] = L"";
  GetModuleFileNameW(nullptr, program, MAX_PATH);
#ifdef FORGE_COMPRESS
  // Run from the compressed download, the program is a copy that goes away: what is written names the download.
  wchar_t packed[2 * MAX_PATH] = L"";
  if (GetEnvironmentVariableW(L"FORGE_PACKED", packed, 2 * MAX_PATH) < 2 * MAX_PATH) {
    const int length = lstrlenW(program);
    if (CompareStringOrdinal(packed, length, program, length, TRUE) == CSTR_EQUAL && packed[length] == L'|') lstrcpynW(program, packed + length + 1, MAX_PATH);
  }
#endif
#ifdef FORGE_INSTALL_SCREENS
  if (forge_app::g_installed_program[0]) lstrcpynW(program, forge_app::g_installed_program, MAX_PATH);
#endif
  wsprintfW(out, L"\"%s\"%s", program, rest);
}

inline void set_string(const wchar_t* key, const wchar_t* name, const wchar_t* value) {
  RegSetKeyValueW(HKEY_CURRENT_USER, key, name, REG_SZ, value, static_cast<DWORD>((lstrlenW(value) + 1) * sizeof(wchar_t)));
}

inline void set_autostart(const wchar_t* app_id, bool on) {
  constexpr wchar_t run[] = L"Software\\Microsoft\\Windows\\CurrentVersion\\Run";
  if (!on) {
    RegDeleteKeyValueW(HKEY_CURRENT_USER, run, app_id);
    return;
  }
  wchar_t command[MAX_PATH + 8];
  own_command(command, L"");
  set_string(run, app_id, command);
}

// A link scheme ("magnet") or a file extension ("torrent", with the name of its kind).
struct Opens {
  const wchar_t* what;
  const wchar_t* kind;
  bool scheme;
};

// Offers the app for what it opens, then shows the Default apps of Windows, where the person picks it: no program may
// make itself the default.
inline void choose_default(const wchar_t* app_id, const wchar_t* name, const Opens* opens, int count) {
  wchar_t key[512], id[256], capabilities[256], command[MAX_PATH + 8];
  wsprintfW(capabilities, L"Software\\%s\\Capabilities", app_id);
  set_string(capabilities, L"ApplicationName", name);
  set_string(capabilities, L"ApplicationDescription", name);
  for (int i = 0; i < count; ++i) {
    const Opens& entry = opens[i];
    wsprintfW(id, L"%s.%s", app_id, entry.what);
    wsprintfW(key, L"Software\\Classes\\%s", id);
    set_string(key, nullptr, entry.scheme ? name : entry.kind);
    if (entry.scheme) set_string(key, L"URL Protocol", L"");
    wsprintfW(key, L"Software\\Classes\\%s\\shell\\open\\command", id);
    own_command(command, L" \"%1\"");
    set_string(key, nullptr, command);
    if (entry.scheme) {
      wsprintfW(key, L"%s\\URLAssociations", capabilities);
      set_string(key, entry.what, id);
    } else {
      wchar_t extension[64];
      wsprintfW(extension, L".%s", entry.what);
      wsprintfW(key, L"%s\\FileAssociations", capabilities);
      set_string(key, extension, id);
      wsprintfW(key, L"Software\\Classes\\%s\\OpenWithProgids", extension);
      RegSetKeyValueW(HKEY_CURRENT_USER, key, id, REG_NONE, nullptr, 0);
    }
  }
  set_string(L"Software\\RegisteredApplications", app_id, capabilities);
  SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, nullptr, nullptr);
  if (GetEnvironmentVariableW(L"FORGE_NO_SETTINGS", nullptr, 0)) return;  // for tests
  wsprintfW(key, L"ms-settings:defaultapps?registeredAppUser=%s", app_id);
  ShellExecuteW(nullptr, L"open", key, nullptr, nullptr, SW_SHOWNORMAL);
}

}  // namespace forge::win

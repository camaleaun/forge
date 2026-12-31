// Which folder a setup screen may choose for the program. Rules on the text only, so that they are the same wherever
// they are applied: on the screen, and again by the step that runs as an administrator, which trusts neither.
#pragma once

#include <cstddef>
#include <cwchar>
#include <cwctype>
#include <string>

namespace forge_app {

inline bool same_name(const std::wstring& a, const std::wstring& b) {
  if (a.size() != b.size()) return false;
  for (std::size_t i = 0; i < a.size(); ++i)
    if (std::towlower(a[i]) != std::towlower(b[i])) return false;
  return true;
}

// One name of a folder: nothing that climbs out, names a device or a stream, or that Windows would read as another.
inline bool safe_name(const std::wstring& name) {
  if (name.empty() || name.size() > 100 || name.front() == L' ' || name.back() == L' ' || name.back() == L'.') return false;
  for (const wchar_t c : name)
    if (c < 32 || std::wcschr(L"<>:\"/\\|?*", c)) return false;
  std::wstring stem = name.substr(0, name.find(L'.'));
  while (!stem.empty() && stem.back() == L' ') stem.pop_back();
  for (const wchar_t* device : {L"con", L"prn", L"aux", L"nul", L"conin$", L"conout$"})
    if (same_name(stem, device)) return false;
  const bool port = stem.size() == 4 && (same_name(stem.substr(0, 3), L"com") || same_name(stem.substr(0, 3), L"lpt"));
  return !(port && stem[3] >= L'0' && stem[3] <= L'9');
}

// Names separated by one backslash each.
inline bool safe_relative(const std::wstring& path) {
  if (path.empty() || path.size() > 180) return false;
  for (std::size_t at = 0;;) {
    const std::size_t end = path.find(L'\\', at);
    if (!safe_name(path.substr(at, end == std::wstring::npos ? end : end - at))) return false;
    if (end == std::wstring::npos) return true;
    at = end + 1;
  }
}

inline std::wstring without_slash(std::wstring path) {
  while (!path.empty() && path.back() == L'\\') path.pop_back();
  return path;
}

// True when `path` is a folder inside `base`; `relative` is then its path from there.
inline bool folder_under(const std::wstring& base, const std::wstring& path, std::wstring& relative) {
  const std::wstring whole = without_slash(path);
  if (base.empty() || whole.size() <= base.size() + 1 || whole[base.size()] != L'\\' || !same_name(whole.substr(0, base.size()), base)) return false;
  relative = whole.substr(base.size() + 1);
  return safe_relative(relative);
}

// A full path on a drive ("C:\..."), for an installation of one account: nothing elevated ever writes there.
inline bool local_folder(const std::wstring& path) {
  const std::wstring whole = without_slash(path);
  return whole.size() > 3 && std::iswalpha(whole[0]) && whole[1] == L':' && whole[2] == L'\\' && safe_relative(whole.substr(3));
}

// The folder picked in a dialog gets one of the app's own inside it, unless it already is one.
inline std::wstring with_app_name(const std::wstring& folder, const std::wstring& name) {
  const std::wstring whole = without_slash(folder);
  const std::size_t last = whole.rfind(L'\\');
  if (last != std::wstring::npos && same_name(whole.substr(last + 1), name)) return whole;
  return whole + L"\\" + name;
}

}  // namespace forge_app

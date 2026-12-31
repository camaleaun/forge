// Stored texts: each window holds what each one is in g_text, shows it where it is used and keeps it in the registry.
// Include it after win_kit.hpp. Only in a window that has one.
#pragma once
#include <shobjidl.h>

#include <string>

namespace forge::win {

enum : unsigned char { kShownLabel, kShownField, kShownLines, kShownRow, kShownCount };
struct TextShown {  // a control and the text it shows
  unsigned short control, text;
  unsigned char how;
};

// Writes only what differs (or the caret of a field would move), and nothing into the field being typed in. True when
// something else than a field changed, which lays the window out again.
FORGE_ONCE bool show_saved(const HWND* h, const TextShown* items, int count, const std::string* texts, HWND typing) {
  bool changed = false;
  for (int i = 0; i < count; ++i) {
    const HWND control = h[items[i].control];
    const char* const text = texts[items[i].text].c_str();
    switch (items[i].how) {
      case kShownLabel: changed |= put_text(control, text); break;
      case kShownField:
        if (control != typing) put_text(control, text);
        break;
      case kShownLines:
        if (control != typing) put_lines(control, text);
        break;
      default: changed |= put_row(control, text, items[i].how == kShownCount); break;
    }
  }
  return changed;
}

// What a field holds, as UTF-8; the lines of a field of several end as the app writes them.
FORGE_ONCE std::string field_text(HWND field, bool lines) {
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

FORGE_ONCE std::string utf8_from(const wchar_t* text) {
  std::string out(static_cast<std::size_t>(WideCharToMultiByte(CP_UTF8, 0, text, -1, nullptr, 0, nullptr, nullptr)), '\0');
  WideCharToMultiByte(CP_UTF8, 0, text, -1, out.data(), static_cast<int>(out.size()), nullptr, nullptr);
  if (!out.empty()) out.pop_back();
  return out;
}

// A value that is not there, or is no text, leaves what the app has; an empty one is a value.
FORGE_ONCE void load_text(const wchar_t* key, const wchar_t* name, std::string& text) {
  DWORD size = 0;
  if (RegGetValueW(HKEY_CURRENT_USER, key, name, RRF_RT_REG_SZ, nullptr, nullptr, &size) != ERROR_SUCCESS) return;
  std::wstring kept(size / sizeof(wchar_t) + 1, L'\0');
  if (RegGetValueW(HKEY_CURRENT_USER, key, name, RRF_RT_REG_SZ, nullptr, kept.data(), &size) == ERROR_SUCCESS) text = utf8_from(kept.c_str());
}
FORGE_ONCE void keep_text(const wchar_t* key, const wchar_t* name, const std::string& text) {
  Wide value(text.c_str());
  RegSetKeyValueW(HKEY_CURRENT_USER, key, name, REG_SZ, value.c_str(), static_cast<DWORD>((lstrlenW(value.c_str()) + 1) * sizeof(wchar_t)));
}

// The system's dialog for a file, of one kind when `pattern` says so, or for a folder. False when it is left.
FORGE_ONCE bool choose_path(HWND owner, bool folder, const wchar_t* name, const wchar_t* pattern, std::string& out) {
  const HRESULT started = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
  bool picked = false;
  IFileOpenDialog* dialog = nullptr;
  if (SUCCEEDED(CoCreateInstance(__uuidof(FileOpenDialog), nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&dialog)))) {
    FILEOPENDIALOGOPTIONS options = 0;
    dialog->GetOptions(&options);
    dialog->SetOptions(options | static_cast<DWORD>(FOS_FORCEFILESYSTEM | FOS_NOCHANGEDIR) | static_cast<DWORD>(folder ? FOS_PICKFOLDERS : 0));
    if (pattern) {
      const COMDLG_FILTERSPEC filter = {name, pattern};
      dialog->SetFileTypes(1, &filter);
    }
    IShellItem* item = nullptr;
    if (SUCCEEDED(dialog->Show(owner)) && SUCCEEDED(dialog->GetResult(&item))) {
      wchar_t* path = nullptr;
      if (SUCCEEDED(item->GetDisplayName(SIGDN_FILESYSPATH, &path))) {
        out = utf8_from(path);
        picked = true;
        CoTaskMemFree(path);
      }
      item->Release();
    }
    dialog->Release();
  }
  if (SUCCEEDED(started)) CoUninitialize();
  return picked;
}

}  // namespace forge::win

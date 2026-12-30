#include "win_setup.hpp"

#include "win_wizard.hpp"

#include <windows.h>

#include <commctrl.h>
#include <objbase.h>
#include <shlobj.h>

#include <cstdio>
#include <cstring>
#include <string>
#include <vector>

namespace forge_app {

void use_parent_console();  // win_console.cpp

namespace {

constexpr int kFailed = 1, kCancelled = 2;  // exit codes
constexpr int kDo = 101, kJustOpen = 102;   // buttons
constexpr int kInstalled = 201, kNotInstalled = 202;  // what the wizard did
constexpr wchar_t kUninstallKey[] = L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\";

// The questions, in the language of Windows. {} is the app; {old} and {new} are versions.
struct Texts {
  const wchar_t *update, *versions, *update_button;
  const wchar_t *same, *same_note, *same_button;
  const wchar_t *older, *older_button;
  const wchar_t* just_open;
  const wchar_t *remove, *remove_note, *remove_settings, *remove_button, *cancel;
  const wchar_t *install_failed, *remove_failed, *still_open;
};
constexpr Texts kEnglish = {
    L"Update {}?", L"Installed version: {old}\nThis file: {new}", L"Update",
    L"{} is already installed", L"Version {new}", L"Install again",
    L"A newer {} is installed", L"Install the older version",
    L"Just open",
    L"Remove {}?", L"The program and its shortcut are removed from this account.", L"Also delete its settings and downloaded languages", L"Remove", L"Cancel",
    L"{} could not be installed", L"{} could not be removed", L"Close {} and try again.",
};
constexpr Texts kPortuguese = {
    L"Atualizar {}?", L"Versão instalada: {old}\nEste arquivo: {new}", L"Atualizar",
    L"{} já está instalado", L"Versão {new}", L"Instalar de novo",
    L"Há uma versão mais nova de {} instalada", L"Instalar a versão antiga",
    L"Só abrir",
    L"Remover {}?", L"O programa e o atalho são removidos desta conta.", L"Apagar também as configurações e os idiomas baixados", L"Remover", L"Cancelar",
    L"Não foi possível instalar {}", L"Não foi possível remover {}", L"Feche {} e tente de novo.",
};

std::wstring wide(const char* text) {
  std::wstring out(static_cast<std::size_t>(MultiByteToWideChar(CP_UTF8, 0, text, -1, nullptr, 0)), L'\0');
  MultiByteToWideChar(CP_UTF8, 0, text, -1, out.data(), static_cast<int>(out.size()));
  out.pop_back();
  return out;
}

std::wstring variable(const wchar_t* name) {
  wchar_t value[MAX_PATH];
  const DWORD size = GetEnvironmentVariableW(name, value, MAX_PATH);
  return size > 0 && size < MAX_PATH ? value : L"";
}

std::wstring g_language;  // chosen in the wizard

// The language the user chose in the app, or ""; it is where the app keeps it (i18n_windows.cpp).
std::wstring chosen_language() {
  wchar_t tag[64] = L"";
  DWORD size = sizeof tag;
  const std::wstring key = L"Software\\" + wide(SETUP.app_id);
  return RegGetValueW(HKEY_CURRENT_USER, key.c_str(), L"language", RRF_RT_REG_SZ, nullptr, tag, &size) == ERROR_SUCCESS ? tag : L"";
}
std::wstring language() {
  std::wstring tag = g_language.empty() ? variable(L"FORGE_LOCALE") : g_language;
  if (!tag.empty()) return tag;
  tag = chosen_language();
  if (!tag.empty()) return tag;
  wchar_t system[LOCALE_NAME_MAX_LENGTH] = L"";
  LCIDToLocaleName(MAKELCID(GetUserDefaultUILanguage(), SORT_DEFAULT), system, LOCALE_NAME_MAX_LENGTH, 0);
  return system;
}
const Texts& texts() { return _wcsnicmp(language().c_str(), L"pt", 2) == 0 ? kPortuguese : kEnglish; }

std::wstring own_path() {
  std::wstring path(32768, L'\0');
  path.resize(GetModuleFileNameW(nullptr, path.data(), static_cast<DWORD>(path.size())));
  return path;
}

const std::wstring& name() {
  static const std::wstring value = wide(SETUP.name);
  return value;
}

const std::wstring& display_name() {
  static const std::wstring value = SETUP.display_name != nullptr ? wide(SETUP.display_name) : name();
  return value;
}
std::wstring settings_key() { return L"Software\\" + wide(SETUP.app_id); }
std::wstring uninstall_key() { return kUninstallKey + wide(SETUP.app_id); }
std::wstring programs() { return variable(L"LOCALAPPDATA") + L"\\Programs"; }
std::wstring registered(const wchar_t* value) {
  wchar_t text[1024] = L"";
  DWORD size = sizeof text;
  return RegGetValueW(HKEY_CURRENT_USER, uninstall_key().c_str(), value, RRF_RT_REG_SZ, nullptr, text, &size) == ERROR_SUCCESS ? text : L"";
}

std::wstring g_folder;  // chosen in the wizard; else where the app is installed; else its place among the programs of the user
const std::wstring& folder() {
  if (g_folder.empty()) {
    g_folder = registered(L"InstallLocation");
    if (GetFileAttributesW((g_folder + L"\\" + name() + L".exe").c_str()) == INVALID_FILE_ATTRIBUTES) g_folder.clear();  // the user deleted it
  }
  if (g_folder.empty()) g_folder = programs() + L"\\" + name();
  return g_folder;
}
std::wstring program() { return folder() + L"\\" + name() + L".exe"; }
std::wstring shortcut() { return variable(L"APPDATA") + L"\\Microsoft\\Windows\\Start Menu\\Programs\\" + display_name() + L".lnk"; }
std::wstring desktop_shortcut() {
  wchar_t path[MAX_PATH] = L"";
  SHGetFolderPathW(nullptr, CSIDL_DESKTOPDIRECTORY, nullptr, SHGFP_TYPE_CURRENT, path);
  return std::wstring(path) + L"\\" + display_name() + L".lnk";
}

bool same_path(const std::wstring& a, const std::wstring& b) { return CompareStringOrdinal(a.c_str(), -1, b.c_str(), -1, TRUE) == CSTR_EQUAL; }

std::wstring filled(std::wstring text, const std::wstring& old_version = L"") {
  const auto put = [&text](const wchar_t* mark, const std::wstring& value) {
    const std::size_t at = text.find(mark);
    if (at != std::wstring::npos) text.replace(at, std::wcslen(mark), value);
  };
  put(L"{}", display_name());
  put(L"{old}", old_version);
  put(L"{new}", wide(SETUP.version));
  return text;
}

struct Question {
  std::wstring title, note;
  std::vector<TASKDIALOG_BUTTON> buttons;
  TASKDIALOG_COMMON_BUTTON_FLAGS common = 0;
  int preferred = 0;
  const wchar_t* check = nullptr;
};

// The id of the button pressed; IDCANCEL when the window is closed.
int ask(const Question& question, bool* checked = nullptr) {
  const HINSTANCE instance = GetModuleHandleW(nullptr);
  TASKDIALOGCONFIG config = {};
  config.cbSize = sizeof(config);
  config.hInstance = instance;
  config.dwFlags = TDF_ALLOW_DIALOG_CANCELLATION | TDF_SIZE_TO_CONTENT;
#ifdef FORGE_RTL
  if (rtl_language(language())) config.dwFlags |= TDF_RTL_LAYOUT;
#endif
  config.dwCommonButtons = question.common;
  config.pszWindowTitle = display_name().c_str();
  if (FindResourceW(instance, MAKEINTRESOURCEW(1), RT_GROUP_ICON)) config.pszMainIcon = MAKEINTRESOURCEW(1);
  config.pszMainInstruction = question.title.c_str();
  config.pszContent = question.note.c_str();
  config.cButtons = static_cast<UINT>(question.buttons.size());
  config.pButtons = question.buttons.data();
  config.nDefaultButton = question.preferred;
  config.pszVerificationText = question.check;
  int pressed = IDCANCEL;
  BOOL ticked = FALSE;
  TaskDialogIndirect(&config, &pressed, nullptr, &ticked);
  if (checked) *checked = ticked != FALSE;
  return pressed;
}

int failure(const wchar_t* title, std::wstring reason, bool quiet) {
  if (reason.empty()) {
    wchar_t message[512] = L"";
    FormatMessageW(FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS, nullptr, GetLastError(), 0, message, 512, nullptr);
    reason = message;
  }
  if (quiet) {
    use_parent_console();
    char line[2048];
    WideCharToMultiByte(CP_UTF8, 0, (filled(title) + L": " + reason).c_str(), -1, line, sizeof line, nullptr, nullptr);
    line[sizeof line - 1] = '\0';
    std::fprintf(stderr, "%s\n", line);
  } else {
    ask({filled(title), reason, {}, TDCBF_CLOSE_BUTTON, 0, nullptr});
  }
  return kFailed;
}

// Writes this program to `path`. Not CopyFile, which would also copy the attributes and streams of a downloaded file.
bool write_self(const std::wstring& path) {
  const HANDLE from = CreateFileW(own_path().c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING, 0, nullptr);
  if (from == INVALID_HANDLE_VALUE) return false;
  std::vector<char> bytes(GetFileSize(from, nullptr));
  DWORD done = 0;
  bool ok = ReadFile(from, bytes.data(), static_cast<DWORD>(bytes.size()), &done, nullptr) && done == bytes.size();
  CloseHandle(from);
  if (!ok) return false;
  const HANDLE to = CreateFileW(path.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (to == INVALID_HANDLE_VALUE) return false;
  ok = WriteFile(to, bytes.data(), done, &done, nullptr) && done == bytes.size();
  const DWORD error = GetLastError();
  CloseHandle(to);
  if (!ok) DeleteFileW(path.c_str());
  SetLastError(error);
  return ok;
}

bool start(const std::wstring& path, const std::wstring& arguments, DWORD flags) {
  std::wstring command = L"\"" + path + L"\"" + arguments;
  STARTUPINFOW startup = {};
  startup.cb = sizeof(startup);
  PROCESS_INFORMATION process = {};
  // Not in the folder of the caller: a folder in use cannot be removed.
  if (!CreateProcessW(path.c_str(), command.data(), nullptr, nullptr, FALSE, flags, nullptr, path.substr(0, path.rfind(L'\\')).c_str(), &startup, &process)) return false;
  AllowSetForegroundWindow(process.dwProcessId);
  CloseHandle(process.hThread);
  CloseHandle(process.hProcess);
  return true;
}

// Asks the open windows of the installed program to close, as their X does, and waits for them. It never kills one.
BOOL CALLBACK close_window(HWND window, LPARAM data) {
  wchar_t type[32] = L"";
  GetClassNameW(window, type, 32);
  if (std::wcscmp(type, L"forge-window") != 0) return TRUE;
  DWORD id = 0;
  GetWindowThreadProcessId(window, &id);
  if (id == GetCurrentProcessId()) return TRUE;
  const HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | SYNCHRONIZE, FALSE, id);
  if (!process) return TRUE;
  wchar_t path[1024] = L"";
  DWORD size = 1024;
  if (QueryFullProcessImageNameW(process, 0, path, &size) && same_path(path, program())) {
    PostMessageW(window, WM_CLOSE, 0, 0);
    reinterpret_cast<std::vector<HANDLE>*>(data)->push_back(process);
  } else {
    CloseHandle(process);
  }
  return TRUE;
}
bool close_program() {
  std::vector<HANDLE> open;
  EnumWindows(close_window, reinterpret_cast<LPARAM>(&open));
  bool closed = true;
  for (const HANDLE process : open) {
    if (WaitForSingleObject(process, 10000) != WAIT_OBJECT_0) closed = false;
    CloseHandle(process);
  }
  return closed;
}

bool make_shortcut(const std::wstring& path) {
  const bool com = SUCCEEDED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED));
  IShellLinkW* link = nullptr;
  bool ok = false;
  if (SUCCEEDED(CoCreateInstance(CLSID_ShellLink, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&link)))) {
    link->SetPath(program().c_str());
    link->SetWorkingDirectory(folder().c_str());
    IPersistFile* file = nullptr;
    if (SUCCEEDED(link->QueryInterface(IID_PPV_ARGS(&file)))) {
      ok = SUCCEEDED(file->Save(path.c_str(), TRUE));
      file->Release();
    }
    link->Release();
  }
  if (com) CoUninitialize();
  return ok;
}

// The entry in the list of installed apps of Windows.
bool register_program() {
  const std::wstring key = uninstall_key(), quoted = L"\"" + program() + L"\"";
  const auto text = [&key](const wchar_t* value, const std::wstring& data) {
    return RegSetKeyValueW(HKEY_CURRENT_USER, key.c_str(), value, REG_SZ, data.c_str(), static_cast<DWORD>((data.size() + 1) * sizeof(wchar_t))) == ERROR_SUCCESS;
  };
  const auto number = [&key](const wchar_t* value, DWORD data) { RegSetKeyValueW(HKEY_CURRENT_USER, key.c_str(), value, REG_DWORD, &data, sizeof data); };
  WIN32_FILE_ATTRIBUTE_DATA file = {};
  GetFileAttributesExW(program().c_str(), GetFileExInfoStandard, &file);
  number(L"EstimatedSize", (file.nFileSizeLow + 1023) / 1024);
  number(L"NoModify", 1);
  number(L"NoRepair", 1);
  RegSetKeyValueW(HKEY_CURRENT_USER, key.c_str(), L"ForgeVersion", REG_QWORD, &SETUP.number, sizeof SETUP.number);
  return text(L"DisplayName", display_name()) && text(L"DisplayVersion", wide(SETUP.version)) && text(L"Publisher", display_name()) && text(L"DisplayIcon", program()) &&
         text(L"InstallLocation", folder()) && text(L"UninstallString", quoted + L" --forge-uninstall") &&
         text(L"QuietUninstallString", quoted + L" --forge-uninstall --quiet");
}

// Windows does not delete or replace a program that runs, and keeps the file busy for some seconds after it ends, but it lets
// it move. This moves the installed program out of the way; delete_later removes it. Empty when it cannot move.
std::wstring move_aside() {
  const std::wstring file = name() + L"-uninstall-" + std::to_wstring(GetCurrentProcessId()) + L".exe";
  wchar_t temporary[MAX_PATH + 1] = L"";
  GetTempPathW(MAX_PATH + 1, temporary);
  for (const std::wstring& moved : {temporary + file, folder() + L"\\" + file}) {  // the second when the first is on another drive
    if (MoveFileExW(program().c_str(), moved.c_str(), 0)) return moved;
  }
  return L"";
}

// A command of Windows deletes the file when it is free, and the folder if it is empty. The paths go in variables, so no
// character of them needs quoting.
void delete_later(const std::wstring& file) {
  wchar_t system[MAX_PATH] = L"";
  GetSystemDirectoryW(system, MAX_PATH);
  SetEnvironmentVariableW(L"FORGE_REMOVE", file.c_str());
  SetEnvironmentVariableW(L"FORGE_FOLDER", folder().c_str());
  start(std::wstring(system) + L"\\cmd.exe", L" /d /c for /l %i in (1,1,60) do if exist \"%FORGE_REMOVE%\" (ping -n 2 127.0.0.1 >nul & del /f /q \"%FORGE_REMOVE%\" & rd \"%FORGE_FOLDER%\" 2>nul)", CREATE_NO_WINDOW);
}

int install(bool quiet, bool start_menu = true, bool desktop = false) {
  const Texts& t = texts();
  if (variable(L"LOCALAPPDATA").empty() || variable(L"APPDATA").empty()) return SetLastError(ERROR_PATH_NOT_FOUND), failure(t.install_failed, L"", quiet);
  const std::wstring target = program(), fresh = target + L".new";
  // An update leaves the shortcuts as the user has them.
  const bool update = !registered(L"InstallLocation").empty() && GetFileAttributesW(target.c_str()) != INVALID_FILE_ATTRIBUTES;
  if (!same_path(own_path(), target)) {
    SHCreateDirectoryExW(nullptr, folder().c_str(), nullptr);
    if (!write_self(fresh)) return failure(t.install_failed, L"", quiet);
    if (!close_program()) {
      DeleteFileW(fresh.c_str());
      return failure(t.install_failed, filled(t.still_open), quiet);
    }
    if (!MoveFileExW(fresh.c_str(), target.c_str(), MOVEFILE_REPLACE_EXISTING)) {
      const std::wstring old = move_aside();
      const bool replaced = !old.empty() && MoveFileExW(fresh.c_str(), target.c_str(), 0);
      const DWORD error = GetLastError();
      if (!replaced) {
        DeleteFileW(fresh.c_str());
        if (!old.empty()) MoveFileExW(old.c_str(), target.c_str(), 0);
        SetLastError(error);
        return failure(t.install_failed, L"", quiet);
      }
      delete_later(old);
    }
  }
  if (!register_program() || (!update && ((start_menu && !make_shortcut(shortcut())) || (desktop && !make_shortcut(desktop_shortcut()))))) return failure(t.install_failed, L"", quiet);
  if (!quiet) start(target, L"", 0);
  return 0;
}

void delete_settings() {
  RegDeleteTreeW(HKEY_CURRENT_USER, settings_key().c_str());
  const std::wstring base = variable(L"LOCALAPPDATA") + L"\\" + wide(SETUP.app_id), packs = base + L"\\lang";
  WIN32_FIND_DATAW entry;
  const HANDLE search = FindFirstFileW((packs + L"\\*").c_str(), &entry);
  if (search != INVALID_HANDLE_VALUE) {
    do {
      if (!(entry.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY)) DeleteFileW((packs + L"\\" + entry.cFileName).c_str());
    } while (FindNextFileW(search, &entry));
    FindClose(search);
  }
  RemoveDirectoryW(packs.c_str());
  RemoveDirectoryW(base.c_str());
}

// An antivirus or the search indexer may be reading a shortcut at that moment, and Windows does not delete it then. Tries
// again for some seconds, so it is not left in the Start menu.
void delete_shortcut(const std::wstring& path) {
  for (int tries = 0; tries < 50 && !DeleteFileW(path.c_str()) && GetLastError() == ERROR_SHARING_VIOLATION; ++tries) Sleep(100);
}

int uninstall(bool quiet) {
  const Texts& t = texts();
  bool settings = false;
  if (!quiet) {
    const Question question = {filled(t.remove), t.remove_note, {{kDo, t.remove_button}, {IDCANCEL, t.cancel}}, 0, kDo, t.remove_settings};
    if (ask(question, &settings) != kDo) return kCancelled;
  }
  if (!close_program()) return failure(t.remove_failed, filled(t.still_open), quiet);
  const std::wstring moved = move_aside();
  if (moved.empty()) return failure(t.remove_failed, L"", quiet);
  DeleteFileW((program() + L".new").c_str());
  wchar_t system[MAX_PATH] = L"";
  GetSystemDirectoryW(system, MAX_PATH);
  SetCurrentDirectoryW(system);  // a folder in use cannot be removed
  RemoveDirectoryW(folder().c_str());  // only when empty: files of the user stay
  delete_later(moved);
  delete_shortcut(shortcut());
  delete_shortcut(desktop_shortcut());
  RegDeleteTreeW(HKEY_CURRENT_USER, uninstall_key().c_str());
  if (settings) delete_settings();
  return 0;
}

// The first install: the wizard. The language chosen there is the language of the app, installed or not.
int ask_wizard() {
#ifdef FORGE_SETUP_SCREENS
  // The screens save the language they choose, and ask for nothing else: the folder and the shortcuts are the usual ones.
  const SetupAnswer answer = run_setup_screens();
  if (answer == SetupAnswer::Cancel) return IDCANCEL;
  if (answer == SetupAnswer::JustOpen) return kJustOpen;
  return install(false, true, true) == 0 ? kInstalled : kNotInstalled;
#else
  Wizard wizard;
  wizard.name = display_name();
  wizard.folder_name = name();
  wizard.version = wide(SETUP.version);
  wizard.folder = folder();
  wizard.language = language();
  if (SETUP.language_count > 0) {
    const std::wstring wanted = chosen_language().empty() && SETUP.bundled[0] ? wide(SETUP.bundled) : language();
    int best = 0, score = 0;  // English unless the wanted language is there: the same tag, or the same language of another country
    for (int i = 0; i < SETUP.language_count; ++i) {
      const std::wstring tag = wide(SETUP.languages[i].tag);
      const int match = _wcsicmp(tag.c_str(), wanted.c_str()) == 0 ? 2 : tag.substr(0, tag.find(L'-')) == wanted.substr(0, wanted.find(L'-')) ? 1 : 0;
      if (match > score) best = i, score = match;
      wizard.languages.push_back({tag, wide(SETUP.languages[i].name)});
    }
    wizard.language = wizard.languages[static_cast<std::size_t>(best)].first;
  }
  const Wizard::Answer answer = run_wizard(wizard);
  if (answer == Wizard::Answer::Cancel) return IDCANCEL;
  g_language = wizard.language;
  if (SETUP.language_count > 0) {
    RegSetKeyValueW(HKEY_CURRENT_USER, settings_key().c_str(), L"language", REG_SZ, g_language.c_str(), static_cast<DWORD>((g_language.size() + 1) * sizeof(wchar_t)));
  }
  if (answer == Wizard::Answer::JustOpen) return kJustOpen;
  g_folder = wizard.folder;
  return install(false, wizard.start_menu, wizard.desktop) == 0 ? kInstalled : kNotInstalled;
#endif
}

// The question of a downloaded file when some version is installed: replace it, just open, or nothing.
int ask_install() {
  const Texts& t = texts();
  const std::wstring key = uninstall_key();
  unsigned long long installed = 0;
  wchar_t version[64] = L"";
  DWORD size = sizeof installed, length = sizeof version;
  const bool found = GetFileAttributesW(program().c_str()) != INVALID_FILE_ATTRIBUTES &&
                     RegGetValueW(HKEY_CURRENT_USER, key.c_str(), L"ForgeVersion", RRF_RT_REG_QWORD, nullptr, &installed, &size) == ERROR_SUCCESS &&
                     RegGetValueW(HKEY_CURRENT_USER, key.c_str(), L"DisplayVersion", RRF_RT_REG_SZ, nullptr, version, &length) == ERROR_SUCCESS;
  if (!found) return ask_wizard();
  const wchar_t *title = t.update, *note = t.versions, *button = t.update_button;
  int preferred = kDo;
  if (installed >= SETUP.number) {
    const bool same = installed == SETUP.number;
    title = same ? t.same : t.older, note = same ? t.same_note : t.versions, button = same ? t.same_button : t.older_button;
    preferred = kJustOpen;
  }
  return ask({filled(title), filled(note, version), {{kDo, button}, {kJustOpen, t.just_open}}, 0, preferred, nullptr});
}

}  // namespace

bool run_setup(int argc, char** argv, int& code) {
  if (argc == 1) {
    const std::wstring path = own_path();
    if (same_path(path.substr(path.rfind(L'\\') + 1), name() + L".exe")) return false;
    const int answer = ask_install();
    if (answer == kJustOpen) return false;
    code = answer == kDo ? install(false) : answer == kNotInstalled ? kFailed : 0;
    return true;
  }
  const bool quiet = argc == 3 && std::strcmp(argv[2], "--quiet") == 0;
  if (std::strcmp(argv[1], "--forge-install") == 0 && (argc == 2 || quiet)) code = install(quiet);
  else if (std::strcmp(argv[1], "--forge-uninstall") == 0 && (argc == 2 || quiet)) code = uninstall(quiet);
  else return false;
  return true;
}

}  // namespace forge_app

#include "win_setup.hpp"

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
constexpr wchar_t kUninstallKey[] = L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\";

// The questions, in the language of Windows. {} is the app; {old} and {new} are versions.
struct Texts {
  const wchar_t *install, *install_note, *install_button;
  const wchar_t *update, *versions, *update_button;
  const wchar_t *same, *same_note, *same_button;
  const wchar_t *older, *older_button;
  const wchar_t* just_open;
  const wchar_t *remove, *remove_note, *remove_settings, *remove_button, *cancel;
  const wchar_t *install_failed, *remove_failed, *still_open;
};
constexpr Texts kEnglish = {
    L"Install {}?", L"It is installed only for you and does not need an administrator.", L"Install",
    L"Update {}?", L"Installed version: {old}\nThis file: {new}", L"Update",
    L"{} is already installed", L"Version {new}", L"Install again",
    L"A newer {} is installed", L"Install the older version",
    L"Just open",
    L"Remove {}?", L"The program and its shortcut are removed from this account.", L"Also delete its settings and downloaded languages", L"Remove", L"Cancel",
    L"{} could not be installed", L"{} could not be removed", L"Close {} and try again.",
};
constexpr Texts kPortuguese = {
    L"Instalar {}?", L"A instalação é só para você e não precisa de administrador.", L"Instalar",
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

const Texts& texts() {
  const std::wstring chosen = variable(L"FORGE_LOCALE");
  const bool portuguese = chosen.empty() ? PRIMARYLANGID(GetUserDefaultUILanguage()) == LANG_PORTUGUESE : _wcsnicmp(chosen.c_str(), L"pt", 2) == 0;
  return portuguese ? kPortuguese : kEnglish;
}

std::wstring own_path() {
  std::wstring path(32768, L'\0');
  path.resize(GetModuleFileNameW(nullptr, path.data(), static_cast<DWORD>(path.size())));
  return path;
}

const std::wstring& name() {
  static const std::wstring value = wide(SETUP.name);
  return value;
}
std::wstring settings_key() { return L"Software\\" + wide(SETUP.app_id); }
std::wstring uninstall_key() { return kUninstallKey + wide(SETUP.app_id); }
std::wstring programs() { return variable(L"LOCALAPPDATA") + L"\\Programs"; }
std::wstring folder() { return programs() + L"\\" + name(); }
std::wstring program() { return folder() + L"\\" + name() + L".exe"; }
std::wstring shortcut() { return variable(L"APPDATA") + L"\\Microsoft\\Windows\\Start Menu\\Programs\\" + name() + L".lnk"; }

bool same_path(const std::wstring& a, const std::wstring& b) { return CompareStringOrdinal(a.c_str(), -1, b.c_str(), -1, TRUE) == CSTR_EQUAL; }

std::wstring filled(std::wstring text, const std::wstring& old_version = L"") {
  const auto put = [&text](const wchar_t* mark, const std::wstring& value) {
    const std::size_t at = text.find(mark);
    if (at != std::wstring::npos) text.replace(at, std::wcslen(mark), value);
  };
  put(L"{}", name());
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
  config.dwCommonButtons = question.common;
  config.pszWindowTitle = name().c_str();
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

bool make_shortcut() {
  const bool com = SUCCEEDED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED));
  IShellLinkW* link = nullptr;
  bool ok = false;
  if (SUCCEEDED(CoCreateInstance(CLSID_ShellLink, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&link)))) {
    link->SetPath(program().c_str());
    link->SetWorkingDirectory(folder().c_str());
    IPersistFile* file = nullptr;
    if (SUCCEEDED(link->QueryInterface(IID_PPV_ARGS(&file)))) {
      ok = SUCCEEDED(file->Save(shortcut().c_str(), TRUE));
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
  return text(L"DisplayName", name()) && text(L"DisplayVersion", wide(SETUP.version)) && text(L"Publisher", name()) && text(L"DisplayIcon", program()) &&
         text(L"InstallLocation", folder()) && text(L"UninstallString", quoted + L" --forge-uninstall") &&
         text(L"QuietUninstallString", quoted + L" --forge-uninstall --quiet");
}

int install(bool quiet) {
  const Texts& t = texts();
  if (variable(L"LOCALAPPDATA").empty() || variable(L"APPDATA").empty()) return SetLastError(ERROR_PATH_NOT_FOUND), failure(t.install_failed, L"", quiet);
  const std::wstring target = program(), fresh = target + L".new";
  if (!same_path(own_path(), target)) {
    CreateDirectoryW(programs().c_str(), nullptr);
    CreateDirectoryW(folder().c_str(), nullptr);
    if (!write_self(fresh)) return failure(t.install_failed, L"", quiet);
    bool replaced = false;
    if (close_program()) {
      // A command of the app may still be running, or an antivirus reading the file.
      for (int tries = 0; tries < 50 && !replaced; ++tries) {
        if (tries > 0) Sleep(100);
        replaced = MoveFileExW(fresh.c_str(), target.c_str(), MOVEFILE_REPLACE_EXISTING) != FALSE;
      }
    }
    if (!replaced) {
      DeleteFileW(fresh.c_str());
      RemoveDirectoryW(folder().c_str());  // only when empty
      return failure(t.install_failed, filled(t.still_open), quiet);
    }
  }
  if (!register_program() || !make_shortcut()) return failure(t.install_failed, L"", quiet);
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

// A running program cannot delete its own file, but it can move it: the folder is free at once, and a command of Windows
// deletes the moved file when this program has ended. Its path goes in a variable, so no character of it needs quoting.
bool remove_program() {
  const std::wstring file = name() + L"-uninstall-" + std::to_wstring(GetCurrentProcessId()) + L".exe";
  wchar_t temporary[MAX_PATH + 1] = L"", system[MAX_PATH] = L"";
  GetTempPathW(MAX_PATH + 1, temporary);
  GetSystemDirectoryW(system, MAX_PATH);
  std::wstring moved = temporary + file;
  if (!MoveFileExW(program().c_str(), moved.c_str(), 0)) {
    moved = programs() + L"\\" + file;  // the temporary folder is on another drive
    if (!MoveFileExW(program().c_str(), moved.c_str(), 0)) return false;
  }
  SetCurrentDirectoryW(system);
  DeleteFileW((program() + L".new").c_str());
  RemoveDirectoryW(folder().c_str());  // only when empty: files of the user stay
  SetEnvironmentVariableW(L"FORGE_REMOVE", moved.c_str());
  start(std::wstring(system) + L"\\cmd.exe", L" /d /c for /l %i in (1,1,30) do if exist \"%FORGE_REMOVE%\" (ping -n 2 127.0.0.1 >nul & del /f /q \"%FORGE_REMOVE%\")", CREATE_NO_WINDOW);
  return true;
}

int uninstall(bool quiet) {
  const Texts& t = texts();
  bool settings = false;
  if (!quiet) {
    const Question question = {filled(t.remove), t.remove_note, {{kDo, t.remove_button}, {IDCANCEL, t.cancel}}, 0, kDo, t.remove_settings};
    if (ask(question, &settings) != kDo) return kCancelled;
  }
  if (!close_program()) return failure(t.remove_failed, filled(t.still_open), quiet);
  if (!remove_program()) return failure(t.remove_failed, L"", quiet);
  DeleteFileW(shortcut().c_str());
  RegDeleteTreeW(HKEY_CURRENT_USER, uninstall_key().c_str());
  if (settings) delete_settings();
  return 0;
}

// The question of a downloaded file: install (or update), just open, or nothing.
int ask_install() {
  const Texts& t = texts();
  const std::wstring key = uninstall_key();
  unsigned long long installed = 0;
  wchar_t version[64] = L"";
  DWORD size = sizeof installed, length = sizeof version;
  const bool found = GetFileAttributesW(program().c_str()) != INVALID_FILE_ATTRIBUTES &&
                     RegGetValueW(HKEY_CURRENT_USER, key.c_str(), L"ForgeVersion", RRF_RT_REG_QWORD, nullptr, &installed, &size) == ERROR_SUCCESS &&
                     RegGetValueW(HKEY_CURRENT_USER, key.c_str(), L"DisplayVersion", RRF_RT_REG_SZ, nullptr, version, &length) == ERROR_SUCCESS;
  const wchar_t *title = t.install, *note = t.install_note, *button = t.install_button;
  int preferred = kDo;
  if (found && installed < SETUP.number) {
    title = t.update, note = t.versions, button = t.update_button;
  } else if (found) {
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
    code = answer == kDo ? install(false) : 0;
    return true;
  }
  const bool quiet = argc == 3 && std::strcmp(argv[2], "--quiet") == 0;
  if (std::strcmp(argv[1], "--forge-install") == 0 && (argc == 2 || quiet)) code = install(quiet);
  else if (std::strcmp(argv[1], "--forge-uninstall") == 0 && (argc == 2 || quiet)) code = uninstall(quiet);
  else return false;
  return true;
}

}  // namespace forge_app

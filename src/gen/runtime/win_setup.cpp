#include "win_setup.hpp"

#include "win_wizard.hpp"
#ifdef FORGE_INSTALL_SCREENS
#include "win_install.hpp"
#endif

#include <windows.h>

#include <commctrl.h>
#include <objbase.h>
#include <shellapi.h>
#include <shlobj.h>
#ifdef FORGE_FIREWALL
#include <netfw.h>
#include <oleauto.h>
#endif

#include <cstdio>
#include <cstring>
#include <string>
#include <vector>

namespace forge_app {

void use_parent_console();  // win_console.cpp

namespace {
#ifdef FORGE_INSTALL_SCREENS
constexpr wchar_t kScreensProperty[] = L"forge-setup";  // of the window of the screens
#endif

constexpr int kFailed = 1, kCancelled = 2;  // exit codes
constexpr int kDo = 101, kJustOpen = 102;   // buttons
constexpr int kInstalled = 201, kNotInstalled = 202;  // what the wizard did
#ifdef FORGE_PER_USER_INSTALL
constexpr int kOnlyMe = 103;  // a button
#endif
constexpr DWORD kStillOpen = ERROR_BUSY, kOtherInstaller = ERROR_PRODUCT_VERSION;  // why a step failed
constexpr wchar_t kUninstallKey[] = L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\";

// The questions, in the language of Windows. {} is the app; {old} and {new} are versions.
struct Texts {
  const wchar_t *update, *versions, *update_button;
  const wchar_t *same, *same_note, *same_button;
  const wchar_t *older, *older_button;
  const wchar_t* just_open;
  const wchar_t *remove, *remove_note, *remove_settings, *remove_button, *cancel;
  const wchar_t *install_failed, *remove_failed, *still_open;
  const wchar_t *remove_note_all, *other_installer, *needs_admin, *installed_for_all;
#ifdef FORGE_SETUP_SCREENS
  const wchar_t *install, *install_button, *not_installed, *run_without;
#ifdef FORGE_PER_USER_INSTALL
  const wchar_t* only_me;
#endif
#endif
#ifdef FORGE_INSTALL_SCREENS
  const wchar_t *folder_of_all, *folder_of_one;
#endif
};
constexpr Texts kEnglish = {
    L"Update {}?", L"Installed version: {old}\nThis file: {new}", L"Update",
    L"{} is already installed", L"Version {new}", L"Install again",
    L"A newer {} is installed", L"Install the older version",
    L"Just open",
    L"Remove {}?", L"The program and its shortcut are removed from this account.", L"Also delete its settings and downloaded languages", L"Remove", L"Cancel",
    L"{} could not be installed", L"{} could not be removed", L"Close {} and try again.",
    L"The program and its shortcuts are removed for all users of this computer.", L"{} was already installed by another installer. Remove it first, or update it with that one.",
    L"This needs an administrator: {} is installed for all users of the computer.", L"{} is already installed for all users.",
#ifdef FORGE_SETUP_SCREENS
    L"Install {}?", L"Install", L"{} was not installed", L"Run without installing",
#ifdef FORGE_PER_USER_INSTALL
    L"Install only for me",
#endif
#endif
#ifdef FORGE_INSTALL_SCREENS
    L"Choose a new folder directly in Program Files for {}: this one cannot be used when it is installed for all users.", L"This folder cannot be used for {}. Choose a folder of a drive, with a full path.",
#endif
};
constexpr Texts kPortuguese = {
    L"Atualizar {}?", L"Versão instalada: {old}\nEste arquivo: {new}", L"Atualizar",
    L"{} já está instalado", L"Versão {new}", L"Instalar de novo",
    L"Há uma versão mais nova de {} instalada", L"Instalar a versão antiga",
    L"Só abrir",
    L"Remover {}?", L"O programa e o atalho são removidos desta conta.", L"Apagar também as configurações e os idiomas baixados", L"Remover", L"Cancelar",
    L"Não foi possível instalar {}", L"Não foi possível remover {}", L"Feche {} e tente de novo.",
    L"O programa e os atalhos são removidos para todos os usuários deste computador.", L"{} já foi instalado por outro instalador. Remova antes, ou atualize por ele.",
    L"É preciso um administrador: o {} é instalado para todos os usuários do computador.", L"{} já está instalado para todos os usuários.",
#ifdef FORGE_SETUP_SCREENS
    L"Instalar o {}?", L"Instalar", L"O {} não foi instalado", L"Executar sem instalar",
#ifdef FORGE_PER_USER_INSTALL
    L"Instalar só para mim",
#endif
#endif
#ifdef FORGE_INSTALL_SCREENS
    L"Escolha uma pasta nova direto em Arquivos de Programas para {}: esta não pode ser usada na instalação para todos os usuários.", L"Esta pasta não pode ser usada para {}. Escolha uma pasta de um disco, com o caminho completo.",
#endif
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
#ifdef FORGE_FIREWALL
int g_firewall = -1;  // what the person answered about the exception in the firewall: 1 yes, 0 no, -1 not asked
constexpr wchar_t kDeclined[] = L"ForgeNoFirewall";  // in the entry of the installation, which its updates keep
#endif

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
// What is installed for all users is in Program Files and HKEY_LOCAL_MACHINE; what is for one account, in its own folders.
bool g_all_users = false;
std::wstring g_folder;  // where the program is or goes, for that scope

void set_scope(bool all_users) {
  g_all_users = all_users;
  g_folder.clear();
}
HKEY hive() { return g_all_users ? HKEY_LOCAL_MACHINE : HKEY_CURRENT_USER; }

// Not the environment variables: an elevated step does not take places from them.
std::wstring known(REFKNOWNFOLDERID id) {
  PWSTR path = nullptr;
  std::wstring out;
  if (SUCCEEDED(SHGetKnownFolderPath(id, 0, nullptr, &path))) out = path;
  CoTaskMemFree(path);
  return out;
}

std::wstring settings_key() { return L"Software\\" + wide(SETUP.app_id); }
std::wstring uninstall_key() { return kUninstallKey + wide(SETUP.app_id); }
std::wstring programs() { return g_all_users ? known(FOLDERID_ProgramFiles) : variable(L"LOCALAPPDATA") + L"\\Programs"; }
std::wstring registered(const wchar_t* value) {
  wchar_t text[1024] = L"";
  DWORD size = sizeof text;
  return RegGetValueW(hive(), uninstall_key().c_str(), value, RRF_RT_REG_SZ, nullptr, text, &size) == ERROR_SUCCESS ? text : L"";
}
bool exists(const std::wstring& path) { return GetFileAttributesW(path.c_str()) != INVALID_FILE_ATTRIBUTES; }

const std::wstring& folder() {
  if (g_folder.empty()) {
    g_folder = registered(L"InstallLocation");
    if (!exists(g_folder + L"\\" + name() + L".exe")) g_folder.clear();  // the user deleted it
  }
  if (g_folder.empty()) g_folder = programs() + L"\\" + name();
  return g_folder;
}
std::wstring program() { return folder() + L"\\" + name() + L".exe"; }
std::wstring shortcut() {
  const std::wstring menu = g_all_users ? known(FOLDERID_CommonPrograms) : variable(L"APPDATA") + L"\\Microsoft\\Windows\\Start Menu\\Programs";
  return menu + L"\\" + display_name() + L".lnk";
}
std::wstring desktop_shortcut() { return known(g_all_users ? FOLDERID_PublicDesktop : FOLDERID_Desktop) + L"\\" + display_name() + L".lnk"; }

// Installed in that scope, which becomes the current one.
bool installed(bool all_users) {
  set_scope(all_users);
  return !registered(L"InstallLocation").empty() && exists(program());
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
  int shield = 0;  // the button that asks for an administrator
};

HRESULT CALLBACK show_shield(HWND dialog, UINT message, WPARAM, LPARAM, LONG_PTR button) {
  if (message == TDN_CREATED) SendMessageW(dialog, TDM_SET_BUTTON_ELEVATION_REQUIRED_STATE, static_cast<WPARAM>(button), TRUE);
  return S_OK;
}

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
  if (question.shield) config.pfCallback = show_shield, config.lpCallbackData = question.shield;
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
  const HANDLE from = CreateFileW(own_path().c_str(), GENERIC_READ, FILE_SHARE_READ | (g_all_users ? 0 : FILE_SHARE_DELETE), nullptr, OPEN_EXISTING, 0, nullptr);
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

// Keeps the downloaded file as it is while the setup runs: nobody can write, rename or delete it, so the elevated step
// reads what the user opened. Held until the program ends. False when it cannot be held.
bool hold_self() {
  static HANDLE held = INVALID_HANDLE_VALUE;
  // Something may be writing or moving it for a moment, such as an antivirus.
  for (int tries = 0; held == INVALID_HANDLE_VALUE && tries < 20; ++tries) {
    held = CreateFileW(own_path().c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING, 0, nullptr);
    if (held == INVALID_HANDLE_VALUE && GetLastError() != ERROR_SHARING_VIOLATION) break;
    if (held == INVALID_HANDLE_VALUE) Sleep(100);
  }
  return held != INVALID_HANDLE_VALUE;
}

bool start(const std::wstring& path, const std::wstring& arguments, DWORD flags, HANDLE token = nullptr) {
  std::wstring command = L"\"" + path + L"\"" + arguments;
  STARTUPINFOW startup = {};
  startup.cb = sizeof(startup);
  PROCESS_INFORMATION process = {};
  // Not in the folder of the caller: a folder in use cannot be removed.
  const std::wstring from = path.substr(0, path.rfind(L'\\'));
  const BOOL started = token ? CreateProcessWithTokenW(token, 0, path.c_str(), command.data(), flags, nullptr, from.c_str(), &startup, &process)
                             : CreateProcessW(path.c_str(), command.data(), nullptr, nullptr, FALSE, flags, nullptr, from.c_str(), &startup, &process);
  if (!started) return false;
  AllowSetForegroundWindow(process.dwProcessId);
  CloseHandle(process.hThread);
  CloseHandle(process.hProcess);
  return true;
}

TOKEN_ELEVATION_TYPE elevation_type() {
  HANDLE token = nullptr;
  TOKEN_ELEVATION_TYPE type = TokenElevationTypeDefault;
  DWORD size = 0;
  if (OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token)) {
    GetTokenInformation(token, TokenElevationType, &type, sizeof type, &size);
    CloseHandle(token);
  }
  return type;
}
// An account that Windows can elevate with a yes; the others need the password of an administrator.
bool administrator() { return elevation_type() != TokenElevationTypeDefault || IsUserAnAdmin(); }

// Opens the installed app, never elevated: a setup that somebody ran as administrator starts it as the desktop does.
void start_app() {
  if (elevation_type() != TokenElevationTypeFull) {
    start(program(), L"", 0);
    return;
  }
  DWORD id = 0;
  GetWindowThreadProcessId(GetShellWindow(), &id);
  const HANDLE shell = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, id);
  HANDLE token = nullptr, copy = nullptr;
  if (shell && OpenProcessToken(shell, TOKEN_DUPLICATE, &token) &&
      DuplicateTokenEx(token, TOKEN_QUERY | TOKEN_ASSIGN_PRIMARY | TOKEN_DUPLICATE | TOKEN_ADJUST_DEFAULT | TOKEN_ADJUST_SESSIONID, nullptr, SecurityImpersonation, TokenPrimary, &copy)) {
    start(program(), L"", 0, copy);
    CloseHandle(copy);
  }
  if (token) CloseHandle(token);
  if (shell) CloseHandle(shell);
}

// Runs this program as an administrator, which Windows asks for, and waits for it. Its exit code is 0 or why it failed.
DWORD run_elevated(const std::wstring& arguments, HWND owner) {
  const bool com = SUCCEEDED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED));
  wchar_t system[MAX_PATH] = L"";
  GetSystemDirectoryW(system, MAX_PATH);
  const std::wstring path = own_path();
  SHELLEXECUTEINFOW run = {};
  run.cbSize = sizeof run;
  run.fMask = SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI | SEE_MASK_NOZONECHECKS;
  run.hwnd = owner;
  run.lpVerb = L"runas";
  run.lpFile = path.c_str();
  run.lpParameters = arguments.c_str();
  run.lpDirectory = system;
  run.nShow = SW_SHOWNORMAL;
  DWORD code = ERROR_INSTALL_FAILURE;
  if (!ShellExecuteExW(&run)) {
    // It did not start: nobody allowed it (declined, a policy, the question ended some other way), unless the elevated
    // account cannot reach the file, as on a network drive of this one.
    const DWORD why = GetLastError();
    code = why == ERROR_FILE_NOT_FOUND || why == ERROR_PATH_NOT_FOUND || why == ERROR_BAD_NETPATH ? why : ERROR_CANCELLED;
  } else if (run.hProcess) {
    while (MsgWaitForMultipleObjects(1, &run.hProcess, FALSE, INFINITE, QS_ALLINPUT) == WAIT_OBJECT_0 + 1) {
      MSG message;
      while (PeekMessageW(&message, nullptr, 0, 0, PM_REMOVE)) DispatchMessageW(&message);
    }
    GetExitCodeProcess(run.hProcess, &code);
    CloseHandle(run.hProcess);
  }
  if (com) CoUninitialize();
  return code;
}
// No administrator came: the question was declined, or the step started without one.
bool refused(DWORD code) { return code == ERROR_CANCELLED || code == ERROR_ELEVATION_REQUIRED; }

// Asks the open windows of the installed program to close, as their X does, and waits for them. It never kills one.
BOOL CALLBACK close_window(HWND window, LPARAM data) {
  wchar_t type[32] = L"";
  GetClassNameW(window, type, 32);
  if (std::wcscmp(type, L"forge-window") != 0) return TRUE;
#ifdef FORGE_INSTALL_SCREENS
  if (GetPropW(window, kScreensProperty)) return TRUE;  // the screens that are removing it
#endif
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
    return RegSetKeyValueW(hive(), key.c_str(), value, REG_SZ, data.c_str(), static_cast<DWORD>((data.size() + 1) * sizeof(wchar_t))) == ERROR_SUCCESS;
  };
  const auto number = [&key](const wchar_t* value, DWORD data) { RegSetKeyValueW(hive(), key.c_str(), value, REG_DWORD, &data, sizeof data); };
  WIN32_FILE_ATTRIBUTE_DATA file = {};
  GetFileAttributesExW(program().c_str(), GetFileExInfoStandard, &file);
  number(L"EstimatedSize", (file.nFileSizeLow + 1023) / 1024);
  number(L"NoModify", 1);
  number(L"NoRepair", 1);
  RegSetKeyValueW(hive(), key.c_str(), L"ForgeVersion", REG_QWORD, &SETUP.number, sizeof SETUP.number);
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
  // For all users it stays in the folder, which only an administrator writes: the elevated cleanup trusts no other.
  const std::wstring first = g_all_users ? folder() + L"\\" : std::wstring(temporary);
  for (const std::wstring& moved : {first + file, folder() + L"\\" + file}) {  // the second when the first is on another drive
    if (MoveFileExW(program().c_str(), moved.c_str(), 0)) return moved;
  }
  return L"";
}

#ifdef FORGE_INSTALL_SCREENS
#define FORGE_DELETE_TRIES L"3600"  // the screen that says it was removed may stay open: about an hour
#else
#define FORGE_DELETE_TRIES L"60"
#endif
// A command of Windows deletes the file when it is free, and the folder if it is empty. The paths go in variables, so no
// character of them needs quoting.
void delete_later(const std::wstring& file) {
  wchar_t system[MAX_PATH] = L"";
  GetSystemDirectoryW(system, MAX_PATH);
  SetEnvironmentVariableW(L"FORGE_REMOVE", file.c_str());
  SetEnvironmentVariableW(L"FORGE_FOLDER", folder().c_str());
  start(std::wstring(system) + L"\\cmd.exe", L" /d /c for /l %i in (1,1," FORGE_DELETE_TRIES L") do if exist \"%FORGE_REMOVE%\" (ping -n 2 127.0.0.1 >nul & del /f /q \"%FORGE_REMOVE%\" & rd \"%FORGE_FOLDER%\" 2>nul)", CREATE_NO_WINDOW);
}

#ifdef FORGE_FIREWALL
// The inbound rule of the app, named after its id. An update leaves one that is there as the user has it.
void firewall_rule(bool wanted) {
  const bool com = SUCCEEDED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED));
  INetFwPolicy2* policy = nullptr;
  INetFwRules* rules = nullptr;
  if (SUCCEEDED(CoCreateInstance(__uuidof(NetFwPolicy2), nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&policy))) && SUCCEEDED(policy->get_Rules(&rules))) {
    const BSTR id = SysAllocString(wide(SETUP.app_id).c_str());
    INetFwRule* rule = nullptr;
    if (!wanted) {
      rules->Remove(id);
    } else if (FAILED(rules->Item(id, &rule)) && SUCCEEDED(CoCreateInstance(__uuidof(NetFwRule), nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&rule)))) {
      const BSTR title = SysAllocString(display_name().c_str()), path = SysAllocString(program().c_str());
      rule->put_Name(id);
      rule->put_Description(title);
      rule->put_ApplicationName(path);
      rule->put_Direction(NET_FW_RULE_DIR_IN);
      rule->put_Action(NET_FW_ACTION_ALLOW);
      rule->put_Profiles(NET_FW_PROFILE2_ALL);
      rule->put_Enabled(VARIANT_TRUE);
      rules->Add(rule);
      SysFreeString(title);
      SysFreeString(path);
    }
    if (rule) rule->Release();
    SysFreeString(id);
  }
  if (rules) rules->Release();
  if (policy) policy->Release();
  if (com) CoUninitialize();
}

// After an installation for all users: the rule, unless the person declined it, now or when it was asked before.
void apply_firewall() {
  if (g_firewall == 0) {
    const DWORD yes = 1;
    RegSetKeyValueW(hive(), uninstall_key().c_str(), kDeclined, REG_DWORD, &yes, sizeof yes);
    firewall_rule(false);
    return;
  }
  if (g_firewall == 1) RegDeleteKeyValueW(hive(), uninstall_key().c_str(), kDeclined);
  if (RegGetValueW(hive(), uninstall_key().c_str(), kDeclined, RRF_RT_REG_DWORD, nullptr, nullptr, nullptr) != ERROR_SUCCESS) firewall_rule(true);
}
#endif

// An antivirus or the search indexer may be reading a shortcut at that moment, and Windows does not delete it then. Tries
// again for some seconds, so it is not left in the Start menu.
void delete_shortcut(const std::wstring& path) {
  for (int tries = 0; tries < 50 && !DeleteFileW(path.c_str()) && GetLastError() == ERROR_SHARING_VIOLATION; ++tries) Sleep(100);
}

DWORD last_error() { return GetLastError() ? GetLastError() : ERROR_INSTALL_FAILURE; }

// Puts the program in its folder, in the list of apps and among the shortcuts of the scope. 0, or why not. A first
// install that fails leaves nothing.
DWORD put(bool start_menu, bool desktop) {
  if (g_all_users && !IsUserAnAdmin()) return ERROR_ELEVATION_REQUIRED;
  if (!g_all_users && (variable(L"LOCALAPPDATA").empty() || variable(L"APPDATA").empty())) return ERROR_PATH_NOT_FOUND;
  const std::wstring target = program(), fresh = target + L".new";
  const bool ours = !registered(L"InstallLocation").empty(), present = exists(target);
  if (g_all_users && present && !ours) return kOtherInstaller;  // the .msi uses the same folder
  const bool update = ours && present, copy = !same_path(own_path(), target);
  if (copy) {
    SHCreateDirectoryExW(nullptr, folder().c_str(), nullptr);
    if (!write_self(fresh)) {
      const DWORD error = last_error();
      RemoveDirectoryW(folder().c_str());  // only when empty: a first install leaves nothing
      return error;
    }
    if (!close_program()) {
      DeleteFileW(fresh.c_str());
      RemoveDirectoryW(folder().c_str());
      return kStillOpen;
    }
    if (!MoveFileExW(fresh.c_str(), target.c_str(), MOVEFILE_REPLACE_EXISTING)) {
      const std::wstring old = move_aside();
      const bool replaced = !old.empty() && MoveFileExW(fresh.c_str(), target.c_str(), 0);
      const DWORD error = last_error();
      if (!replaced) {
        DeleteFileW(fresh.c_str());
        if (!old.empty()) MoveFileExW(old.c_str(), target.c_str(), 0);
        return error;
      }
      delete_later(old);
    }
  }
  // An update leaves the shortcuts as the user has them.
  if (!register_program() || (!update && ((start_menu && !make_shortcut(shortcut())) || (desktop && !make_shortcut(desktop_shortcut()))))) {
    const DWORD error = last_error();
    if (!update && copy) {
      delete_shortcut(shortcut());
      delete_shortcut(desktop_shortcut());
      RegDeleteTreeW(hive(), uninstall_key().c_str());
      DeleteFileW(target.c_str());
      RemoveDirectoryW(folder().c_str());
    }
    return error;
  }
#ifdef FORGE_FIREWALL
  if (g_all_users) apply_firewall();
#endif
  return 0;
}

std::wstring reason(DWORD code) {
  const Texts& t = texts();
  if (code == kStillOpen) return filled(t.still_open);
  if (code == kOtherInstaller) return filled(t.other_installer);
  if (code == ERROR_ELEVATION_REQUIRED) return filled(t.needs_admin);
  wchar_t message[512] = L"";
  FormatMessageW(FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS, nullptr, code, 0, message, 512, nullptr);
  return message;
}

#ifdef FORGE_INSTALL_SCREENS
std::wstring folder_words();  // below
#endif
// The elevated step for all users, from a window or a question: 0, or why not.
DWORD install_for_all(bool start_menu, bool desktop, HWND owner) {
  if (!hold_self()) return last_error();
  std::wstring words = std::wstring(L"--forge-elevated install") + (start_menu ? L" --start-menu" : L"") + (desktop ? L" --desktop" : L"");
#ifdef FORGE_FIREWALL
  if (g_firewall >= 0) words += g_firewall ? L" --firewall" : L" --no-firewall";
#endif
#ifdef FORGE_INSTALL_SCREENS
  words += folder_words();
#endif
  return run_elevated(words, owner);
}

// --forge-install, in the current scope.
int install(bool quiet) {
  const Texts& t = texts();
  hold_self();
  const DWORD code = g_all_users && !quiet ? install_for_all(true, false, nullptr) : put(true, false);
  if (!quiet && refused(code)) return kCancelled;
  if (code != 0) return failure(t.install_failed, reason(code), quiet);
  if (!quiet) start_app();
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

// What the app wrote for this account while it ran (win_system.hpp): the start with Windows and the files and links it
// opens. Not for the elevated step, whose account may be another administrator's.
void delete_registrations() {
  const std::wstring id = wide(SETUP.app_id), prefix = id + L".";
  RegDeleteKeyValueW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Run", id.c_str());
  RegDeleteKeyValueW(HKEY_CURRENT_USER, L"Software\\RegisteredApplications", id.c_str());
  RegDeleteTreeW(HKEY_CURRENT_USER, (settings_key() + L"\\Capabilities").c_str());
  HKEY classes = nullptr;
  if (RegOpenKeyExW(HKEY_CURRENT_USER, L"Software\\Classes", 0, KEY_READ | DELETE, &classes) != ERROR_SUCCESS) return;
  // "<app id>.<what it opens>". With another dot it may be of an app whose id is longer: then only when it opens this
  // program, as the key of a scheme with a dot does.
  const auto named = [&prefix](const wchar_t* name, DWORD size) { return size > prefix.size() && same_path(std::wstring(name, prefix.size()), prefix); };
  const auto plain = [&prefix](const wchar_t* name) { return std::wcschr(name + prefix.size(), L'.') == nullptr; };
  const std::wstring quoted = L"\"" + program() + L"\"";
  std::vector<std::wstring> own;
  wchar_t key[256];
  for (DWORD i = 0, size = 256; RegEnumKeyExW(classes, i, key, &size, nullptr, nullptr, nullptr, nullptr) == ERROR_SUCCESS; ++i, size = 256) {
    if (named(key, size)) {
      wchar_t command[1024] = L"";
      DWORD length = sizeof command;
      RegGetValueW(classes, (std::wstring(key) + L"\\shell\\open\\command").c_str(), nullptr, RRF_RT_REG_SZ, nullptr, command, &length);
      if (plain(key) || same_path(std::wstring(command).substr(0, quoted.size()), quoted)) own.emplace_back(key);
    }
    if (key[0] != L'.') continue;
    // An extension, which has no dot of its own: the values that offer the app for it.
    HKEY offers = nullptr;
    if (RegOpenKeyExW(classes, (std::wstring(key) + L"\\OpenWithProgids").c_str(), 0, KEY_READ | KEY_SET_VALUE, &offers) != ERROR_SUCCESS) continue;
    std::vector<std::wstring> ours;
    wchar_t value[256];
    for (DWORD j = 0, length = 256; RegEnumValueW(offers, j, value, &length, nullptr, nullptr, nullptr, nullptr) == ERROR_SUCCESS; ++j, length = 256) {
      if (named(value, length) && plain(value)) ours.emplace_back(value);
    }
    for (const std::wstring& found : ours) RegDeleteValueW(offers, found.c_str());
    RegCloseKey(offers);
  }
  for (const std::wstring& found : own) RegDeleteTreeW(classes, found.c_str());
  RegCloseKey(classes);
}

// Takes away what put() made. 0, or why not.
DWORD remove_program() {
  if (g_all_users && !IsUserAnAdmin()) return ERROR_ELEVATION_REQUIRED;
  if (!close_program()) return kStillOpen;
  const std::wstring moved = move_aside();
  if (moved.empty()) return last_error();
  DeleteFileW((program() + L".new").c_str());
  wchar_t system[MAX_PATH] = L"";
  GetSystemDirectoryW(system, MAX_PATH);
  SetCurrentDirectoryW(system);  // a folder in use cannot be removed
  RemoveDirectoryW(folder().c_str());  // only when empty: files of the user stay
  delete_later(moved);
  delete_shortcut(shortcut());
  delete_shortcut(desktop_shortcut());
  RegDeleteTreeW(hive(), uninstall_key().c_str());
#ifdef FORGE_FIREWALL
  if (g_all_users) firewall_rule(false);
#endif
  return 0;
}

#ifdef FORGE_INSTALL_SCREENS
int ask_screens(Situation situation, const std::wstring& version);  // win_install_impl.hpp
void delete_quick_launch();
#endif
int uninstall(bool quiet) {
  const Texts& t = texts();
  // The installation that this program belongs to; a downloaded file takes the one of this account first.
  const bool for_all = installed(true) && same_path(own_path(), program());
  const bool for_me = !for_all && installed(false);
  set_scope(for_all || (!for_me && installed(true)));
#ifdef FORGE_INSTALL_SCREENS
  if (!quiet && (SETUP_SITUATIONS & (1u << static_cast<int>(Situation::Remove)))) {
    folder();  // read while the entry is there
    return ask_screens(Situation::Remove, registered(L"DisplayVersion")) == kInstalled ? 0 : kCancelled;
  }
#endif
  bool settings = false;
  if (!quiet) {
    const Question question = {filled(t.remove), g_all_users ? t.remove_note_all : t.remove_note, {{kDo, t.remove_button}, {IDCANCEL, t.cancel}}, 0, kDo, t.remove_settings, g_all_users ? kDo : 0};
    if (ask(question, &settings) != kDo) return kCancelled;
  }
  DWORD code = 0;
  if (g_all_users && !quiet) {
    wchar_t system[MAX_PATH] = L"";
    GetSystemDirectoryW(system, MAX_PATH);
    SetCurrentDirectoryW(system);
    code = run_elevated(L"--forge-elevated uninstall", nullptr);
    if (refused(code)) return kCancelled;
  } else {
    code = remove_program();
  }
  if (code != 0) return failure(t.remove_failed, reason(code), quiet);
  delete_registrations();
#ifdef FORGE_INSTALL_SCREENS
  delete_quick_launch();
#endif
  if (settings) delete_settings();
  return 0;
}

void save_language() {
  if (SETUP.language_count > 0 && !g_language.empty()) {
    RegSetKeyValueW(HKEY_CURRENT_USER, settings_key().c_str(), L"language", REG_SZ, g_language.c_str(), static_cast<DWORD>((g_language.size() + 1) * sizeof(wchar_t)));
  }
}

#ifdef FORGE_INSTALL_SCREENS
}  // namespace
}  // namespace forge_app
#include "win_install_impl.hpp"
namespace forge_app {
namespace {

#endif
// Installs for this account from a window: the scope that needs no administrator.
[[maybe_unused]] int install_for_me(bool start_menu, bool desktop) {
  set_scope(false);
  const DWORD code = put(start_menu, desktop);
  if (code != 0) return failure(texts().install_failed, reason(code), false), kNotInstalled;
  save_language();
  start_app();
  return kInstalled;
}

#ifndef FORGE_SETUP_SCREENS
// The Install button of the wizard. False: it stays, and says why.
bool install_from_wizard(Wizard& wizard, HWND owner) {
  g_language = wizard.language;
#ifdef FORGE_FIREWALL
  g_firewall = wizard.firewall;
#endif
  const DWORD code = install_for_all(wizard.start_menu, wizard.desktop, owner);
  wizard.refusal = code == 0 || refused(code) ? L"" : reason(code);
  return code == 0;
}
#endif

// The first install: the wizard. The language chosen there is the language of the app once it is installed.
int ask_wizard() {
  set_scope(true);
  hold_self();
#ifdef FORGE_SETUP_SCREENS
  // The screens save the language they choose, and ask for nothing else: the shortcuts are the usual ones.
#ifdef FORGE_INSTALL_SCREENS
  return ask_screens(Situation::Install, L"");  // they install it themselves
#else
  const SetupAnswer answer = run_setup_screens();
  if (answer == SetupAnswer::Cancel) return IDCANCEL;
  if (answer == SetupAnswer::JustOpen) return kJustOpen;
  [[maybe_unused]] const bool standard = !administrator();
#ifdef FORGE_STANDARD_RUN_ONLY
  if (standard) return kJustOpen;
#endif
  const Texts& t = texts();
  bool again = false;  // no administrator came
#ifdef FORGE_PER_USER_INSTALL
  bool question = standard;
#else
  bool question = false;
#endif
  for (;;) {
    if (question) {
      Question ways = {filled(again ? t.not_installed : t.install), again ? filled(t.needs_admin) : L"", {{kDo, t.install_button}}, 0, kDo, nullptr, kDo};
#ifdef FORGE_PER_USER_INSTALL
      if (standard) ways.buttons.push_back({kOnlyMe, t.only_me});
#endif
      ways.buttons.push_back({kJustOpen, t.run_without});
      const int way = ask(ways);
#ifdef FORGE_PER_USER_INSTALL
      if (way == kOnlyMe) return install_for_me(true, true);
#endif
      if (way != kDo) return way;
    }
    set_scope(true);
    const DWORD code = install_for_all(true, true, nullptr);
    if (code == 0) {
      start_app();
      return kInstalled;
    }
    if (!refused(code)) return failure(t.install_failed, reason(code), false), kNotInstalled;
    again = question = true;
  }
#endif
#else
  Wizard wizard;
  wizard.name = display_name();
  wizard.version = wide(SETUP.version);
  wizard.folder = folder();
#ifdef FORGE_PER_USER_INSTALL
  set_scope(false);
  wizard.own_folder = folder();
  set_scope(true);
#endif
  wizard.standard_user = !administrator();
  wizard.install = install_from_wizard;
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
  if (answer == Wizard::Answer::Run) {
    // Nothing is written: the app gets the language for this run only.
    if (SETUP.language_count > 0) _wputenv_s(L"FORGE_LOCALE_PREFERENCE", g_language.c_str());
    return kJustOpen;
  }
#ifdef FORGE_PER_USER_INSTALL
  if (answer == Wizard::Answer::InstallForMe) return install_for_me(wizard.start_menu, wizard.desktop);
#endif
  save_language();
  set_scope(true);
  start_app();
  return kInstalled;
#endif
}

// A downloaded file when some version is installed: replace it, just open, or nothing. Without one, the wizard.
int ask_install() {
  const Texts& t = texts();
  if (!installed(false) && !installed(true)) return ask_wizard();
  const std::wstring key = uninstall_key();
  unsigned long long number = 0;
  wchar_t version[64] = L"";
  DWORD size = sizeof number, length = sizeof version;
  if (RegGetValueW(hive(), key.c_str(), L"ForgeVersion", RRF_RT_REG_QWORD, nullptr, &number, &size) != ERROR_SUCCESS ||
      RegGetValueW(hive(), key.c_str(), L"DisplayVersion", RRF_RT_REG_SZ, nullptr, version, &length) != ERROR_SUCCESS) {
    return ask_wizard();
  }
#ifdef FORGE_STANDARD_RUN_ONLY
  if (g_all_users && !administrator()) return kJustOpen;  // they are only offered to run it
#endif
  hold_self();
#ifdef FORGE_INSTALL_SCREENS
  const Situation found = number < SETUP.number ? Situation::Update : number == SETUP.number ? Situation::Same : Situation::Older;
  if (SETUP_SITUATIONS & (1u << static_cast<int>(found))) {
    return ask_screens(found, version);
  }
#endif
  const wchar_t *title = t.update, *note = t.versions, *button = t.update_button;
  int preferred = kDo;
  if (number >= SETUP.number) {
    const bool same = number == SETUP.number;
    title = same ? t.same : t.older, note = same ? t.same_note : t.versions, button = same ? t.same_button : t.older_button;
    preferred = kJustOpen;
  }
  for (;;) {
    const int answer = ask({filled(title), filled(note, version), {{kDo, button}, {kJustOpen, t.just_open}}, 0, preferred, nullptr, g_all_users ? kDo : 0});
    if (answer != kDo) return answer;
    if (!g_all_users) {
      const DWORD code = put(false, false);
      if (code != 0) return failure(t.install_failed, reason(code), false), kNotInstalled;
    } else {
      const DWORD code = install_for_all(true, false, nullptr);
      if (refused(code)) continue;
      if (code != 0) return failure(t.install_failed, reason(code), false), kNotInstalled;
    }
    start_app();
    return kInstalled;
  }
}

#ifdef FORGE_INSTALL_SCREENS
std::wstring folder_words() { return g_relative.empty() ? L"" : L" --folder \"" + g_relative + L"\""; }

// The folder given to the elevated step, as Windows has it (argv may lose letters of it), checked here again.
bool elevated_folder(int at) {
  int count = 0;
  LPWSTR* words = CommandLineToArgvW(GetCommandLineW(), &count);
  const bool ok = words && at < count && own_folder_of_program_files(words[at]);
  if (ok) g_folder = programs() + L"\\" + words[at];
  LocalFree(words);
  return ok;
}

#endif
// The step that runs as an administrator. It does files, the registry of the computer, the shortcuts of everybody and the
// firewall, and shows nothing. It takes fixed words only: no path or text of whoever started it, except that screens
// which drive the installation may give one folder of Program Files (--folder), checked again here.
int elevated_step(int argc, char** argv) {
  SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32);
  set_scope(true);
  if (argc == 3 && std::strcmp(argv[2], "uninstall") == 0) return static_cast<int>(remove_program());
  if (argc < 3 || std::strcmp(argv[2], "install") != 0) return ERROR_INVALID_PARAMETER;
  bool start_menu = false, desktop = false;
  for (int i = 3; i < argc; ++i) {
    if (std::strcmp(argv[i], "--start-menu") == 0) start_menu = true;
    else if (std::strcmp(argv[i], "--desktop") == 0) desktop = true;
#ifdef FORGE_INSTALL_SCREENS
    else if (std::strcmp(argv[i], "--folder") == 0 && i + 1 < argc && elevated_folder(i + 1)) ++i;
#endif
#ifdef FORGE_FIREWALL
    else if (std::strcmp(argv[i], "--firewall") == 0) g_firewall = 1;
    else if (std::strcmp(argv[i], "--no-firewall") == 0) g_firewall = 0;
#endif
    else return ERROR_INVALID_PARAMETER;
  }
  return static_cast<int>(put(start_menu, desktop));
}

}  // namespace

bool run_setup(int argc, char** argv, int& code) {
  if (argc == 1) {
    const std::wstring path = own_path();
    if (same_path(path.substr(path.rfind(L'\\') + 1), name() + L".exe")) return false;
    const int answer = ask_install();
    if (answer == kJustOpen) return false;
    code = answer == kNotInstalled ? kFailed : 0;
    return true;
  }
  if (std::strcmp(argv[1], "--forge-elevated") == 0) {
    code = elevated_step(argc, argv);
    return true;
  }
  const bool installs = std::strcmp(argv[1], "--forge-install") == 0;
  if (!installs && std::strcmp(argv[1], "--forge-uninstall") != 0) return false;
  bool quiet = false;
  [[maybe_unused]] bool current_user = false;
  for (int i = 2; i < argc; ++i) {
    if (std::strcmp(argv[i], "--quiet") == 0 && !quiet) quiet = true;
#ifdef FORGE_PER_USER_INSTALL
    else if (installs && std::strcmp(argv[i], "--current-user") == 0) current_user = true;
#endif
    else return false;
  }
  if (!installs) {
    code = uninstall(quiet);
    return true;
  }
#ifdef FORGE_PER_USER_INSTALL
  if (current_user) {
    if (installed(true)) {
      code = failure(texts().install_failed, filled(texts().installed_for_all), quiet);
      return true;
    }
    set_scope(false);
    code = install(quiet);
    return true;
  }
#endif
  set_scope(!installed(false));  // what one account has is updated where it is; anything else is for all users
  // A script without an administrator, on a computer without the app, installs it for its account: quiet cannot ask.
  // Never beside an installation for all users, of this setup or of the .msi, which has no entry of its own.
  if (g_all_users && quiet && !IsUserAnAdmin() && registered(L"InstallLocation").empty() && !exists(program())) set_scope(false);
  code = install(quiet);
  return true;
}

}  // namespace forge_app

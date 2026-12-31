// The part of win_setup.cpp for screens that drive the installation (win_install.hpp). Included there, after what it
// uses, and only there.
#pragma once

#include "win_folder.hpp"

namespace forge_app {

const InstallScreens* g_install_screens = nullptr;

namespace {

Situation g_situation = Situation::Install;
bool g_busy = false, g_done = false;
std::wstring g_relative;  // the folder chosen for all users, from Program Files; empty: the usual one
std::wstring g_installed_version;

std::wstring default_folder(bool all_users) {
  return (all_users ? known(FOLDERID_ProgramFiles) : variable(L"LOCALAPPDATA") + L"\\Programs") + L"\\" + name();
}

// The rules of a chosen folder of Program Files, for the step that runs as an administrator, which checks them itself
// whatever the screens did. Only one folder directly in it that this step makes, or the one where the app is: a new
// folder there takes the permissions of Program Files, so nobody but an administrator can change what runs elevated to
// remove it; and removing it leaves nothing that would keep it from being chosen again.
bool own_folder_of_program_files(const std::wstring& relative) {
  if (!safe_relative(relative)) return false;
  const std::wstring base = known(FOLDERID_ProgramFiles), path = base + L"\\" + relative;
  if (base.empty() || path.size() + name().size() + 16 >= MAX_PATH) return false;
  const std::wstring installed = registered(L"InstallLocation");
  if (!installed.empty() && exists(installed + L"\\" + name() + L".exe")) return same_path(installed, path);
  return relative.find(L'\\') == std::wstring::npos && (same_path(path, default_folder(true)) || !exists(path));
}

// Takes the folder chosen on the screens into the current scope. False when it cannot be used.
bool take_folder(const std::wstring& chosen) {
  g_relative.clear();
  g_folder.clear();
  const std::wstring wanted = without_slash(chosen);
  // The usual one, also the one for all users shown before it was known that this is for one account.
  if (wanted.empty() || same_path(wanted, default_folder(true)) || same_path(wanted, default_folder(g_all_users))) return true;
  if (g_all_users) {
    std::wstring relative;
    if (!folder_under(known(FOLDERID_ProgramFiles), wanted, relative) || !own_folder_of_program_files(relative)) return false;
    g_relative = relative;
  } else if (!local_folder(wanted) || wanted.size() + name().size() + 16 >= MAX_PATH) {
    return false;
  }
  g_folder = wanted;
  return true;
}

std::wstring bad_folder_reason() {
  return filled(g_all_users ? texts().folder_of_all : texts().folder_of_one);
}

std::wstring quick_launch() { return variable(L"APPDATA") + L"\\Microsoft\\Internet Explorer\\Quick Launch"; }
std::wstring quick_shortcut() { return quick_launch() + L"\\" + display_name() + L".lnk"; }

std::string utf8_text(const std::wstring& text) {
  std::string out(static_cast<std::size_t>(WideCharToMultiByte(CP_UTF8, 0, text.c_str(), -1, nullptr, 0, nullptr, nullptr)), '\0');
  WideCharToMultiByte(CP_UTF8, 0, text.c_str(), -1, out.data(), static_cast<int>(out.size()), nullptr, nullptr);
  out.pop_back();
  return out;
}
void report(InstallState state, const std::wstring& why = L"") { g_install_screens->report(state, utf8_text(why)); }

// 0, or why not, is told to the screens; a refusal is not a failure.
void failed(DWORD code, const wchar_t* title) {
  report(refused(code) ? InstallState::Refused : InstallState::Failed, reason(code));
  if (!g_install_screens->shows_status && !refused(code)) failure(title, reason(code), false);
}

enum class Ended { Installed, Stayed, JustOpen };

Ended install_from_screens(HWND window) {
  const InstallChoices chosen = g_install_screens->choices();
  const Texts& t = texts();
  const bool first = g_situation == Situation::Install;
  if (first) {
    set_scope(true);
#ifdef FORGE_STANDARD_RUN_ONLY
    if (!administrator()) return Ended::JustOpen;
#endif
#ifdef FORGE_PER_USER_INSTALL
    if (!administrator()) {
      Question ways = {filled(t.install), L"", {{kDo, t.install_button}, {kOnlyMe, t.only_me}, {kJustOpen, t.run_without}}, 0, kDo, nullptr, kDo};
      const int way = ask(ways);
      if (way == kJustOpen) return Ended::JustOpen;
      if (way == kOnlyMe) set_scope(false);
      else if (way != kDo) return Ended::Stayed;
    }
#endif
    if (!take_folder(chosen.folder)) {
      report(InstallState::Failed, bad_folder_reason());
      if (!g_install_screens->shows_status) failure(t.install_failed, bad_folder_reason(), false);
      return Ended::Stayed;
    }
  }
  report(InstallState::Installing);
  UpdateWindow(window);
#ifdef FORGE_FIREWALL
  g_firewall = first ? chosen.firewall : -1;  // an update leaves the rule as it was answered
#endif
  const DWORD code = g_all_users ? install_for_all(chosen.start_menu, chosen.desktop, window) : put(chosen.start_menu, chosen.desktop);
  if (code != 0) {
    failed(code, t.install_failed);
    return Ended::Stayed;
  }
  g_done = true;
  // Quick Launch is of the person: made here, never by the step that runs as an administrator.
  if (first && chosen.quick_launch) {
    SHCreateDirectoryExW(nullptr, quick_launch().c_str(), nullptr);
    make_shortcut(quick_shortcut());
  }
  save_language();
  lstrcpynW(g_installed_program, program().c_str(), MAX_PATH);
  g_install_screens->apply(first);
  report(InstallState::Done);
  return Ended::Installed;
}

// The screens of a situation, which do its work themselves. kInstalled when they did, kJustOpen to run the program.
int ask_screens(Situation situation, const std::wstring& version) {
  g_situation = situation;
  g_installed_version = version;
  const SetupAnswer answer = run_setup_screens();
  if (g_done) {
    if (answer == SetupAnswer::Finish && situation != Situation::Remove) start_app();
    return kInstalled;
  }
  return answer == SetupAnswer::JustOpen ? kJustOpen : IDCANCEL;
}

void delete_quick_launch() { DeleteFileW(quick_shortcut().c_str()); }

}  // namespace

void install_window(HWND window) { SetPropW(window, kScreensProperty, reinterpret_cast<HANDLE>(1)); }
void install_closed(HWND window) { RemovePropW(window, kScreensProperty); }
int install_step(const unsigned char (&steps)[5]) { return steps[static_cast<int>(g_situation)]; }
bool install_busy() { return g_busy; }
bool install_done() { return g_done; }
bool install_needs_administrator() { return g_all_users && elevation_type() != TokenElevationTypeFull && !IsUserAnAdmin(); }
std::wstring install_folder_default() { return default_folder(true); }
std::string install_version() { return utf8_text(g_installed_version); }
std::string install_folder_picked(const std::string& picked) { return utf8_text(with_app_name(wide(picked.c_str()), name())); }

bool install_run(HWND window, bool finishing, bool& just_open) {
  just_open = false;
  if (g_busy) return false;
  if (g_situation == Situation::Remove) return finishing;
  if (!g_done) {
    g_busy = true;
    const Ended ended = install_from_screens(window);
    g_busy = false;
    if (ended == Ended::JustOpen) return just_open = true;
    if (ended != Ended::Installed) return false;
  }
  return finishing;
}

void install_remove(HWND window) {
  if (g_busy || g_done || g_situation != Situation::Remove) return;
  g_busy = true;
  const bool settings = g_install_screens->choices().delete_settings;
  folder();  // read while the entry is there: what delete_registrations() looks for names the program in it
  report(InstallState::Installing);
  UpdateWindow(window);
  DWORD code = 0;
  if (g_all_users) {
    wchar_t system[MAX_PATH] = L"";
    GetSystemDirectoryW(system, MAX_PATH);
    SetCurrentDirectoryW(system);
    code = run_elevated(L"--forge-elevated uninstall", window);
  } else {
    code = remove_program();
  }
  if (code != 0) {
    failed(code, texts().remove_failed);
  } else {
    g_done = true;
    delete_registrations();
    delete_quick_launch();
    if (settings) delete_settings();
    report(InstallState::Done);
  }
  g_busy = false;
}

}  // namespace forge_app

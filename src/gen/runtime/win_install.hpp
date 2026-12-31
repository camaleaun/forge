// Setup screens that drive the installation (FORGE_INSTALL_SCREENS): what they choose, what they are told, and what
// their buttons run. The work is in win_setup.cpp (win_install_impl.hpp).
#pragma once

#include <windows.h>

#include <string>

namespace forge_app {

// What brought the screens up, and where installStatus() is: the order of src/gen/install.ts.
enum class Situation { Install, Update, Same, Older, Remove };
enum class InstallState { Ready, Installing, Done, Refused, Failed };

// What is chosen on the screens when a button asks for the installation. A choice without a control keeps this value.
struct InstallChoices {
  bool start_menu = true, desktop = true, quick_launch = false, delete_settings = false;
  int firewall = -1;  // 1 yes, 0 no, -1 not asked
  std::wstring folder;  // empty: the usual one
};

// The window of the screens (the generated ui_setup.cpp).
struct InstallScreens {
  InstallChoices (*choices)();
  void (*report)(InstallState state, const std::string& reason);  // UTF-8
  void (*apply)(bool first);  // stores what was chosen, once the program is installed
  bool shows_status;  // without it, a failure is told in a message box
};
extern const InstallScreens* g_install_screens;  // set by the screens before their window is made
extern const unsigned SETUP_SITUATIONS;  // a bit for each Situation that has a <step for=…>

// The installed program, for what names it (win_system.hpp): until it is there, this one is in the download.
inline wchar_t g_installed_program[MAX_PATH];

void install_window(HWND window);  // the window of the screens: an elevated removal does not ask it to close
void install_closed(HWND window);
int install_step(const unsigned char (&steps)[5]);  // the page of the situation
bool install_busy();   // installing or removing: the window takes no command
bool install_done();
bool install_needs_administrator();  // for the shield
std::wstring install_folder_default();
std::string install_folder_picked(const std::string& picked);
std::string install_version();  // the one installed, or ""

// The buttons: install() and, when `finishing`, finish(), which installs first. True when the screens then close,
// with `just_open` to run the program without installing it.
bool install_run(HWND window, bool finishing, bool& just_open);
void install_remove(HWND window);

}  // namespace forge_app

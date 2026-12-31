// A Windows app is a single file that installs, updates and removes itself: for all users, with the permission of an
// administrator asked at that moment; the app itself never runs elevated.
#pragma once

#ifdef FORGE_SETUP_SCREENS
#include "setup_screens.hpp"  // in place of forge's wizard
#endif

namespace forge_app {

struct SetupLanguage {
  const char* tag;
  const char* name;
};
struct SetupInfo {
  const char* app_id;
  const char* name;
  const char* version;
  unsigned long long number;  // orders the versions
  const SetupLanguage* languages;
  int language_count;
  const char* bundled;  // the language that the program carries, or ""
  const char* display_name;  // what people read, or null for the name (which names the files and folders)
};
extern const SetupInfo SETUP;  // the generated setup.cpp


// Runs first. True when the launch was about the setup and the program ends with `code`; false to go on as the app.
//   <name>.exe                        always the app: it is installed, or the user gave it that name
//   any other name, without arguments a downloaded release file: a wizard to install it, or the question to update it
//   --forge-install [--quiet]         installs for all users, or updates what is installed, and opens the app unless quiet;
//                                     quiet, without an administrator and without the app: for this account
//   --forge-install --current-user    (FORGE_PER_USER_INSTALL) installs for this account only, without an administrator
//   --forge-uninstall [--quiet]       removes it; quiet asks nothing and keeps the settings
//   --forge-elevated ...              the step that the program starts as an administrator; the one path it may take is
//                                     --folder, a folder of Program Files chosen on setup screens, which it checks itself
// Quiet never asks for permission: without an administrator, what needs one fails and says why.
bool run_setup(int argc, char** argv, int& code);

}  // namespace forge_app

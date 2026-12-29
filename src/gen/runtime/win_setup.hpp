// A Windows app is a single file that installs, updates and removes itself for the current user, without an administrator.
#pragma once

namespace forge_app {

struct SetupInfo {
  const char* app_id;
  const char* name;
  const char* version;
  unsigned long long number;  // orders the versions
};
extern const SetupInfo SETUP;  // the generated setup.cpp

// Runs first. True when the launch was about the setup and the program ends with `code`; false to go on as the app.
//   <name>.exe                        always the app: it is installed, or the user gave it that name
//   any other name, without arguments a downloaded release file: asks whether to install or just open
//   --forge-install [--quiet]         installs or updates, and opens the app unless quiet
//   --forge-uninstall [--quiet]       removes it; quiet asks nothing and keeps the settings
bool run_setup(int argc, char** argv, int& code);

}  // namespace forge_app

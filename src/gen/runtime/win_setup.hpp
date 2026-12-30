// A Windows app is a single file that installs, updates and removes itself for the current user, without an administrator.
#pragma once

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

#ifdef FORGE_SETUP_SCREENS
// The app's own screens (export const setup), in place of forge's wizard. Returns when their window closes.
enum class SetupAnswer { Cancel, JustOpen, Finish };
SetupAnswer run_setup_screens();  // the generated ui_setup.cpp
#endif

// Runs first. True when the launch was about the setup and the program ends with `code`; false to go on as the app.
//   <name>.exe                        always the app: it is installed, or the user gave it that name
//   any other name, without arguments a downloaded release file: a wizard to install it, or just open
//   --forge-install [--quiet]         installs or updates, and opens the app unless quiet
//   --forge-uninstall [--quiet]       removes it; quiet asks nothing and keeps the settings
bool run_setup(int argc, char** argv, int& code);

}  // namespace forge_app

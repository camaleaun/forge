// The app's own screens of the first run (export const setup).
#pragma once

namespace forge_app {

enum class SetupAnswer { Cancel, JustOpen, Finish };
SetupAnswer run_setup_screens();  // the generated ui_setup; returns when its window closes

#ifndef _WIN32
// Before the app opens: true when the screens were already finished. Otherwise it shows them; finishing them notes it
// and starts the program again as the app, and leaving them returns false. On macOS the app starts in a new process,
// so this one gets false too and has nothing left to do.
bool first_run(char** argv);
extern const char* const kSetupAppId;  // the generated ui_setup
#endif

}  // namespace forge_app

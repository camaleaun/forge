// macOS and Linux have no installer: the app's screens show on its first run.
#include "setup_screens.hpp"

#include <sys/stat.h>
#include <unistd.h>

#include <cstdio>
#include <cstdlib>
#include <string>

#ifdef __APPLE__
#include <crt_externs.h>
#include <mach-o/dyld.h>
#include <spawn.h>
#endif

namespace forge_app {
namespace {

// The note that the screens were finished, in the folder of the app's settings.
std::string mark_path() {
  const char* home = std::getenv("HOME");
  std::string base = home ? home : "";
#ifdef __APPLE__
  base += "/Library/Application Support";
#else
  const char* config = std::getenv("XDG_CONFIG_HOME");
  base = config && *config ? config : base + "/.config";
#endif
  mkdir(base.c_str(), 0700);
  base += std::string("/") + kSetupAppId;
  mkdir(base.c_str(), 0700);
  return base + "/first-run-done";
}

}  // namespace

bool first_run(char** argv) {
  const std::string mark = mark_path();
  if (access(mark.c_str(), F_OK) == 0) return true;
  if (run_setup_screens() == SetupAnswer::Cancel) return false;
  std::FILE* file = std::fopen(mark.c_str(), "w");
  if (!file) return true;  // nowhere to note it: go on without starting over
  std::fclose(file);
  // The app starts from a clean process: the screens leave nothing of theirs behind.
  char program[4096] = {};
#ifdef __APPLE__
  uint32_t size = sizeof(program);
  if (_NSGetExecutablePath(program, &size) != 0) return true;
  std::fflush(stdout);
  // A new process, and this one ends: macOS never draws the menu bar icon of a program that replaced itself with exec
  // after it had windows.
  pid_t started = 0;
  return posix_spawn(&started, program, nullptr, nullptr, argv, *_NSGetEnviron()) != 0;  // it failed: go on here
#else
  if (readlink("/proc/self/exe", program, sizeof(program) - 1) <= 0) return true;
  std::fflush(stdout);
  execv(program, argv);
  return true;
#endif
}

}  // namespace forge_app

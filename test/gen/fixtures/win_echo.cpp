// A program to put inside the compressed download, which says how it was started. A window program, as the apps are.
//   --exit N       ends with that code
//   --stdin        prints what it reads
//   --sleep MS     prints "ready" and waits
//   --autostart ID registers itself to start with Windows, as an app does (win_system.hpp)
#include <windows.h>

#include <shellapi.h>

#include <cstdio>
#include <cstdlib>
#include <cwchar>

#include "win_system.hpp"

namespace forge_app {
void use_parent_console();  // win_console.cpp
}

namespace {
void say(const char* label, const wchar_t* value) {
  static char text[32768];
  WideCharToMultiByte(CP_UTF8, 0, value, -1, text, sizeof text, nullptr, nullptr);
  text[sizeof text - 1] = '\0';
  std::printf("%s: %s\n", label, text);
}
}  // namespace

int main() {
  forge_app::use_parent_console();
  int argc = 0;
  wchar_t** argv = CommandLineToArgvW(GetCommandLineW(), &argc);
  int code = 0;
  for (int i = 1; i < argc; ++i) say("arg", argv[i]);
  static wchar_t path[32768];
  GetCurrentDirectoryW(32768, path);
  say("cwd", path);
  GetModuleFileNameW(nullptr, path, 32768);
  say("self", path);
#ifdef ECHO_VARIANT
  say("variant", L"2");
#endif
  for (int i = 1; i < argc; ++i) {
    const bool more = i + 1 < argc;
    if (more && std::wcscmp(argv[i], L"--exit") == 0) code = static_cast<int>(std::wcstol(argv[i + 1], nullptr, 10));
    if (more && std::wcscmp(argv[i], L"--autostart") == 0) forge::win::set_autostart(argv[i + 1], true);
    if (std::wcscmp(argv[i], L"--stdin") == 0) {
      char input[256] = "";
      DWORD done = 0;
      ReadFile(GetStdHandle(STD_INPUT_HANDLE), input, sizeof input - 1, &done, nullptr);
      std::printf("stdin: %s\n", input);
    }
    if (more && std::wcscmp(argv[i], L"--sleep") == 0) {
      std::puts("ready");
      std::fflush(stdout);
      Sleep(static_cast<DWORD>(std::wcstol(argv[i + 1], nullptr, 10)));
    }
  }
  return code;
}

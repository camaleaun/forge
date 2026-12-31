// Runs a program as a shell with a console and no redirection does, and writes what it put on the screen to a file.
// Usage: win_console_host OUT PROGRAM ARG...   (arguments without quotes or spaces of their own)
#include <windows.h>

#include <cstdio>
#include <string>

int wmain(int argc, wchar_t** argv) {
  if (argc < 3) return 2;
  FreeConsole();
  if (!AllocConsole()) return 3;
  SetStdHandle(STD_INPUT_HANDLE, nullptr);
  SetStdHandle(STD_OUTPUT_HANDLE, nullptr);
  SetStdHandle(STD_ERROR_HANDLE, nullptr);
  std::wstring command;
  for (int i = 2; i < argc; ++i) command += std::wstring(i > 2 ? L" \"" : L"\"") + argv[i] + L"\"";
  STARTUPINFOW startup = {};
  startup.cb = sizeof startup;
  PROCESS_INFORMATION process = {};
  if (!CreateProcessW(argv[2], command.data(), nullptr, nullptr, FALSE, 0, nullptr, nullptr, &startup, &process)) return 4;
  WaitForSingleObject(process.hProcess, 30000);
  DWORD code = 1;
  GetExitCodeProcess(process.hProcess, &code);
  const HANDLE screen = CreateFileW(L"CONOUT$", GENERIC_READ | GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr, OPEN_EXISTING, 0, nullptr);
  FILE* out = nullptr;
  if (_wfopen_s(&out, argv[1], L"wb") != 0) return 5;
  CONSOLE_SCREEN_BUFFER_INFO info = {};
  if (!GetConsoleScreenBufferInfo(screen, &info)) return 6;
  const DWORD width = info.dwSize.X < 200 ? info.dwSize.X : 200;
  for (SHORT row = 0; row < 40; ++row) {
    wchar_t line[200];
    DWORD read = 0;
    if (!ReadConsoleOutputCharacterW(screen, line, width, {0, row}, &read)) break;
    while (read > 0 && line[read - 1] == L' ') --read;
    char text[800];
    const int length = WideCharToMultiByte(CP_UTF8, 0, line, static_cast<int>(read), text, sizeof text, nullptr, nullptr);
    std::fwrite(text, 1, static_cast<std::size_t>(length), out);
    std::fputc('\n', out);
  }
  std::fclose(out);
  return static_cast<int>(code);
}

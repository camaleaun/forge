// The command line of a Windows app. The program is a GUI one (no console window opens with it), so its output needs a
// console: a pipe or a file given by the caller already works; otherwise it borrows the console of the caller.
#include <windows.h>

#include <fcntl.h>
#include <io.h>

#include <cstdio>
#include <cstdlib>

namespace forge_app {
namespace {

UINT g_code_page = 0;

void connect(DWORD id, FILE* stream) {
  if (GetFileType(GetStdHandle(id)) == FILE_TYPE_UNKNOWN) {
    if (AttachConsole(ATTACH_PARENT_PROCESS)) {
      g_code_page = GetConsoleOutputCP();
      SetConsoleOutputCP(CP_UTF8);
      std::atexit([] {
        std::fflush(nullptr);
        SetConsoleOutputCP(g_code_page);  // the console belongs to the shell
      });
    }
    FILE* reopened = nullptr;
    if (freopen_s(&reopened, "CONOUT$", "w", stream) != 0) return;
  }
  _setmode(_fileno(stream), _O_BINARY);  // "\n" stays "\n", as on macOS and Linux
}

}  // namespace

void use_parent_console() {
  connect(STD_OUTPUT_HANDLE, stdout);
  connect(STD_ERROR_HANDLE, stderr);
}

}  // namespace forge_app

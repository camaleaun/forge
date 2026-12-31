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

bool missing(DWORD id) { return GetFileType(GetStdHandle(id)) == FILE_TYPE_UNKNOWN; }

void borrow_console() {
  if (!AttachConsole(ATTACH_PARENT_PROCESS)) return;
  g_code_page = GetConsoleOutputCP();
  SetConsoleOutputCP(CP_UTF8);
  std::atexit([] {
    std::fflush(nullptr);
    SetConsoleOutputCP(g_code_page);  // the console belongs to the shell
  });
}

void connect(bool to_console, FILE* stream) {
  FILE* reopened = nullptr;
  if (to_console && freopen_s(&reopened, "CONOUT$", "w", stream) != 0) return;
  _setmode(_fileno(stream), _O_BINARY);  // "\n" stays "\n", as on macOS and Linux
}

}  // namespace

void use_parent_console() {
  // Both are asked before borrowing: attaching gives a handle to each missing one, which no longer looks missing
  // while its C stream still has nowhere to write.
  const bool out = missing(STD_OUTPUT_HANDLE), error = missing(STD_ERROR_HANDLE);
  if (out || error) borrow_console();
  connect(out, stdout);
  connect(error, stderr);
}

}  // namespace forge_app

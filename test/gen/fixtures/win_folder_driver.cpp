// Prints what win_folder.hpp says, for install-folder.test.ts. The words are ASCII: what is tested is the rules.
#include <cstring>
#include <cstdio>
#include <string>

#include "win_folder.hpp"

namespace {
std::wstring wide(const char* text) { return std::wstring(text, text + std::strlen(text)); }
void print(const std::wstring& text) {
  for (const wchar_t c : text) std::putchar(static_cast<char>(c));
  std::putchar('\n');
}
}  // namespace

int main(int, char** argv) {
  using namespace forge_app;
  if (std::strcmp(argv[1], "under") == 0) {
    std::wstring relative;
    if (folder_under(wide(argv[2]), wide(argv[3]), relative)) print(relative);
    else std::puts("refused");
  } else if (std::strcmp(argv[1], "relative") == 0) {
    std::puts(safe_relative(wide(argv[2])) ? "safe" : "refused");
  } else if (std::strcmp(argv[1], "local") == 0) {
    std::puts(local_folder(wide(argv[2])) ? "safe" : "refused");
  } else {
    print(with_app_name(wide(argv[2]), wide(argv[3])));
  }
}

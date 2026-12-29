// Linked into the test programs on Windows: "\n" stays "\n" on the way in and out.
#include <fcntl.h>
#include <io.h>

#include <initializer_list>

[[maybe_unused]] static const bool g_binary = [] {
  for (const int stream : {0, 1, 2}) _setmode(stream, _O_BINARY);
  return true;
}();

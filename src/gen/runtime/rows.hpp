// What the program of an app gives its screens. Its C++ files ("forge": { "native": [...] }) include the generated
// forge_program.hpp, which includes this one and declares the functions they define in the namespace forge_program.
//
// forge calls those functions on the main thread, all of them each time it refreshes the screens, so they answer from
// what is in memory: a program with threads of its own locks in there. The app is built without exceptions and RTTI.
#pragma once
#include <string>
#include <utility>
#include <vector>

namespace forge {

// A text: shown as it is or, where the screen has `texts`, the key of one, with the arguments of its pattern:
// "Alpha.bin", "paused" or {"left", {"8", "40"}}. The words, and their translations, stay in the screens.
struct Value {
  std::string text;
  std::vector<std::string> args;

  Value() = default;
  Value(const char* shown) : text(shown) {}
  Value(std::string shown, std::vector<std::string> with = {}) : text(std::move(shown)), args(std::move(with)) {}
};

// A row of a <table rows={…}>. The selection follows `id`, which is unique, not empty and never shown. One value for
// each column.
struct Row {
  std::string id;
  std::vector<Value> cells;
};

// Something the program gives has changed: the screens read all of it again, soon and only once however often this is
// called. From any thread, but not while holding a lock that the functions of forge_program take. A program needs it only
// for what changes by itself: after an action or a selection forge reads again anyway.
void changed();

}  // namespace forge

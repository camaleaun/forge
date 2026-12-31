// Between the program of an app and its windows; forge_app.hpp includes it, and the app's own C++ does not need it.
// On the main thread, except changed().
//
// A refresh first reads everything the program gives, then runs the hook of each window built so far. The hook brings its
// window up to date from what was read, and never calls the program itself.
#pragma once
#include <string>
#include <vector>

#include "rows.hpp"

namespace forge {

enum class Change { None, Cells, Rows };  // Rows: other rows, or in another order
enum class Read { Nothing, Changes, All };  // All: every row counts as another one

// What one <table rows={…}> shows: forge_app::rows_<id of the table>. The texts are ready, in the language in use.
struct Listing {
  std::vector<Row> (*read)();
  void (*pick)(const std::string& id);  // who hears of the selection, or null
  int columns;
  int place;  // of its first column, for say()

  Change change = Change::None;  // since the last refresh, for the hook of its window
  bool busy = false;             // set by the window while it changes its own table: select() then does nothing
  std::vector<std::string> ids{};
  std::vector<std::string> cells{};  // row by row
  std::string picked{};              // the id of the selected row, or empty

  int size() const { return static_cast<int>(ids.size()); }
  const std::string& cell(int row, int column) const { return cells[static_cast<std::size_t>(row * columns + column)]; }
  int picked_row() const;  // where it is now, or -1: after Change::Rows the window selects this one
  // The person selected this row; -1 for none. The hooks run before it returns, with Change::None: what is enabled is
  // right for a menu that opens in the same event, and no table changes inside its own notification. Rows that depend
  // on the selection follow from the main loop.
  void select(int row);
  void refresh(Read what);
};

// The words for a value in that place of the screens (generated, in program.cpp).
std::string say(int place, const Value& value);
// Read what the program gives (generated).
void read_rows(Read what);
void read_values();

// Called by each window once it is built, before it shows; it runs the hooks at once, with Change::Rows everywhere. In
// an app with language packs, only after set_refresh_hook(). A hook given again is not added again.
void add_hook(void (*hook)());

// The main loop of the system (program_main.cpp): post(), from any thread, has it call `run` once.
void start_posting(void (*run)());
void post();

#ifndef FORGE_I18N
// Fills the %s, %d, %1$s and %% of a pattern. What has no argument stays as it is.
std::string fill(const char* pattern, const std::vector<std::string>& args);
#endif

}  // namespace forge

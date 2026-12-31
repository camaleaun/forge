#include <algorithm>
#include <atomic>
#include <cstdlib>

#include "forge_app.hpp"

namespace {

std::atomic<bool> g_started{false};
std::atomic<bool> g_waiting{false};
std::vector<void (*)()> g_hooks;

void refresh(forge::Read rows) {
  if (rows != forge::Read::Nothing) g_waiting = false;  // before reading: a change from now on is for the next time
  forge::read_rows(rows);
  forge::read_values();
  for (std::size_t i = 0; i < g_hooks.size(); ++i) g_hooks[i]();
}

void run() { refresh(forge::Read::Changes); }

}  // namespace

// Before the first window nothing was read yet, so there is nothing to read again.
void forge::changed() {
  if (g_started && !g_waiting.exchange(true)) post();
}

void forge::add_hook(void (*hook)()) {
  if (!g_started) {
    start_posting(run);
    g_started = true;
#ifdef FORGE_I18N
    forge_app::add_refresh_hook(run);
#endif
  }
  if (std::find(g_hooks.begin(), g_hooks.end(), hook) == g_hooks.end()) g_hooks.push_back(hook);
  ::refresh(Read::All);
}

int forge::Listing::picked_row() const {
  if (picked.empty()) return -1;
  const auto found = std::find(ids.begin(), ids.end(), picked);
  return found == ids.end() ? -1 : static_cast<int>(found - ids.begin());
}

void forge::Listing::select(int row) {
  if (busy || row >= size()) return;
  const std::string id = row < 0 ? std::string() : ids[static_cast<std::size_t>(row)];
  if (id == picked) return;
  picked = id;
  if (pick) pick(id);
  ::refresh(Read::Nothing);
  changed();
}

void forge::Listing::refresh(Read what) {
  change = Change::None;
  if (what == Read::Nothing) return;
  const std::vector<Row> rows = read();
  std::vector<std::string> new_ids, new_cells;
  new_ids.reserve(rows.size());
  new_cells.reserve(rows.size() * static_cast<std::size_t>(columns));
  for (const Row& row : rows) {
    new_ids.push_back(row.id);
    for (int i = 0; i < columns; ++i) {
      const std::size_t at = static_cast<std::size_t>(i);
      new_cells.push_back(at < row.cells.size() ? say(place + i, row.cells[at]) : std::string());
    }
  }
  if (what == Read::All || new_ids != ids) change = Change::Rows;
  else if (new_cells != cells) change = Change::Cells;
  ids.swap(new_ids);
  cells.swap(new_cells);
  if (picked.empty() || picked_row() >= 0) return;
  // The selected row is gone. What was read before the program heard of it is read once more.
  picked.clear();
  if (pick) pick(picked);
  changed();
}

#ifndef FORGE_I18N
std::string forge::fill(const char* pattern, const std::vector<std::string>& args) {
  std::string out;
  std::size_t next = 0;
  for (const char* at = pattern; *at; ++at) {
    if (*at != '%') {
      out += *at;
      continue;
    }
    if (at[1] == '%') {
      out += *at++;
      continue;
    }
    char* after = nullptr;
    const bool digit = at[1] >= '1' && at[1] <= '9';
    const unsigned long position = digit ? std::strtoul(at + 1, &after, 10) : 0;
    const bool numbered = digit && *after == '$';
    const char* const type = numbered ? after + 1 : at + 1;
    const std::size_t index = numbered ? position - 1 : next;
    if ((*type != 's' && *type != 'd') || index >= args.size()) {
      out += *at;
      continue;
    }
    if (!numbered) ++next;
    out += args[index];
    at = type;
  }
  return out;
}
#endif

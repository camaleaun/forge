// The texts that the program of the app gives, in the controls that show them. Include it after forge_app.hpp and
// win_kit.hpp. Only in a window that has one.
#pragma once

namespace forge::win {

enum : unsigned char { kProgramLabel, kProgramRow, kProgramCount };
struct ProgramText {  // a control and the text it shows: all of it or, of a row, its label or its count
  unsigned short control;
  forge_app::StateId text;
  unsigned char how;
};

// Writes only what differs. True when a text changed, which lays the window out again.
FORGE_ONCE bool show_program_texts(const HWND* h, const ProgramText* items, int count) {
  bool changed = false;
  for (int i = 0; i < count; ++i) {
    const HWND control = h[items[i].control];
    const char* const text = forge_app::program_text(items[i].text);
    changed |= items[i].how == kProgramLabel ? put_text(control, text) : put_row(control, text, items[i].how == kProgramCount);
  }
  return changed;
}

}  // namespace forge::win

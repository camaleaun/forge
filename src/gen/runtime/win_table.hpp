// What a large window repeats for every control, as tables and one loop each: making the controls, showing what is on
// or off, keeping the values and filling the boxes. A small window has these written out (windows.ts). Include it
// after win_kit.hpp. Names are packed one after another, each ended by \0.
#pragma once

namespace forge::win {

enum : unsigned char { kButtonClass, kStaticClass, kEditClass, kComboClass, kProgressClass, kScrollClass };
struct ControlRow {
  DWORD style;
  unsigned char type;
};
struct ControlText {  // only of the controls made with a text, in their order
  unsigned short control;
  const wchar_t* text;
};
FORGE_ONCE void make_controls(HWND window, HWND* h, const ControlRow* rows, int count, const ControlText* texts, int texts_count, int first_id) {
  const wchar_t* const types[] = {L"BUTTON", L"STATIC", L"EDIT", L"COMBOBOX", PROGRESS_CLASSW, L"SCROLLBAR"};
  for (int i = 0, t = 0; i < count; ++i) {
    const wchar_t* text = t < texts_count && texts[t].control == i ? texts[t++].text : L"";
    h[i] = make_control(window, types[rows[i].type], text, rows[i].style, first_id + i);
  }
}

// A control and the flag it shows.
struct Shows {
  unsigned short control, flag;
};

inline const wchar_t* next_name(const wchar_t* name) { return name + lstrlenW(name) + 1; }

FORGE_ONCE void load_flags_of(const wchar_t* key, const wchar_t* names, const unsigned short* of, int count, bool* flags) {
  for (int i = 0; i < count; ++i, names = next_name(names)) load_flag(key, names, flags[of[i]]);
}
FORGE_ONCE void keep_flags_of(const wchar_t* key, const wchar_t* names, const unsigned short* of, int count, const bool* flags) {
  for (int i = 0; i < count; ++i, names = next_name(names)) keep_flag(key, names, flags[of[i]]);
}
// Of a choice: each flag has the name of the choice and its own value.
FORGE_ONCE void load_choices_of(const wchar_t* key, const wchar_t* names, const unsigned short* of, int count, void (*choose)(int)) {
  for (int i = 0; i < count; ++i, names = next_name(next_name(names)))
    if (kept_value(key, names, next_name(names))) choose(of[i]);
}
FORGE_ONCE void keep_choices_of(const wchar_t* key, const wchar_t* names, const unsigned short* of, int count, const bool* flags) {
  for (int i = 0; i < count; ++i, names = next_name(next_name(names)))
    if (flags[of[i]]) keep_value(key, names, next_name(names));
}
FORGE_ONCE void load_numbers_of(const wchar_t* key, const wchar_t* names, const unsigned short* of, int count, const long* min, const long* max, long* numbers) {
  for (int i = 0; i < count; ++i, names = next_name(names)) load_number(key, names, min[of[i]], max[of[i]], numbers[of[i]]);
}
FORGE_ONCE void keep_numbers_of(const wchar_t* key, const wchar_t* names, const unsigned short* of, int count, const long* numbers) {
  for (int i = 0; i < count; ++i, names = next_name(names)) keep_number(key, names, numbers[of[i]]);
}

struct BoxFill {
  unsigned short box;
  unsigned char color, radius;  // in the colors; CSS pixels
};
FORGE_ONCE void fill_boxes(HDC dc, const RECT* boxes, const BoxFill* fills, int count, const COLORREF* colors, int (*scale)(int)) {
  for (int i = 0; i < count; ++i) fill_round(dc, boxes[fills[i].box], colors[fills[i].color], scale(fills[i].radius));
}

}  // namespace forge::win

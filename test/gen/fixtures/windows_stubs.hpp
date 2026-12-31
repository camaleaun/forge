// The few things of Windows that a generated layout calls, for windows-layout.test.ts: every control records where it
// was put, and reports the natural size the test gave it.
#pragma once
#include <cstdio>

#include "flex_reference.hpp"

struct RECT {
  int left, top, right, bottom;
};
struct SIZE {
  int cx, cy;
};
using HWND = int;
using HFONT = decltype(nullptr);
using UINT = unsigned;
using WPARAM = long long;
constexpr int TRUE = 1;
constexpr int CB_SETITEMHEIGHT = 0;
constexpr unsigned DT_NOPREFIX = 0;
constexpr int SW_HIDE = 0, SW_SHOWNA = 8;

inline int natural_widths[256];
inline forge::win::Rect placed[256];

inline int larger(int a, int b) { return a > b ? a : b; }
inline int smaller(int a, int b) { return a < b ? a : b; }
inline SIZE text_size(HWND control, HFONT, unsigned) { return {natural_widths[control], 15}; }
inline SIZE measure_text(HWND, HFONT, const wchar_t*, unsigned) { return {0, 15}; }
inline SIZE choices_size(HWND control, HFONT) { return {natural_widths[control], 15}; }
inline int wrapped_height(HWND control, HFONT, int width, unsigned) { return (natural_widths[control] + width - 1) / width * 15; }
inline int paragraph(const void* natural, int width) { return (*static_cast<const int*>(natural) + width - 1) / width * 15; }
inline SIZE row_size(HWND control, HFONT, unsigned, bool icon, unsigned dpi) { return {natural_widths[control] + (icon ? 20 : 8), static_cast<int>(dpi) / 4}; }
inline SIZE icon_button_size(SIZE text, unsigned) { return {text.cx + 30, text.cy + 10}; }
inline int showing[256];
inline void ShowWindow(HWND control, int how) { showing[control] = how; }
inline void MoveWindow(HWND control, int x, int y, int w, int h, int) { placed[control] = {x, y, w, h}; }
inline void SendMessageW(HWND, int, WPARAM, long long) {}

inline int check(int tree, const char* name, int control, const forge::win::Rect& want) {
  const forge::win::Rect& is = placed[control];
  if (is.x == want.x && is.y == want.y && is.w == want.w && is.h == want.h) return 0;
  std::printf("tree %d %s: %d %d %d %d, not %d %d %d %d\n", tree, name, is.x, is.y, is.w, is.h, want.x, want.y, want.w, want.h);
  return 1;
}

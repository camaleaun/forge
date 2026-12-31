// The layout of a large window, as data: a table of its widgets in the order of the tree, one measure and one arrange.
// It does what the code that forge writes for a small window does (windows-layout.ts), rule for rule, without a copy
// of those rules for every control. Include it after win_kit.hpp, whose measures it uses. Lengths are in CSS pixels
// and are scaled one by one, as the written code does.
#pragma once

namespace forge::win::nodes {

enum Kind : unsigned char { kBox, kGroup, kText, kButton, kIconButton, kRow, kToggle, kSelect, kProgress, kIcon, kInput, kTable };
enum : unsigned char {
  kHorizontal = 1,  // a box that is a row
  kGrow = 2,        // takes a share of the free space
  kWraps = 4,       // holds a text that wraps, or is one: measured for the width there is
  kMarks = 8,       // its text marks a shortcut letter
  kWithIcon = 16,    // a row with an icon
  kKeepWidth = 32,  // as wide as it asks in a box that stretches
  kScrolls = 64,    // a box that scrolls: `control` is its view
};
constexpr short kUnset = -32768;  // no width or height of its own

struct Node {
  unsigned short end;      // the index after its subtree: its next sibling
  short control;           // in h[], or -1; of a group, its group box
  short painted;           // in boxes[], or -1
  short width, height;     // kUnset, -1 or pixels
  short gap;
  unsigned char kind, flags;
  unsigned char align;     // of the children: 0 start, 1 center, 2 end, 3 stretch
  unsigned char justify;   // 0 start, 1 center, 2 end, 3 space-between
  unsigned char shown;     // in shown[], where 0 is always true
  unsigned char font;      // in fonts[]
  unsigned char pad, pad_rtl;  // in the paddings: top, right, bottom, left
};

struct Window {
  const Node* nodes;
  const short (*paddings)[4];
  SIZE* kept;  // what each node asks for, once measured in this pass (cx -1: not yet)
  const HWND* h;
  const HFONT* fonts;
  RECT* boxes;
  const bool* shown;
  int (*scale)(int);
  UINT dpi;
  bool rtl;   // the window is mirrored now
  int width;  // of its client area
  // Where the content of a view that scrolls goes (runtime/win_scroll.hpp): only in a window that has one.
  RECT (*scroll)(int view, int x, int y, int width, int height, int content);
};

struct Sides {
  int top, right, bottom, left;
};
// `written`: as the CSS says them; else as a mirrored window arranges them, left to right and then reflected.
FORGE_ONCE Sides padding_of(const Window& window, const Node& node, bool written) {
  const short* sides = window.paddings[window.rtl ? node.pad_rtl : node.pad];
  const bool swap = window.rtl && !written;
  const auto scale = window.scale;
  return {sides[0] ? scale(sides[0]) : 0, sides[swap ? 3 : 1] ? scale(sides[swap ? 3 : 1]) : 0, sides[2] ? scale(sides[2]) : 0,
          sides[swap ? 1 : 3] ? scale(sides[swap ? 1 : 3]) : 0};
}

inline bool visible(const Window& window, int i) { return window.shown[window.nodes[i].shown]; }
inline int fixed_length(const Window& window, short length) { return length < 0 ? -1 : window.scale(length); }
inline UINT text_flags(const Node& node) { return node.flags & kMarks ? 0 : DT_NOPREFIX; }
inline SIZE words(const Window& window, const Node& node) { return text_size(window.h[node.control], window.fonts[node.font], text_flags(node)); }

inline SIZE natural(const Window& window, int i, int available);

// What a box needs for its children: along its axis their sum, across it the largest.
FORGE_ONCE SIZE box_size(const Window& window, int i, int room) {
  const Node& node = window.nodes[i];
  const bool row = node.flags & kHorizontal;
  const int gap = window.scale(node.gap);
  int left_over = -1;  // in a row, what the texts that wrap can still take
  bool wrapping = false;
  for (int k = i + 1; k < node.end; k = window.nodes[k].end) wrapping |= (window.nodes[k].flags & kWraps) != 0;
  if (row && wrapping && room != -1) {
    left_over = room;
    int shares = 0;
    for (int k = i + 1; k < node.end; k = window.nodes[k].end) {
      if (!visible(window, k)) continue;
      if (window.nodes[k].flags & kWraps) ++shares;
      else left_over -= natural(window, k, -1).cx;
      left_over -= gap;
    }
    left_over = larger(0, left_over + gap) / larger(1, shares);
  }
  int along = 0, across = 0, count = 0;
  for (int k = i + 1; k < node.end; k = window.nodes[k].end) {
    const Node& child = window.nodes[k];
    if (!visible(window, k)) continue;
    const SIZE size = natural(window, k, row ? (child.flags & kWraps ? left_over : -1) : room);
    along += row ? size.cx : size.cy;
    across = larger(across, row ? size.cy : size.cx);
    ++count;
  }
  if (count > 0) along += gap * (count - 1);
  return row ? SIZE{along, across} : SIZE{across, along};
}

// The group box around what is inside it: its title on the line at the top, and its border around the rest.
FORGE_ONCE SIZE framed(const Window& window, int i, SIZE inside) {
  const Node& node = window.nodes[i];
  const SIZE title = text_size(window.h[node.control], window.fonts[node.font], DT_NOPREFIX);
  return {larger(inside.cx + window.scale(18), title.cx + window.scale(24)), inside.cy + window.scale(26)};
}

// The size of a widget without its padding and fixed sizes.
FORGE_ONCE SIZE content_size(const Window& window, int i) {
  const Node& node = window.nodes[i];
  const auto scale = window.scale;
  switch (node.kind) {
    case kText: return words(window, node);
    case kButton: {
      const SIZE text = words(window, node);
      return {larger(text.cx + scale(24), scale(75)), larger(text.cy + scale(8), scale(23))};
    }
#ifdef FORGE_ICONS
    case kIconButton: return icon_button_size(words(window, node), window.dpi);
#endif
    case kRow: return row_size(window.h[node.control], window.fonts[node.font], text_flags(node), (node.flags & kWithIcon) != 0, window.dpi);
    case kToggle: {
      const SIZE text = words(window, node);
      return {text.cx + scale(20), larger(text.cy, scale(17))};
    }
    case kSelect: {
      const SIZE size = choices_size(window.h[node.control], window.fonts[node.font]);
      return {size.cx + scale(34), larger(size.cy + scale(8), scale(23))};
    }
    case kProgress: return {scale(150), scale(15)};
    case kIcon: return {scale(24), scale(24)};
    case kTable: return {scale(240), scale(120)};  // it scrolls itself: its rows never size it
    case kInput:  // `gap` is its number of lines, of a field of several
      return {scale(150), node.gap ? measure_text(window.h[node.control], window.fonts[node.font], L" ", DT_NOPREFIX).cy * node.gap + scale(8) : scale(23)};
    default: break;
  }
  const SIZE inside = box_size(window, i, -1);
  // A view that scrolls takes the height its parent gives, not that of its content; its bar takes room beside it.
  if (node.flags & kScrolls) return {inside.cx + scale(17), 0};
  return node.kind == kGroup ? framed(window, i, inside) : inside;
}

// What a widget asks for. One that holds a text that wraps is measured for the width `available` (-1: no limit).
inline SIZE natural(const Window& window, int i, int available) {
  const Node& node = window.nodes[i];
  const bool wraps = node.flags & kWraps;
  if (!wraps && window.kept[i].cx >= 0) return window.kept[i];
  const Sides pad = padding_of(window, node, true);
  // The window has the size of the root: inside it the root fills whatever the user made of it.
  const bool own_width = i > 0 && node.width != kUnset, own_height = i > 0 && node.height != kUnset;
  SIZE size;
  if (!wraps) size = content_size(window, i);
  else if (node.kind == kText) {
    size = words(window, node);
    if (available != -1 && size.cx > available) size = {available, wrapped_height(window.h[node.control], window.fonts[node.font], larger(1, available), text_flags(node))};
  } else {
    const int limit = own_width ? fixed_length(window, node.width) : available;
    const int border = node.kind == kGroup ? window.scale(18) : 0;
    size = box_size(window, i, limit == -1 ? -1 : larger(0, limit - pad.left - pad.right - border));
    if (node.kind == kGroup) size = framed(window, i, size);
    if (node.flags & kScrolls) size.cy = 0;
  }
  size.cx += pad.left + pad.right;
  size.cy += pad.top + pad.bottom;
  if (own_width) size.cx = fixed_length(window, node.width);
  if (own_height) size.cy = fixed_length(window, node.height);
  if (!wraps) window.kept[i] = size;
  return size;
}

// Gives the widget the rectangle x, y, width, height and places all inside it. `as_asked`: the height is its own.
FORGE_ONCE void arrange(const Window& window, int i, int x, int y, int width, int height, bool as_asked) {
  const Node& node = window.nodes[i];
  const auto scale = window.scale;
  // A mirrored window: the rectangle of the left-to-right one, reflected.
  const int left = window.rtl ? window.width - x - width : x;
  if (node.painted >= 0) window.boxes[node.painted] = {left, y, left + width, y + height};
  if (node.kind != kBox && node.kind != kGroup && node.kind != kIcon) {
    const HWND control = window.h[node.control];
    if (node.kind != kText) {
      if (node.kind == kSelect) SendMessageW(control, CB_SETITEMHEIGHT, static_cast<WPARAM>(-1), larger(1, height - 6));
      MoveWindow(control, left, y, width, height, TRUE);
      return;
    }
    const Sides pad = padding_of(window, node, true);
    int line = height, top = y;
    if (!as_asked || pad.top || pad.bottom) {  // its line, in the middle
      const int room = larger(0, height - pad.top - pad.bottom);
      line = node.flags & kWraps ? room : smaller(room, content_size(window, i).cy);
      top = y + pad.top + (room - line) / 2;
    }
    MoveWindow(control, left + pad.left, top, pad.left || pad.right ? larger(0, width - pad.left - pad.right) : width, line, TRUE);
    return;
  }
  if (node.kind == kGroup) {
    MoveWindow(window.h[node.control], left, y, width, height, TRUE);
    x += scale(9);
    y += scale(18);
    width = larger(0, width - scale(18));
    height = larger(0, height - scale(26));
  }
  if ((node.flags & kScrolls) && window.scroll) {
    const Sides around = padding_of(window, node, true);
    const int all = box_size(window, i, larger(0, width - scale(17) - around.left - around.right)).cy + around.top + around.bottom;
    const RECT seen = window.scroll(node.control, x, y, width, height, all);
    y = seen.top;
    width = seen.right - seen.left;
    height = seen.bottom - seen.top;
  }
  const bool row = node.flags & kHorizontal, stretches = node.align == 3, wraps = node.flags & kWraps;
  const Sides pad = padding_of(window, node, false);
  const int gap = scale(node.gap);
  const int in_x = x + pad.left, in_y = y + pad.top;
  const int inner_width = pad.left || pad.right ? larger(0, width - pad.left - pad.right) : width;
  const int inner_height = pad.top || pad.bottom ? larger(0, height - pad.top - pad.bottom) : height;
  // In a row, what the texts that wrap share is what the others leave.
  int share = -1;
  if (wraps && row) {
    int taken = 0, wrapping = 0;
    bool any = false;
    for (int k = i + 1; k < node.end; k = window.nodes[k].end) {
      const bool holds = window.nodes[k].flags & kWraps;
      any |= holds;
      if (!visible(window, k)) continue;
      if (holds) ++wrapping;
      else taken += natural(window, k, -1).cx;
      taken += gap;
    }
    if (any) share = wrapping > 0 ? larger(0, inner_width - larger(0, taken - gap)) / wrapping : 0;
  }
  const auto asked = [&](int k) {
    const Node& child = window.nodes[k];
    int available = -1;
    if (child.flags & kWraps) available = row ? share : inner_width;
    return natural(window, k, available);
  };
  int used = 0, shown = 0, growing = 0;
  for (int k = i + 1; k < node.end; k = window.nodes[k].end) {
    if (!visible(window, k)) continue;
    const SIZE size = asked(k);
    used += row ? size.cx : size.cy;
    growing += window.nodes[k].flags & kGrow ? 1 : 0;
    ++shown;
  }
  if (shown > 1) used += gap * (shown - 1);
  int free = larger(0, (row ? inner_width : inner_height) - used);
  int at = row ? in_x : in_y;
  int between = 0;
  if (!growing) {
    if (node.justify == 1) at += free / 2;
    if (node.justify == 2) at += free;
    if (node.justify == 3 && free > 0) between = shown - 1;
  }
  const int room_across = row ? inner_height : inner_width;
  for (int k = i + 1; k < node.end; k = window.nodes[k].end) {
    if (!visible(window, k)) continue;
    const Node& child = window.nodes[k];
    const SIZE size = asked(k);
    int along = row ? size.cx : size.cy, across = row ? size.cy : size.cx;
    const bool own = (row ? child.height : child.width) != kUnset;
    if (stretches && !own && !(child.flags & kKeepWidth)) across = room_across;
    int offset = 0;
    if (node.align == 1) offset = larger(0, (room_across - across) / 2);
    if (node.align == 2) offset = larger(0, room_across - across);
    const bool grows = child.flags & kGrow;
    if (grows) {  // shares are rounded up, so the last one gets exactly what is left
      const int extra = (free + growing - 1) / growing;
      along += extra;
      free -= extra;
      --growing;
    }
    arrange(window, k, row ? at : in_x + offset, row ? in_y + offset : at, row ? along : across, row ? across : along,
            child.height == kUnset && (row ? !stretches : !grows));
    at += along + gap;
    if (between > 0) {
      const int extra = (free + between - 1) / between;
      at += extra;
      free -= extra;
      --between;
    }
  }
}

// Places every control in a client area of width x height, and shows or hides what is shown only at times.
FORGE_ONCE void lay_out(const Window& window, int count, int width, int height) {
  for (int i = 0; i < count; ++i) window.kept[i].cx = -1;
  arrange(window, 0, 0, 0, width, height, false);
  for (int i = 0; i < count; ++i) {
    const Node& node = window.nodes[i];
    if (node.shown && node.control >= 0 && !(node.flags & kScrolls)) ShowWindow(window.h[node.control], visible(window, i) ? SW_SHOWNA : SW_HIDE);
  }
}

}  // namespace forge::win::nodes

// The flexbox-like layout of the Windows runtime: Win32 has no layout containers. Plain C++ without any window, so it
// can be tested on its own. All sizes are physical pixels (the caller scales them for the monitor).
#pragma once
#include <algorithm>
#include <cstddef>
#include <string>
#include <utility>
#include <vector>

namespace forge::win {

enum class Align { Start, Center, End, Stretch };
enum class Justify { Start, Center, End, Between };

constexpr int kAuto = -1;

struct Size {
  int w = 0, h = 0;
};
struct Rect {
  int x = 0, y = 0, w = 0, h = 0;
};
struct Sides {
  int top = 0, right = 0, bottom = 0, left = 0;
};

struct Style {
  bool horizontal = false;
  int gap = 0;
  Sides padding;
  int width = kAuto;  // fixed size
  int height = kAuto;
  bool grow = false;  // takes a share of the free space of the parent's main axis
  Align align = Align::Stretch;  // of the children, across
  Justify justify = Justify::Start;  // of the children, along
};

struct Item {
  Style style;
  bool hidden = false;  // takes no space
  Size content;         // the natural size of a control, without padding (boxes measure their children)
  std::vector<Item*> children;
  Rect rect;            // the result of arrange()
};

inline Size measure(const Item& item) {
  const Style& style = item.style;
  Size size = item.content;
  int along = 0, across = 0, count = 0;
  for (const Item* child : item.children) {
    if (child->hidden) continue;
    const Size inner = measure(*child);
    along += style.horizontal ? inner.w : inner.h;
    across = std::max(across, style.horizontal ? inner.h : inner.w);
    ++count;
  }
  if (count > 0) {
    along += style.gap * (count - 1);
    size = style.horizontal ? Size{along, across} : Size{across, along};
  }
  size.w += style.padding.left + style.padding.right;
  size.h += style.padding.top + style.padding.bottom;
  if (style.width != kAuto) size.w = style.width;
  if (style.height != kAuto) size.h = style.height;
  return size;
}

// Gives `item` the rectangle `rect` and places everything inside it.
inline void arrange(Item& item, const Rect& rect) {
  const Style& style = item.style;
  item.rect = rect;
  const bool row = style.horizontal;
  const int left = rect.x + style.padding.left, top = rect.y + style.padding.top;
  const int width = std::max(0, rect.w - style.padding.left - style.padding.right);
  const int height = std::max(0, rect.h - style.padding.top - style.padding.bottom);
  const int room_along = row ? width : height, room_across = row ? height : width;

  int used = 0, count = 0, growing = 0;
  for (const Item* child : item.children) {
    if (child->hidden) continue;
    const Size size = measure(*child);
    used += row ? size.w : size.h;
    growing += child->style.grow ? 1 : 0;
    ++count;
  }
  if (count > 1) used += style.gap * (count - 1);
  int free = std::max(0, room_along - used);

  int position = 0;
  if (growing == 0 && style.justify == Justify::Center) position = free / 2;
  if (growing == 0 && style.justify == Justify::End) position = free;
  int gaps = growing == 0 && style.justify == Justify::Between ? count - 1 : 0;

  for (Item* child : item.children) {
    if (child->hidden) {
      child->rect = {};
      continue;
    }
    const Size size = measure(*child);
    int along = row ? size.w : size.h;
    if (child->style.grow) {  // shares are rounded up, so the last one gets exactly what is left
      const int share = (free + growing - 1) / growing;
      along += share;
      free -= share;
      --growing;
    }
    int across = row ? size.h : size.w;
    int offset = 0;
    if (style.align == Align::Stretch) {
      if ((row ? child->style.height : child->style.width) == kAuto) across = room_across;
    } else if (style.align == Align::Center) {
      offset = std::max(0, (room_across - across) / 2);
    } else if (style.align == Align::End) {
      offset = std::max(0, room_across - across);
    }
    arrange(*child, row ? Rect{left + position, top + offset, along, across} : Rect{left + offset, top + position, across, along});
    position += along + style.gap;
    if (gaps > 0) {
      const int share = (free + gaps - 1) / gaps;
      position += share;
      free -= share;
      --gaps;
    }
  }
}

// A right-to-left window is the mirror image of a left-to-right one in which every padding has its left and right
// swapped: swap them, arrange as usual, then reflect the rectangles across the window.
inline void mirror_padding(Item& item) {
  std::swap(item.style.padding.left, item.style.padding.right);
  for (Item* child : item.children) mirror_padding(*child);
}

// Reflects the arranged rectangles across a window `width` wide, and gives the paddings their sides back.
inline void mirror(Item& item, int width) {
  if (!item.hidden) item.rect.x = width - item.rect.x - item.rect.w;
  std::swap(item.style.padding.left, item.style.padding.right);
  for (Item* child : item.children) mirror(*child, width);
}

// The arguments of a right-to-left text are between U+2068 and U+2069 (see i18n.hpp), which GDI draws as missing
// glyphs. To show it, each pair becomes what GDI does know: an embedding in the direction of the first letter of the
// argument (left to right when it has none), between two right-to-left marks so that the text around it does not join it.
inline std::wstring shown_isolates(const std::wstring& text) {
  const auto right = [](wchar_t c) {
    const bool digit = (c >= 0x0660 && c <= 0x0669) || (c >= 0x06F0 && c <= 0x06F9);
    return !digit && ((c >= 0x0590 && c <= 0x08FF) || (c >= 0xFB1D && c <= 0xFDFF) || (c >= 0xFE70 && c <= 0xFEFC));
  };
  const auto left = [](wchar_t c) { return (c >= L'A' && c <= L'Z') || (c >= L'a' && c <= L'z') || (c >= 0x00C0 && c <= 0x058F); };
  std::wstring out;
  for (std::size_t i = 0; i < text.size(); ++i) {
    if (text[i] == 0x2069) out += L"\x202C\x200F";
    else if (text[i] != 0x2068) out += text[i];
    else {
      std::size_t at = i + 1;
      while (at < text.size() && text[at] != 0x2069 && !right(text[at]) && !left(text[at])) ++at;
      out += L'\x200F';
      out += at < text.size() && right(text[at]) ? L'\x202B' : L'\x202A';
    }
  }
  return out;
}

}  // namespace forge::win

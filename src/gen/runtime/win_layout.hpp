// The flexbox-like layout of the Windows runtime: Win32 has no layout containers. Plain C++ without any window, so it
// can be tested on its own. All sizes are physical pixels (the caller scales them for the monitor).
#pragma once
#include <algorithm>
#include <cstddef>
#include <initializer_list>
#include <string>  // shown_isolates(), for right-to-left apps
#include <utility>

// What the app uses of the layout; compiled without the definitions of CMakeLists.txt, everything.
#ifndef FORGE_HAS_JUSTIFY
#define FORGE_HAS_JUSTIFY 1
#endif
#ifndef FORGE_HAS_GROW
#define FORGE_HAS_GROW 1
#endif
#ifndef FORGE_HAS_WRAP
#define FORGE_HAS_WRAP 1
#endif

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
#if FORGE_HAS_GROW
  bool grow = false;  // takes a share of the free space of the parent's main axis
#endif
  Align align = Align::Stretch;  // of the children, across
#if FORGE_HAS_JUSTIFY
  Justify justify = Justify::Start;  // of the children, along
#endif
};

// A list linked through the `next` of its members: no container and nothing allocated. A member is in one list only.
template <class T>
struct Chain {
  struct Iterator {
    T* at;
    T* operator*() const { return at; }
    Iterator& operator++() {
      at = at->next;
      return *this;
    }
    bool operator!=(const Iterator& other) const { return at != other.at; }
  };
  T* first = nullptr;
  T* last = nullptr;
  Iterator begin() const { return {first}; }
  Iterator end() const { return {nullptr}; }
  void clear() { first = last = nullptr; }
  void push_back(T* member) {
    member->next = nullptr;
    if (last) last->next = member;
    else first = member;
    last = member;
  }
  Chain& operator=(std::initializer_list<T*> members) {
    clear();
    for (T* member : members) push_back(member);
    return *this;
  }
};

struct Item {
  Style style;
  bool hidden = false;  // takes no space
  Size content;         // the natural size of a control, without padding (boxes measure their children)
  Chain<Item> children;
  Item* next = nullptr;  // in the children of its parent
  Rect rect;            // the result of arrange()
#if FORGE_HAS_WRAP
  // A text that wraps: its height when it is `width` wide (nullptr: it stays as measured).
  int (*wrap)(const void* context, int width) = nullptr;
  const void* wrap_context = nullptr;
#endif
};

// `available` is the width the parent has for the item (kAuto: no limit); it only matters where a text wraps.
inline Size measure(const Item& item, int available = kAuto) {
  const Style& style = item.style;
  Size size = item.content;
#if FORGE_HAS_WRAP
  if (item.wrap && available != kAuto && size.w > available) size = {available, item.wrap(item.wrap_context, std::max(1, available))};
#endif
  const int limit = style.width != kAuto ? style.width : available;
  const int room = limit == kAuto ? kAuto : std::max(0, limit - style.padding.left - style.padding.right);
  int along = 0, across = 0, count = 0;
#if FORGE_HAS_WRAP
  int left_over = room;  // in a row, what the texts that wrap can still take
  if (style.horizontal && room != kAuto) {
    for (const Item* child : item.children)
      if (!child->hidden && !child->wrap) left_over -= measure(*child).w;
    for (const Item* child : item.children)
      if (!child->hidden) left_over -= style.gap;
    left_over = std::max(0, left_over + style.gap);
  }
#endif
  for (const Item* child : item.children) {
    if (child->hidden) continue;
#if FORGE_HAS_WRAP
    const Size inner = measure(*child, !style.horizontal ? room : child->wrap ? left_over : kAuto);
#else
    const Size inner = measure(*child, style.horizontal ? kAuto : room);
#endif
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

#if FORGE_HAS_WRAP
  // The width each child has: all of it in a column; in a row, a text that wraps gets what the others leave.
  int wrapping = 0, taken = 0;
  if (row) {
    for (const Item* child : item.children) {
      if (child->hidden) continue;
      if (child->wrap) ++wrapping;
      else taken += measure(*child).w;
      taken += style.gap;
    }
    taken = std::max(0, taken - style.gap);
  }
  const auto size_of = [&](const Item& child) {
    return measure(child, !row ? width : child.wrap ? std::max(0, width - taken) / wrapping : kAuto);
  };
#else
  const auto size_of = [&](const Item& child) { return measure(child, row ? kAuto : width); };
#endif
  int used = 0, count = 0;
#if FORGE_HAS_GROW
  int growing = 0;
#endif
  for (const Item* child : item.children) {
    if (child->hidden) continue;
    const Size size = size_of(*child);
    used += row ? size.w : size.h;
#if FORGE_HAS_GROW
    growing += child->style.grow ? 1 : 0;
#endif
    ++count;
  }
  if (count > 1) used += style.gap * (count - 1);
#if FORGE_HAS_GROW || FORGE_HAS_JUSTIFY
  int free = std::max(0, room_along - used);
#else
  (void)room_along;
#endif

  int position = 0;
#if FORGE_HAS_JUSTIFY
  int spare = free, gaps = 0;
#if FORGE_HAS_GROW
  if (growing > 0) spare = 0;  // what grows leaves nothing to place
#endif
  if (style.justify == Justify::Center) position = spare / 2;
  if (style.justify == Justify::End) position = spare;
  if (style.justify == Justify::Between && spare > 0) gaps = count - 1;
#endif

  for (Item* child : item.children) {
    if (child->hidden) {
      child->rect = {};
      continue;
    }
    const Size size = size_of(*child);
    int along = row ? size.w : size.h;
#if FORGE_HAS_GROW
    if (child->style.grow) {  // shares are rounded up, so the last one gets exactly what is left
      const int share = (free + growing - 1) / growing;
      along += share;
      free -= share;
      --growing;
    }
#endif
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
#if FORGE_HAS_JUSTIFY
    if (gaps > 0) {
      const int share = (free + gaps - 1) / gaps;
      position += share;
      free -= share;
      --gaps;
    }
#endif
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

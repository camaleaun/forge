// The layout rules of a Windows window as a plain interpreter over a tree: the reference that windows-layout.test.ts
// holds the generated code to. No app ships it.
#pragma once
#include <algorithm>
#include <cstddef>
#include <initializer_list>
#include <utility>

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
  // A text that wraps: its height when it is `width` wide (nullptr: it stays as measured).
  int (*wrap)(const void* context, int width) = nullptr;
  const void* wrap_context = nullptr;
};

// Is it a text that wraps, or a box that holds one?
inline bool holds_wrap(const Item& item) {
  if (item.wrap) return true;
  for (const Item* child : item.children)
    if (holds_wrap(*child)) return true;
  return false;
}

// `available` is the width the parent has for the item (kAuto: no limit); it only matters where a text wraps.
inline Size measure(const Item& item, int available = kAuto) {
  const Style& style = item.style;
  Size size = item.content;
  if (item.wrap && available != kAuto && size.w > available) size = {available, item.wrap(item.wrap_context, std::max(1, available))};
  const int limit = style.width != kAuto ? style.width : available;
  const int room = limit == kAuto ? kAuto : std::max(0, limit - style.padding.left - style.padding.right);
  int along = 0, across = 0, count = 0;
  int left_over = room;  // in a row, what the texts that wrap can still take
  if (style.horizontal && room != kAuto) {
    int shares = 0;
    for (const Item* child : item.children)
      if (!child->hidden && holds_wrap(*child)) ++shares;
      else if (!child->hidden) left_over -= measure(*child).w;
    for (const Item* child : item.children)
      if (!child->hidden) left_over -= style.gap;
    left_over = std::max(0, left_over + style.gap) / std::max(1, shares);
  }
  for (const Item* child : item.children) {
    if (child->hidden) continue;
    const Size inner = measure(*child, !style.horizontal ? room : holds_wrap(*child) ? left_over : kAuto);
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

  // The width each child has: all of it in a column; in a row, a text that wraps gets what the others leave.
  int wrapping = 0, taken = 0;
  if (row) {
    for (const Item* child : item.children) {
      if (child->hidden) continue;
      if (holds_wrap(*child)) ++wrapping;
      else taken += measure(*child).w;
      taken += style.gap;
    }
    taken = std::max(0, taken - style.gap);
  }
  const auto size_of = [&](const Item& child) {
    return measure(child, !row ? width : holds_wrap(child) ? std::max(0, width - taken) / wrapping : kAuto);
  };
  int used = 0, count = 0;
  int growing = 0;
  for (const Item* child : item.children) {
    if (child->hidden) continue;
    const Size size = size_of(*child);
    used += row ? size.w : size.h;
    growing += child->style.grow ? 1 : 0;
    ++count;
  }
  if (count > 1) used += style.gap * (count - 1);
  int free = std::max(0, room_along - used);

  int position = 0;
  int spare = free, gaps = 0;
  if (growing > 0) spare = 0;  // what grows leaves nothing to place
  if (style.justify == Justify::Center) position = spare / 2;
  if (style.justify == Justify::End) position = spare;
  if (style.justify == Justify::Between && spare > 0) gaps = count - 1;

  for (Item* child : item.children) {
    if (child->hidden) {
      child->rect = {};
      continue;
    }
    const Size size = size_of(*child);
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

}  // namespace forge::win

// Views that scroll (overflow: scroll). Their controls stay children of the window: the layout places them as far up as
// their view is scrolled, and after it each is cut to what is seen (a window region), with a scroll bar beside it.
// Include it after win_kit.hpp. Only in an app that has such a view.
#pragma once

namespace forge::win {

struct ScrollView {
  short bar;           // its scroll bar, in h[]
  short first, count;  // the controls in it, in h[]
  short box, boxes;    // the painted rectangles in it
  short parent;        // the view it is in, or -1
  int pos, all;        // how far it is scrolled, and the height of its content
  RECT area;           // what is seen of it, in the window
  bool used;           // placed by this layout
};

inline int scroll_most(const ScrollView& view) { return view.used ? larger(0, view.all - static_cast<int>(view.area.bottom - view.area.top)) : 0; }
// False when it is already there.
inline bool scroll_to(ScrollView& view, int pos) {
  pos = larger(0, smaller(pos, scroll_most(view)));
  if (pos == view.pos) return false;
  view.pos = pos;
  return true;
}

// For the layout: a view of `width` x `height` whose content is `content` tall. Returns where that content goes: as far
// up as it is scrolled, beside the `bar` when it does not fit.
FORGE_ONCE RECT scroll_in(ScrollView& view, int x, int y, int width, int height, int content, int bar) {
  view.used = true;
  view.all = content;
  view.area = {x, y, x + width, y + height};
  view.pos = larger(0, smaller(view.pos, scroll_most(view)));
  return {x, y - view.pos, x + width - (content > height ? bar : 0), y - view.pos + larger(height, content)};
}

#ifdef _WINDOWS_
inline RECT place_in(HWND window, HWND control) {
  RECT at;
  GetWindowRect(control, &at);
  MapWindowPoints(nullptr, window, reinterpret_cast<POINT*>(&at), 2);
  return at;
}

// After a layout: the scroll bars, and each control cut to what is seen of the views around it. `mirror`: the width of a
// right-to-left window, or -1.
FORGE_ONCE void scroll_done(HWND window, const HWND* h, ScrollView* views, int count, int mirror, int bar) {
  for (int i = 0; i < count; ++i) {
    ScrollView& view = views[i];
    if (view.used && mirror >= 0) {
      const LONG left = mirror - view.area.right;
      view.area.right = mirror - view.area.left;
      view.area.left = left;
    }
    const int height = static_cast<int>(view.area.bottom - view.area.top);
    const bool shown = scroll_most(view) > 0;
    if (shown) {
      SCROLLINFO info = {sizeof(info), SIF_RANGE | SIF_PAGE | SIF_POS, 0, view.all - 1, static_cast<UINT>(height), view.pos, 0};
      SetScrollInfo(h[view.bar], SB_CTL, &info, TRUE);
      MoveWindow(h[view.bar], mirror >= 0 ? view.area.left : view.area.right - bar, view.area.top, bar, height, TRUE);
    }
    ShowWindow(h[view.bar], shown ? SW_SHOWNA : SW_HIDE);
    if (!view.used) continue;
    int top = static_cast<int>(view.area.top), bottom = static_cast<int>(view.area.bottom);
    for (int outer = view.parent; outer >= 0; outer = views[outer].parent) {
      top = larger(top, static_cast<int>(views[outer].area.top));
      bottom = smaller(bottom, static_cast<int>(views[outer].area.bottom));
    }
    for (int k = view.first; k < view.first + view.count; ++k) {
      const RECT at = place_in(window, h[k]);
      const int from = larger(0, top - static_cast<int>(at.top));
      const bool whole = at.top >= top && at.bottom <= bottom;
      SetWindowRgn(h[k], whole ? nullptr : CreateRectRgn(0, from, 0x7fff, larger(from, bottom - static_cast<int>(at.top))), TRUE);
    }
  }
}

// WM_VSCROLL of one of the bars; a line is `line` pixels. True when the view moved.
FORGE_ONCE bool scroll_bar(HWND bar, int code, const HWND* h, ScrollView* views, int count, int line) {
  for (int i = 0; i < count; ++i) {
    ScrollView& view = views[i];
    if (h[view.bar] != bar) continue;
    const int page = static_cast<int>(view.area.bottom - view.area.top);
    SCROLLINFO info = {sizeof(info), SIF_TRACKPOS, 0, 0, 0, 0, 0};
    GetScrollInfo(bar, SB_CTL, &info);
    const int pos = code == SB_LINEUP ? view.pos - line : code == SB_LINEDOWN ? view.pos + line : code == SB_PAGEUP ? view.pos - page
                    : code == SB_PAGEDOWN ? view.pos + page : code == SB_TOP ? 0 : code == SB_BOTTOM ? view.all
                    : code == SB_THUMBTRACK || code == SB_THUMBPOSITION ? info.nTrackPos : view.pos;
    return scroll_to(view, pos);
  }
  return false;
}

// WM_MOUSEWHEEL: the innermost view under the pointer moves by `step` pixels a notch.
FORGE_ONCE bool scroll_wheel(HWND window, WPARAM wparam, LPARAM lparam, ScrollView* views, int count, int step) {
  POINT point = {static_cast<short>(LOWORD(lparam)), static_cast<short>(HIWORD(lparam))};
  ScreenToClient(window, &point);
  for (int i = count - 1; i >= 0; --i) {
    if (scroll_most(views[i]) > 0 && PtInRect(&views[i].area, point)) return scroll_to(views[i], views[i].pos - GET_WHEEL_DELTA_WPARAM(wparam) * step / WHEEL_DELTA);
  }
  return false;
}

// The keyboard moved to a control that is out of sight: its views bring it in. True when one moved.
FORGE_ONCE bool reveal_focus(HWND window, const HWND* h, ScrollView* views, int count) {
  const HWND focus = GetFocus();
  bool moved = false;
  for (int i = 0; i < count; ++i) {
    ScrollView& view = views[i];
    for (int k = view.first; view.used && k < view.first + view.count; ++k) {
      if (h[k] != focus) continue;
      const RECT at = place_in(window, focus);
      const int above = static_cast<int>(at.top - view.area.top), below = static_cast<int>(at.bottom - view.area.bottom);
      if (above < 0) moved |= scroll_to(view, view.pos + above);
      else if (below > 0) moved |= scroll_to(view, view.pos + smaller(below, above));
    }
  }
  return moved;
}
#endif

}  // namespace forge::win

// Right-to-left layout of a generated macOS app (only apps with a right-to-left language pack). The generated apply
// block calls these on every change of language or window size; they are written so that switching back restores
// the left-to-right layout.
//
// AppKit mirrors a horizontal NSStackView by its userInterfaceLayoutDirection, with the insets named "left" at the
// start. In a column it does not place the children by the insets symmetrically, so there forge pins their side.
#pragma once
#import <Cocoa/Cocoa.h>

namespace forge_rtl {

inline NSMutableArray<NSLayoutConstraint*>* pins() {
  static NSMutableArray<NSLayoutConstraint*>* list = [NSMutableArray array];
  return list;
}

inline void reset() {
  [NSLayoutConstraint deactivateConstraints:pins()];
  [pins() removeAllObjects];
}

inline void direction(NSView* view, BOOL rtl) {
  [view setUserInterfaceLayoutDirection:rtl ? NSUserInterfaceLayoutDirectionRightToLeft : NSUserInterfaceLayoutDirectionLeftToRight];
}

// The paddings are physical: those of the direction in use.
inline void box(NSStackView* view, CGFloat top, CGFloat right, CGFloat bottom, CGFloat left, BOOL rtl) {
  const BOOL mirrored = rtl && [view orientation] == NSUserInterfaceLayoutOrientationHorizontal;
  direction(view, mirrored);
  [view setEdgeInsets:NSEdgeInsetsMake(top, mirrored ? right : left, bottom, mirrored ? left : right)];
}

// Places a child of a right-to-left column across it: align is 0 for start, 1 for center and 2 for end. A child that
// the stack took out of the view (hidden) is left alone: the next change pins it.
inline void pin(NSStackView* parent, NSView* child, int align, CGFloat right, CGFloat left, BOOL rtl) {
  if (!rtl || [parent orientation] != NSUserInterfaceLayoutOrientationVertical || [child superview] != parent) return;
  NSLayoutConstraint* constraint = nil;
  if (align == 0) constraint = [[child rightAnchor] constraintEqualToAnchor:[parent rightAnchor] constant:-right];
  else if (align == 1) constraint = [[child centerXAnchor] constraintEqualToAnchor:[parent centerXAnchor] constant:(left - right) / 2];
  else constraint = [[child leftAnchor] constraintEqualToAnchor:[parent leftAnchor] constant:left];
  [constraint setActive:YES];
  [pins() addObject:constraint];
}

// A label or a button: the direction of the control and of its text.
inline void control(NSControl* view, BOOL rtl) {
  direction(view, rtl);
  [view setBaseWritingDirection:rtl ? NSWritingDirectionRightToLeft : NSWritingDirectionLeftToRight];
}

inline void menu(NSMenu* menu_, BOOL rtl) {
  [menu_ setUserInterfaceLayoutDirection:rtl ? NSUserInterfaceLayoutDirectionRightToLeft : NSUserInterfaceLayoutDirectionLeftToRight];
  for (NSMenuItem* item in [menu_ itemArray])
    if ([item submenu]) menu([item submenu], rtl);
}

}  // namespace forge_rtl

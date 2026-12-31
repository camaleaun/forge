// Runs the generated macOS UI of an app fed by its program for real, does to it what a person does, as given in the
// arguments, and prints what the main window shows after each step; then exits:
//   click:N         the Nth row of the table is picked, as a click does once the button is up (the system only lets a
//                   program in front of the others follow the mouse, and that of a test may not be)
//   down            the arrow key, in the table
//   rightclick:N    a right click on it; the menu that opens is told, with what is enabled in it, and closed
//   press:TITLE     the button of that title, in the window that is in front of the others
//   scroll:N        the Nth row goes to the top of the table
//   focus:table     the keyboard goes to the table
//   focus:field     or to the field of the window
//   lang:TAG        another language
//   other           what the window called Other shows, and whether it is on the screen
//   close           the window called Other closes
//   nothing         only the line
// A line has: the rows, the id column of the selected one (or -), the first row seen, what has the focus, and the label.
#import <Cocoa/Cocoa.h>

#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

#include "forge_app.hpp"

namespace {

std::vector<std::string> g_steps;
std::size_t g_next = 0;

NSWindow* window_called(NSString* title) {
  for (NSWindow* window in [NSApp windows])
    if ([[window title] isEqualToString:title]) return window;
  return nil;
}

void collect(NSView* view, NSMutableArray<NSView*>* all) {
  [all addObject:view];
  for (NSView* child in [view subviews]) collect(child, all);
}

// The views of a window of a kind, but the labels of the cells.
NSArray<NSView*>* views(NSWindow* window, Class kind) {
  NSMutableArray<NSView*>* all = [NSMutableArray array];
  if (window) collect([window contentView], all);
  NSMutableArray<NSView*>* found = [NSMutableArray array];
  for (NSView* view in all) {
    BOOL cell = NO;
    for (NSView* over = [view superview]; over; over = [over superview]) cell = cell || [over isKindOfClass:[NSTableView class]];
    if ([view isKindOfClass:kind] && !cell) [found addObject:view];
  }
  return found;
}

NSTableView* table() { return (NSTableView*)[views(window_called(@"Main"), [NSTableView class]) firstObject]; }

NSString* cell(NSInteger row, NSInteger column) {
  return [(NSTextField*)[table() viewAtColumn:column row:row makeIfNecessary:YES] stringValue];
}

NSTextField* field(NSWindow* window, BOOL editable) {
  for (NSView* view in views(window, [NSTextField class]))
    if ([(NSTextField*)view isEditable] == editable) return (NSTextField*)view;
  return nil;
}

NSString* buttons(NSWindow* window) {
  NSMutableArray<NSString*>* on = [NSMutableArray array];
  for (NSView* view in views(window, [NSButton class]))
    if ([(NSButton*)view isEnabled]) [on addObject:[(NSButton*)view title]];
  return [on componentsJoinedByString:@","];
}

void report() {
  NSWindow* window = window_called(@"Main");
  [[window contentView] layoutSubtreeIfNeeded];
  NSTableView* list = table();
  const NSInteger rows = [list numberOfRows], picked = [list selectedRow];
  const NSRect seen = [[[list enclosingScrollView] contentView] bounds];
  const NSInteger top = [list rowAtPoint:NSMakePoint(5, NSMinY(seen) + [[list headerView] frame].size.height + 2)];
  NSResponder* focus = [window firstResponder];
  std::printf("rows=%ld picked=%ld:%s/%s top=%ld focus=%s on=%s text=%s\n", static_cast<long>(rows), static_cast<long>(picked),
              picked < 0 ? "-" : [cell(picked, 0) UTF8String], picked < 0 ? "-" : [cell(picked, 1) UTF8String], static_cast<long>(top),
              focus == list ? "table" : [focus isKindOfClass:[NSText class]] ? "field" : "other", [buttons(window) UTF8String],
              [[field(window, NO) stringValue] UTF8String]);
}

NSEvent* mouse(NSEventType type, NSInteger row) {
  const NSRect place = [table() rectOfRow:row];
  return [NSEvent mouseEventWithType:type
                            location:[table() convertPoint:NSMakePoint(NSMinX(place) + 10, NSMidY(place)) toView:nil]
                       modifierFlags:0
                           timestamp:[[NSProcessInfo processInfo] systemUptime]
                        windowNumber:[[table() window] windowNumber]
                             context:nil
                         eventNumber:0
                          clickCount:1
                            pressure:1];
}

void run(const std::string& step) {
  NSWindow* window = window_called(@"Main");
  NSWindow* other = window_called(@"Other");
  const std::string what = step.substr(0, step.find(':'));
  const std::string value = step.find(':') == std::string::npos ? "" : step.substr(step.find(':') + 1);
  if (what == "click") {
    NSIndexSet* row = [NSIndexSet indexSetWithIndex:static_cast<NSUInteger>(std::atoi(value.c_str()))];
    [table() selectRowIndexes:[[table() delegate] tableView:table() selectionIndexesForProposedSelection:row] byExtendingSelection:NO];
  } else if (what == "down") {
    [table() keyDown:[NSEvent keyEventWithType:NSEventTypeKeyDown
                                      location:NSZeroPoint
                                 modifierFlags:NSEventModifierFlagFunction | NSEventModifierFlagNumericPad
                                     timestamp:[[NSProcessInfo processInfo] systemUptime]
                                  windowNumber:[window windowNumber]
                                       context:nil
                                    characters:@"\uF701"
                   charactersIgnoringModifiers:@"\uF701"
                                     isARepeat:NO
                                       keyCode:125]];
  } else if (what == "rightclick") {
    [table() rightMouseDown:mouse(NSEventTypeRightMouseDown, std::atoi(value.c_str()))];
  } else if (what == "press") {
    NSWindow* front = [other isVisible] ? other : window;
    for (NSView* view in views(front, [NSButton class]))
      if ([[(NSButton*)view title] isEqualToString:[NSString stringWithUTF8String:value.c_str()]]) [(NSButton*)view performClick:nil];
  } else if (what == "scroll") {
    NSClipView* clip = [[table() enclosingScrollView] contentView];
    [clip scrollToPoint:NSMakePoint(0, NSMinY([table() rectOfRow:std::atoi(value.c_str())]) - [[table() headerView] frame].size.height)];
    [[table() enclosingScrollView] reflectScrolledClipView:clip];
  } else if (step == "focus:table") {
    [window makeFirstResponder:table()];
  } else if (step == "focus:field") {
    [window makeFirstResponder:field(window, YES)];
#ifdef FORGE_I18N
  } else if (what == "lang") {
    forge_app::choose_language(value);
#endif
  } else if (what == "other") {
    std::printf("other shown=%d text=%s on=%s\n", static_cast<int>([other isVisible]), [[field(other, NO) stringValue] UTF8String], [buttons(other) UTF8String]);
  } else if (what == "close") {
    [other performClose:nil];
  }
}

void next() {
  if (g_next >= g_steps.size()) std::exit(0);
  run(g_steps[g_next++]);
  // What was left for the main loop comes first.
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 80 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
    report();
    std::fflush(stdout);
    next();
  });
}

}  // namespace

int main(int argc, char** argv) {
  g_steps.assign(argv + 1, argv + argc);
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 600 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
    next();
  });
  [[NSNotificationCenter defaultCenter] addObserverForName:NSMenuDidBeginTrackingNotification
                                                    object:nil
                                                     queue:nil
                                                usingBlock:^(NSNotification* note) {
    NSMenu* menu = [note object];
    for (NSMenuItem* item in [menu itemArray]) std::printf("menu %s %d\n", [[item title] UTF8String], static_cast<int>([item isEnabled]));
    [menu performSelector:@selector(cancelTracking) withObject:nil afterDelay:0.2 inModes:@[ NSRunLoopCommonModes ]];
  }];
  return forge_app::run_ui(0, nullptr);
}

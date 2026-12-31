// Runs the generated macOS UI for real and does to it what a person does, as given in the arguments; prints what comes
// of it, then exits:
//   key:MODS:CODE        a key typed (MODS: c command, s shift; CODE: the virtual key code)
//   shortcut:MODS:CODE   the same, matched against the key equivalents
//   offer:delete         Delete offered to the menu bar: whether it takes it
//   rightclick:TITLE     a right click on the button of that title; the menu that opens is told and closed
//   rightclickrow:N      a right click on the Nth row of the first table
//   trayimage            the image of the status item: template or not, its points and the pixels of each drawing
//   trayrightclick       a right click on the status item; while its menu is open, whether the item itself holds it, and
//                        after it, whether it let it go
//   log                  the text of the first label, which the handlers write
//   menu                 the menu bar: title|key|state|enabled, submenus indented
//   focus:area|field|button|none   the first field of several lines, or of one, or a button of the group
//   area                 the text of the first field of several lines
//   focused              the class of what has the focus
//   scroll               the offset of the first view that scrolls, its content and its own height
//   tab                  Tab, pressed
//   context              the context menu of the label and of the group box
#import <Cocoa/Cocoa.h>

#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

#include "forge_app.hpp"

namespace {

std::vector<std::string> g_steps;
std::size_t g_next = 0;

NSWindow* window_of_app() {
  for (NSWindow* window in [NSApp windows])
    if ([[window title] isEqualToString:@"Main"]) return window;
  return nil;
}

void collect(NSView* view, NSMutableArray<NSView*>* all) {
  [all addObject:view];
  for (NSView* child in [view subviews]) collect(child, all);
}

NSArray<NSView*>* views() {
  NSMutableArray<NSView*>* all = [NSMutableArray array];
  collect([window_of_app() contentView], all);
  return all;
}

NSTextView* area() {
  for (NSView* view in views())
    if ([view isKindOfClass:[NSTextView class]] && ![(NSTextView*)view isFieldEditor]) return (NSTextView*)view;
  return nil;
}

NSTextField* text_field(BOOL editable) {
  for (NSView* view in views())
    if ([view isKindOfClass:[NSTextField class]] && [(NSTextField*)view isEditable] == editable) return (NSTextField*)view;
  return nil;
}

void print_menu(NSMenu* menu, int depth) {
  for (NSMenuItem* item in [menu itemArray]) {
    if ([item isSeparatorItem]) {
      std::printf("%*s-\n", depth * 2, "");
      continue;
    }
    NSString* key = [item keyEquivalent];
    const unichar first = [key length] > 0 ? [key characterAtIndex:0] : 0;
    NSString* title = depth == 0 && [item submenu] ? [[item submenu] title] : [item title];  // the bar shows the menu's title
    std::printf("%*s%s|%04x|%d|%d\n", depth * 2, "", [title UTF8String], first, (int)[item state], (int)[item isEnabled]);
    if ([item submenu] && depth >= 0) print_menu([item submenu], depth + 1);
  }
}

// Built from the key itself, like a press on the keyboard (its characters and flags are those the system gives it),
// and sent to NSApplication as typed in the window of the app. A program that a test starts is not the active one, so
// there are two ways: the event of the key itself is matched against the key equivalents like a real one (a shortcut),
// but is delivered to the field only where the program is the active one; one made again with its characters is delivered (typing).
void press(CGEventFlags flags, CGKeyCode code, bool shortcut) {
  NSWindow* window = window_of_app();
  for (bool down : {true, false}) {
    CGEventRef key = CGEventCreateKeyboardEvent(nullptr, code, down);
    CGEventSetFlags(key, flags | (code == 97 ? kCGEventFlagMaskSecondaryFn : 0));
    CGEventSetIntegerValueField(key, (CGEventField)51, window.windowNumber);  // its window: the headers do not name it
    NSEvent* made = [NSEvent eventWithCGEvent:key];
    CFRelease(key);
    [NSApp sendEvent:shortcut ? made
                              : [NSEvent keyEventWithType:made.type
                                                 location:NSZeroPoint
                                            modifierFlags:made.modifierFlags
                                                timestamp:made.timestamp
                                             windowNumber:window.windowNumber
                                                  context:nil
                                               characters:made.characters
                              charactersIgnoringModifiers:made.charactersIgnoringModifiers
                                                isARepeat:NO
                                                  keyCode:code]];
  }
}

NSStatusBarButton* tray_button() {
  for (NSWindow* window in [NSApp windows]) {
    NSMutableArray<NSView*>* all = [NSMutableArray array];
    if ([window contentView]) collect([window contentView], all);
    for (NSView* view in all)
      if ([view isKindOfClass:[NSStatusBarButton class]]) return (NSStatusBarButton*)view;
  }
  return nil;
}

NSStatusItem* tray_item() { return [(NSObject*)[tray_button() target] valueForKey:@"item"]; }

void run(const std::string& step) {
  NSWindow* window = window_of_app();
  [[window contentView] layoutSubtreeIfNeeded];
  if (step.rfind("key:", 0) == 0 || step.rfind("shortcut:", 0) == 0) {
    NSArray<NSString*>* parts = [[NSString stringWithUTF8String:step.c_str()] componentsSeparatedByString:@":"];
    CGEventFlags flags = 0;
    if ([parts[1] containsString:@"c"]) flags |= kCGEventFlagMaskCommand;
    if ([parts[1] containsString:@"s"]) flags |= kCGEventFlagMaskShift;
    press(flags, (CGKeyCode)[parts[2] intValue], step[0] == 's');
  } else if (step == "offer:delete") {
    CGEventRef key = CGEventCreateKeyboardEvent(nullptr, 51, true);
    CGEventSetIntegerValueField(key, (CGEventField)51, window.windowNumber);
    std::printf("taken %d\n", (int)[[NSApp mainMenu] performKeyEquivalent:[NSEvent eventWithCGEvent:key]]);
    CFRelease(key);
  } else if (step.rfind("rightclick:", 0) == 0) {
    NSString* title = [NSString stringWithUTF8String:step.substr(11).c_str()];
    for (NSView* view in views()) {
      if (![view isKindOfClass:[NSButton class]] || ![[(NSButton*)view title] isEqualToString:title]) continue;
      const NSPoint at = [view convertPoint:NSMakePoint(NSMidX([view bounds]), NSMidY([view bounds])) toView:nil];
      [NSApp sendEvent:[NSEvent mouseEventWithType:NSEventTypeRightMouseDown
                                          location:at
                                     modifierFlags:0
                                         timestamp:[[NSProcessInfo processInfo] systemUptime]
                                      windowNumber:window.windowNumber
                                           context:nil
                                       eventNumber:0
                                        clickCount:1
                                          pressure:1]];
    }
  } else if (step.rfind("rightclickrow:", 0) == 0) {
    for (NSView* view in views()) {
      if (![view isKindOfClass:[NSTableView class]]) continue;
      NSTableView* table = (NSTableView*)view;
      const NSRect row = [table rectOfRow:std::atoi(step.c_str() + 14)];
      const NSPoint at = [table convertPoint:NSMakePoint(NSMinX(row) + 10, NSMidY(row)) toView:nil];
      // To the table itself, as AppKit does with a click of the mouse: it is what asks for the menu.
      NSEvent* press = [NSEvent mouseEventWithType:NSEventTypeRightMouseDown
                                          location:at
                                     modifierFlags:0
                                         timestamp:[[NSProcessInfo processInfo] systemUptime]
                                      windowNumber:window.windowNumber
                                           context:nil
                                       eventNumber:0
                                        clickCount:1
                                          pressure:1];
      @try {
        [table rightMouseDown:press];
      } @catch (NSException* thrown) {
        std::printf("thrown %s\n", [[thrown reason] UTF8String]);
      }
      std::printf("selected %ld\n", static_cast<long>([table selectedRow]));
      break;
    }
  } else if (step == "trayimage") {
    for (NSWindow* other in [NSApp windows]) {
      NSMutableArray<NSView*>* all = [NSMutableArray array];
      if ([other contentView]) collect([other contentView], all);
      for (NSView* view in all) {
        if (![view isKindOfClass:[NSStatusBarButton class]]) continue;
        NSImage* image = [(NSButton*)view image];
        std::printf("trayimage %d %dx%d", (int)[image isTemplate], (int)[image size].width, (int)[image size].height);
        for (NSImageRep* drawing in [image representations]) std::printf(" %d", (int)[drawing pixelsWide]);
        std::printf("\n");
      }
    }
  } else if (step == "trayrightclick") {
    NSStatusBarButton* button = tray_button();
    const NSPoint at = [button convertPoint:NSMakePoint(NSMidX([button bounds]), NSMidY([button bounds])) toView:nil];
    auto click = [&](NSEventType type) {
      return [NSEvent mouseEventWithType:type
                                location:at
                           modifierFlags:0
                               timestamp:[[NSProcessInfo processInfo] systemUptime]
                            windowNumber:[[button window] windowNumber]
                                 context:nil
                             eventNumber:0
                              clickCount:1
                                pressure:1];
    };
    [NSApp postEvent:click(NSEventTypeRightMouseUp) atStart:YES];  // the button waits for it
    [NSApp sendEvent:click(NSEventTypeRightMouseDown)];
    std::printf("after %d\n", (int)([tray_item() menu] != nil));
  } else if (step == "log") {
    std::printf("log %s\n", [[text_field(NO) stringValue] UTF8String]);
  } else if (step == "menu") {
    print_menu([NSApp mainMenu], 0);
  } else if (step == "focus:area") {
    [window makeFirstResponder:area()];
    [area() setSelectedRange:NSMakeRange([[area() string] length], 0)];
  } else if (step == "focus:field") {
    [window makeFirstResponder:text_field(YES)];
  } else if (step == "focus:button") {
    for (NSView* view in views())
      if ([view isKindOfClass:[NSButton class]] && [[(NSButton*)view title] isEqualToString:@"Button 1"]) [window makeFirstResponder:view];
  } else if (step == "focus:none") {
    [window makeFirstResponder:nil];
  } else if (step == "area") {
    std::printf("area %s\n", [[[area() string] stringByReplacingOccurrencesOfString:@"\n" withString:@"/"] UTF8String]);
  } else if (step == "focused") {
    NSResponder* focus = [window firstResponder];
    NSString* what = [focus isKindOfClass:[NSButton class]] ? [(NSButton*)focus title] : [focus isKindOfClass:[NSText class]] ? ([(NSText*)focus isFieldEditor] ? @"field" : @"area") : @"other";
    std::printf("focused %s %d\n", [what UTF8String], [focus isKindOfClass:[NSView class]] ? (int)!NSIsEmptyRect([(NSView*)focus visibleRect]) : 0);
  } else if (step == "scroll") {
    for (NSView* view in views()) {
      if (![view isKindOfClass:[NSScrollView class]] || [[(NSScrollView*)view documentView] isKindOfClass:[NSTextView class]]) continue;
      NSScrollView* scroll = (NSScrollView*)view;
      const NSRect seen = [[scroll contentView] bounds];
      std::printf("scroll %d %d %d\n", (int)seen.origin.y, (int)NSHeight([[scroll documentView] frame]), (int)NSHeight(seen));
      break;
    }
  } else if (step == "context") {
    for (NSView* view in views()) {
      if (![view menu] || [view isKindOfClass:[NSText class]] || [view isKindOfClass:[NSPopUpButton class]]) continue;
      std::printf("context %s\n", [[view className] isEqualToString:@"NSBox"] ? "box" : "view");
      print_menu([view menu], 1);
    }
  }
  std::fflush(stdout);
}

void next() {
  if (g_next >= g_steps.size()) std::exit(0);
  run(g_steps[g_next++]);
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 60 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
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
    std::printf("opened %s\n", [[[menu itemAtIndex:0] title] UTF8String]);
    if (tray_button()) std::printf("held %d\n", (int)([tray_item() menu] == menu));
    std::fflush(stdout);
    [menu performSelector:@selector(cancelTracking) withObject:nil afterDelay:0.2 inModes:@[ NSRunLoopCommonModes ]];
  }];
  return forge_app::run_ui(0, nullptr);
}

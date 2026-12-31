// The tray icon on macOS: an NSStatusItem. A click brings the window back, a right click or Control with a click opens
// the menu. Include it once, in the file of the app's window.
#pragma once
#import <Cocoa/Cocoa.h>

@interface ForgeTray : NSObject
@property(strong) NSStatusItem* item;
@property(strong) NSMenu* menu;
@property(strong) NSWindow* window;
@property(copy) BOOL (^keeps)(void);  // whether closing the window hides it
@property BOOL hidden;                // the window went to the tray
- (void)show;
- (void)click:(NSStatusBarButton*)button;
@end

@implementation ForgeTray
- (void)show {
  self.hidden = NO;
  [NSApp unhide:nil];
  if ([self.window isMiniaturized]) [self.window deminiaturize:nil];
  [self.window makeKeyAndOrderFront:nil];
  [NSApp activateIgnoringOtherApps:YES];
}

- (void)click:(NSStatusBarButton*)button {
  NSEvent* event = [NSApp currentEvent];
  if ([event type] == NSEventTypeRightMouseUp || ([event modifierFlags] & NSEventModifierFlagControl)) {
    // As the system opens it, under the menu bar: the item holds the menu only meanwhile, or a left click would open
    // it too.
    self.item.menu = self.menu;
    [button performClick:nil];  // returns when the menu closes
    self.item.menu = nil;
  } else {
    [self show];
  }
}
@end

namespace forge_tray {

inline ForgeTray* g_tray = nil;

inline void add(NSWindow* window, NSMenu* menu, NSString* title, BOOL (^keeps)(void)) {
  g_tray = [[ForgeTray alloc] init];
  g_tray.window = window;
  g_tray.menu = menu;
  g_tray.keeps = keeps;
  g_tray.item = [[NSStatusBar systemStatusBar] statusItemWithLength:NSSquareStatusItemLength];
  NSImage* icon = [[NSApp applicationIconImage] copy];
  [icon setSize:NSMakeSize(18, 18)];
  NSStatusBarButton* button = [g_tray.item button];
  [button setImage:icon];
  [button setToolTip:title];
  [button setAccessibilityLabel:title];
  [button setTarget:g_tray];
  [button setAction:@selector(click:)];
  [button sendActionOn:NSEventMaskLeftMouseUp | NSEventMaskRightMouseUp];
}

// forge.trayIcon: a drawing of one colour in place of the app's icon. A template image is black with its opacity, and
// the menu bar colours it: white on a dark one, black on a light one. `once` is 18 pixels square, `twice` 36.
inline void use_template(const unsigned char* once, const unsigned char* twice) {
  NSImage* icon = [[NSImage alloc] initWithSize:NSMakeSize(18, 18)];
  for (NSInteger size : {18, 36}) {
    const unsigned char* alpha = size == 18 ? once : twice;
    NSBitmapImageRep* pixels = [[NSBitmapImageRep alloc] initWithBitmapDataPlanes:nullptr pixelsWide:size pixelsHigh:size bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO colorSpaceName:NSDeviceRGBColorSpace bytesPerRow:size * 4 bitsPerPixel:32];
    unsigned char* data = [pixels bitmapData];
    for (NSInteger i = 0; i < size * size; ++i) {
      data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = 0;
      data[i * 4 + 3] = alpha[i];
    }
    [pixels setSize:[icon size]];
    [icon addRepresentation:pixels];
  }
  [icon setTemplate:YES];
  [[g_tray.item button] setImage:icon];
}

inline void show() { [g_tray show]; }
inline BOOL keeps() { return g_tray.keeps && g_tray.keeps(); }
// Whether the app goes on without a window on screen: the option may have been turned off while it is in the tray.
inline BOOL stays() { return keeps() || g_tray.hidden; }

// windowShouldClose: the app's window hides instead, while closing keeps the app in the tray.
inline BOOL close(NSWindow* sender) {
  if (sender != g_tray.window || !keeps()) return YES;
  [sender orderOut:nil];
  g_tray.hidden = YES;
  return NO;
}

}  // namespace forge_tray

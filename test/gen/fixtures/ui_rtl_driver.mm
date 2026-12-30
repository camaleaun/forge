// Runs the generated macOS UI of an app with a right-to-left pack for real and prints where the controls are, as
// name=x,width in the window content (the alignment rectangle). Each argument is one step: "lang:<tag>" chooses a
// language, <w>x<h> resizes the window and any other text clicks the visible button with that title. A line is printed at the start and after each step.
#import <Cocoa/Cocoa.h>

#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

#include "forge_app.hpp"

namespace {

std::vector<std::string> g_steps;
std::size_t g_next = 0;

void collect(NSView* view, NSMutableArray<NSView*>* out) {
  if ([view isHidden]) return;
  if ([view isKindOfClass:[NSButton class]] || [view isKindOfClass:[NSTextField class]] || [view isKindOfClass:[NSProgressIndicator class]]) {
    [out addObject:view];
    return;
  }
  for (NSView* child in [view subviews]) collect(child, out);
}

std::string name_of(NSView* view) {
  if ([view isKindOfClass:[NSButton class]]) return [[(NSButton*)view title] UTF8String];
  if ([view isKindOfClass:[NSTextField class]]) return [[(NSTextField*)view stringValue] UTF8String];
  return "bar";
}

std::string extra(NSView* view) {
  if ([view isKindOfClass:[NSTextField class]]) return [(NSTextField*)view alignment] == NSTextAlignmentRight ? ",right" : ",left";
  if ([view isKindOfClass:[NSProgressIndicator class]]) return [view userInterfaceLayoutDirection] == NSUserInterfaceLayoutDirectionRightToLeft ? ",rtl" : ",ltr";
  return "";
}

NSWindow* window() { return [[NSApp windows] firstObject]; }

void report() {
  NSView* content = [window() contentView];
  [content layoutSubtreeIfNeeded];
  NSMutableArray<NSView*>* views = [NSMutableArray array];
  collect(content, views);
  for (NSView* view in views) {
    const NSRect f = [view convertRect:[view alignmentRectForFrame:[view bounds]] toView:content];
    std::printf("%s=%d,%d%s ", name_of(view).c_str(), (int)f.origin.x, (int)f.size.width, extra(view).c_str());
  }
  std::printf("\n");
  std::fflush(stdout);
  // FORGE_SHOT=<folder>: a picture of the window content after each step, to look at.
  if (const char* folder = std::getenv("FORGE_SHOT")) {
    [window() setAppearance:[NSAppearance appearanceNamed:NSAppearanceNameAqua]];
    NSBitmapImageRep* shot = [content bitmapImageRepForCachingDisplayInRect:[content bounds]];
    [content cacheDisplayInRect:[content bounds] toBitmapImageRep:shot];
    [[shot representationUsingType:NSBitmapImageFileTypePNG properties:@{}] writeToFile:[NSString stringWithFormat:@"%s/%zu.png", folder, g_next] atomically:YES];
  }
}

void step() {
  report();
  if (g_next >= g_steps.size()) std::exit(0);
  const std::string wanted = g_steps[g_next++];
  int width = 0, height = 0;
  if (std::sscanf(wanted.c_str(), "%dx%d", &width, &height) == 2) {
    [window() setContentSize:NSMakeSize(width, height)];
  } else if (wanted.rfind("lang:", 0) == 0) {
    forge_app::choose_language(wanted.substr(5));
  } else {
    NSMutableArray<NSView*>* views = [NSMutableArray array];
    collect([window() contentView], views);
    for (NSView* view in views)
      if ([view isKindOfClass:[NSButton class]] && name_of(view) == wanted) [(NSButton*)view performClick:nil];
  }
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 300 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
    step();
  });
}

}  // namespace

int main(int argc, char** argv) {
  for (int i = 1; i < argc; ++i) g_steps.push_back(argv[i]);
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 600 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
    step();
  });
  return forge_app::run_ui(0, nullptr);
}

// Drives runtime/uninstall_macos.hpp with what it is given: a temporary home, a fake app and a fake Trash. Nothing here
// calls the real Trash, the real preferences or the handlers of the system, and no window is shown.
#import <Cocoa/Cocoa.h>

#include <cstdio>
#include <string>

#include "uninstall_macos.hpp"

using forge_uninstall::Answer;

static forge_uninstall::Words words() {
  return {@"Uninstall X…", @"Remove X?", @"Also delete", @"Remove", @"Cancel", @"disk", @"denied", @"failed", @"OK"};
}

static void print_menu(NSMenu* menu) {
  for (NSMenuItem* item in [menu itemArray]) std::printf("%s\n", item.separatorItem ? "-" : item.title.UTF8String);
}

int main(int, char** argv) {
  @autoreleasepool {
    const std::string command = argv[1];
    if (command == "blocked") {
      const forge_uninstall::Block block = forge_uninstall::blocked(@(argv[2]));
      std::puts(block == forge_uninstall::Block::None ? "none" : block == forge_uninstall::Block::Disk ? "disk" : "denied");
    } else if (command == "question") {
      NSAlert* alert = forge_uninstall::question(words());
      std::printf("%s\n", alert.messageText.UTF8String);
      for (NSButton* button in alert.buttons) {
        const char* key = [button.keyEquivalent isEqual:@"\e"] ? "escape" : [button.keyEquivalent isEqual:@"\r"] ? "return" : button.keyEquivalent.UTF8String;
        std::printf("button %s [%s]\n", button.title.UTF8String, key);
      }
      std::printf("box %d %s %d\n", (int)alert.showsSuppressionButton, alert.suppressionButton.title.UTF8String, (int)(alert.suppressionButton.state == NSControlStateValueOn));
    } else if (command == "menu") {
      NSMenu* menu = [[NSMenu alloc] init];
      if (std::string(argv[2]) == "about") {
        [menu addItemWithTitle:@"About" action:nil keyEquivalent:@""];
        [menu addItem:[NSMenuItem separatorItem]];
      }
      [menu addItemWithTitle:@"Quit" action:@selector(terminate:) keyEquivalent:@"q"];
      __block NSString* title = @"Uninstall X…";
      forge_uninstall::add(menu, @"local.forge.x", ^{
        forge_uninstall::Words now = words();
        now.item = title;
        return now;
      }, nil);
      print_menu(menu);
      title = @"Desinstalar o X…";  // the language changes; the menu asks again when it opens
      [menu.delegate menuNeedsUpdate:menu];
      print_menu(menu);
    } else if (command == "run") {
      // run <home> <app> <app id> cancel|remove|all [trash-fails]
      NSString* home = @(argv[2]);
      NSString* app = @(argv[3]);
      NSString* appId = @(argv[4]);
      const std::string choice = argv[5];
      const bool fails = argv[6] != nullptr;
      NSFileManager* files = [NSFileManager defaultManager];
      void (^state)(const char*) = ^(const char* step) {
        NSString* support = [home stringByAppendingPathComponent:@"Library/Application Support"];
        NSString* own = [support stringByAppendingPathComponent:appId];
        std::printf("%s agent=%d mark=%d lang=%d\n", step,
                    (int)[files fileExistsAtPath:[home stringByAppendingPathComponent:[NSString stringWithFormat:@"Library/LaunchAgents/%@.plist", appId]]],
                    (int)[files fileExistsAtPath:[own stringByAppendingPathComponent:@"first-run-done"]],
                    (int)[files fileExistsAtPath:[own stringByAppendingPathComponent:@"lang"]]);
      };
      const forge_uninstall::Actions actions = {
          ^{ state("give_back"); },
          ^(NSString* domain) { state([[@"forget " stringByAppendingString:domain] UTF8String]); },
          ^BOOL(NSString* path) {
            state("trash");
            if (fails) return NO;
            return [files moveItemAtPath:path toPath:[home stringByAppendingPathComponent:@"FakeTrash"] error:nil];
          }};
      const bool gone = forge_uninstall::run({app, home, appId}, words(), actions,
          ^Answer(NSAlert*) { return choice == "cancel" ? Answer::Cancel : choice == "all" ? Answer::RemoveAll : Answer::Remove; },
          ^(NSString* text) { std::printf("tell %s\n", text.UTF8String); });
      std::printf("end=%d\n", (int)gone);
    }
  }
  return 0;
}

// "forge": { "uninstall": true }: an item of the application menu that takes the app out of a Mac.
// It removes only what forge itself made for the app, by name; files the person downloaded are never looked at.
#pragma once
#import <Cocoa/Cocoa.h>

#include <sys/mount.h>
#include <unistd.h>

namespace forge_uninstall {

// The texts in the language of the moment, with the name of the app already in them.
struct Words {
  NSString* item;
  NSString* question;
  NSString* settings;
  NSString* remove;
  NSString* cancel;
  NSString* disk;    // running from a disk image or a temporary copy
  NSString* denied;  // no permission to move it
  NSString* failed;  // the Trash refused
  NSString* ok;
};

struct Place {
  NSString* app;    // the bundle
  NSString* home;
  NSString* appId;
};

// What reaches outside the folders of the app: given by the caller, so that tests change nothing of the system.
struct Actions {
  void (^give_back)();  // the links and files go back to the program that had them; nil when the app takes none
  void (^forget)(NSString* appId);
  BOOL (^trash)(NSString* app);
};

enum class Block { None, Disk, Denied };
enum class Answer { Cancel, Remove, RemoveAll };

// Whether the bundle can go to the Trash. A mounted .dmg is a read-only volume.
inline Block blocked(NSString* app) {
  if (app.length == 0) return Block::Denied;  // no file system path can be made of it
  struct statfs volume;
  const bool read_only = statfs(app.fileSystemRepresentation, &volume) == 0 && (volume.f_flags & MNT_RDONLY) != 0;
  if (read_only || [app containsString:@"/AppTranslocation/"]) return Block::Disk;
  const bool movable = [app.pathExtension isEqualToString:@"app"] && access(app.fileSystemRepresentation, W_OK) == 0 &&
                       access(app.stringByDeletingLastPathComponent.fileSystemRepresentation, W_OK) == 0;
  return movable ? Block::None : Block::Denied;
}

// Escape cancels and Return does nothing: removing takes a click. The box starts off.
inline NSAlert* question(const Words& words) {
  NSAlert* alert = [[NSAlert alloc] init];
  alert.messageText = words.question;
  [alert addButtonWithTitle:words.remove].keyEquivalent = @"";
  [alert addButtonWithTitle:words.cancel].keyEquivalent = @"\e";
  alert.showsSuppressionButton = YES;
  alert.suppressionButton.title = words.settings;
  return alert;
}

// True when the app is gone and the program must end without writing anything again.
inline bool run(const Place& place, const Words& words, const Actions& actions, Answer (^ask)(NSAlert*), void (^tell)(NSString*)) {
  const Answer answer = ask(question(words));
  if (answer == Answer::Cancel) return false;
  // The id names the files below: without a plain one, nothing is removed.
  const bool named = place.home.length > 0 && place.appId.length > 0 && ![place.appId hasPrefix:@"."] && ![place.appId containsString:@"/"];
  const Block block = named ? blocked(place.app) : Block::Denied;
  if (block != Block::None) {
    tell(block == Block::Disk ? words.disk : words.denied);
    return false;
  }
  // First, while the preferences that name the previous program are still there.
  if (actions.give_back) actions.give_back();
  NSFileManager* files = [NSFileManager defaultManager];
  NSString* library = [place.home stringByAppendingPathComponent:@"Library"];
  NSString* support = [[library stringByAppendingPathComponent:@"Application Support"] stringByAppendingPathComponent:place.appId];
  [files removeItemAtPath:[library stringByAppendingFormat:@"/LaunchAgents/%@.plist", place.appId] error:nil];
  [files removeItemAtPath:[support stringByAppendingPathComponent:@"first-run-done"] error:nil];
  if (answer == Answer::RemoveAll) {
    actions.forget(place.appId);
    [files removeItemAtPath:[support stringByAppendingPathComponent:@"lang"] error:nil];
  }
  rmdir(support.fileSystemRepresentation);  // only when nothing else is in it
  if (actions.trash(place.app)) return true;
  tell(words.failed);
  return false;
}

}  // namespace forge_uninstall

// The menu item: it asks for its texts each time the menu opens, so they follow the language.
@interface ForgeUninstall : NSObject <NSMenuDelegate>
@property(nonatomic, copy) forge_uninstall::Words (^words)();
@property(nonatomic, copy) void (^giveBack)();
@property(nonatomic, copy) NSString* appId;
@property(nonatomic, strong) NSMenuItem* item;
@end

@implementation ForgeUninstall

- (void)menuNeedsUpdate:(NSMenu*)menu {
  _item.title = _words().item;
}

- (void)uninstall:(id)sender {
  const forge_uninstall::Words words = _words();
  NSBundle* bundle = [NSBundle mainBundle];
  // A program outside its bundle has the folder it is in as "bundle": it is not an app to remove.
  const forge_uninstall::Place place = {[bundle.bundleIdentifier isEqualToString:_appId] ? bundle.bundlePath : @"", NSHomeDirectory(), _appId};
  const forge_uninstall::Actions actions = {
      _giveBack,
      ^(NSString* domain) {
        [[NSUserDefaults standardUserDefaults] removePersistentDomainForName:domain];
        [[NSUserDefaults standardUserDefaults] synchronize];
      },
      ^BOOL(NSString* app) {
        return [[NSFileManager defaultManager] trashItemAtURL:[NSURL fileURLWithPath:app] resultingItemURL:nil error:nil];
      }};
  [NSApp activateIgnoringOtherApps:YES];
  const bool gone = forge_uninstall::run(place, words, actions,
      ^forge_uninstall::Answer(NSAlert* alert) {
        if ([alert runModal] != NSAlertFirstButtonReturn) return forge_uninstall::Answer::Cancel;
        return alert.suppressionButton.state == NSControlStateValueOn ? forge_uninstall::Answer::RemoveAll : forge_uninstall::Answer::Remove;
      },
      ^(NSString* text) {
        NSAlert* alert = [[NSAlert alloc] init];
        alert.messageText = text;
        [alert addButtonWithTitle:words.ok];
        [alert runModal];
      });
  // Not terminate: the windows would keep their settings on the way out.
  if (gone) _exit(0);
}

@end

namespace forge_uninstall {

// Puts the item before Quit, the last one of the application menu.
inline void add(NSMenu* menu, NSString* appId, Words (^words)(), void (^give_back)()) {
  static ForgeUninstall* owner;  // the menu item does not keep its target
  owner = [[ForgeUninstall alloc] init];
  owner.words = words;
  owner.giveBack = give_back;
  owner.appId = appId;
  owner.item = [[NSMenuItem alloc] initWithTitle:words().item action:@selector(uninstall:) keyEquivalent:@""];
  owner.item.target = owner;
  NSInteger at = menu.numberOfItems - 1;
  if (at > 0 && ![menu itemAtIndex:at - 1].separatorItem) [menu insertItem:[NSMenuItem separatorItem] atIndex:at++];
  [menu insertItem:owner.item atIndex:at];
  [menu insertItem:[NSMenuItem separatorItem] atIndex:at + 1];
  menu.delegate = owner;
}

}  // namespace forge_uninstall

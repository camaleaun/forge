// <tray> on macOS: what the app's delegate does besides, so that the window can hide in the tray and come back.
export function withMacTray(source: string): string {
  return source
    .replace('#include "forge_app.hpp"\n', '#include "forge_app.hpp"\n#include "tray_macos.hpp"\n')
    .replace('ForgeTarget : NSObject <NSApplicationDelegate>\n', 'ForgeTarget : NSObject <NSApplicationDelegate, NSWindowDelegate>\n')
    .replace('    [window center];\n', '    [window center];\n    [window setDelegate:target];\n')
    .replace('- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication*)app {\n  return YES;\n}\n', `- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication*)app {
  return !forge_tray::stays();  // closing another window while this one is hidden must not end the app
}

- (BOOL)applicationShouldHandleReopen:(NSApplication*)app hasVisibleWindows:(BOOL)visible {
  forge_tray::show();
  return NO;
}

- (BOOL)windowShouldClose:(NSWindow*)sender {
  return forge_tray::close(sender);
}

- (void)invokeFront:(id)sender {
  [NSApp activateIgnoringOtherApps:YES];
  [self invoke:sender];
}

- (void)showMain:(id)sender {
  forge_tray::show();
}
`);
}

// forge.trayIcon: the status item takes that drawing instead of the icon of the app.
export function withTrayTemplate(source: string): string {
  return source
    .replace('#include "tray_macos.hpp"\n', '#include "tray_macos.hpp"\n#include "forge_tray_template.hpp"\n')
    .replace(/^([ \t]*)forge_tray::add\(.*\n/m, (line, indent) => `${line}${indent}forge_tray::use_template(kTrayTemplate, kTrayTemplate2x);\n`);
}

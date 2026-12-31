// "forge": { "uninstall": true } on macOS: the item of the application menu, added to the app's own file.
import type { Ir } from '../ir/types.ts';
import { objcString, cppString } from './escape.ts';

export function withMacUninstall(source: string, ir: Ir, appId: string, translated: boolean): string {
  const name = ir.app.displayName ?? ir.app.name;
  // In the order of forge_uninstall::Words.
  const words = [
    'Uninstall %s…',
    'Remove %s?',
    translated ? 'Also delete the settings and the downloaded languages' : 'Also delete the settings',
    'Remove',
    'Cancel',
    '%s is running from a disk image or from a temporary copy. Move it to the Applications folder, open it from there and try again.',
    'You do not have permission to move %s to the Trash. Nothing was removed.',
    '%s could not be moved to the Trash. Drag it there from the Finder.',
    'OK',
  ];
  const values = words.map((text) => (translated ? `say(Text::tr(${cppString(text)}))` : objcString(text.replace('%s', () => name))));
  const say = translated
    ? `      NSString* (^say)(const Text&) = ^NSString*(const Text& text) {
        return [[NSString stringWithUTF8String:render(text).c_str()] stringByReplacingOccurrencesOfString:@"%s" withString:${objcString(name)}];
      };
`
    : '';
  const back = source.includes('void set_default(bool on)') ? '^{ set_default(false); }' : 'nil';
  const add = `    forge_uninstall::add(appMenu, ${objcString(appId)}, ^{
${say}      return forge_uninstall::Words{${values.join(', ')}};
    }, ${back});
`;
  return source
    .replace('#include "forge_app.hpp"\n', '#include "forge_app.hpp"\n#include "uninstall_macos.hpp"\n')
    .replace('    [appItem setSubmenu:appMenu];\n', (line) => add + line);
}

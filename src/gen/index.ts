import { asLinuxWindow, asMacWindow, windowFlags, withWindowMembers } from './extra-windows.ts';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderDmgBackground } from '../dmg/background.ts';
import { buildIcns } from '../icon/icns.ts';
import { buildIco } from '../icon/ico.ts';
import { buildGlassIcon } from '../icon/glass.ts';
import type { GlassLayers } from '../icon/glass.ts';
import { encodePng } from '../dmg/png.ts';
import { rasterizeSvg } from '../icon/raster.ts';
import { parseSvg } from '../icon/svg.ts';
import { withBuiltinMessages } from '../i18n/builtin.ts';
import type { Ir } from '../ir/types.ts';
import { appIdFor } from '../project/app-id.ts';
import { opensHeader } from './opens.ts';
import { withMacUninstall } from './macos-uninstall.ts';
import { checkPieces } from './pieces.ts';
import { generateActionsCpp } from './actions-cpp.ts';
import { generateAppHeader } from './app-header.ts';
import { generateProgramCpp, generateProgramHeader, isCompiled } from './program.ts';
import type { NativeFile } from '../project/native.ts';
import { generateCliRouter } from './cli-router.ts';
import { generateCmake } from './cmake.ts';
import { generateCmakeLinux } from './cmake-linux.ts';
import { generateCmakeWindows } from './cmake-windows.ts';
import { compressFiles } from './windows-compress.ts';
import { generateDmgSetupScript } from './dmg.ts';
import { generateIconsHeader } from './icons-cpp.ts';
import { generateTrayIcon, generateTrayTemplate } from './tray-icon.ts';
import { withTrayTemplate } from './macos-tray.ts';
import { hasRtlPack } from './i18n-options.ts';
import { hasMnemonics } from '../i18n/mnemonic.ts';
import { englishIr } from '../ir/text.ts';
import type { I18nGenOptions } from './i18n-options.ts';
import { LINUX_ICON_SIZES, generateDesktopEntry, generateMetainfo } from './linux-desktop.ts';
import type { PackageMeta } from './linux-desktop.ts';
import { generateLinuxUi } from './linux.ts';
import { takesCtrlQ } from './linux-menus.ts';
import { generateMacosUi, savesByTable } from './macos.ts';
import { generateMessagesCpp } from './messages-cpp.ts';
import { generateSnapcraft } from './snap.ts';
import { MSI_PATCH, generateManifest, generateResources } from './windows-resources.ts';
import { generateSetupInfo } from './windows-setup.ts';
import { drivesInstall } from './install.ts';
import { LIGHT_THEME_HPP } from './windows-light.ts';
import { generateWindowsUi } from './windows.ts';

export const TARGETS = ['macos', 'linux', 'windows'];
// Hand-written runtime sources that the build copies next to the generated files.
export const RUNTIME_FILES = ['main.cpp', 'cli_surface.hpp'];
// Windows has no layout containers and no console in a window program: the runtime brings both, and the setup.
export const UI_RUNTIME_FILES_WINDOWS = ['win_kit.hpp', 'win_theme.hpp', 'win_theme.cpp', 'win_console.cpp', 'win_setup.hpp', 'win_setup.cpp', 'win_wizard.hpp', 'win_wizard.cpp'];
// The app's own first-run screens. Windows runs them from its installer; the others on the first run.
export const SETUP_SCREENS_RUNTIME_FILES = ['setup_screens.hpp', 'setup_screens.cpp'];
// forge::remote (the HTTP layer) is copied only for apps that use it: today those with language packs.
export const HTTP_RUNTIME_FILES_MACOS = ['http.hpp', 'http_adapter.hpp', 'http_common.cpp', 'http_macos.mm'];
export const HTTP_RUNTIME_FILES_LINUX = ['http.hpp', 'http_adapter.hpp', 'http_common.cpp', 'http_linux.cpp'];
export const HTTP_RUNTIME_FILES_WINDOWS = ['http.hpp', 'http_adapter.hpp', 'http_common.cpp', 'http_windows.cpp'];
// The i18n runtime is copied only for apps that have language packs.
export const I18N_RUNTIME_FILES = ['i18n_loader.hpp', 'i18n.hpp', 'i18n.cpp', 'i18n_common.cpp', 'i18n_platform.hpp', 'i18n_macos.mm'];
// Linux shares the loader core and swaps the platform adapter (i18n_platform.hpp is its interface).
export const I18N_RUNTIME_FILES_LINUX = ['i18n_loader.hpp', 'i18n.hpp', 'i18n.cpp', 'i18n_common.cpp', 'i18n_platform.hpp', 'i18n_linux.cpp'];
export const I18N_RUNTIME_FILES_WINDOWS = ['i18n_loader.hpp', 'i18n.hpp', 'i18n.cpp', 'i18n_common.cpp', 'i18n_platform.hpp', 'i18n_windows.cpp'];
// The drawing code is copied, and compiled, only for apps that show icons.
export const ICON_RUNTIME_FILES = { macos: ['icon_data.hpp', 'icon_macos.hpp'], linux: ['icon_data.hpp', 'icon_linux.hpp'], windows: ['icon_data.hpp', 'win_icon.hpp', 'win_icon.cpp'] };
// Only apps with a right-to-left language pack carry the code that mirrors their windows.
export const RTL_RUNTIME_FILES = { macos: ['rtl_macos.hpp'] };
// What an app fed by its program has (src/gen/program.ts).
export const PROGRAM_RUNTIME_FILES = ['rows.hpp', 'program_ui.hpp', 'program_ui.cpp', 'program_main.cpp'];
export function hasIcons(ir: Ir | undefined): boolean {
  return (ir?.icons?.length ?? 0) > 0;
}
export function hasPacks(i18n: I18nGenOptions | undefined): i18n is I18nGenOptions {
  return i18n !== undefined && i18n.packs.length > 0;
}
// The one decision for the HTTP library: language packs that may be downloaded, or an app source that uses a
// remote feature (none yet: `ir.uses.remote` is the hook a future remote effect sets).
export function needsHttp(ir: Ir | undefined, i18n: I18nGenOptions | undefined): boolean {
  // A bundled pack is served from memory: downloads matter only while some pack is not bundled.
  const downloadable = hasPacks(i18n) && i18n.download && i18n.packs.some((pack) => pack.tag !== i18n.bundle?.tag);
  return downloadable || ir?.uses?.remote === true;
}
export function runtimeFilesFor(i18n?: I18nGenOptions, target = 'macos', ir?: Ir): string[] {
  const [ui, loader, http] = target === 'windows'
    ? [UI_RUNTIME_FILES_WINDOWS, I18N_RUNTIME_FILES_WINDOWS, HTTP_RUNTIME_FILES_WINDOWS]
    : target === 'linux' ? [[], I18N_RUNTIME_FILES_LINUX, HTTP_RUNTIME_FILES_LINUX] : [[], I18N_RUNTIME_FILES, HTTP_RUNTIME_FILES_MACOS];
  const icons = hasIcons(ir) ? ICON_RUNTIME_FILES[target as keyof typeof ICON_RUNTIME_FILES] ?? [] : [];
  const mirroring = hasRtlPack(i18n) ? RTL_RUNTIME_FILES[target as keyof typeof RTL_RUNTIME_FILES] ?? [] : [];
  const omitted = leftOut(ir);
  const screens = ir?.setup === undefined || (target === 'windows' && !hasSetupScreens(ir)) ? [] : SETUP_SCREENS_RUNTIME_FILES.filter((name) => target !== 'windows' || name.endsWith('.hpp'));
  // Starting with Windows and offering to open things: only for apps that do one of them.
  const system = target === 'windows' && (ir?.app.opens !== undefined || ir?.flags?.some((flag) => flag.autostart)) ? ['win_system.hpp'] : [];
  const tabled = target === 'macos' && ir !== undefined && savesByTable(ir) ? ['saved_macos.hpp'] : [];
  const driving = target === 'windows' && ir !== undefined && hasSetupScreens(ir) && drivesInstall(ir) ? INSTALL_RUNTIME_FILES : [];
  return [...driving, ...mirroring, ...tabled, ...RUNTIME_FILES, ...ui.filter((name) => !omitted.includes(name)), ...system, ...(hasPacks(i18n) ? loader : []), ...(needsHttp(ir, i18n) ? http : []), ...screens, ...icons, ...(ir?.program ? PROGRAM_RUNTIME_FILES : [])];
}
// What "forge": { "install": false } and { "darkMode": false } leave out on Windows.
const SETUP_FILES = ['win_setup.hpp', 'win_setup.cpp', 'win_wizard.hpp', 'win_wizard.cpp'];
const THEME_FILES = ['win_theme.hpp', 'win_theme.cpp']; // a generated win_theme.hpp takes their place
const leftOut = (ir: Ir | undefined): string[] => [...(ir?.app.install === false ? SETUP_FILES : []), ...(ir?.app.darkMode === false ? THEME_FILES : [])];
export const RUNTIME_DIR = fileURLToPath(new URL('./runtime/', import.meta.url));

export type ProjectFiles = Map<string, string | Uint8Array>;

function dmgBackground(scale: 1 | 2): Uint8Array {
  const { width, height, rgba } = renderDmgBackground({ scale });
  return encodePng(width, height, rgba);
}

// The C++ files of the app, and what is generated for them to define.
function addProgram(files: ProjectFiles, ir: Ir, i18n: boolean, native: NativeFile[]): ProjectFiles {
  if (ir.program) {
    files.set('forge_program.hpp', generateProgramHeader(ir));
    files.set('program.cpp', generateProgramCpp(ir, i18n, native.some(isCompiled)));
  }
  for (const { name, content } of native) files.set(name, content);
  return files;
}

// Returns relative path -> file content for the generated (not runtime) files.
export function generateProject(source: Ir, target: string, options: { native?: NativeFile[]; iconSvg?: string; traySvg?: string; glassLayers?: GlassLayers; i18n?: I18nGenOptions; appId?: string; meta?: PackageMeta; windowsTables?: boolean } = {}): ProjectFiles {
  const i18nMode = hasPacks(options.i18n);
  // forge's own help texts become messages in i18n mode so the packs can translate them.
  let ir = i18nMode ? withBuiltinMessages(source) : source;
  if (!TARGETS.includes(target)) throw new Error(`unsupported target "${target}" (supported: ${TARGETS.join(', ')})`);
  checkPieces(ir, target);
  if (ir.app.icon && options.iconSvg === undefined) throw new Error('the app has an icon but no icon.svg source was given');
  const i18n = hasPacks(options.i18n) ? options.i18n : undefined;
  // Shortcut letters: the loader reads them in the translations; without packs the English texts lose them here.
  const mnemonics = hasMnemonics(ir.messages);
  if (mnemonics && !i18nMode) ir = englishIr(ir);
  const http = needsHttp(ir, i18n);
  const native = (options.native ?? []).map(({ name }) => name);
  const whole = (files: ProjectFiles) => addProgram(files, ir, !!i18n, options.native ?? []);
  if (target === 'linux') return whole(generateLinuxProject(ir, i18n, http, options.appId ?? appIdFor(ir.app, 'linux'), options.iconSvg, options.meta ?? {}, native));
  if (target === 'windows') return whole(generateWindowsProject(ir, i18n, http, options.appId ?? appIdFor(ir.app, 'windows'), options.iconSvg, options.meta ?? {}, options.windowsTables, native));
  const files: ProjectFiles = new Map([
    ['forge_app.hpp', generateAppHeader(ir, !!i18n, http, !!i18n?.bundle)],
    ['actions.cpp', generateActionsCpp(ir, !!i18n)],
    ['cli_router.cpp', generateCliRouter(ir, !!i18n)],
    ['ui_macos.mm', generateMacosUi(ir, i18n)],
    ['CMakeLists.txt', generateCmake(ir, !!i18n, { glassIcon: options.glassLayers !== undefined, http, mnemonics: !!i18n && mnemonics, rtl: hasRtlPack(i18n), appId: options.appId ?? appIdFor(ir.app, 'macos'), setupScreens: ir.setup !== undefined, native })],
    ['dmg/setup.applescript', generateDmgSetupScript(ir)],
    ['dmg/background.png', dmgBackground(1)],
    ['dmg/background@2x.png', dmgBackground(2)],
  ]);
  if (hasTray(ir)) files.set('tray_macos.hpp', readFileSync(join(RUNTIME_DIR, 'tray_macos.hpp'), 'utf8'));
  if (hasTray(ir) && options.traySvg !== undefined) {
    files.set('forge_tray_template.hpp', generateTrayTemplate(options.traySvg));
    files.set('ui_macos.mm', withTrayTemplate(files.get('ui_macos.mm') as string));
  }
  if (ir.app.opens) files.set('opens.hpp', opensHeader(ir));
  if (ir.setup) files.set('ui_setup.mm', generateMacosUi(screensOf(ir), i18n && { ...i18n, menu: false }, options.appId ?? appIdFor(ir.app, 'macos')));
  for (const { name, root } of ir.windows ?? []) {
    // The members are written with the same states as the window: they find them by number.
    const view = windowOf(ir, root);
    const members = { ...view, windows: ir.windows };
    const own = generateMacosUi(view, i18n && { ...i18n, menu: false });
    files.set(`ui_window_${name}.mm`, asMacWindow(withWindowMembers(own, members, 'macos', name), members, name));
  }
  // Only the app's own file: the setup screens and the other windows have no menu of their own.
  if (ir.app.uninstall) {
    files.set('uninstall_macos.hpp', readFileSync(join(RUNTIME_DIR, 'uninstall_macos.hpp'), 'utf8'));
    files.set('ui_macos.mm', withMacUninstall(files.get('ui_macos.mm') as string, ir, options.appId ?? appIdFor(ir.app, 'macos'), !!i18n));
  }
  if (i18n) files.set('messages.cpp', generateMessagesCpp(ir, i18n));
  if (hasIcons(ir)) files.set('forge_icons.hpp', generateIconsHeader(ir.icons!));
  if (options.glassLayers) for (const [name, content] of buildGlassIcon(options.glassLayers)) files.set(name, content);
  if (ir.app.icon && options.iconSvg !== undefined) files.set(ir.app.icon, buildIcns(options.iconSvg, undefined, { paired: ir.windows !== undefined }));
  return whole(files);
}

function generateLinuxProject(ir: Ir, i18n: I18nGenOptions | undefined, http: boolean, appId: string, iconSvg: string | undefined, meta: PackageMeta, native: string[]): ProjectFiles {
  const files: ProjectFiles = new Map([
    ['forge_app.hpp', generateAppHeader(ir, !!i18n, http, !!i18n?.bundle)],
    ['actions.cpp', generateActionsCpp(ir, !!i18n)],
    ['cli_router.cpp', generateCliRouter(ir, !!i18n)],
    ['ui_linux.cpp', generateLinuxUi(ir, appId, i18n)],
    ['CMakeLists.txt', generateCmakeLinux(ir, !!i18n, { http, appId, icon: !!ir.app.icon, meta, rtl: hasRtlPack(i18n), mnemonics: !!i18n && hasMnemonics(ir.messages), setupScreens: ir.setup !== undefined, native })],
    [`${appId}.desktop`, generateDesktopEntry(ir, appId, meta)],
    [`${appId}.metainfo.xml`, generateMetainfo(ir, appId, meta)],
    ['snap/snapcraft.yaml', generateSnapcraft(ir, appId, meta, i18n)],
  ]);
  if (hasTray(ir)) {
    files.set('tray_linux.hpp', readFileSync(join(RUNTIME_DIR, 'tray_linux.hpp'), 'utf8'));
    files.set('forge_tray_icon.hpp', generateTrayIcon(ir.app.icon ? iconSvg : undefined));
  }
  if (ir.app.opens) files.set('opens.hpp', opensHeader(ir));
  if (ir.setup) files.set('ui_setup.cpp', generateLinuxUi(screensOf(ir), appId, i18n && { ...i18n, menu: false }, true));
  for (const { name, root } of ir.windows ?? []) {
    const view = windowOf(ir, root);
    const members = { ...view, windows: ir.windows };
    const own = generateLinuxUi(view, appId, i18n && { ...i18n, menu: false }, false, !takesCtrlQ(ir.root));
    files.set(`ui_window_${name}.cpp`, asLinuxWindow(withWindowMembers(own, members, 'linux', name), members, name));
  }
  if (i18n) files.set('messages.cpp', generateMessagesCpp(ir, i18n));
  if (hasIcons(ir)) files.set('forge_icons.hpp', generateIconsHeader(ir.icons!));
  if (ir.app.icon && iconSvg !== undefined) {
    const doc = parseSvg(iconSvg);
    for (const size of LINUX_ICON_SIZES) {
      files.set(`icons/hicolor/${size}x${size}/apps/${appId}.png`, encodePng(size, size, rasterizeSvg(doc, size)));
    }
    files.set(`icons/hicolor/scalable/apps/${appId}.svg`, iconSvg);
  }
  return files;
}

const hasTray = (ir: Ir): boolean => ir.root.children.some((child) => child.kind === 'tray');

const windowOf = (ir: Ir, root: Ir['root']): Ir => ({ ...ir, root, setup: undefined, windows: undefined, flags: windowFlags(ir, root) });

// The screens of setup are generated like the app, from their own window.
const screensOf = (ir: Ir): Ir => ({ ...ir, root: ir.setup!, setup: undefined, windows: undefined });

const INSTALL_RUNTIME_FILES = ['win_install.hpp', 'win_install_impl.hpp', 'win_folder.hpp'];

// Windows shows them in place of forge's install wizard, so only in an app that installs itself.
function hasSetupScreens(ir: Ir): boolean {
  return ir.setup !== undefined && ir.app.install !== false;
}

function generateWindowsProject(ir: Ir, i18n: I18nGenOptions | undefined, http: boolean, appId: string, iconSvg: string | undefined, meta: PackageMeta, tables: boolean | undefined, native: string[]): ProjectFiles {
  const icon = ir.app.icon !== undefined && iconSvg !== undefined;
  const files: ProjectFiles = new Map([
    ['forge_app.hpp', generateAppHeader(ir, !!i18n, http, !!i18n?.bundle, true)],
    ['actions.cpp', generateActionsCpp(ir, !!i18n)],
    ['cli_router.cpp', generateCliRouter(ir, !!i18n)],
    ['ui_windows.cpp', generateWindowsUi(ir, i18n, false, appId, ir.windows && { windows: ir.windows.map((other) => other.name) }, tables)],
    ['CMakeLists.txt', generateCmakeWindows(ir, !!i18n, { http, meta, appId, icon, icons: hasIcons(ir), rtl: hasRtlPack(i18n), mnemonics: !!i18n && hasMnemonics(ir.messages), setupScreens: hasSetupScreens(ir), installScreens: hasSetupScreens(ir) && drivesInstall(ir), native })],
    ['app.rc', generateResources(ir, icon, meta)],
    ['app.manifest', generateManifest(appId)],
    ['msi-patch.xml', MSI_PATCH],
  ]);
  for (const [name, content] of compressFiles(ir.app.compress, files.get('app.rc') as string)) files.set(name, content);
  if (ir.app.opens) files.set('opens.hpp', opensHeader(ir));
  if (ir.app.install !== false) files.set('setup.cpp', generateSetupInfo(ir, appId, i18n));
  // The app's own screens are one more window, without the Language menu.
  if (hasSetupScreens(ir)) files.set('ui_setup.cpp', generateWindowsUi(screensOf(ir), i18n && { ...i18n, menu: false }, true, appId, undefined, tables));
  for (const { name, root } of ir.windows ?? []) {
    files.set(`ui_window_${name}.cpp`, generateWindowsUi(windowOf(ir, root), i18n && { ...i18n, menu: false }, false, appId, { name, windows: ir.windows!.map((other) => other.name) }, tables));
  }
  if (ir.app.darkMode === false) files.set('win_theme.hpp', LIGHT_THEME_HPP);
  if (i18n) files.set('messages.cpp', generateMessagesCpp(ir, i18n));
  if (hasIcons(ir)) files.set('forge_icons.hpp', generateIconsHeader(ir.icons!));
  if (icon) files.set('app.ico', buildIco(iconSvg));
  // What reads a window written as data: only for an app that has one.
  for (const header of ['win_layout.hpp', 'win_table.hpp', 'win_scroll.hpp', 'win_menu.hpp', 'win_tray.hpp', 'win_list.hpp', 'win_texts.hpp', 'win_program.hpp']) {
    if ([...files.values()].some((content) => typeof content === 'string' && content.includes(`#include "${header}"`))) files.set(header, readFileSync(join(RUNTIME_DIR, header), 'utf8'));
  }
  return files;
}

// Writes the files under `dir`, creating nested folders.
export function writeProjectFiles(files: ProjectFiles, dir: string): void {
  for (const [name, content] of files) {
    const path = join(dir, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
}

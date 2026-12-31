import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { GLASS_FOLDER, loadGlassFolder } from '../icon/folder.ts';
import type { GlassLayers } from '../icon/glass.ts';
import { parseSvg } from '../icon/svg.ts';
import { iconFromSvg } from '../icon/vector.ts';
import type { IconData } from '../icon/vector.ts';
import { COMPRESS_METHODS } from '../gen/windows-compress.ts';
import { buildIr } from '../ir/build.ts';
import type { Ir } from '../ir/types.ts';
import type { PackageInfo } from '../i18n/project.ts';
import { labelOf } from './hooks.ts';
import { loadProject } from './load.ts';
import { forgeSettings, projectPaths } from './paths.ts';
import { DISPLAY_NAME_PATTERN } from '../ir/names.ts';
import { applyStyles, parseStyles } from './styles.ts';

// Loads the app in `dir` for `target` (default: the web preview; see src/ir/targets.ts) and returns its IR (with resolved styles) or every error found.
export const ICON_FILE = 'AppIcon.icns';

function isLink(path: string): boolean {
  try { return lstatSync(path).isSymbolicLink(); } catch { return false; }
}

// What an app may say it opens: only plain names, which go into the bundle and desktop files as they are.
function isOpens(entry: unknown): boolean {
  if (typeof entry !== 'object' || entry === null) return false;
  const { scheme, extension, type, name, ...rest } = entry as Record<string, unknown>;
  if (Object.keys(rest).length > 0) return false;
  const plain = (value: unknown, pattern: RegExp): boolean => typeof value === 'string' && pattern.test(value);
  if (scheme !== undefined) return extension === undefined && type === undefined && name === undefined && plain(scheme, /^[a-z][a-z0-9+.-]{1,30}$/) && !['http', 'https', 'file'].includes(scheme as string);
  return plain(extension, /^[a-z0-9]{1,16}$/) && plain(type, /^[a-z]+\/[a-z0-9.+-]{1,60}$/) && (name === undefined || plain(name, /^[A-Za-z0-9][A-Za-z0-9 .-]{0,48}$/));
}

export async function buildProjectIr(dir: string, target?: string): Promise<{ ir?: Ir; errors: string[]; iconSvg?: string; glassLayers?: GlassLayers; pkg?: PackageInfo }> {
  let project;
  try {
    project = await loadProject(dir);
  } catch (error) {
    return { errors: [(error as Error).message] };
  }
  const paths = projectPaths(dir);
  if (paths.errors.length > 0) return { errors: paths.errors };
  // A languages folder switches on translation of literal JSX text and of the window title.
  const translateLiterals = existsSync(paths.languages.dir);
  const built = buildIr({ file: 'App.tsx', app: project.app, App: project.App, setup: project.setup, windows: project.windows, commands: project.commands, translateLiterals, target });
  const css = parseStyles(project.cssFiles.map((file) => ({ file: labelOf(file), source: readFileSync(file, 'utf8') })));
  const errors = [...built.errors, ...css.errors];
  if (!built.ir) return { errors };
  errors.push(...applyStyles(built.ir, css.rules, 'App.css', target));
  const settings = forgeSettings(dir);
  // Features an app may leave out. Only `false` is kept: the IR of the other apps stays as it was.
  for (const name of ['install', 'darkMode'] as const) {
    if (settings[name] === false) built.ir.app[name] = false;
    else if (settings[name] !== undefined && settings[name] !== true) errors.push(`package.json: forge.${name} must be true or false, got ${JSON.stringify(settings[name])}`);
  }
  // An item of the application menu that takes the app out of a Mac. Only `true` is kept.
  if (settings.uninstall === true) built.ir.app.uninstall = true;
  else if (settings.uninstall !== undefined && settings.uninstall !== false) errors.push(`package.json: forge.uninstall must be true or false, got ${JSON.stringify(settings.uninstall)}`);
  if (target === 'windows' && built.ir.setup && built.ir.app.install === false) errors.push('package.json: forge.install false leaves no first run on Windows: remove it or the setup export of App.tsx');
  // An inbound rule of the Windows firewall, added by an installation for all users. Only `true` is kept.
  if (settings.firewall === true) built.ir.app.firewall = true;
  else if (settings.firewall !== undefined && settings.firewall !== false) errors.push(`package.json: forge.firewall must be true or false, got ${JSON.stringify(settings.firewall)}`);
  if (target === 'windows' && built.ir.app.firewall && built.ir.app.install === false) errors.push('package.json: forge.firewall needs the installer, which forge.install false leaves out');
  // What the Windows installer offers to somebody who is not an administrator. "elevate", the usual one, stays out.
  const { standardUser } = settings;
  if (standardUser === 'run' || standardUser === 'per-user') built.ir.app.standardUser = standardUser;
  else if (standardUser !== undefined && standardUser !== 'elevate') errors.push(`package.json: forge.standardUser must be "elevate", "run" or "per-user", got ${JSON.stringify(standardUser)}`);
  if (target === 'windows' && built.ir.app.standardUser && built.ir.app.install === false) errors.push('package.json: forge.standardUser needs the installer, which forge.install false leaves out');
  // What is for one target only. Today: "windows": { "compress": … }, the release .exe compressed.
  const { windows } = settings;
  if (windows !== undefined) {
    if (typeof windows !== 'object' || windows === null || Array.isArray(windows)) errors.push(`package.json: forge.windows must be an object, got ${JSON.stringify(windows)}`);
    else {
      const { compress, ...unknown } = windows as Record<string, unknown>;
      for (const name of Object.keys(unknown)) errors.push(`package.json: forge.windows has no setting "${name}" (it has "compress")`);
      if (compress !== undefined && compress !== false) {
        const method = COMPRESS_METHODS.find((known) => known === compress);
        if (method === undefined) errors.push(`package.json: forge.windows.compress must be "upx", "xz" or "lzms" (or false), got ${JSON.stringify(compress)}`);
        else if (target === 'windows') built.ir.app.compress = method;
      }
    }
  }
  if (settings.opens !== undefined) {
    if (Array.isArray(settings.opens) && settings.opens.length > 0 && settings.opens.every(isOpens)) built.ir.app.opens = settings.opens;
    else errors.push(`package.json: forge.opens must be a list of { "scheme": "magnet" } (not http, https or file) and { "extension": "torrent", "type": "application/x-bittorrent", "name": "…" }, got ${JSON.stringify(settings.opens)}`);
  }
  if (built.ir.flags?.some((flag) => flag.associate) && settings.opens === undefined) errors.push('App.tsx: associate needs "forge": { "opens": … } in package.json');
  const { displayName } = settings;
  if (displayName !== undefined) {
    if (typeof displayName === 'string' && DISPLAY_NAME_PATTERN.test(displayName)) built.ir.app.displayName = displayName;
    else errors.push(`package.json: forge.displayName must be 1 to 64 letters, digits, spaces or . _ + ( ) ' & -, starting with a letter or digit, got ${JSON.stringify(displayName)}`);
  }

  // The .svg files the app imports and shows.
  const icons: IconData[] = [];
  for (const path of built.icons ?? []) {
    const file = relative(realpathSync(resolve(dir)), path).replaceAll('\\', '/');
    let source: string;
    try {
      source = readFileSync(path, 'utf8');
    } catch (error) {
      errors.push(`${file}: cannot read it (${(error as Error).message})`);
      continue;
    }
    try {
      icons.push(iconFromSvg(source, file));
    } catch (error) {
      errors.push((error as Error).message);
    }
  }
  if (icons.length > 0) built.ir.icons = icons;

  // An optional icon.svg next to App.tsx (or the file of forge.icon) becomes the app icon (AppIcon.icns).
  const iconPath = paths.icon.path;
  let iconSvg: string | undefined;
  if (existsSync(iconPath)) {
    iconSvg = readFileSync(iconPath, 'utf8');
    try {
      parseSvg(iconSvg, { file: paths.icon.label });
      built.ir.app.icon = ICON_FILE;
    } catch (error) {
      errors.push((error as Error).message);
    }
  }
  // forge.trayIcon: the icon of the <tray> in one colour, for the menu bar of macOS.
  let traySvg: string | undefined;
  if (paths.trayIcon && existsSync(paths.trayIcon.path)) {
    traySvg = readFileSync(paths.trayIcon.path, 'utf8');
    try {
      parseSvg(traySvg, { file: paths.trayIcon.label });
    } catch (error) {
      errors.push((error as Error).message);
    }
  }
  // An optional icon/ folder (background.svg + foreground-N.svg) becomes a Liquid Glass icon (AppIcon.icon).
  let glassLayers: GlassLayers | undefined;
  const glassDir = join(resolve(dir), GLASS_FOLDER);
  if (existsSync(glassDir) || isLink(glassDir)) {
    if (isLink(glassDir)) {
      errors.push(`${GLASS_FOLDER}: a symbolic link is not allowed here (${GLASS_FOLDER}/ must be a real folder inside the project)`);
    } else {
      const folder = loadGlassFolder(glassDir);
      errors.push(...folder.errors);
      glassLayers = folder.layers;
    }
  }
  const pkg: PackageInfo = { name: project.app.name, version: project.app.version };
  try {
    const raw = JSON.parse(readFileSync(join(resolve(dir), 'package.json'), 'utf8'));
    if (raw.repository !== undefined) pkg.repository = raw.repository;
    if (raw.forge !== undefined) pkg.forge = raw.forge;
  } catch {
    // loadProject already read this file; only the optional fields are lost.
  }
  return errors.length > 0 ? { errors } : { ir: built.ir, errors, iconSvg, glassLayers, traySvg, pkg };
}

// Where an app keeps its translations and icon: next to App.tsx, or where package.json says
// ("forge": { "languages": "../languages", "icon": "../assets/logo.svg", "trayIcon": "../assets/logo-tray.svg" }).
import { lstatSync, readFileSync } from 'node:fs';
import type { Stats } from 'node:fs';
import { join, posix, resolve, win32 } from 'node:path';

/** `label` is how messages name the place: as written in package.json, or the default name. */
export type ProjectPaths = {
  languages: { dir: string; label: string; configured: boolean };
  icon: { path: string; label: string; configured: boolean };
  /** Only where forge.trayIcon says: there is no default name. */
  trayIcon?: { path: string; label: string };
  errors: string[];
};

/** The "forge" object of package.json, or an empty one. */
export function forgeSettings(root: string): Record<string, unknown> {
  try {
    const forge = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).forge;
    return typeof forge === 'object' && forge !== null ? forge : {};
  } catch {
    return {}; // loadProject reports an unreadable package.json
  }
}

function problemWith(value: unknown, root: string, wants: 'folder' | 'file'): string | undefined {
  if (typeof value !== 'string' || value === '' || posix.isAbsolute(value) || win32.isAbsolute(value)) {
    return `must be a path relative to the project, got ${JSON.stringify(value)}`;
  }
  let stat: Stats;
  try {
    stat = lstatSync(resolve(root, value));
  } catch {
    return `${JSON.stringify(value)} was not found (the path is relative to the folder of package.json)`;
  }
  if (stat.isSymbolicLink()) return `${JSON.stringify(value)}: a symbolic link is not allowed`;
  if (wants === 'folder' ? !stat.isDirectory() : !stat.isFile()) return `${JSON.stringify(value)} must be a ${wants}`;
  return undefined;
}

export function projectPaths(projectDir: string): ProjectPaths {
  const root = resolve(projectDir);
  const settings = forgeSettings(root);
  const errors: string[] = [];
  const pick = (key: 'languages' | 'icon' | 'trayIcon', fallback: string, wants: 'folder' | 'file') => {
    const value = settings[key];
    if (value === undefined) return { at: join(root, fallback), label: fallback, configured: false };
    const problem = problemWith(value, root, wants);
    if (problem) errors.push(`package.json: forge.${key}: ${problem}`);
    return { at: problem ? join(root, fallback) : resolve(root, value as string), label: String(value).replace(/\/+$/, ''), configured: true };
  };
  const languages = pick('languages', 'languages', 'folder');
  const icon = pick('icon', 'icon.svg', 'file');
  const trayIcon = settings.trayIcon === undefined ? undefined : pick('trayIcon', 'tray.svg', 'file');
  return {
    languages: { dir: languages.at, label: languages.label, configured: languages.configured },
    icon: { path: icon.at, label: icon.label, configured: icon.configured },
    ...(trayIcon ? { trayIcon: { path: trayIcon.at, label: trayIcon.label } } : {}),
    errors,
  };
}

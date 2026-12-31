// The C++ files of the app itself ("forge": { "native": ["native/engine.cpp"] }): they are compiled with the generated
// ones and define what the screens ask of the program (see gen/program.ts). An entry { "file": "native/simulation.cpp",
// "only": "prerelease" } is left out of a version without a suffix such as -rc.1.
import { lstatSync, readFileSync } from 'node:fs';
import type { Stats } from 'node:fs';
import { dirname, isAbsolute, posix, relative, resolve, sep, win32 } from 'node:path';
import { forgeSettings } from './paths.ts';

// `name` is the path in the generated project; the ones that are not headers are compiled.
export type NativeFile = { name: string; content: string };

const quoted = (path: string): string => JSON.stringify(path);

function problemWith(file: string, root: string): string | undefined {
  let stat: Stats;
  try {
    stat = lstatSync(resolve(root, file));
  } catch {
    return `${quoted(file)} was not found (the path is relative to the folder of package.json)`;
  }
  if (stat.isSymbolicLink()) return `${quoted(file)}: a symbolic link is not allowed`;
  if (!stat.isFile()) return `${quoted(file)} must be a file`;
  if (!/\.(cpp|hpp|h)$/.test(file)) return `${quoted(file)} must end in .cpp, .hpp or .h`;
  // The path goes into CMakeLists.txt as it is.
  if (!/^[A-Za-z0-9_./-]+$/.test(file)) return `${quoted(file)}: only letters, digits, ".", "_" and "-" in the path`;
  return undefined;
}

// The folder that has all of them: what is above it is left out of their names.
function commonFolder(paths: string[]): string {
  let folder = dirname(paths[0]);
  while (!paths.every((path) => path.startsWith(folder.endsWith(sep) ? folder : folder + sep))) folder = dirname(folder);
  return folder;
}

export function loadNative(projectDir: string, version: string): { files: NativeFile[]; errors: string[] } {
  const root = resolve(projectDir);
  const { native } = forgeSettings(root);
  if (native === undefined) return { files: [], errors: [] };
  if (!Array.isArray(native)) return { files: [], errors: [`package.json: forge.native must be a list of files, e.g. ["native/engine.cpp"], got ${JSON.stringify(native)}`] };
  const errors: string[] = [];
  const say = (message: string) => errors.push(`package.json: forge.native: ${message}`);
  const seen = new Set<string>();
  const taken: string[] = [];
  for (const entry of native as unknown[]) {
    const { file, only, ...rest } = (typeof entry === 'object' && entry !== null ? entry : { file: entry }) as Record<string, unknown>;
    if (typeof file !== 'string' || file === '' || isAbsolute(file) || posix.isAbsolute(file) || win32.isAbsolute(file) || Object.keys(rest).length > 0) {
      say(`must be a path relative to the project, or { "file": "…", "only": "prerelease" }, got ${JSON.stringify(entry)}`);
      continue;
    }
    if (only !== undefined && only !== 'prerelease') say(`only must be "prerelease", got ${JSON.stringify(only)}`);
    const problem = problemWith(file, root);
    const path = resolve(root, file);
    if (problem) say(problem);
    else if (seen.has(path)) say(`${quoted(file)} is listed twice`);
    seen.add(path);
    if (only === undefined || version.includes('-')) taken.push(path);
  }
  if (errors.length > 0 || taken.length === 0) return { files: [], errors };
  const folder = commonFolder(taken);
  return { files: taken.map((path) => ({ name: `native/${relative(folder, path).split(sep).join('/')}`, content: readFileSync(path, 'utf8') })), errors };
}

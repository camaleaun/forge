// The C++ compiler for tests of portable code: Visual C++ on Windows, clang++ or g++ elsewhere.
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { generateManifest } from '../../../src/gen/windows-resources.ts';
import { writeFileSync } from 'node:fs';
import { ROOT } from '../helpers.ts';
import { compile, hasMsvc } from './msvc.ts';

const found = (name: string): boolean => spawnSync(name, ['--version']).status === 0;
const windows = process.platform === 'win32';

// Windows runners also carry clang++ and g++, which are not the compilers of that target.
export const hasClang = !windows && found('clang++');
const compiler = windows ? undefined : ['clang++', 'g++', 'c++'].find(found);
export const hasCxx = windows ? hasMsvc : compiler !== undefined;
export const skipNoCxx = !hasCxx && 'no C++ compiler';

// Builds <dir>/<name> with warnings as errors and returns the path of the program; throws with the compiler output.
export function buildCxx(dir: string, name: string, sources: string[], include: string[], flags: string[] = []): string {
  if (windows) {
    // The programs read and write UTF-8 and "\n", like everywhere else.
    const manifest = join(dir, `${name}.utf8.manifest`);
    writeFileSync(manifest, generateManifest(name));
    return compile(dir, name, [...sources, join(ROOT, 'test/gen/fixtures/windows_stdio.cpp')], { include, flags: flags.filter((flag) => flag.startsWith('-D')).map((flag) => `/D${flag.slice(2)}`), link: ['/MANIFEST:EMBED', `/MANIFESTINPUT:${manifest}`, '/MANIFESTUAC:NO'] });
  }
  const binary = join(dir, name);
  const built = spawnSync(compiler as string, ['-std=c++20', '-Wall', '-Wextra', '-Werror', ...flags, ...include.flatMap((path) => ['-I', path]), ...sources, '-o', binary], { encoding: 'utf8' });
  if (built.status !== 0) throw new Error(`${compiler} failed:\n${built.error ?? ''}${built.stderr}`);
  return binary;
}

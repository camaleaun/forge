// The Visual C++ compiler for the native Windows tests: found with vswhere, run with the variables that vcvars sets.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const arm = process.arch === 'arm64';
const installer = join(process.env['ProgramFiles(x86)'] ?? '', 'Microsoft Visual Studio/Installer');
const vswhere = join(installer, 'vswhere.exe');

function findMsvc(): string {
  if (process.platform !== 'win32' || !existsSync(vswhere)) return '';
  const component = `Microsoft.VisualStudio.Component.VC.Tools.${arm ? 'ARM64' : 'x86.x64'}`;
  return spawnSync(vswhere, ['-latest', '-products', '*', '-requires', component, '-property', 'installationPath'], { encoding: 'utf8' }).stdout.trim();
}

const msvc = findMsvc();
export const hasMsvc = msvc !== '';
export const skipNoMsvc = !hasMsvc && 'needs Windows with the Visual Studio C++ tools';

let cached: Record<string, string> | undefined;
function environment(): Record<string, string> {
  if (cached) return cached;
  const vcvars = join(msvc, 'VC/Auxiliary/Build', arm ? 'vcvarsarm64.bat' : 'vcvars64.bat');
  const result = spawnSync('cmd.exe', ['/d', '/s', '/c', `"set "PATH=${installer};%PATH%" && call "${vcvars}" >nul && set"`], { encoding: 'utf8', windowsVerbatimArguments: true });
  if (result.status !== 0) throw new Error(`vcvars failed:\n${result.stdout}${result.stderr}`);
  cached = Object.fromEntries(result.stdout.split(/\r?\n/).filter((line) => line.indexOf('=') > 0).map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
  return cached;
}

// The flags of the generated CMakeLists.txt, with warnings as errors.
const FLAGS = ['/nologo', '/std:c++20', '/O1', '/GR-', '/MT', '/utf-8', '/W4', '/WX', '/D_HAS_EXCEPTIONS=0', '/D_CRT_SECURE_NO_WARNINGS', '/DUNICODE', '/DNOMINMAX', '/DWIN32_LEAN_AND_MEAN'];

// Compiles and links `sources` into <dir>/<name>.exe and returns its path; throws with the compiler output.
export function compile(dir: string, name: string, sources: string[], options: { include?: string[]; libs?: string[]; flags?: string[]; link?: string[] } = {}): string {
  const out = join(dir, `${name}.exe`);
  const args = [...FLAGS, '/MP', ...(options.flags ?? []), ...(options.include ?? []).map((path) => `/I${path}`), ...sources, `/Fe${out}`, '/link', ...(options.link ?? []), ...(options.libs ?? [])];
  const result = spawnSync('cl.exe', args, { encoding: 'utf8', cwd: dir, env: environment() });
  if (result.status !== 0) throw new Error(`cl failed:\n${result.error ?? ''}${result.stdout}${result.stderr}`);
  return out;
}

// Compiles one source, without linking; throws with the compiler output.
export function compileObject(dir: string, source: string, flags: string[] = []): void {
  const result = spawnSync('cl.exe', [...FLAGS, '/c', ...flags, source], { encoding: 'utf8', cwd: dir, env: environment() });
  if (result.status !== 0) throw new Error(`cl failed: ${flags.join(' ')}\n${result.error ?? ''}${result.stdout}${result.stderr}`);
}

export function msvcEnvironment(): Record<string, string> {
  return environment();
}

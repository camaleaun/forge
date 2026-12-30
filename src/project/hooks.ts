import { readFileSync, realpathSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as api from '../app/api.ts';
import { transformJsx } from '../tsx/transform.ts';

const API_URL = new URL('../app/api.ts', import.meta.url).href;
const JSX_RUNTIME_URL = new URL('../ir/runtime.ts', import.meta.url).href;
const ASSET_URL = new URL('../ir/asset.ts', import.meta.url).href;

let registered = false;
let loadId = 0;
let importedCss: string[] = [];
let projectRoot = '';

// How a file of the app is named in error messages: its path inside the app folder.
export function labelOf(path: string): string {
  return relative(projectRoot, path).split(sep).join('/');
}

// Starts a fresh project load: CSS files are re-evaluated (new query) and collected again.
export function beginLoad(root: string): number {
  projectRoot = realpathSync(root);
  loadId += 1;
  importedCss = [];
  return loadId;
}

export function cssImportedByLastLoad(): string[] {
  return [...importedCss];
}

const filePath = (url: string) => fileURLToPath(url.split('?')[0]);

export function registerForgeHooks(): void {
  if (registered) return;
  registered = true;
  // An app is written inside forge, so state(), quit(), __() and the rest are simply there. Its own names and imports win.
  Object.assign(globalThis, api);
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === 'forge') return { url: API_URL, shortCircuit: true };
      if (specifier === 'forge/jsx') return { url: JSX_RUNTIME_URL, shortCircuit: true };
      if (specifier.endsWith('.css') || specifier.endsWith('.svg')) {
        const resolved = nextResolve(specifier, context);
        return { ...resolved, url: `${resolved.url}?t=${loadId}`, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      const path = url.startsWith('file:') ? filePath(url) : '';
      if (path.endsWith('.tsx')) {
        const source = transformJsx(readFileSync(path, 'utf8'), labelOf(path));
        return { format: 'module-typescript', source, shortCircuit: true };
      }
      if (path.endsWith('.css')) {
        importedCss.push(path);
        return { format: 'module', source: `export default ${JSON.stringify(path)};`, shortCircuit: true };
      }
      if (path.endsWith('.svg')) {
        const source = `import{SvgAsset}from${JSON.stringify(ASSET_URL)};export default new SvgAsset(${JSON.stringify(path)});`;
        return { format: 'module', source, shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
}

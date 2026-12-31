import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { CommandDef } from '../ir/build.ts';
import { resetStates } from '../ir/state.ts';
import { beginLoad, cssImportedByLastLoad, registerForgeHooks } from './hooks.ts';

export type LoadedProject = {
  app: { name: string; version: string };
  App: () => unknown;
  setup?: unknown;
  windows?: Record<string, unknown>;
  commands: Record<string, CommandDef>;
  cssFiles: string[];
};

// Loads package.json and App.tsx. Throws an Error whose message is ready to print.
export async function loadProject(dir: string): Promise<LoadedProject> {
  const root = resolve(dir);
  let pkg: { name?: unknown; version?: unknown };
  try {
    pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  } catch (error) {
    throw new Error(`package.json: cannot read it (${(error as Error).message})`);
  }
  // A folder without App.tsx is not an app (for example the forge repository itself): say so before judging package.json.
  const entry = join(root, 'App.tsx');
  if (!existsSync(entry)) throw new Error('App.tsx: the app entry file was not found in this folder (run forge inside an app folder, or pass --project <dir>)');
  if (typeof pkg.name !== 'string' || typeof pkg.version !== 'string') {
    throw new Error('package.json: "name" and "version" must be strings');
  }

  registerForgeHooks();
  resetStates();
  const id = beginLoad(root);
  const module = await import(`${pathToFileURL(entry).href}?t=${id}`);
  if (typeof module.default !== 'function') throw new Error('App.tsx: it must export a default function App()');
  return {
    app: { name: pkg.name, version: pkg.version },
    App: module.default,
    ...(module.setup === undefined ? {} : { setup: module.setup }),
    ...(module.windows === undefined ? {} : { windows: module.windows }),
    commands: module.commands ?? {},
    cssFiles: cssImportedByLastLoad(),
  };
}

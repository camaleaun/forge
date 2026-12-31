// The app options of package.json built with Visual C++: each combination that leaves code out has to link.
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { RUNTIME_DIR, generateProject, runtimeFilesFor, writeProjectFiles } from '../../../src/gen/index.ts';
import { FEATURE_APPS } from './win-features.ts';
import type { I18nGenOptions } from '../../../src/gen/i18n-options.ts';
import type { Ir } from '../../../src/ir/types.ts';
import { helloI18nOptions, helloIr } from '../helpers.ts';
import { bareTranslatedIr } from './all-features-ir.ts';
import { compileObject, msvcEnvironment, skipNoMsvc } from './msvc.ts';

describe('given app options and Visual C++', { skip: skipNoMsvc }, () => {
  const base = skipNoMsvc ? '' : mkdtempSync(join(tmpdir(), 'forge options '));
  after(() => base && rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

  const run = (command: string, args: string[], env: Record<string, string> = {}) => {
    const result = spawnSync(command, args, { encoding: 'utf8', env: { ...msvcEnvironment(), ...env } });
    assert.equal(result.status, 0, `${command} ${args.join(' ')}\n${result.stdout}${result.stderr}`);
  };
  const build = (folder: string, options: { install?: false; darkMode?: false }, ir: Ir = helloIr(), i18n?: I18nGenOptions) => {
    Object.assign(ir.app, options);
    const source = join(base, `${folder} source`);
    const out = join(base, `${folder} build`);
    writeProjectFiles(generateProject(ir, 'windows', i18n ? { i18n } : {}), source);
    for (const name of runtimeFilesFor(i18n, 'windows', ir)) writeFileSync(join(source, name), readFileSync(join(RUNTIME_DIR, name)));
    run('cmake', ['-S', source, '-B', out, '-G', 'NMake Makefiles']);
    run('cmake', ['--build', out], { _LINK_: '/MAP' }); // the linker map, beside the program
    return join(out, `${ir.app.name}.exe`);
  };

  it('when there is neither install nor dark mode, then the program runs and --forge-install is unknown', () => {
    const program = build('plain', { install: false, darkMode: false });
    assert.equal(spawnSync(program, ['--greet'], { encoding: 'utf8' }).stdout, 'Hello, world!\n');
    for (const option of ['--forge-install', '--forge-uninstall']) {
      const result = spawnSync(program, [option, '--quiet'], { encoding: 'utf8' });
      assert.equal(result.status, 2, option);
      assert.match(result.stderr, new RegExp(`unknown option: ${option}`));
    }
  });

  // What the C++ library brings with its containers: operator new, the exceptions it throws and their machinery.
  it('when the app has no language packs and no setup, then no operator new or exception code is linked', () => {
    const program = build('small', { install: false, darkMode: false });
    console.log(`Windows ${process.arch} smallest app: ${statSync(program).size} bytes`);
    // Measured on the CI runners, plus 1 KB.
    const limit = (process.arch === 'arm64' ? 33_280 : 33_792) + 1024;
    assert.ok(statSync(program).size <= limit, `${statSync(program).size} bytes is not under ${limit}`);
    const map = readFileSync(program.replace(/\.exe$/, '.map'), 'latin1');
    assert.match(map, /ui_windows(\.cpp)?\.obj/);
    assert.deepEqual([...new Set(map.match(/\?\?2@\w+|\w*(?:_Xlength|throw_bad_|_CxxThrowException|__std_exception)\w*/g))], []);
  });

  it('when a translated app has no dropdown, menu or progress bar, then it builds without them', () => {
    build('bare', { install: false }, bareTranslatedIr(), helloI18nOptions({ menu: false }));
  });

  // Each thing a window can carry, alone in the smallest app: none may depend on another being there.
  it('when an app has one feature of the window, then its window compiles without warnings', () => {
    for (const [index, [, make]] of FEATURE_APPS.entries()) {
      const ir = make();
      const source = join(base, `feature ${index}`);
      writeProjectFiles(generateProject(ir, 'windows'), source);
      for (const name of runtimeFilesFor(undefined, 'windows', ir)) writeFileSync(join(source, name), readFileSync(join(RUNTIME_DIR, name)));
      compileObject(source, join(source, 'ui_windows.cpp'), ['/wd4100', '/DFORGE_SETUP']);
    }
  });

  it('when it installs itself without dark mode, then the setup compiles against the light header', () => {
    build('light', { darkMode: false });
  });

  it('when it keeps dark mode without the setup, then it compiles', () => {
    build('portable', { install: false });
  });
});

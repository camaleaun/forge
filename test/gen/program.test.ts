// The C++ between the screens and the program of an app: what the app defines, what the generators read.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateActionsCpp } from '../../src/gen/actions-cpp.ts';
import { generateAppHeader } from '../../src/gen/app-header.ts';
import { generateCmake } from '../../src/gen/cmake.ts';
import { generateCmakeLinux } from '../../src/gen/cmake-linux.ts';
import { generateCmakeWindows } from '../../src/gen/cmake-windows.ts';
import { windowFlags } from '../../src/gen/extra-windows.ts';
import { PROGRAM_RUNTIME_FILES, runtimeFilesFor } from '../../src/gen/index.ts';
import { checkPieces } from '../../src/gen/pieces.ts';
import { generateProgramCpp, generateProgramHeader, isOnBody, programFlagLines, programTexts } from '../../src/gen/program.ts';
import { app } from '../ir/menu-app.ts';
import { helloIr } from './helpers.ts';
import { programIr } from './program-app.ts';

describe('given an app fed by its program', () => {
  it('when the header for its C++ is generated, then it declares each function the app defines, once', async () => {
    const header = generateProgramHeader(await programIr());
    assert.deepEqual([...header.matchAll(/^(\S.*\));$/gm)].map((match) => match[1]), [
      'std::vector<forge::Row> torrents()', 'void pickTorrent(const std::string& id)', 'std::vector<forge::Row> files()',
      'bool canStart()', 'forge::Value seeds()', 'forge::Value total()', 'void remove()', 'void start()',
    ]);
    assert.match(header, /#include "rows\.hpp"/);
    assert.match(header, /namespace forge_program \{/);
  });

  it('when an action asks the program, then it is called, and the screens read it again', async () => {
    const actions = generateActionsCpp(await programIr());
    assert.match(actions, /#include "forge_program\.hpp"/);
    assert.match(actions, /void action_call_start\(Surface& out\) \{\n  \(void\)out;\n  forge_program::start\(\);\n  forge::changed\(\);\n\}/);
  });

  it('when an action has a condition, then it asks the window it is in', async () => {
    const ir = await programIr();
    const ask = ir.flags!.find((flag) => flag.save === 'ask')!.id;
    assert.ok(generateActionsCpp(ir).includes(`  if (out.is_on(FlagId::${ask})) {\n  out.open_window("confirm");\n  } else {\n  (void)out;\n  forge_program::remove();\n  forge::changed();\n  }\n`));
  });

  it('when the header of the generators is made, then it has the rows, the flags and the texts, and the question of a condition', async () => {
    const ir = await programIr();
    const named = ir.flags!.filter((flag) => !flag.derived).map((flag) => flag.id);
    assert.equal(named.length, 3, 'canStart, ask and wide');
    for (const windows of [false, true]) {
      const header = generateAppHeader(ir, false, false, false, windows);
      assert.match(header, /#include "program_ui\.hpp"/);
      assert.match(header, /extern forge::Listing rows_list;\nextern forge::Listing rows_inside;/);
      assert.match(header, /bool program_flag\(FlagId id\);\nconst char\* program_text\(StateId id\);/);
      assert.ok(header.includes(`enum class FlagId { ${named.join(', ')} };`), header);
      assert.ok(header.includes(windows ? '  bool (*is_on)(FlagId) = [](FlagId) { return false; };\n' : '  virtual bool is_on(FlagId id) { (void)id; return false; }\n'));
    }
  });

  it('when a window is asked about a condition, then it answers with its own numbers', async () => {
    const ir = await programIr();
    const confirm = ir.windows![0].root;
    const own = windowFlags(ir, confirm)!;
    const wide = own.find((flag) => !flag.save && !flag.program && !flag.derived)!;
    assert.ok(wide, 'the condition of an action is a state of its window');
    assert.equal(isOnBody({ ...ir, flags: own }), `return id == FlagId::${wide.id} && g_flags[${own.indexOf(wide)}];`);
    const all = ir.flags!;
    const body = isOnBody(ir);
    for (const flag of all.filter((made) => !made.program && !made.derived)) assert.ok(body.includes(`(id == FlagId::${flag.id} && g_flags[${all.indexOf(flag)}])`), body);
  });

  it('when a window reads the program, then it has its flags by its own numbers and only the texts it shows', async () => {
    const ir = await programIr();
    const at = ir.flags!.findIndex((flag) => flag.program);
    assert.deepEqual(programFlagLines(ir), [`g_flags[${at}] = forge_app::program_flag(forge_app::FlagId::${ir.flags![at].id});`]);
    assert.deepEqual(programTexts(ir, ir.root), ['s0']);
    assert.deepEqual(programTexts(ir, ir.windows![0].root), ['s1']);
  });

  it('when the app has no C++ of its own, then an empty program is generated, so that it still links', async () => {
    const ir = await programIr();
    const empty = generateProgramCpp(ir, false, false);
    assert.match(empty, /std::vector<forge::Row> forge_program::torrents\(\) \{ return \{\}; \}/);
    assert.match(empty, /bool forge_program::canStart\(\) \{ return false; \}/);
    assert.match(empty, /void forge_program::start\(\) \{\}/);
    assert.doesNotMatch(generateProgramCpp(ir, false, true), /forge_program::start\(\)/);
    assert.doesNotMatch(empty, /Made-up/);
  });

  it('when the projects are generated, then they compile the program and the C++ files of the app, not its headers', async () => {
    const native = ['native/a/engine.cpp', 'native/a/engine.hpp'];
    for (const [target, make] of [['macos', generateCmake], ['linux', generateCmakeLinux], ['windows', generateCmakeWindows]] as const) {
      const cmake = make(await programIr(target), false, { native });
      assert.match(cmake, /\n {2}program\.cpp\n {2}program_ui\.cpp\n {2}program_main\.cpp\n {2}native\/a\/engine\.cpp/, target);
      assert.doesNotMatch(cmake, /engine\.hpp/);
      assert.match(cmake, /target_include_directories\(hello PRIVATE "\$\{CMAKE_CURRENT_SOURCE_DIR\}"\)/);
      assert.deepEqual(runtimeFilesFor(undefined, target, await programIr(target)).filter((name) => PROGRAM_RUNTIME_FILES.includes(name)), PROGRAM_RUNTIME_FILES);
    }
  });

  it('when a target lacks a piece, then the build says where and what', async () => {
    const wrap = (body: string) => app(`const f = programFlag('f'); const t = programText('t'); const s = state(true);\nexport default function App() { return (<window title="M"><checkbox checked={s}>s</checkbox>${body}</window>); }\n`);
    for (const [piece, body, says] of [
      ['program-rows', "<table rows={programRows('r')}><column width={1}>N</column></table>", /App\.tsx:\d+:\d+: <table rows> is not available on macos yet/],
      ['program-values', '<text visible={not(f)}>x</text>', /App\.tsx:\d+:\d+: programFlag\(\) and programText\(\) are not available on macos yet/],
      ['program-values', '<text>{t}</text>', /programFlag\(\) and programText\(\) are not available/],
      ['program-values', '<button onClick={when(f, quit)}>b</button>', /programFlag\(\) and programText\(\) are not available/],
      ['when', '<button onClick={when(s, quit)}>b</button>', /App\.tsx:\d+:\d+: when\(…\) is not available on macos yet/],
    ] as const) {
      const ir = await wrap(body);
      const others = ['table', 'derived-state', 'program-rows', 'program-values', 'when'] as const;
      assert.throws(() => checkPieces(ir, 'macos', others.filter((other) => other !== piece)), says);
      assert.doesNotThrow(() => checkPieces(ir, 'macos', others));
    }
  });

  it('when an action only calls the program, then no target lacks anything', async () => {
    const ir = await app(`export default function App() { return (<window title="M"><button onClick={call('go')}>b</button></window>); }\n`);
    assert.doesNotThrow(() => checkPieces(ir, 'macos', []));
  });
});

describe('given an app without a program', () => {
  it('when it is generated, then nothing of it is there', () => {
    const ir = helloIr();
    assert.doesNotMatch(generateAppHeader(ir) + generateActionsCpp(ir) + generateCmake(ir) + generateCmakeLinux(ir) + generateCmakeWindows(ir), /forge_program|program_ui|program\.cpp|FORGE_PROGRAM|FlagId|is_on/);
    assert.deepEqual(runtimeFilesFor(undefined, 'macos', ir), ['main.cpp', 'cli_surface.hpp']);
  });
});

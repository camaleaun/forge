// An app fed by its program: programRows, programFlag, programText, call and when (src/ir/state.ts). The C++ of the app
// ("forge": { "native": [...] }) defines one function for each name, so that a wrong name does not link. The common side
// is here and in runtime/program_ui.hpp; a generator of windows adds, for each window that has them:
//
//   'program-rows'    each <table rows={…}> (node.table.program) shows forge_app::rows_<node.id>, a forge::Listing: size()
//                     rows, cell(row, column), one selectable row, no `group`. What the person selects goes to select(row).
//                     In the hook of the window: Change::None, nothing; Cells, the same rows with other texts; Rows, set
//                     `busy`, give the table its new rows, select picked_row() (-1: none), clear `busy`. The scroll
//                     position and the keyboard focus stay. reset_tables() is not for these tables.
//   'program-values'  programFlagLines() are the first lines of sync_flags(), before the derived states. For each of
//                     programTexts() the hook does what set_state(StateId, …) does with program_text(id); that pointer
//                     is good until the hook runs again. With language packs set_state() draws the whole window: better
//                     to keep all the texts and draw once. The hook ends with sync_flags(). A window can have g_flags
//                     and sync_flags() only because of these, without a control that uses a flag.
//   'when'            the Surface of the window overrides is_on(FlagId id) with isOnBody(), which reads g_flags: a window
//                     can need them for this alone. On Windows is_on is the member right after set_state.
//
// The hook is a function of the window, given to forge::add_hook() once the window is built and before it shows, which
// runs it at once; Listing::select() runs it too, before it returns. call() needs nothing from a generator. `ir` is always
// the one the window is generated from.
import type { Ir, Node, TextValue, Words } from '../ir/types.ts';
import { cppString } from './escape.ts';
import { messageIndex } from './text-cpp.ts';
import type { NativeFile } from '../project/native.ts';

const nodesOf = (node: Node): Node[] => [node, ...node.children.flatMap(nodesOf)];
const programFlags = (ir: Ir) => (ir.flags ?? []).filter((flag) => flag.program !== undefined);
const programStates = (ir: Ir) => ir.states.filter((state) => state.program !== undefined);
const tablesOf = (ir: Ir): Node[] => [ir.root, ...(ir.windows ?? []).map((window) => window.root)].flatMap(nodesOf).filter((node) => node.table?.program !== undefined);
const listing = (node: Node): string => `rows_${node.id}`;

// The states that the conditions of some actions ask about.
export function conditions(ir: Ir, handlers = ir.handlers): Set<string> {
  return new Set(handlers.flatMap((handler) => handler.effects.flatMap((effect) => (effect.op === 'when' ? [effect.flag] : []))));
}

export const hasConditions = (ir: Ir): boolean => conditions(ir).size > 0;

// The states of FlagId: what a condition asks about, and what the program says.
function namedFlags(ir: Ir): string[] {
  const asked = conditions(ir);
  return (ir.flags ?? []).filter((flag) => asked.has(flag.id) || flag.program !== undefined).map((flag) => flag.id);
}

// The body of is_on(FlagId id) in a window: what it does not have is not asked there.
export function isOnBody(ir: Ir): string {
  const asked = conditions(ir);
  const tests = (ir.flags ?? []).flatMap((flag, i) => (asked.has(flag.id) ? [`id == FlagId::${flag.id} && g_flags[${i}]`] : []));
  if (tests.length === 0) return '(void)id; return false;';
  return `return ${tests.length === 1 ? tests[0] : tests.map((test) => `(${test})`).join(' || ')};`;
}

export function programFlagLines(ir: Ir): string[] {
  return (ir.flags ?? []).flatMap((flag, i) => (flag.program === undefined ? [] : [`g_flags[${i}] = forge_app::program_flag(forge_app::FlagId::${flag.id});`]));
}

// The ids of the texts of the program that a window shows.
export function programTexts(ir: Ir, root: Node): string[] {
  const shown = new Set(nodesOf(root).flatMap((node) => [node.content, node.count].flatMap((binding) => (binding?.kind === 'state' ? [binding.state] : []))));
  return programStates(ir).filter((state) => shown.has(state.id)).map((state) => state.id);
}

// What forge_app.hpp has besides (the generated files of a window include it).
export function programDeclarations(ir: Ir): { include: string; before: string; after: string } {
  const named = namedFlags(ir);
  const lines = [
    ...tablesOf(ir).map((node) => `extern forge::Listing ${listing(node)};\n`),
    ...(programFlags(ir).length > 0 ? ['bool program_flag(FlagId id);\n'] : []),
    ...(programStates(ir).length > 0 ? ['const char* program_text(StateId id);\n'] : []),
  ].join('');
  return {
    include: ir.program ? '\n#include "program_ui.hpp"\n' : '',
    before: named.length > 0 ? `enum class FlagId { ${named.join(', ')} };\n\n` : '',
    after: lines && `// What the program gave at the last refresh (program.cpp).\n${lines}`,
  };
}

type Declared = { head: string; empty: string };

// Each function that the app defines: its declaration, and the body it has in an app without C++ of its own.
function functions(ir: Ir): Declared[] {
  const rows = ir.program!.rows.flatMap(({ name, onPick }): Declared[] => [
    { head: `std::vector<forge::Row> ${name}()`, empty: '{ return {}; }' },
    ...(onPick === undefined ? [] : [{ head: `void ${onPick}(const std::string& id)`, empty: '{ (void)id; }' }]),
  ]);
  return [
    ...rows,
    ...programFlags(ir).map((flag) => ({ head: `bool ${flag.program}()`, empty: '{ return false; }' })),
    ...programStates(ir).map((state) => ({ head: `forge::Value ${state.program!.name}()`, empty: '{ return {}; }' })),
    ...ir.program!.calls.map((name) => ({ head: `void ${name}()`, empty: '{}' })),
  ];
}

export function generateProgramHeader(ir: Ir): string {
  return `// Generated by forge. Do not edit.
// What the C++ files of the app define: a function for each name that its screens use. See rows.hpp.
#pragma once
#include "rows.hpp"

namespace forge_program {

${functions(ir).map(({ head }) => `${head};\n`).join('')}
}  // namespace forge_program
`;
}

// `native`: the app has C++ files of its own. Without them the program is empty, and the app still builds.
export function generateProgramCpp(ir: Ir, i18n: boolean, native: boolean): string {
  const words: string[] = [];
  // Each column and each text is a place, from 1.
  const add = (place: number, texts: Words = {}): void => {
    for (const [key, value] of Object.entries(texts)) words.push(`{${place}, ${cppString(key)}, ${word(ir, value, i18n)}}`);
  };
  let place = 1;
  const listings = tablesOf(ir).map((node) => {
    const { program, columns } = node.table!;
    const { onPick } = ir.program!.rows.find((rows) => rows.name === program)!;
    const made = `forge::Listing forge_app::${listing(node)} = {forge_program::${program}, ${onPick === undefined ? 'nullptr' : `forge_program::${onPick}`}, ${columns.length}, ${place}};\n`;
    columns.forEach((column) => add(place++, column.texts));
    return made;
  });
  const flags = programFlags(ir);
  const texts = programStates(ir);
  const readRows = tablesOf(ir).map((node) => `  forge_app::${listing(node)}.refresh(what);\n`).join('');
  const reads = [
    ...(texts.length > 0 ? ['  g_now = !g_now;\n'] : []),
    ...flags.map((flag, i) => `  g_on[${i}] = forge_program::${flag.program}();\n`),
    ...texts.map((state, i) => {
      add(place, state.program!.texts);
      return `  g_said[g_now][${i}] = say(${place++}, forge_program::${state.program!.name}());\n`;
    }),
  ].join('');
  const table = words.length === 0 ? '' : `struct Word {
  int place;
  const char* key;
  ${i18n ? 'int message;  // of MESSAGES, or -1' : 'bool pattern;'}
  const char* text;
};
const Word WORDS[] = {
${words.map((entry) => `    ${entry},`).join('\n')}
};
`;
  const kept = `${flags.length > 0 ? `bool g_on[${flags.length}];\n` : ''}${texts.length > 0 ? `// The texts of the last two times: a window shows the ones of before until its hook has run.\nstd::string g_said[2][${texts.length}];\nbool g_now = false;\n` : ''}`;
  const found = i18n
    ? 'word.message < 0 ? word.text : forge_app::render(forge_app::Text::msg(word.message, 0, value.args))'
    : 'word.pattern ? fill(word.text, value.args) : word.text';
  const lookUp = `  for (const Word& word : WORDS) {
    if (word.place == place && value.text == word.key) return ${found};
  }
`;
  const cases = (ids: string[], kind: string, from: string): string => ids.map((id, i) => `    case ${kind}::${id}: return ${from.replace('#', String(i))};\n`).join('');
  return `// Generated by forge. Do not edit.
#include "forge_program.hpp"

#include "forge_app.hpp"
${table || kept ? `\nnamespace {\n\n${table}${kept}\n}  // namespace\n` : ''}
${listings.join('')}
std::string forge::say(int place, const Value& value) {
${words.length > 0 ? lookUp : '  (void)place;\n'}  return value.text;
}

void forge::read_rows(Read what) {
  (void)what;
${readRows}}

void forge::read_values() {
${reads}}
${flags.length > 0 ? `\nbool forge_app::program_flag(FlagId id) {\n  switch (id) {\n${cases(flags.map((flag) => flag.id), 'FlagId', 'g_on[#]')}    default: return false;\n  }\n}\n` : ''}${texts.length > 0 ? `\nconst char* forge_app::program_text(StateId id) {\n  switch (id) {\n${cases(texts.map((state) => state.id), 'StateId', 'g_said[g_now][#].c_str()')}    default: return "";\n  }\n}\n` : ''}${native ? '' : `\n// This version of the app has no C++ files of its own.\n${functions(ir).map(({ head, empty }) => `${head.replace(/(\w+\()/, 'forge_program::$1')} ${empty}\n`).join('')}`}`;
}

function word(ir: Ir, value: TextValue, i18n: boolean): string {
  if (value.kind === 'literal') return `${i18n ? '-1' : 'false'}, ${cppString(value.value)}`;
  return i18n ? `${messageIndex(ir, value)}, nullptr` : `true, ${cppString(value.text)}`;
}

export const isCompiled = (file: Pick<NativeFile, 'name'>): boolean => file.name.endsWith('.cpp');

// For CMakeLists.txt: the files to compile, and what they need. `native` has every file of the app, headers too.
export function programSources(ir: Ir, native: string[] = []): string[] {
  return [...(ir.program ? ['program.cpp', 'program_ui.cpp', 'program_main.cpp'] : []), ...native.filter((name) => isCompiled({ name }))];
}

export function programSettings(ir: Ir, native: string[] = []): string {
  const { name } = ir.app;
  return `${ir.program ? `target_compile_definitions(${name} PRIVATE FORGE_PROGRAM)\n` : ''}${native.length > 0 ? `target_include_directories(${name} PRIVATE "\${CMAKE_CURRENT_SOURCE_DIR}")\n` : ''}`;
}

// The windows of an app fed by its program, on macOS (what they read is in program.ts and runtime/program_ui.hpp).
import type { Ir, Node } from '../ir/types.ts';
import { conditions, isOnBody, programFlagLines, programTexts } from './program.ts';

const nodesOf = (node: Node): Node[] => [node, ...node.children.flatMap(nodesOf)];

// `made` is the class of the tables of this file. A selection that is set here is not one the person makes: `busy`.
const showRows = (made: string): string => `void pick_row(${made}* table, forge::Listing& rows) {
  const int row = rows.picked_row();
  rows.busy = true;
  [table selectRowIndexes:row < 0 ? [NSIndexSet indexSet] : [NSIndexSet indexSetWithIndex:static_cast<NSUInteger>(row)] byExtendingSelection:NO];
  rows.busy = false;
}

void show_rows(${made}* table, forge::Listing& rows) {
  if (rows.change == forge::Change::Cells) {
    [table reloadDataForRowIndexes:[NSIndexSet indexSetWithIndexesInRange:NSMakeRange(0, static_cast<NSUInteger>(rows.size()))]
                     columnIndexes:[NSIndexSet indexSetWithIndexesInRange:NSMakeRange(0, static_cast<NSUInteger>(rows.columns))]];
  }
  if (rows.change != forge::Change::Rows) return;
  rows.busy = true;
  table.lines = rows.size();
  [table reloadData];  // the selection stays where it was, on what may be another row now
  pick_row(table, rows);
}

`;

// With language packs: set_state() would draw the whole window for each text.
const SHOW_TEXT = `
  // A text of the program: only what shows it is drawn. It is good until the next one is given.
  void show_text(StateId id, const char* text) {
    const std::size_t index = static_cast<std::size_t>(id);
    if (states_.size() <= index) states_.resize(index + 1);
    states_[index] = Text(text);
    for (const Bound& bound : bound_) {
      if (bound.state != static_cast<int>(id)) continue;
      if (bound.kind == Kind::Button) [(NSButton*)bound.object setTitle:ns(text)];
      else [(NSTextField*)bound.object setStringValue:ns(text)];
    }
  }
`;

// An action with a condition needs no program, and the screens of setup can have one; the rest does not run there (`runs`).
export function withMacProgram(source: string, ir: Ir, translated: boolean, runs: boolean): string {
  const nodes = nodesOf(ir.root);
  const clicked = new Set(nodes.map((node) => node.on?.click));
  const asks = conditions(ir, ir.handlers.filter((handler) => clicked.has(handler.id))).size > 0;
  const tables = runs ? nodes.filter((node) => node.table?.program !== undefined) : [];
  const texts = runs ? programTexts(ir, ir.root) : [];
  const flagged = runs && programFlagLines(ir).length > 0;
  const follows = tables.length > 0 || texts.length > 0 || flagged;
  if (!asks && !follows) return source;
  const made = /@interface (ForgeTable_\w+) /.exec(source)?.[1] ?? '';
  // The tables come first: what is after them can draw them again, and they must have their new rows by then.
  const hook = [
    ...tables.map((node) => `  show_rows(g_rows_${node.id}, rows_${node.id});\n`),
    ...texts.map((id) => `  g_surface.${translated ? 'show_text' : 'set_state'}(StateId::${id}, program_text(StateId::${id}));\n`),
    ...(flagged ? ['  sync_flags();\n'] : []),
  ].join('');
  const code = `namespace {

${asks ? `bool CocoaSurface::is_on(FlagId id) {\n  ${isOnBody(ir)}\n}\n\n` : ''}${tables.map((node) => `${made}* g_rows_${node.id} = nil;\n`).join('')}${tables.length > 0 ? `\n${showRows(made)}` : ''}${follows ? `// Runs each time the program was read again.\nvoid follow_program() {\n${hook}}\n\n` : ''}}  // namespace

`;
  const members = `${asks ? '\n  bool is_on(FlagId id) override;\n' : ''}${translated && texts.length > 0 ? SHOW_TEXT : ''}`;
  const out = source
    .replace('\n private:', () => `${members}\n private:`)
    .replace('int forge_app::run_ui(', () => `${code}int forge_app::run_ui(`);
  return follows ? out.replace('    [window makeKeyAndOrderFront:nil];', '    forge::add_hook(follow_program);\n    [window makeKeyAndOrderFront:nil];') : out;
}

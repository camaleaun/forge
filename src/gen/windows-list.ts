// <table> on Windows: the data of each table of a window, and the statements that make it (runtime/win_list.hpp).
import type { Ir, TextValue } from '../ir/types.ts';
import { textOf } from '../ir/text.ts';
import { cppString } from './escape.ts';
import { textExpr } from './text-cpp.ts';
import { tableFlags } from './choices.ts';
import type { Widget } from './windows-layout.ts';

const wide = (text: string): string => `L${cppString(text)}`;
const ALIGN = { center: 'LVCFMT_CENTER', end: 'LVCFMT_RIGHT' };

export type List = {
  control: number;
  name: string;         // of its data: table_<id>
  followed: boolean;    // some flag follows its selection
  titled: boolean;      // some column has a header
  globals: string[];
  make: string;         // for WM_CREATE
  fill?: string;        // in an app with language packs: its texts in the language in use
  rows?: string;        // what the program gives it (gen/program.ts)
};

// A title or a cell as runtime/win_list.hpp reads it with language packs: {message or -1, count, the arguments}.
function words(ir: Ir, value: TextValue): string {
  if (value.kind === 'literal') return `{-1, 0, {${cppString(value.value)}}}`;
  const message = /^Text::msg\((\d+)/.exec(textExpr(ir, value))![1];
  const args = (value.kind === 'message' ? value.args ?? [] : []).map((arg) => cppString(String(arg)));
  if (args.length > 2) throw new Error(`the table text "${textOf(value)}" has more than two arguments, which Windows cannot show yet`);
  return `{${message}, ${value.kind === 'message' ? value.count ?? 0 : 0}, {${args.join(', ')}}}`;
}

export function listsOf(ir: Ir, controls: readonly Widget[], translated: boolean): List[] {
  return controls.filter((widget) => widget.node.kind === 'table' && !widget.gone).map((widget) => {
    const table = widget.node.table!;
    const name = widget.name;
    const control = widget.control!;
    const flags = table.group === undefined ? [] : tableFlags(ir, table);
    const picked = table.group === undefined ? -1 : table.rows.findIndex((row) => row.value === table.picked);
    const cells = table.rows.flatMap((row) => row.cells);
    const array = (what: string, values: TextValue[]): string => translated
      ? `constexpr TableWords ${what}_${name}[] = {${values.map((value) => words(ir, value)).join(', ')}};`
      : `constexpr const wchar_t* ${what}_${name}[] = {${values.map((value) => wide(textOf(value))).join(', ')}};`;
    const titles = `titles_${name}`;
    const given = table.program === undefined ? undefined : `forge_app::rows_${widget.node.id}`;
    const data = cells.length > 0 ? `cells_${name}` : 'nullptr';
    return {
      control,
      name: `table_${name}`,
      followed: flags.length > 0,
      titled: table.columns.some((column) => column.title.kind !== 'literal' || column.title.value !== ''),
      globals: [
        `constexpr TableColumn columns_${name}[] = {${table.columns.map((column) => `{${column.width}, ${column.align ? ALIGN[column.align] : 'LVCFMT_LEFT'}}`).join(', ')}};`,
        ...(flags.length > 0 ? [`constexpr TableFlag flags_${name}[] = {${flags.map(({ flag, row }) => `{${flag}, ${row}}`).join(', ')}};`] : []),
        `Table table_${name} = {columns_${name}, ${flags.length > 0 ? `flags_${name}` : 'nullptr'}, ${table.columns.length}, ${table.rows.length}, ${flags.length}, ${picked}, ${table.group !== undefined || given !== undefined}${given === undefined ? '' : `, &${given}`}};`,
        array('titles', table.columns.map((column) => column.title)),
        ...(cells.length > 0 ? [array('cells', cells)] : []),
      ],
      make: `make_list(h[${control}], table_${name}, ${flags.length > 0 ? 'g_flags, table_picked' : 'nullptr, nullptr'}, ${translated ? 'nullptr, nullptr' : `${titles}, ${data}`});`,
      ...(given === undefined ? {} : { rows: given }),
      ...(translated ? { fill: `fill_list<Text>(h[${control}], table_${name}, ${titles}, ${data});` } : {}),
    };
  });
}

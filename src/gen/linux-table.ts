// <table> with GTK: a column view in a scroller. The columns and the rows are data; one loop makes the columns and the
// list only makes widgets for the rows in view.
import type { Ir, Table, TextValue } from '../ir/types.ts';
import { textOf } from '../ir/text.ts';
import { cppString } from './escape.ts';
import { textExpr } from './text-cpp.ts';
import { tableFlags } from './choices.ts';
import { TABLE_HEIGHT, TABLE_WIDTH } from './layout.ts';
import type { LayoutNode } from './layout.ts';

const XALIGN = { center: '0.5f', end: '1.0f' };

// A table without a CSS size, not stretched and not growing on a side has the natural size of every table there.
export function tableSized(node: LayoutNode, parent: LayoutNode): LayoutNode {
  const free = (key: 'width' | 'height'): boolean => {
    const main = (key === 'width') === parent.horizontal;
    return node[key] === undefined && !(main ? node.grow : node.stretchInset !== undefined);
  };
  return { ...node, ...(free('width') ? { width: TABLE_WIDTH } : {}), ...(free('height') ? { height: TABLE_HEIGHT } : {}) };
}

// The data of one table and the lines that make it as `w_<id>`.
export function tableLines(ir: Ir, node: LayoutNode, translated: boolean): string[] {
  const table: Table = node.table!;
  const id = node.id;
  const text = (value: TextValue): string => (translated ? textExpr(ir, value) : cppString(textOf(value)));
  const columns = table.columns.map((column) => `{${text(column.title)}, ${column.width}, ${column.align ? XALIGN[column.align] : '0.0f'}}`);
  const cells = table.rows.flatMap((row) => row.cells.map(text));
  const flags = table.group === undefined ? [] : tableFlags(ir, table);
  const picked = table.group === undefined ? -1 : table.rows.findIndex((row) => row.value === table.picked);
  const data = [`columns_${id}`, String(columns.length), cells.length > 0 ? `cells_${id}` : 'nullptr', String(table.rows.length)];
  if (table.group !== undefined && (flags.length > 0 || picked >= 0)) data.push(flags.length > 0 ? `flags_${id}` : 'nullptr', String(flags.length), String(picked));
  return [
    `static const TableColumn columns_${id}[] = {${columns.join(', ')}};`,
    ...(cells.length > 0 ? [`static const ${translated ? 'Text' : 'char* const'} cells_${id}[] = {${cells.join(', ')}};`] : []),
    ...(flags.length > 0 ? [`static const int flags_${id}[][2] = {${flags.map(({ flag, row }) => `{${flag}, ${row}}`).join(', ')}};`] : []),
    `static Table table_${id} = {${data.join(', ')}};`,
    `GtkWidget* w_${id} = make_table(&table_${id}, ${table.group !== undefined});`,
  ];
}

const data = (translated: boolean): string => `
struct TableColumn {
  ${translated ? 'Text' : 'const char*'} title;
  int width;
  float align;
};

struct Table {
  const TableColumn* columns;
  int column_count;
  const ${translated ? 'Text' : 'char* const'}* cells;  // row by row
  int row_count;
  const int (*flags)[2] = nullptr;  // a flag and the row it is on for; -1: while nothing is picked
  int flag_count = 0;
  int picked = -1;
  GtkWidget* view = nullptr;
  GtkSelectionModel* rows = nullptr;
  std::vector<GtkListItem*> items{};  // the cells that have widgets
};
std::vector<Table*> g_tables;
`;

const cells = (translated: boolean): string => `
void show_cell(const Table* table, GtkListItem* item) {
  const guint row = gtk_list_item_get_position(item);
  if (row == GTK_INVALID_LIST_POSITION) return;
  GtkWidget* label = gtk_list_item_get_child(item);
  const int column = GPOINTER_TO_INT(g_object_get_data(G_OBJECT(label), "column"));
  gtk_label_set_text(GTK_LABEL(label), ${translated ? 'render(table->cells[row * table->column_count + column]).c_str()' : 'table->cells[row * table->column_count + column]'});
}

void on_cell_setup(GtkSignalListItemFactory* factory, GObject* object, gpointer data) {
  Table* table = static_cast<Table*>(data);
  const int column = GPOINTER_TO_INT(g_object_get_data(G_OBJECT(factory), "column"));
  GtkWidget* label = gtk_label_new(nullptr);
  gtk_label_set_xalign(GTK_LABEL(label), table->columns[column].align);
  gtk_label_set_ellipsize(GTK_LABEL(label), PANGO_ELLIPSIZE_END);
  gtk_widget_add_css_class(label, "forge-cell");
  g_object_set_data(G_OBJECT(label), "column", GINT_TO_POINTER(column));
  g_object_set_data(G_OBJECT(label), "item", object);
  gtk_list_item_set_child(GTK_LIST_ITEM(object), label);
  table->items.push_back(GTK_LIST_ITEM(object));
}

void on_cell_bind(GtkSignalListItemFactory*, GObject* object, gpointer data) { show_cell(static_cast<Table*>(data), GTK_LIST_ITEM(object)); }

void on_cell_teardown(GtkSignalListItemFactory*, GObject* object, gpointer data) {
  std::vector<GtkListItem*>& items = static_cast<Table*>(data)->items;
  for (std::size_t i = 0; i < items.size(); ++i)
    if (items[i] == GTK_LIST_ITEM(object)) {
      items.erase(items.begin() + i);
      return;
    }
}
`;

// The right button picks the row under it and goes on: the menu of the table, if it has one, then opens. The space
// after the last column belongs to its row too.
const PRESS = `
void on_table_press(GtkGestureClick* press, int, double x, double y, gpointer data) {
  GtkWidget* view = gtk_event_controller_get_widget(GTK_EVENT_CONTROLLER(press));
  for (GtkWidget* at = gtk_widget_pick(view, x, y, GTK_PICK_DEFAULT); at && at != view; at = gtk_widget_get_parent(at)) {
    if (!g_str_equal(gtk_widget_get_css_name(at), "row")) continue;
    GtkWidget* cell = gtk_widget_get_first_child(at);
    GtkWidget* label = cell ? gtk_widget_get_first_child(cell) : nullptr;
    gpointer item = label ? g_object_get_data(G_OBJECT(label), "item") : nullptr;
    if (item) gtk_selection_model_select_item(static_cast<Table*>(data)->rows, gtk_list_item_get_position(GTK_LIST_ITEM(item)), TRUE);
    return;
  }
}
`;

const PICKED = `
void on_row_picked(GObject* rows, GParamSpec*, gpointer data) {
  const Table* table = static_cast<Table*>(data);
  const guint selected = gtk_single_selection_get_selected(GTK_SINGLE_SELECTION(rows));
  const int row = selected == GTK_INVALID_LIST_POSITION ? -1 : static_cast<int>(selected);
  for (int i = 0; i < table->flag_count; ++i) {
    g_flags[table->flags[i][0]] = table->flags[i][1] == row;
  }
  sync_flags();
}
`;

const RESET = `
void select_row(const Table* table) {
  gtk_single_selection_set_selected(GTK_SINGLE_SELECTION(table->rows), table->picked < 0 ? GTK_INVALID_LIST_POSITION : table->picked);
}

[[maybe_unused]] void reset_tables() {
  for (const Table* table : g_tables)
    if (GTK_IS_SINGLE_SELECTION(table->rows)) select_row(table);
}
`;

const make = (translated: boolean, selectable: boolean, followed: boolean): string => `
GtkWidget* make_table(Table* table, bool selectable) {
  GListModel* list = G_LIST_MODEL(gtk_string_list_new(nullptr));
  for (int i = 0; i < table->row_count; ++i) gtk_string_list_append(GTK_STRING_LIST(list), "");
${selectable ? `  if (selectable) {
    GtkSingleSelection* one = gtk_single_selection_new(nullptr);
    gtk_single_selection_set_autoselect(one, FALSE);
    gtk_single_selection_set_model(one, list);
    g_object_unref(list);
    table->rows = GTK_SELECTION_MODEL(one);
    select_row(table);
${followed ? '    if (table->flag_count > 0) g_signal_connect(one, "notify::selected", G_CALLBACK(on_row_picked), table);\n' : ''}  } else {
    table->rows = GTK_SELECTION_MODEL(gtk_no_selection_new(list));
  }
` : `  (void)selectable;
  table->rows = GTK_SELECTION_MODEL(gtk_no_selection_new(list));
`}  table->view = gtk_column_view_new(table->rows);
  GtkWidget* view = table->view;
  gtk_widget_add_css_class(view, "forge-table");
  gtk_column_view_set_reorderable(GTK_COLUMN_VIEW(view), FALSE);
  bool titled = false;
  for (int i = 0; i < table->column_count; ++i) {
    GtkListItemFactory* factory = gtk_signal_list_item_factory_new();
    g_object_set_data(G_OBJECT(factory), "column", GINT_TO_POINTER(i));
    g_signal_connect(factory, "setup", G_CALLBACK(on_cell_setup), table);
    g_signal_connect(factory, "bind", G_CALLBACK(on_cell_bind), table);
    g_signal_connect(factory, "teardown", G_CALLBACK(on_cell_teardown), table);
    const TableColumn& data = table->columns[i];
${translated ? '    const std::string title = render(data.title);\n' : '    const std::string title = data.title;\n'}    titled = titled || !title.empty();
    GtkColumnViewColumn* column = gtk_column_view_column_new(title.c_str(), factory);
    gtk_column_view_column_set_fixed_width(column, data.width);
    gtk_column_view_append_column(GTK_COLUMN_VIEW(view), column);
    g_object_unref(column);
  }
  if (!titled) gtk_widget_set_visible(gtk_widget_get_first_child(view), FALSE);
  // GTK has no way to align a header: its label is moved inside the button of the column.
  GtkWidget* header = gtk_widget_get_first_child(gtk_widget_get_first_child(view));
  for (int i = 0; header && i < table->column_count; ++i, header = gtk_widget_get_next_sibling(header)) {
    GtkWidget* inside = gtk_widget_get_first_child(header);
    if (inside && table->columns[i].align > 0) gtk_widget_set_halign(inside, table->columns[i].align < 1 ? GTK_ALIGN_CENTER : GTK_ALIGN_END);
  }
${selectable ? `  if (selectable) {
    GtkGesture* press = gtk_gesture_click_new();
    gtk_gesture_single_set_button(GTK_GESTURE_SINGLE(press), GDK_BUTTON_SECONDARY);
    gtk_event_controller_set_propagation_phase(GTK_EVENT_CONTROLLER(press), GTK_PHASE_CAPTURE);
    g_signal_connect(press, "pressed", G_CALLBACK(on_table_press), table);
    gtk_widget_add_controller(view, GTK_EVENT_CONTROLLER(press));
  }
` : ''}  g_tables.push_back(table);
  GtkWidget* scroll = gtk_scrolled_window_new();
  gtk_scrolled_window_set_child(GTK_SCROLLED_WINDOW(scroll), view);
  gtk_widget_add_css_class(scroll, "forge-table-scroll");
  return scroll;
}
`;

const RETRANSLATE = `
void retranslate_tables() {
  for (const Table* table : g_tables) {
    GListModel* columns = gtk_column_view_get_columns(GTK_COLUMN_VIEW(table->view));
    for (int i = 0; i < table->column_count; ++i) {
      g_autoptr(GtkColumnViewColumn) column = GTK_COLUMN_VIEW_COLUMN(g_list_model_get_item(columns, i));
      gtk_column_view_column_set_title(column, render(table->columns[i].title).c_str());
    }
    for (GtkListItem* item : table->items) show_cell(table, item);
  }
}
`;

// The padding goes on the label, so that it fills its cell.
export const TABLE_CSS = `columnview.forge-table > listview > row > cell { padding: 0; }
columnview.forge-table label.forge-cell { padding: 2px 6px; }
scrolledwindow.forge-table-scroll > overshoot.left, scrolledwindow.forge-table-scroll > overshoot.right { background: none; box-shadow: none; }`;

// The helpers of the tables a window has. It goes after the flags, which picking a row changes.
export function withTables(source: string, translated: boolean): string {
  if (!source.includes('make_table(&')) return source;
  const selectable = /make_table\(&table_\w+, true\);/.test(source);
  const followed = /static const int flags_table_/.test(source);
  const helpers = [
    cells(translated),
    followed ? PICKED : '',
    selectable ? RESET + PRESS : '',
    make(translated, selectable, followed),
  ].join('');
  let out = source
    // The data type comes before the surface, which may need to translate the tables.
    .replace('\nclass GtkSurface ', (line) => `${data(translated)}${translated ? '\nvoid retranslate_tables();\n' : ''}${line}`)
    .replace('void activate(', () => `${helpers.slice(1)}${translated ? RETRANSLATE : ''}\nvoid activate(`)
    .replace('#include "forge_app.hpp"\n', (line) => `${line}#include <string>\n#include <vector>\n`);
  if (translated) out = out.replace('    --refreshing_;\n', (line) => `    retranslate_tables();\n${line}`);
  return out;
}

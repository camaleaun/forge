import type { Ir, MediaQuery, TextValue } from '../ir/types.ts';
import { textOf } from '../ir/text.ts';
import { PHYSICAL_UNSET } from '../css/logical.ts';
import { cppString } from './escape.ts';
import { hasRtlPack } from './i18n-options.ts';
import type { I18nGenOptions } from './i18n-options.ts';
import { checkProgressSources, languageChoices, layoutOf } from './layout.ts';
import type { Changes, LayoutNode, Padding } from './layout.ts';
import { hasStepTitles, navigationUsed, screenTitle } from './steps.ts';
import { textExpr } from './text-cpp.ts';
import { isCustomButton } from './windows-features.ts';

const DEFAULT_WIDTH = 320;
const DEFAULT_HEIGHT = 120;
const KIND: Record<LayoutNode['kind'], string> = { box: 'Box', text: 'Text', button: 'Button', select: 'Select', progress: 'Progress', icon: 'Icon' };
const ALIGN: Record<string, string> = { start: 'Start', center: 'Center', end: 'End', stretch: 'Stretch', left: 'Start', right: 'End' };
const SIDES = ['top', 'right', 'bottom', 'left'];
const JUSTIFY: Record<LayoutNode['justify'], string> = { start: 'Start', center: 'Center', end: 'End', 'space-between': 'Between' };

const WINDOWS_COLORS: Record<string, string> = { window: 'COLOR_3DFACE', field: 'COLOR_WINDOW', text: 'COLOR_WINDOWTEXT', 'muted-text': 'COLOR_GRAYTEXT', line: 'COLOR_BTNSHADOW' };
const rgba = (hex: string): string => (hex.startsWith('system:') ? `system_color(${WINDOWS_COLORS[hex.slice(7)]})` : `rgba(0x${hex.slice(1)})`);
const sides = (padding: Padding): string => `{${padding.join(', ')}}`;

function paddingAssignments(padding: Padding, p: string): string[] {
  if (!padding.includes(PHYSICAL_UNSET)) return [`${p}.layout.padding = ${sides(padding)};`];
  return padding.flatMap((value, i) => (value === PHYSICAL_UNSET ? [] : [`${p}.layout.padding.${SIDES[i]} = ${value};`]));
}

// In an app with a right-to-left language: what depends on the direction of the window (p.rtl). `left` and `right` are
// named by the side of the line in use, since the runtime mirrors Start and End.
function directed(set: Changes, p: string): string[] {
  const out: string[] = [];
  if (set.textAlign === 'left') out.push(`${p}.text_align = ${p}.rtl ? Align::End : Align::Start;`);
  if (set.textAlign === 'right') out.push(`${p}.text_align = ${p}.rtl ? Align::Start : Align::End;`);
  return out;
}

// The assignments that give a Props (named `p`) the values of `set`.
function assignments(set: Changes, p: string, mirrored = false): string[] {
  const out: string[] = [];
  if (set.horizontal !== undefined) out.push(`${p}.layout.horizontal = ${set.horizontal};`);
  if (set.gap !== undefined) out.push(`${p}.layout.gap = ${set.gap};`);
  if (mirrored && set.paddingRtl !== undefined) {
    out.push(`if (${p}.rtl) { ${paddingAssignments(set.paddingRtl, p).join(' ')} } else { ${paddingAssignments(set.padding!, p).join(' ')} }`);
  } else if (set.padding !== undefined) out.push(...paddingAssignments(set.padding, p));
  if (set.width !== undefined) out.push(`${p}.layout.width = ${set.width < 0 ? 'kAuto' : Math.round(set.width)};`);
  if (set.height !== undefined) out.push(`${p}.layout.height = ${set.height < 0 ? 'kAuto' : Math.round(set.height)};`);
  if (set.grow !== undefined) out.push(`${p}.layout.grow = ${set.grow};`);
  if (set.color !== undefined) out.push(`${p}.color = ${rgba(set.color)};`);
  if (set.background !== undefined) out.push(`${p}.background = ${rgba(set.background)};`);
  if (set.radius !== undefined) out.push(`${p}.radius = ${Math.round(set.radius)};`);
  if (set.fontSize !== undefined) out.push(`${p}.font_size = ${Math.round(set.fontSize)};`);
  if (set.fontWeight !== undefined) out.push(`${p}.font_weight = ${set.fontWeight === 700 ? 700 : 400};`);
  if (mirrored && (set.textAlign === 'left' || set.textAlign === 'right')) out.push(...directed(set, p));
  else if (set.textAlign !== undefined) out.push(`${p}.text_align = Align::${ALIGN[set.textAlign] ?? 'Start'};`);
  return out;
}

function limits(query: MediaQuery): string {
  return [query.minWidth, query.maxWidth, query.minHeight, query.maxHeight].map((value) => (value === undefined ? 'kAuto' : String(value))).join(', ');
}

class Emitter {
  readonly ir: Ir;
  readonly i18n: boolean;
  readonly size: [number, number];
  readonly rtl: boolean;
  readonly lines: string[] = [];
  readonly handlers: string[] = [];

  constructor(ir: Ir, i18n: boolean, size: [number, number], rtl: boolean) {
    this.rtl = rtl;
    this.ir = ir;
    this.i18n = i18n;
    this.size = size;
  }

  emit(...lines: string[]): void {
    this.lines.push(...lines.map((line) => (line === '' ? '' : `  ${line}`)));
  }

  content(node: LayoutNode, v: string): void {
    const { content } = node;
    if (content === undefined) return;
    if (this.i18n && content.kind === 'state') this.emit(`g_surface.bind_state(StateId::${content.state}, ${v});`);
    else if (this.i18n && content.kind !== 'literal') this.emit(`g_surface.bind_text(${v}, ${textExpr(this.ir, content)});`);
    else if (content.kind === 'state') {
      const initial = this.ir.states.find((state) => state.id === content.state)?.initial;
      this.emit(`g_window.set_text(${v}, ${cppString(initial ? textOf(initial) : '')});`, `g_surface.bind_state(StateId::${content.state}, ${v});`);
    } else this.emit(`g_window.set_text(${v}, ${cppString(textOf(content))});`);
  }

  node(node: LayoutNode, parent?: LayoutNode): void {
    const v = `w_${node.id}`;
    if (parent) this.emit('', `Widget* ${v} = g_window.add(Kind::${KIND[node.kind]}, w_${parent.id});`);
    else this.emit(`Widget* ${v} = g_window.root();`);
    const { layout, paint } = { layout: node, paint: node.paint };
    this.emit(...assignments({
      ...(layout.horizontal ? { horizontal: true } : {}),
      ...(layout.gap !== 0 ? { gap: layout.gap } : {}),
      ...(layout.padding.some((side) => side !== 0) ? { padding: layout.padding } : {}),
      // The window has the size of the root: inside it the root fills whatever the user made of it.
      ...(parent && layout.width !== undefined ? { width: layout.width } : {}),
      ...(parent && layout.height !== undefined ? { height: layout.height } : {}),
      ...(layout.grow ? { grow: true } : {}),
      ...paint,
    }, `${v}->base`));
    if (node.align !== 'stretch') this.emit(`${v}->base.layout.align = Align::${ALIGN[node.align]};`);
    if (node.justify !== 'start') this.emit(`${v}->base.layout.justify = Justify::${JUSTIFY[node.justify]};`);
    const table: string[] = [];
    if (this.rtl) {
      // Applied before the @media variants.
      const base = [
        ...(node.paddingRtl ? [`if (p.rtl) p.layout.padding = ${sides(node.paddingRtl)};`] : []),
        ...directed(node.paint, 'p'),
      ];
      if (base.length > 0) table.push(`{kAuto, kAuto, kAuto, kAuto, [](Props& p) { ${base.join(' ')} }},`);
    }
    for (const variant of node.variants ?? []) {
      table.push(`{${limits(variant.query)}, [](Props& p) { ${assignments(variant.set, 'p', this.rtl).join(' ')} }},`);
    }
    if (table.length > 0) this.emit(`static const Variant v_${node.id}[] = {`, ...table.map((row) => `    ${row}`), '};', `${v}->variants = v_${node.id};`);
    if (node.wrap) this.emit(`${v}->wraps = true;`);
    if (node.kind === 'button') this.button(node, v);
    if (node.kind === 'text' || node.kind === 'button') this.content(node, v);
    if (node.kind === 'select') for (const [value, name] of node.languages ?? []) this.emit(`g_surface.add_language(${v}, ${cppString(value)}, Text(${cppString(name)}));`);
    if (node.kind === 'progress') this.progress(node, v);
    if (node.icon !== undefined) this.emit(`${v}->icon = &forge_icons::icon_${node.icon};`);
    if (node.icon !== undefined && node.content?.kind === 'literal' && node.content.value === '') this.emit(`${v}->icon_only = true;`);
    if (node.role === 'step') this.emit(`g_window.add_step(${v}, ${node.step?.width ?? this.size[0]}, ${node.step?.height ?? this.size[1]});`);
    if (node.role === 'step' && hasStepTitles(this.ir)) {
      const title = screenTitle(this.ir, node);
      this.emit(this.i18n && title.kind !== 'literal' ? `g_surface.bind_text(${v}, ${textExpr(this.ir, title)});` : `g_window.set_text(${v}, ${cppString(textOf(title))});`);
    }
    node.children.forEach((child) => this.node(child, node));
    if (node.when) this.emit(this.i18n ? `g_surface.add_${node.when === 'language-failed' ? 'failed' : 'downloading'}_view(${v});` : `g_window.set_visible(${v}, false);`);
  }

  button(node: LayoutNode, v: string): void {
    if (node.handler !== undefined) {
      this.emit(`${v}->handler = ${this.handlers.length};`);
      this.handlers.push(node.handler);
    }
    if (node.primary) this.emit(`${v}->primary = true;`);
    if (node.cancel) this.emit(`${v}->cancel = true;`);
    if (isCustomButton(node)) this.emit(`${v}->custom = true;`);
    if (node.link !== undefined) this.emit(`${v}->link = true;`);
    if (node.disabledDuringDownload && this.i18n) this.emit(`g_surface.add_waiting_button(${v});`);
  }

  progress(node: LayoutNode, v: string): void {
    const data = node.progress ?? {};
    if (data.indeterminate) this.emit(`${v}->indeterminate = true;`);
    else if (data.source === 'language-download') this.emit(`g_surface.add_download_bar(${v});`);
    else this.emit(`g_window.set_fraction(${v}, ${Number(((data.value ?? 0) / (data.max ?? 1)).toFixed(4))});`);
  }
}

function count(node: LayoutNode): number {
  return node.children.reduce((total, child) => total + count(child), 1);
}

function hasKind(node: LayoutNode, kind: LayoutNode['kind']): boolean {
  return node.kind === kind || node.children.some((child) => hasKind(child, kind));
}

// The tree of widgets and what connects it to the actions; the window itself is the runtime's win_ui.cpp.
export function generateWindowsUi(ir: Ir, i18n?: I18nGenOptions, screens = false): string {
  const translated = i18n !== undefined && i18n.packs.length > 0;
  const layout = layoutOf(ir.root, languageChoices(i18n));
  const hasSelect = hasKind(layout, 'select');
  if (hasSelect && !translated) throw new Error('<select language> needs at least one language pack');
  checkProgressSources(ir.root, translated);
  const size: [number, number] = [layout.width ?? DEFAULT_WIDTH, layout.height ?? DEFAULT_HEIGHT];
  const emitter = new Emitter(ir, translated, size, hasRtlPack(i18n));
  emitter.node(layout);
  const { title } = ir.root;
  const windowTitle = translated && title !== undefined && title.kind !== 'literal' && !hasStepTitles(ir)
    ? `g_surface.bind_text(nullptr, ${textExpr(ir, title)});`
    : `g_window.set_title(${cppString(title ? textOf(title) : (ir.app.displayName ?? ir.app.name))});`;
  const cases = emitter.handlers.map((handler, tag) => `    case ${tag}: action_${handler}(g_surface); break;\n`).join('');
  const onClick = cases ? `void on_click(int handler) {\n  switch (handler) {\n${cases}    default: break;\n  }\n}` : 'void on_click(int) {}';
  const used = navigationUsed(ir);
  const answer = (name: string, value: string): string => `  void ${name}() override {\n    g_answer = SetupAnswer::${value};\n    window_.close();\n  }\n`;
  const overrides = [
    used.step ? '  void go_step(StepId id) override { window_.show_step(static_cast<std::size_t>(id)); }\n' : '',
    screens && used.finish ? answer('finish', 'Finish') : '',
    screens && used.openApp ? answer('open_app', 'JustOpen') : '',
  ].join('');
  const answered = screens ? 'SetupAnswer g_answer = SetupAnswer::Cancel;  // closing the window leaves it\n' : '';
  const surface = overrides === ''
    ? 'WinSurface g_surface(g_window);'
    : `class AppSurface : public WinSurface {
 public:
  using WinSurface::WinSurface;
${overrides}};
AppSurface g_surface(g_window);`;
  const menu = translated && i18n.menu
    ? ['', 'g_surface.add_menu_language("", Text::tr("Auto (system language)"));', ...languageChoices(i18n).map(([value, name]) => `g_surface.add_menu_language(${cppString(value)}, Text(${cppString(name)}));`)].map((line) => (line === '' ? '\n' : `  ${line}\n`)).join('')
    : '';
  const asked = screens ? ir.root.confirmClose : undefined;
  const words = (value: TextValue, marked: boolean): string =>
    translated && value.kind !== 'literal' ? `${marked ? 'render_marked' : 'render'}(${textExpr(ir, value)}).c_str()` : cppString(textOf(value));
  const mayLeave = asked
    ? `bool may_leave() {
  return g_answer != SetupAnswer::Cancel || g_window.confirm(${words(asked.text, false)}, ${words(asked.yes, true)}, ${words(asked.no, true)});
}

`
    : '';
  const language = translated
    ? `  // A cached language pack is applied before the window opens, so there is no flash of English.
  set_refresh_hook([] { g_surface.refresh_all(); });
  start_gui_language();
${ir.states.map((state) => `  g_surface.set_state(StateId::${state.id}, ${textExpr(ir, state.initial)});\n`).join('')}  g_surface.refresh_all();
${hasSelect ? '  g_window.on_select = [](Widget* widget, int index) { g_surface.language_selected(widget, index); };\n' : ''}${menu ? '  g_window.on_menu = [](int index) { g_surface.menu_selected(index); };\n' : ''}`
    : '';
  const icons = ir.icons ? '#include "forge_icons.hpp"\n' : '';
  return `// Generated by forge. Do not edit.
${icons}#include "win_surface.hpp"
${screens ? '#include "win_setup.hpp"\n' : ''}
using namespace forge::win;
using namespace forge_app;

namespace {

WidgetMemory<${count(layout)}> g_widgets;
Window g_window(g_widgets);
${answered}${surface}

${onClick}

${mayLeave}void build() {
  ${windowTitle}
  g_window.set_size(${size[0]}, ${size[1]});

${emitter.lines.join('\n')}
${menu}}

}  // namespace

${screens ? 'forge_app::SetupAnswer forge_app::run_setup_screens() {' : 'int forge_app::run_ui(int, char**) {'}
${screens && translated ? '  const std::string before = stored_language();\n' : ''}  build();
  g_window.on_click = on_click;
${asked ? '  g_window.on_close = may_leave;\n' : ''}${language}${screens ? `  g_window.run();\n${translated ? '  if (g_answer == SetupAnswer::Cancel) restore_language(before);\n' : ''}  return g_answer;` : '  return g_window.run();'}
}
`;
}

// The window of a Windows app, written for that app: its controls, its fonts and colors, its layout (windows-layout.ts)
// and the messages it needs. What many apps do alike is in runtime/win_kit.hpp; there is no engine under it.
import type { Ir, TextValue } from '../ir/types.ts';
import { textOf } from '../ir/text.ts';
import { cppString } from './escape.ts';
import { hasRtlPack } from './i18n-options.ts';
import type { I18nGenOptions } from './i18n-options.ts';
import { checkProgressSources, effective, languageChoices, layoutOf, varies } from './layout.ts';
import type { Changes, LayoutNode } from './layout.ts';
import { hasStepTitles, navigationUsed, screenTitle } from './steps.ts';
import { hasMnemonics } from '../i18n/mnemonic.ts';
import { textExpr } from './text-cpp.ts';
import { appIdFor } from '../project/app-id.ts';
import { asked as askedBy, flagCode, flagIndex, isMultiline, isNumberField, isPick, isRow, isToggle, offersDefault, startsGroup, usesFlags } from './windows-flags.ts';
import { shows } from './choices.ts';
import { savedTexts } from './extra-windows.ts';
import { drivesInstall } from './install.ts';
import { installFunctions, installStart, installSteps, isFolder } from './install-windows.ts';
import { filesOf, schemesOf } from './opens.ts';
import { Layout, condition, radiusOf } from './windows-layout.ts';
import { tableLayout } from './windows-table.ts';
import { menuRow, menusOf } from './windows-menu.ts';
import { trayHook } from './windows-tray.ts';
import { listsOf } from './windows-list.ts';
import { isOnBody, programFlagLines, programTexts } from './program.ts';
import type { Widget } from './windows-layout.ts';

const DEFAULT_WIDTH = 320;
const DEFAULT_HEIGHT = 120;
const FIRST_ID = 100;  // control ids: above IDOK and IDCANCEL, which the dialog keys send
const CHOOSE_DEFAULT = 'choose-default';  // the handler of the button that stands for an associate box
// From how many controls on the main window is data (windows-table.ts) instead of code for each one, as every other
// window and the setup screens are. A small main window keeps its code, shorter than the tables and what reads them.
const TABLE_AT = 40;

const WINDOWS_COLORS: Record<string, string> = { window: 'COLOR_3DFACE', field: 'COLOR_WINDOW', text: 'COLOR_WINDOWTEXT', 'muted-text': 'COLOR_GRAYTEXT', line: 'COLOR_BTNSHADOW' };
const WINDOW_COLOR = 'theme::color(COLOR_3DFACE)';
const TEXT_COLOR = 'theme::color(COLOR_BTNTEXT)';

// A color of the CSS ('#rrggbbaa' or 'system:name') painted over `under`.
function painted(value: string, under: string): string {
  if (value.startsWith('system:')) return `theme::color(${WINDOWS_COLORS[value.slice(7)]})`;
  const hex = value.slice(1).padEnd(8, 'f');
  if (hex.slice(6) === 'ff') return `RGB(0x${hex.slice(0, 2)}, 0x${hex.slice(2, 4)}, 0x${hex.slice(4, 6)})`;
  return `over(0x${hex}, ${under})`;
}

// The value of a color property at the current size: the base, then each @media rule that sets it; `none` without any.
function colored(node: LayoutNode, key: 'color' | 'background', under: string, none: string): string {
  const base = node.paint[key];
  return effective(node, key, base === undefined ? none : painted(base, under), (value) => painted(value as string, under), 'g_vw', 'g_vh');
}
const sometimes = (node: LayoutNode, key: keyof Changes): boolean => (node.paint as Changes)[key] !== undefined || varies(node, key);

// The system draws a button; one with colors or a radius of its own is drawn by forge.
export function isCustomButton(node: LayoutNode): boolean {
  return node.kind === 'button' && (node.link !== undefined || sometimes(node, 'color') || sometimes(node, 'background') || sometimes(node, 'radius'));
}

const isText = (value: TextValue | undefined): value is TextValue => value !== undefined;
const wide = (text: string): string => `L${cppString(text)}`;

type Steps = { widget: Widget; width: number; height: number; title?: TextValue };

class App {
  readonly ir: Ir;
  readonly i18n: I18nGenOptions | undefined;
  readonly translated: boolean;
  readonly rtl: boolean;
  readonly menu: boolean;
  readonly mnemonics: boolean;  // some text marks a shortcut letter with "&"
  readonly dark: boolean;
  readonly size: [number, number];
  readonly root: Widget;
  readonly widgets: Widget[] = [];
  readonly controls: Widget[] = [];
  readonly boxes: Widget[] = [];
  readonly flags: string[] = [];  // the flags of what is shown only at times
  readonly steps: Steps[] = [];
  readonly fontSpecs: string[] = [];
  readonly ownFonts: Widget[] = [];  // controls whose font an @media rule changes
  readonly states: string[];
  private readonly installs: boolean;  // the screens drive the installation: an associate box stays a box
  readonly saved: string[];  // the stored texts of the window, as g_text numbers them
  readonly given: string[];  // the texts of the program that the window shows
  readonly variants: boolean;
  readonly titles: number;  // the menus of the menu bar
  readonly views: number[][] = [];  // of each view that scrolls: {bar, first, count, box, boxes, parent}
  private inView = -1;

  constructor(ir: Ir, i18n: I18nGenOptions | undefined, installs = false) {
    this.installs = installs;
    this.ir = ir;
    this.translated = i18n !== undefined && i18n.packs.length > 0;
    this.i18n = this.translated ? i18n : undefined;
    this.rtl = hasRtlPack(i18n);
    this.menu = this.translated && i18n!.menu;
    this.mnemonics = this.translated && hasMnemonics(ir.messages);
    this.dark = ir.app.darkMode !== false;
    const layout = layoutOf(ir.root, languageChoices(i18n));
    this.size = [layout.width ?? DEFAULT_WIDTH, layout.height ?? DEFAULT_HEIGHT];
    this.states = ir.states.map((state) => state.id);
    this.saved = savedTexts(ir, ir.root).map((state) => state.id);
    this.given = programTexts(ir, ir.root);
    this.titles = layout.menubar?.length ?? 0;
    this.root = this.visit(layout, undefined, false);
    if (this.widgets.some((widget) => widget.node.languages !== undefined) && !this.translated) throw new Error('<select language> needs at least one language pack');
    checkProgressSources(ir.root, this.translated);
    this.variants = this.widgets.some((widget) => (widget.node.variants ?? []).length > 0);
  }

  private visit(node: LayoutNode, parent: Widget | undefined, gone: boolean): Widget {
    if (!this.installs && offersDefault(this.ir, node)) node = { ...node, kind: 'button', checked: undefined, handler: CHOOSE_DEFAULT };
    const widget: Widget = { node, name: node.id.replace(/\W/g, '_'), parent, children: [], gone: gone || (node.when !== undefined && !this.translated) };
    this.widgets.push(widget);
    if (node.kind === 'text' || node.kind === 'button' || node.kind === 'select' || node.kind === 'progress' || node.kind === 'checkbox' || node.kind === 'radio' || node.kind === 'input' || node.kind === 'table') {
      widget.control = this.controls.length;
      this.controls.push(widget);
    }
    // A view is not a window: its menu is found by its rectangle.
    const clicked = node.kind === 'box' && node.role !== 'group' && node.contextMenu !== undefined;
    if (((node.kind === 'box' || node.kind === 'text') && sometimes(node, 'background')) || (node.kind === 'icon' && node.icon !== undefined) || clicked) {
      if (!widget.gone) {
        widget.painted = this.boxes.length;
        this.boxes.push(widget);
      }
    }
    let flag = parent?.flag;
    const also = (more: string): void => {
      flag = flag === undefined ? more : `${flag} && ${more}`;
    };
    if (node.role === 'step') {
      also(`g_step == ${this.steps.length}`);
      this.steps.push({ widget, width: node.step?.width ?? this.size[0], height: node.step?.height ?? this.size[1], title: hasStepTitles(this.ir) ? screenTitle(this.ir, node) : undefined });
    }
    if (!widget.gone && ((node.when !== undefined) || node.progress?.source === 'language-download')) {
      this.flags.push(widget.name);
      also(`on_${widget.name}`);
    }
    if (node.visibleBy !== undefined) also(`g_flags[${flagIndex(this.ir, node.visibleBy)}]`);
    widget.flag = flag;
    if (node.role === 'group') {
      // Its group box, made before what is inside it.
      widget.frame = { node: { ...node, kind: 'frame', role: undefined, content: node.title, visibleBy: undefined, variants: undefined, paint: {}, children: [] }, name: `${widget.name}_frame`, parent, children: [], gone: widget.gone, flag, control: this.controls.length };
      this.controls.push(widget.frame);
    }
    if (!node.scroll || widget.gone || node.children.length === 0) {
      if (node.scroll) widget.node = { ...node, scroll: undefined };
      widget.children = node.children.map((child) => this.visit(child, widget, widget.gone));
      return widget;
    }
    // Its scroll bar, made before what is inside it, as a group box is.
    const bar: Widget = { node: { ...node, kind: 'frame', role: undefined, content: undefined, scroll: undefined, variants: undefined, paint: {}, children: [] }, name: `${widget.name}_bar`, parent, children: [], gone: false, control: this.controls.length, bar: true };
    this.controls.push(bar);
    widget.view = this.views.length;
    const view = [bar.control!, this.controls.length, 0, this.boxes.length, 0, this.inView];
    this.views.push(view);
    this.inView = widget.view;
    widget.children = node.children.map((child) => this.visit(child, widget, widget.gone));
    this.inView = view[5];
    view[2] = this.controls.length - view[1];
    view[4] = this.boxes.length - view[3];
    return widget;
  }

  // --- What the controls look like -----------------------------------------------------------------

  textual(widget: Widget): boolean {
    return widget.node.kind !== 'progress' && !widget.bar;
  }

  private fontSpec(size: number, weight: number): number {
    const spec = `${size ? `S(${Math.round(size)})` : '0'}, ${weight === 700 ? 700 : weight ? 400 : 0}`;
    const at = this.fontSpecs.indexOf(spec);
    return at >= 0 ? at : this.fontSpecs.push(spec) - 1;
  }

  variesFont(widget: Widget): boolean {
    return varies(widget.node, 'fontSize') || varies(widget.node, 'fontWeight');
  }

  font(widget: Widget): string {
    if (this.variesFont(widget)) return `f_${widget.name}`;
    const { fontSize, fontWeight } = widget.node.paint;
    return `fonts[${this.fontSpec(fontSize ?? 0, fontWeight ?? 0)}]`;
  }

  // A button that shows a shortcut letter: its text is bound, and the packs mark it.
  marks(widget: Widget): boolean {
    const { node } = widget;
    return this.mnemonics && (node.kind === 'button' || isToggle(widget)) && node.content !== undefined && node.content.kind !== 'literal';
  }

  textFlags(widget: Widget): string {
    return this.marks(widget) ? '0' : 'DT_NOPREFIX';
  }

  custom(widget: Widget): boolean {
    return isCustomButton(widget.node);
  }

  iconOnly(widget: Widget): boolean {
    const { node } = widget;
    return node.icon !== undefined && node.content?.kind === 'literal' && node.content.value === '';
  }

  // A stored text and one of the program have their own way into what shows them.
  apart(state: string): boolean {
    return this.saved.includes(state) || this.given.includes(state);
  }
  isApart(value: LayoutNode['content']): boolean {
    return value?.kind === 'state' && this.apart(value.state);
  }

  // The text a control is made with: a literal, or the first value of a state; bound texts come from refresh_all().
  initialText(widget: Widget): string {
    const { content } = widget.node;
    if (isNumberField(widget)) return String(this.ir.flags![flagIndex(this.ir, widget.node.number!)].number!.initial);
    if (this.isApart(content) || (widget.node.kind === 'input' && this.saved.includes(widget.node.value!))) return '';
    if (widget.node.kind === 'input') {
      const initial = this.translated ? undefined : this.ir.states.find((state) => state.id === widget.node.value)?.initial;
      return initial ? textOf(initial).replace(/\r?\n/g, '\r\n') : '';
    }
    if (content === undefined) return '';
    if (content.kind === 'literal') return content.value;
    if (this.translated) return '';
    if (content.kind === 'state') {
      const initial = this.ir.states.find((state) => state.id === content.state)?.initial;
      return initial ? textOf(initial) : '';
    }
    return textOf(content);
  }

  // The text a row is made with: its label and, after a tab, its count.
  rowText(widget: Widget): string {
    const { count } = widget.node;
    const label = this.initialText(widget);
    const counted = count === undefined ? '' : this.initialText({ ...widget, node: { ...widget.node, content: count } });
    return counted === '' ? label : `${label}\t${counted}`;
  }

  // The states the window shows, each with the longest text it ever holds (all are written in the app).
  room(state: string): number {
    const fields = this.controls.filter((widget) => widget.node.kind === 'input' && widget.node.value === state);
    if (fields.length > 0) return fields.some(isMultiline) ? 4096 : 256;  // and what is typed
    if (this.controls.some((widget) => widget.node.choose?.state === state)) return 4096;  // a path
    const told = this.ir.states.find((declared) => declared.id === state)?.install;
    if (told) return told === 'error' ? 1024 : 64;
    const values = this.ir.states.filter((declared) => declared.id === state).map((declared) => textOf(declared.initial));
    for (const handler of this.ir.handlers) {
      for (const effect of handler.effects) if (effect.op === 'set' && effect.state === state) values.push(textOf(effect.value));
    }
    return Math.max(...values.map((value) => value.length)) + 1;
  }

  // Without language packs the generator knows the text of a label or a button: a constant, or the buffer of a state.
  knownText(widget: Widget): string | undefined {
    const { content, kind } = widget.node;
    if (this.translated || this.isApart(content) || (kind !== 'text' && kind !== 'button' && kind !== 'frame' && !isToggle(widget))) return undefined;
    return content?.kind === 'state' ? `text_${content.state}` : wide(this.initialText(widget));
  }

  // The color a widget is drawn on: the nearest background under it.
  behind(widget: Widget | undefined): string {
    if (!widget) return WINDOW_COLOR;
    const under = this.behind(widget.parent);
    const { node } = widget;
    if ((node.kind !== 'box' && node.kind !== 'text') || !sometimes(node, 'background')) return under;
    return colored(node, 'background', under, under);
  }

  // The horizontal alignment of a label's line, as a style of the control.
  labelAlign(widget: Widget): { expr: string; constant: boolean } {
    const { node } = widget;
    const style = (align: string | undefined): string => {
      if (align === 'center') return 'SS_CENTER';
      if (this.rtl) {
        if (align === 'left') return 'SS_LEFT';
        if (align === 'right') return 'SS_RIGHT';
        return align === 'end' ? '(g_rtl ? SS_LEFT : SS_RIGHT)' : '(g_rtl ? SS_RIGHT : SS_LEFT)';
      }
      return align === 'end' || align === 'right' ? 'SS_RIGHT' : 'SS_LEFT';
    };
    const expr = effective(node, 'textAlign', style(node.paint.textAlign), (value) => style(value as string), 'g_vw', 'g_vh');
    return { expr, constant: !varies(node, 'textAlign') && !this.rtl };
  }

  controlStyle(widget: Widget): { type: string; style: string } {
    const { node } = widget;
    const visible = widget.gone || widget.flag !== undefined ? '' : 'WS_VISIBLE';
    const group = this.ir.flags && startsGroup(this.ir, this.controls, widget) ? 'WS_GROUP' : '';
    const styles = (...parts: string[]): string => [visible, group, ...parts].filter(Boolean).join(' | ') || '0';
    if (isToggle(widget)) return { type: 'L"BUTTON"', style: styles('WS_TABSTOP', node.kind === 'radio' ? 'BS_AUTORADIOBUTTON' : 'BS_AUTOCHECKBOX') };
    if (node.kind === 'text') {
      const align = this.labelAlign(widget);
      return { type: 'L"STATIC"', style: styles(align.constant ? align.expr : 'SS_LEFT', 'SS_NOPREFIX') };
    }
    if (widget.bar) return { type: 'L"SCROLLBAR"', style: 'SBS_VERT' };
    if (node.kind === 'table') {
      const untitled = node.table!.columns.every((column) => column.title.kind === 'literal' && column.title.value === '');
      return { type: 'WC_LISTVIEWW', style: styles('WS_TABSTOP', 'WS_BORDER', 'LVS_REPORT', 'LVS_SINGLESEL', 'LVS_SHOWSELALWAYS', 'LVS_NOSORTHEADER', untitled ? 'LVS_NOCOLUMNHEADER' : '', node.table!.program === undefined ? '' : 'LVS_OWNERDATA') };
    }
    if (node.kind === 'frame') return { type: 'L"BUTTON"', style: styles('BS_GROUPBOX', 'WS_CLIPSIBLINGS') };
    if (isMultiline(widget)) return { type: 'L"EDIT"', style: styles('WS_TABSTOP', 'WS_VSCROLL', 'ES_MULTILINE', 'ES_AUTOVSCROLL', 'ES_WANTRETURN') };
    if (node.kind === 'input') return { type: 'L"EDIT"', style: styles('WS_TABSTOP', 'ES_AUTOHSCROLL') };
    if (node.kind === 'select') return { type: 'L"COMBOBOX"', style: styles('WS_TABSTOP', 'WS_VSCROLL', 'CBS_DROPDOWNLIST', 'CBS_HASSTRINGS') };
    if (node.kind === 'progress') return { type: 'PROGRESS_CLASSW', style: styles(node.progress?.indeterminate ? 'PBS_MARQUEE' : '') };
    const custom = this.custom(widget);
    return {
      type: 'L"BUTTON"',
      style: styles('WS_TABSTOP', custom ? 'BS_OWNERDRAW' : node.primary ? 'BS_DEFPUSHBUTTON' : '', this.iconOnly(widget) && !custom ? 'BS_ICON' : ''),
    };
  }

  // The visible button with `flag` on the screen shown, or nullptr.
  buttonOfScreen(flag: 'primary' | 'cancel'): string {
    const buttons = this.controls.filter((widget) => widget.node.kind === 'button' && widget.node[flag] && !widget.gone);
    return buttons.reduceRight((rest, widget) => (widget.flag === undefined ? `h[${widget.control}]` : `${widget.flag} ? h[${widget.control}] : ${rest}`), 'nullptr');
  }
}

const block = (lines: string[], indent = '  '): string => lines.map((line) => (line === '' ? '\n' : `${indent}${line}\n`)).join('');
const fn = (head: string, lines: string[]): string => `${head} {\n${block(lines)}}\n`;

// ui_windows.cpp (the app's window) or ui_setup.cpp (`screens`: the app's own first-run screens).
// `of`: the app has more windows; `name` is the one being generated, none for the main one.
export function generateWindowsUi(ir: Ir, i18n?: I18nGenOptions, screens = false, appId = appIdFor(ir.app, 'windows'), of?: { name?: string; windows: string[] }, tables?: boolean): string {
  // Screens that drive the installation: nothing of the app's settings is stored before it (install-windows.ts).
  const drives = screens && drivesInstall({ ...ir, setup: ir.root });
  const app = new App(ir, i18n, drives);
  const { translated, rtl, menu, controls, steps, flags, boxes, dark } = app;
  const used = navigationUsed(ir);
  const asked = screens ? ir.root.confirmClose : undefined;

  const buttons = controls.filter((widget) => widget.node.kind === 'button');
  const selects = controls.filter((widget) => widget.node.languages !== undefined);
  const picks = controls.filter(isPick);
  const dropdowns = selects.length + picks.length;
  const bars = controls.filter((widget) => widget.node.kind === 'progress');
  const icons = buttons.filter((widget) => widget.node.icon !== undefined && !app.custom(widget));
  const customs = buttons.filter((widget) => app.custom(widget));
  const stepped = steps.length > 0;
  const second = of?.name;
  const shared = of !== undefined && [...(ir.flags ?? []), ...ir.states].some((made) => made.save !== undefined);
  const tabled = tables ?? (screens || second !== undefined || controls.length >= TABLE_AT);
  const toggles = controls.filter(isToggle);
  const rows = controls.filter(isRow);
  const showing = shows(ir.root);
  const frames = controls.filter((widget) => widget.node.kind === 'frame' && !widget.bar);
  const { views } = app;
  const lists = listsOf(ir, controls, translated);
  const choosers = buttons.filter((widget) => widget.node.choose !== undefined && !widget.gone);
  const texted = app.saved.length > 0 || choosers.length > 0;  // needs runtime/win_texts.hpp
  const followed = lists.some((list) => list.followed);
  const scrolled = views.length > 0;
  const inputs = controls.filter((widget) => widget.node.kind === 'input');
  const textFields = inputs.filter((widget) => widget.node.number === undefined && !widget.gone);
  const typedFields = textFields.filter((widget) => !app.saved.includes(widget.node.value!));
  const savedFields = textFields.filter((widget) => app.saved.includes(widget.node.value!));
  const multilines = inputs.filter(isMultiline);
  const hasPainting = boxes.length > 0;
  const menus = menusOf(app.root, app.widgets);
  const barred = menus !== undefined && menus.bar > 0;
  const entries = menus?.rows.flatMap((row) => (row.entry.kind === 'item' ? [row.entry] : [])) ?? [];
  const menuFlags = { checks: entries.some((item) => item.checked !== undefined), radios: entries.some((item) => item.radio), any: entries.some((item) => item.checked !== undefined || item.enabledBy !== undefined) };
  const textColored = controls.some((widget) => widget.node.kind !== 'progress' && sometimes(widget.node, 'color') && !app.custom(widget));
  const backed = app.widgets.some((widget) => (widget.node.kind === 'box' || widget.node.kind === 'text') && sometimes(widget.node, 'background'));
  // One default button and nothing else to choose: the dialog keys of Windows do all there is to do. Otherwise forge
  // says what Enter and Escape press.
  const ownKeys = stepped || toggles.length > 0 || inputs.length > 0 || buttons.length > 1 || dropdowns > 0 || customs.length > 0 || lists.length > 0 || buttons.some((widget) => widget.node.cancel || !widget.node.primary);
  const only = !ownKeys && !of && buttons[0]?.node.handler !== CHOOSE_DEFAULT && !buttons[0]?.node.choose && buttons.length === 1 && !buttons[0].gone && buttons[0].flag === undefined && !buttons[0].node.disabledDuringDownload ? buttons[0] : undefined;
  const redraws = hasPainting || app.variants || translated || stepped || showing || frames.length > 0;

  const idOf = (widget: Widget): string => String(FIRST_ID + widget.control!);

  const context = { rtl, font: (widget: Widget) => app.font(widget), flags: (widget: Widget) => app.textFlags(widget), iconOnly: (widget: Widget) => app.iconOnly(widget), words: (widget: Widget) => app.knownText(widget) };
  const table = tabled ? tableLayout(app.root, context) : undefined;
  const layout = new Layout(context);
  const body = table ?? layout.window(app.root, 'area.right', 'area.bottom');

  const includes = new Set<string>();
  const globals: string[] = [];
  const functions: string[] = [];

  globals.push('HWND g_window;');
  if (controls.length > 0) globals.push(`HWND h[${controls.length}];`);
  globals.push('UINT g_dpi;');
  if (app.variants) globals.push('int g_vw, g_vh;  // the size of the window in 96 DPI pixels, which the @media rules look at');
  if (rtl) globals.push('bool g_rtl;');
  if (stepped) globals.push('std::size_t g_step;');
  for (const flag of flags) globals.push(`bool on_${flag};`);
  if (hasPainting) globals.push(`RECT boxes[${boxes.length}];`);
  if (scrolled) globals.push(`ScrollView views[] = {${views.map((view) => `{${view.join(', ')}}`).join(', ')}};`);
  if (menu) globals.push('HMENU g_menu;');
  if (menu || (menusOf(app.root, app.widgets)?.bar ?? 0) > 0) globals.push('HBRUSH g_menu_brush;');
  globals.push('HWND g_focus;  // the control that had the focus when the window was left');
  if (icons.length > 0) globals.push(`ButtonImage images[${icons.length}];`);
  if (screens) globals.push('SetupAnswer g_answer = SetupAnswer::Cancel;  // closing the window leaves it');

  // A call is shorter than a MulDiv written out at each use.
  functions.push('__declspec(noinline) int S(int value) { return MulDiv(value, static_cast<int>(g_dpi), 96); }\n');

  // --- fonts ---
  const fontLines: string[] = [];
  const textControls = controls.filter((widget) => app.textual(widget));
  const fontOf = textControls.map((widget) => app.font({ ...widget, node: { ...widget.node, variants: undefined } }));
  if (textControls.length > 0) {
    globals.push(`HFONT fonts[${app.fontSpecs.length}];`);
    app.fontSpecs.forEach((spec, i) => fontLines.push(`fonts[${i}] = make_font(fonts[${i}], g_dpi, ${spec});`));
    if (tabled) {
      globals.push(`constexpr unsigned short kFonts[][2] = {${textControls.map((widget, i) => `{${widget.control}, ${fontOf[i].slice(6, -1)}}`).join(', ')}};`);
      fontLines.push(`set_fonts(h, fonts, kFonts, ${textControls.length});`);
    } else if (textControls.length > 4) {
      fontLines.push(`static constexpr unsigned short of[][2] = {${textControls.map((widget, i) => `{${widget.control}, ${fontOf[i].slice(6, -1)}}`).join(', ')}};`, 'for (const auto& [control, font] : of) set_font(h[control], fonts[font]);');
    } else textControls.forEach((widget, i) => fontLines.push(`set_font(h[${widget.control}], ${fontOf[i]});`));
    for (const list of lists) fontLines.push(`size_list(h[${list.control}], ${list.name}, g_dpi);`);
    functions.push(fn('void update_fonts()', fontLines));
  }
  // The fonts an @media rule changes: made when the size or the scale they were made for is another one.
  const ownFonts = textControls.filter((widget) => app.variesFont(widget));
  if (ownFonts.length > 0) {
    functions.push(`struct OwnFont {
  int size, weight;
  UINT dpi;
  HFONT font;
};
HFONT own_font(OwnFont& kept, int size, int weight) {
  if (!kept.font || kept.size != size || kept.weight != weight || kept.dpi != g_dpi) kept = {size, weight, g_dpi, make_font(kept.font, g_dpi, size, weight)};
  return kept.font;
}
`);
  }
  const fontVariants: string[] = [];
  for (const widget of ownFonts) {
    const { node, name, control } = widget;
    const size = effective(node, 'fontSize', String(Math.round(node.paint.fontSize ?? 0)), (value) => String(Math.round(value as number)), 'g_vw', 'g_vh');
    const weightOf = (value: number): string => String(value === 700 ? 700 : value ? 400 : 0);
    const weight = effective(node, 'fontWeight', weightOf(node.paint.fontWeight ?? 0), (value) => weightOf(value as number), 'g_vw', 'g_vh');
    fontVariants.push(`static OwnFont own_${name};`, `const HFONT f_${name} = own_font(own_${name}, S(${size}), ${weight});`, `use_font(h[${control}], f_${name});`);
  }

  // --- layout ---
  // A window whose places do not depend on its size does not ask for it.
  const sized = rtl || app.variants || hasPainting || [...body, ...layout.functions].some((line) => line.includes('area.'));
  const layoutLines: string[] = sized
    ? ['RECT area;', 'GetClientRect(g_window, &area);', 'if (area.right <= 0 || area.bottom <= 0) return;  // minimized']
    : [];
  if (app.variants) layoutLines.push('g_vw = MulDiv(area.right, 96, static_cast<int>(g_dpi));', 'g_vh = MulDiv(area.bottom, 96, static_cast<int>(g_dpi));');
  if (rtl) layoutLines.push('[[maybe_unused]] const int g_width = area.right;');
  layoutLines.push(...fontVariants);
  icons.forEach((widget, i) => layoutLines.push(`update_image(h[${widget.control}], images[${i}], forge_icons::icon_${widget.node.icon}, g_dpi, ${rtl ? 'g_rtl' : 'false'}, ${app.iconOnly(widget)});`));
  for (const widget of controls) {
    if (widget.node.kind !== 'text') continue;
    const align = app.labelAlign(widget);
    if (!align.constant) layoutLines.push(`align_label(h[${widget.control}], ${align.expr});`);
  }
  if (hasPainting && boxes.some((widget) => widget.flag !== undefined)) layoutLines.push('for (RECT& box : boxes) box = {};');
  if (scrolled) layoutLines.push('for (ScrollView& view : views) view.used = false;');
  layoutLines.push(...body);
  if (!table) layoutLines.push(...shownAtTimes(controls));
  if (scrolled) layoutLines.push(`scroll_done(g_window, h, views, ${views.length}, ${rtl ? 'g_rtl ? area.right : -1' : '-1'}, S(17));`);
  if (redraws) layoutLines.push('RedrawWindow(g_window, nullptr, nullptr, RDW_INVALIDATE | RDW_ERASE | RDW_ALLCHILDREN);');
  const measures = layout.functions;
  functions.push(...measures, fn('void layout()', layoutLines));
  if (scrolled) functions.push(fn('void reveal()', [`if (reveal_focus(g_window, h, views, ${views.length})) layout();`]));

  // --- window size ---
  const style = stepped ? 'WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX' : 'WS_OVERLAPPEDWINDOW';
  const hasMenu = menu || barred ? 'TRUE' : 'FALSE';
  if (stepped) {
    functions.push(fn('SIZE window_size()', [
      `static constexpr SIZE screens[] = {${steps.map((step) => `{${step.width}, ${step.height}}`).join(', ')}};`,
      `return outer_size(S(screens[g_step].cx), S(screens[g_step].cy), ${style}, ${hasMenu}, g_dpi);`,
    ]));
  } else functions.push(fn('SIZE window_size()', [`return outer_size(S(${app.size[0]}), S(${app.size[1]}), ${style}, ${hasMenu}, g_dpi);`]));

  if (ownKeys) functions.push(`HWND primary_button() { return ${app.buttonOfScreen('primary')}; }\n`);
  const defaulted = buttons.find((widget) => widget.node.primary);
  // A language applies at once; in a window that keeps its changes, closing without saving puts the old one back.
  const drafting = second !== undefined && translated && selects.length > 0 && ir.handlers.some((handler) => handler.effects.some((effect) => effect.op === 'save')) && (app.saved.length > 0 || ir.flags?.some((flag) => flag.save !== undefined) === true);
  // What draws the language back is told what follows it, even in a window with nothing else that is on or off.
  const flagged = drafting || menuFlags.any || followed || app.saved.length > 0 || usesFlags(ir, controls, app.widgets) || typeof app.root.node.tray?.closeToTray === 'string' || (drives && ir.flags !== undefined);
  const states = flagged ? flagCode(ir, controls, { tabled, appId, primary: ownKeys ? 'primary_button()' : defaulted ? `h[${defaulted.control}]` : 'nullptr', translated, shows: showing, menu: menuFlags, held: second !== undefined || drives, drafting, shared, idOf }) : undefined;
  if (states) {
    globals.push(states.globals);
    if (drafting) globals.push('std::string g_before, g_picked;  // the language when the window opened, and the one chosen in it', 'void sync_flags();');
    if (ir.flags?.some((flag) => flag.autostart)) includes.add('#include "win_system.hpp"');
    if (drives) includes.add('#include <string>');
    functions.push(...[states.storage, states.functions].filter(Boolean));
  }

  for (const list of lists) globals.push(...list.globals);
  // Picking a row only changes what is on: nothing of a table is stored.
  if (followed) functions.push(fn('void table_picked()', ['sync_flags();', ...(showing ? ['layout();'] : [])]));
  if (translated && lists.length > 0) globals.push('std::string g_table_language = "\\n";  // the language of the tables: none yet');

  // --- the program ---
  const fed = lists.filter((list) => list.rows !== undefined);
  const said = controls.filter((widget) => !widget.gone).flatMap((widget) => {
    const { content, count } = widget.node;
    const shown = (value: LayoutNode['content'], how: string): string[] => (value?.kind === 'state' && app.given.includes(value.state) ? [`{${widget.control}, StateId::${value.state}, ${how}}`] : []);
    return [...shown(content, isRow(widget) ? 'kProgramRow' : 'kProgramLabel'), ...shown(count, 'kProgramCount')];
  });
  const told = states !== undefined && programFlagLines(ir).length > 0;
  const hooked = fed.length > 0 || said.length > 0 || told;
  if (hooked) {
    if (said.length > 0) globals.push(`constexpr ProgramText kProgramTexts[] = {${said.join(', ')}};`);
    const texts = `show_program_texts(h, kProgramTexts, ${said.length})`;
    // It runs at every change of the program: the window is laid out only for one that can move something.
    const moves = told && showing;
    functions.push(fn('void program_changed()', [
      ...fed.map((list) => `show_rows(h[${list.control}], ${list.rows});`),
      ...(said.length === 0 ? [] : [moves ? `const bool changed = ${texts};` : `if (${texts}) layout();`]),
      ...(!told ? [] : moves ? [`bool before[${ir.flags!.length}];`, 'memcpy(before, g_flags, sizeof(before));', 'sync_flags();', `if (${said.length > 0 ? 'changed || ' : ''}memcmp(before, g_flags, sizeof(before)) != 0) layout();`] : ['sync_flags();']),
    ]));
  }

  // --- texts ---
  const words = (value: TextValue, marked = false): string =>
    translated && value.kind !== 'literal' ? `${marked ? 'render_marked' : 'render'}(${textExpr(ir, value)}).c_str()` : cppString(textOf(value));
  const titled = steps.filter((step) => isText(step.title));
  const windowTitle = ir.root.title ?? { kind: 'literal' as const, value: ir.app.displayName ?? ir.app.name };
  if (titled.length > 0) {
    functions.push(fn('void retitle()', [
      'switch (g_step) {',
      ...titled.map((step, i) => `  case ${i}: put_text(g_window, ${words(step.title!)}); break;`),
      '}',
    ]));
  }
  const usesNavigation = stepped && (used.next || used.back || used.step);
  if (usesNavigation) {
    functions.push(fn('void show_step(std::size_t index)', [
      `if (index >= ${steps.length}) return;`,
      'g_step = index;',
      ...(titled.length > 0 ? ['retitle();'] : []),
      'resize_kept_visible(g_window, window_size());',
      'layout();',
      `focus_default(g_window, ${ownKeys ? 'primary_button()' : 'nullptr'});`,
    ]));
  }

  // --- what the actions call ---
  const surface: string[] = [];
  const follows = (value: LayoutNode['content'], id: string): boolean => value?.kind === 'state' && value.state === id;
  const stateWidgets = (id: string): Widget[] => controls.filter((widget) => follows(widget.node.content, id) || follows(widget.node.count, id));
  // What a state's new text does to a control that shows it.
  const putState = (id: string) => (widget: Widget): string[] => {
    if (!isRow(widget)) return [`SetWindowTextW(h[${widget.control}], text_${id});`];
    return [widget.node.content, widget.node.count].flatMap((value, part) => (follows(value, id) ? [`put_row(h[${widget.control}], text_${id}, ${part === 1});`] : []));
  };
  // A stored text goes its own way, whatever shows it.
  const storedSet = (text: string): string[] => app.saved.map((id, at) => `if (id == StateId::${id}) return text_set(${at}, ${text});`);
  const shownHere = translated && tabled ? shownStates(app) : undefined;
  const held = shownHere && shownHere.length < app.states.length ? shownHere : undefined;
  if (translated) {
    functions.push(...refresh(app, words, drafting, tabled, held, lists.map((list) => list.fill!)));
    const room = held?.length ?? app.states.length;
    functions.push(room === 0 && app.saved.length === 0 ? 'void set_state(StateId, const Text&) {}\n' : fn('void set_state(StateId id, const Text& text)', [
      ...storedSet('render(text)'),
      // A window whose texts are all stored ones holds no other.
      ...(room === 0 ? [] : held ? [`static constexpr StateId kHeld[] = {${held.map((id) => `StateId::${id}`).join(', ')}};`, `for (int i = 0; i < ${room}; ++i)`, '  if (kHeld[i] == id) g_states[i] = text;', 'refresh_all();'] : ['g_states[static_cast<std::size_t>(id)] = text;', 'refresh_all();']),
    ]));
  } else {
    const cases = app.states.filter((id) => !app.apart(id)).flatMap((id) => {
      const widgets = stateWidgets(id);
      const held = typedFields.filter((widget) => widget.node.value === id).map((widget) => `${isMultiline(widget) ? 'put_lines' : 'put_text'}(h[${widget.control}], text);`);
      if (widgets.length === 0) return held.length > 0 ? [{ id, lines: held }] : [];
      globals.push(`wchar_t text_${id}[${app.room(id)}] = ${wide(textOf(ir.states.find((state) => state.id === id)!.initial))};`);
      return [{ id, lines: [`MultiByteToWideChar(CP_UTF8, 0, text, -1, text_${id}, ${app.room(id)});`, ...widgets.flatMap(putState(id)), ...held] }];
    });
    if (app.saved.length > 0) {
      functions.push(fn('void set_state(StateId id, const char* text)', [...storedSet('text'), ...(cases.length === 0 ? [] : ['switch (id) {', ...cases.flatMap(({ id, lines }) => [`  case StateId::${id}:`, ...lines.map((line) => `    ${line}`), '    break;']), '  default: return;', '}', 'layout();'])]));
    } else if (cases.length === 1 && app.states.length === 1) functions.push(fn('void set_state(StateId, const char* text)', [...cases[0].lines, 'layout();']));
    else if (cases.length === 0) functions.push('void set_state(StateId, const char*) {}\n');
    else {
      functions.push(fn('void set_state(StateId id, const char* text)', [
        'switch (id) {',
        ...cases.flatMap(({ id, lines }) => [`  case StateId::${id}:`, ...lines.map((line) => `    ${line}`), '    break;']),
        '  default: return;',
        '}',
        'layout();',
      ]));
    }
  }
  // What is typed in a field is its state: everything that shows it follows.
  if (typedFields.length > 0) {
    if (translated) {
      globals.push(`std::string g_typed[${held?.length ?? app.states.length}];  // a Text points at what was typed`);
      if (!tabled) functions.push(fn('std::string utf8_of(HWND field)', [
        'const Text16 text(field);',
        'std::string out(static_cast<std::size_t>(WideCharToMultiByte(CP_UTF8, 0, text.c_str(), -1, nullptr, 0, nullptr, nullptr)), \'\\0\');',
        'WideCharToMultiByte(CP_UTF8, 0, text.c_str(), -1, out.data(), static_cast<int>(out.size()), nullptr, nullptr);',
        'out.pop_back();',
        ...(multilines.length > 0 ? ["std::size_t kept = 0;", "for (const char c : out)", "  if (c != '\\r') out[kept++] = c;", 'out.resize(kept);'] : []),
        'return out;',
      ]));
      functions.push(fn(held ? 'void on_typed(int at, HWND field)' : 'void on_typed(StateId id, HWND field)', [
        ...(held ? [] : ['const std::size_t at = static_cast<std::size_t>(id);']),
        ...(tabled ? [`take_typed(field, g_typed[at], g_states[at], ${multilines.length > 0});`] : ['g_typed[at] = utf8_of(field);', 'g_states[at] = Text(g_typed[at].c_str());']),
        'refresh_all();',
      ]));
    } else {
      const followed = [...new Set(typedFields.map((widget) => widget.node.value!))].flatMap((id) => {
        const widgets = stateWidgets(id);
        if (widgets.length === 0) return [];
        return [`  case StateId::${id}:`, `    GetWindowTextW(field, text_${id}, ${app.room(id)});`, ...widgets.flatMap(putState(id)).map((line) => `    ${line}`), '    break;'];
      });
      functions.push(followed.length === 0 ? 'void on_typed(StateId, HWND) {}\n' : fn('void on_typed(StateId id, HWND field)', ['switch (id) {', ...followed, '  default: return;', '}', 'layout();']));
    }
  }
  surface.push('.set_state = set_state');
  if (askedBy(ir).size > 0) surface.push(`.is_on = [](FlagId id) { ${isOnBody(ir)} }`);
  if (used.next) surface.push(`.go_next = ${stepped ? '[] { show_step(g_step + 1); }' : '[] {}'}`);
  if (used.back) surface.push(`.go_back = ${stepped ? '[] { if (g_step > 0) show_step(g_step - 1); }' : '[] {}'}`);
  if (used.step) surface.push(`.go_step = ${stepped ? '[](StepId id) { show_step(static_cast<std::size_t>(id)); }' : '[](StepId) {}'}`);
  if (used.quit) surface.push(`.quit = [] { PostMessageW(${second ? 'g_main_window' : 'g_window'}, WM_CLOSE, 0, 0); }`);
  // saveSettings() keeps the window when a number in it is wrong, so that it is seen.
  const uses = (op: string): boolean => of !== undefined && ir.handlers.some((handler) => handler.effects.some((effect) => effect.op === op));
  const checked = second !== undefined && uses('save') && states?.numbers === true && states.saves;
  // Every window opens the others by name: written as tables, they share one function, kept with the main one.
  const named = uses('window') ? of!.windows.map((name) => `if (std::strcmp(name, "${name}") == 0) open_window_${name}();`).join(' else ') : undefined;
  if (named !== undefined && tabled) surface.push('.open_window = forge_app::open_named_window');
  else if (named !== undefined) {
    includes.add('#include <cstring>');
    surface.push(`.open_window = [](const char* name) { ${named} }`);
  }
  const naming = named !== undefined && second === undefined && tables !== false;
  if (naming) includes.add('#include <cstring>');
  if (uses('close')) surface.push(second === undefined ? '.close_window = [] {}' : `.close_window = [] { ${checked ? 'if (!g_refused) ' : ''}PostMessageW(g_window, WM_CLOSE, 0, 0); }`);
  if (uses('save')) {
    if (checked) {
      globals.push('bool g_refused;  // the last saveSettings() found a wrong number');
      const wrong = controls.filter(isNumberField).map((widget) => `g_flags[${flagIndex(ir, widget.node.number!)}]`).join(' || ');
      surface.push(`.save_settings = [] {\n  take_focused_number();\n  g_refused = ${wrong};\n  if (!g_refused) ${drafting ? '{\n    save_and_tell();\n    g_before = g_picked;\n  }' : 'save_and_tell();'}\n}`);
    } else surface.push(`.save_settings = [] { ${second !== undefined && states?.saves ? `save_and_tell();${drafting ? ' g_before = g_picked;' : ''}` : ''} }`);
  }
  const uses_ = (op: string): boolean => ir.handlers.some((handler) => handler.effects.some((effect) => effect.op === op));
  const answer = (value: string): string => (screens ? `[] { g_answer = SetupAnswer::${value}; PostMessageW(g_window, WM_CLOSE, 0, 0); }` : '[] {}');
  if (used.finish) surface.push(drives ? '.finish = [] { run_install(true); }' : `.finish = ${answer('Finish')}`);
  if (drives && uses_('install')) surface.push('.install = [] { run_install(false); }');
  if (drives && uses_('uninstall')) surface.push('.uninstall = [] { install_remove(g_window); }');
  if (used.openApp) surface.push(`.open_app = ${answer('JustOpen')}`);
  if (used.open) {
    includes.add('#include <shellapi.h>  // ShellExecuteA: <windows.h> leaves it out with WIN32_LEAN_AND_MEAN');
    // Only an https address written in the app's source gets here (see build.ts).
    surface.push('.open_url = [](const char* url) { ShellExecuteA(nullptr, "open", url, nullptr, nullptr, SW_SHOWNORMAL); }');
  }
  const surfaceAt = functions.push(`Surface g_surface = {${surface.join(', ')}};\n`) - 1;

  if (asked) {
    functions.push(fn('bool may_leave()', [
      `return g_answer != SetupAnswer::Cancel || ${drives ? 'install_done() || ' : ''}confirm(g_window, ${words(asked.text)}, ${words(asked.yes, app.mnemonics)}, ${words(asked.no, app.mnemonics)}, ${rtl ? 'g_rtl' : 'false'});`,
    ]));
  }

  // chooseFile() and chooseFolder(): the system's dialog; what is picked goes into the state as if it had been typed.
  for (const widget of choosers) {
    const { state, what, filter } = widget.node.choose!;
    const kinds = filter === undefined ? 'nullptr, nullptr' : `${translated && filter.name.kind !== 'literal' ? `Wide(${words(filter.name)}).c_str()` : wide(textOf(filter.name))}, ${wide(filter.extensions.map((extension) => `*.${extension}`).join(';'))}`;
    const appended = drives && isFolder(ir, state) ? ['path = install_folder_picked(path);'] : [];
    const asked = `choose_path(g_window, ${what === 'folder'}, ${kinds}, path)`;
    const at = app.saved.indexOf(state);
    functions.push(fn(`void choose_${widget.name}()`, [
      'std::string path;',
      ...(at >= 0 ? [`if (${asked}) text_set(${at}, path);`] : [
        `if (!${asked}) return;`,
        ...appended,
        ...(translated ? ['static std::string chosen;  // a Text points at it', 'chosen = path;', `set_state(StateId::${state}, Text(chosen.c_str()));`] : [`set_state(StateId::${state}, path.c_str());`]),
      ]),
    ]));
  }

  // --- menus ---
  const flagsOf = states && ir.flags?.length ? 'g_flags' : 'nullptr';
  const menuWords = menus && translated && menus.rows.some((row) => row.entry.kind !== 'separator') ? 'menu_text' : 'nullptr';
  if (menus) {
    const valueOf = (entry: (typeof menus.rows)[number]['entry']): TextValue | undefined => (entry.kind === 'item' ? entry.text : entry.kind === 'menu' ? entry.title : undefined);
    const inTable = (value: TextValue): boolean => !translated || value.kind === 'literal';
    const flagAt = (id: string): number => ir.flags!.findIndex((flag) => flag.id === id);
    globals.push(`constexpr MenuRow kMenu[] = {\n${menus.rows.map((row) => {
      const value = valueOf(row.entry);
      return `    ${menuRow(row, flagAt, value && inTable(value) ? wide(textOf(value)) : 'nullptr')},`;
    }).join('\n')}\n};`);
    if (menus.places.length > 0) globals.push(`constexpr MenuPlace kPlaces[] = {${menus.places.map(({ first, end, widget }) => {
      const control = widget.frame?.control ?? widget.control;
      return `{${first}, ${end}, ${control ?? -1}, ${control === undefined ? widget.painted : -1}}`;
    }).join(', ')}};`);
    if (translated) {
      const rendered = menus.rows.flatMap((row, i) => {
        const value = valueOf(row.entry);
        return value && !inTable(value) ? [{ row: i, text: words(value, app.mnemonics).replace(/\.c_str\(\)$/, '') }] : [];
      });
      // Rows that are only a message, all marked or none, are a table and one call; else each has its case.
      const messages = rendered.map(({ text }) => /^(render(?:_marked)?)\(Text::msg\((\d+)\)\)$/.exec(text));
      const plain = messages.every((found) => found !== null && found[1] === messages[0]![1]);
      const wide = 'if (!MultiByteToWideChar(CP_UTF8, 0, text.c_str(), -1, out, size)) out[size - 1] = L\'\\0\';';
      functions.push(rendered.length === 0 ? 'void menu_text(int, wchar_t*, int) {}\n' : fn('void menu_text(int row, wchar_t* out, int size)', plain ? [
        `static constexpr unsigned short kWords[][2] = {${rendered.map(({ row }, i) => `{${row}, ${messages[i]![2]}}`).join(', ')}};`,
        'for (const auto& item : kWords) {',
        '  if (item[0] != row) continue;',
        `  const std::string text = ${messages[0]![1]}(Text::msg(item[1]));`,
        `  ${wide}`,
        '}',
      ] : [
        'std::string text;',
        'switch (row) {',
        ...rendered.map(({ row, text }) => `  case ${row}: text = ${text}; break;`),
        '  default: return;',
        '}',
        wide,
      ]));
    }
    const actions = menus.rows.flatMap((row, i) => (row.entry.kind === 'item' && row.entry.role === 'show' && menus.tray ? [`  case ${i}: tray_show(g_window); return;`] : row.entry.kind === 'item' && row.entry.handler !== undefined ? [`  case ${i}: ${checked ? 'g_refused = false; ' : ''}action_${row.entry.handler}(g_surface); return;`] : []));
    const toggling = menuFlags.checks ? [
      'const MenuRow& item = kMenu[row];',
      ...(menuFlags.radios && entries.every((item) => item.checked === undefined || item.radio)
        ? ['if (item.kind != kMenuRadio) return;', 'choose_flag(item.flag);']
        : ['if (item.kind == kMenuCheck) g_flags[item.flag] = !g_flags[item.flag];', ...(menuFlags.radios ? ['else if (item.kind == kMenuRadio) choose_flag(item.flag);'] : []), 'else return;']),
      'flags_changed();',
    ] : [];
    functions.push(fn('void menu_picked([[maybe_unused]] int row)', [...(actions.length > 0 ? ['switch (row) {', ...actions, '}'] : []), ...toggling]));
  }
  // The bar in the language in use: the Language menu, after the app's, writes itself.
  if (barred && translated) {
    globals.push('std::string g_menu_language;  // the language of the menu bar');
    const at = functions.findIndex((text) => text.startsWith('void refresh_all()'));
    functions[at] = functions[at].replace('  if (changed) layout();\n', `  if (g_menu_language != active_language()) {\n    g_menu_language = active_language();\n    refill_bar(GetMenu(g_window), kMenu, ${menus.bar}, menu_text);\n    style_bar(g_window, GetMenu(g_window), g_menu_brush, ${rtl ? 'g_rtl' : 'false'});\n  }\n  if (changed) layout();\n`);
    functions.splice(at, 0, `void menu_text(int row, wchar_t* out, int size);\n`);
  }

  // --- creating the controls ---
  const create: string[] = [];
  const styles = controls.map((widget) => app.controlStyle(widget));
  const firstText = (widget: Widget): string => isRow(widget) ? wide(app.rowText(widget)) : app.knownText(widget) ?? wide(widget.node.kind === 'text' || widget.node.kind === 'button' || widget.node.kind === 'frame' || widget.node.kind === 'input' || isToggle(widget) ? app.initialText(widget) : '');
  if (tabled) {
    const classes: Record<string, string> = { 'L"BUTTON"': 'kButtonClass', 'L"STATIC"': 'kStaticClass', 'L"EDIT"': 'kEditClass', 'L"COMBOBOX"': 'kComboClass', PROGRESS_CLASSW: 'kProgressClass', 'L"SCROLLBAR"': 'kScrollClass', WC_LISTVIEWW: 'kListClass' };
    const texts = controls.map((widget, i) => [i, firstText(widget)] as const).filter(([, text]) => text !== 'L""');
    create.push(`static constexpr ControlRow rows[] = {${styles.map(({ type, style }) => `{${style}, ${classes[type]}}`).join(', ')}};`);
    // A text that a state holds is not a constant.
    if (texts.length > 0) create.push(`${texts.every(([, text]) => text.startsWith('L"')) ? 'static constexpr' : 'const'} ControlText texts[] = {${texts.map(([i, text]) => `{${i}, ${text}}`).join(', ')}};`);
    create.push(`make_controls(window, h, rows, ${controls.length}, ${texts.length > 0 ? `texts, ${texts.length}` : 'nullptr, 0'}, ${FIRST_ID});`);
  } else if (controls.length > 4) {
    create.push(
      'static const struct { const wchar_t* type; const wchar_t* text; DWORD style; } rows[] = {',
      ...controls.map((widget, i) => `  {${styles[i].type}, ${firstText(widget)}, ${styles[i].style}},`),
      '};',
      `for (int i = 0; i < ${controls.length}; ++i) h[i] = make_control(window, rows[i].type, rows[i].text, rows[i].style, ${FIRST_ID} + i);`,
    );
  } else {
    controls.forEach((widget, i) => create.push(`h[${i}] = make_control(window, ${styles[i].type}, ${firstText(widget)}, ${styles[i].style}, ${idOf(widget)});`));
  }
  if (!translated) {
    for (const { name, control, node } of picks) create.push(`static constexpr const wchar_t* names_${name}[] = {${node.options!.map((option) => wide(textOf(option.text))).join(', ')}};`, `add_options(h[${control}], names_${name}, ${node.options!.length});`);
  }
  for (const widget of bars) {
    const { node, control } = widget;
    if (node.paint.color !== undefined) create.push(`set_bar_color(h[${control}], ${painted(node.paint.color, WINDOW_COLOR)});`);
    create.push(`SendMessageW(h[${control}], PBM_SETRANGE32, 0, kProgressRange);`);
    if (node.progress?.indeterminate) create.push(`SendMessageW(h[${control}], PBM_SETMARQUEE, TRUE, 30);`);
    else if (node.progress?.source !== 'language-download') create.push(`set_fraction(h[${control}], ${Number(((node.progress?.value ?? 0) / (node.progress?.max ?? 1)).toFixed(4))});`);
  }
  const shields = buttons.filter((widget) => widget.node.shield && !widget.gone);
  if (shields.length > 0) {
    if (shields.some((widget) => app.custom(widget))) throw new Error('<button shield>: shield needs a button that Windows draws, without color, background or border-radius');
    if (!drives) includes.add('#include <shlobj.h>  // IsUserAnAdmin: <windows.h> leaves it out with WIN32_LEAN_AND_MEAN');
    for (const widget of shields) create.push(`SendMessageW(h[${widget.control}], BCM_SETSHIELD, 0, ${drives ? 'install_needs_administrator()' : '!IsUserAnAdmin()'});`);
  }
  // The focus alone must not choose a row: Tab, and a window that gets its focus back, leave the choice as it is.
  for (const widget of rows) create.push(`SendMessageW(h[${widget.control}], BM_SETDONTCLICK, TRUE, 0);`);
  for (const widget of [...frames].reverse()) create.push(`frame_group(h[${widget.control}]);`);
  // A stored text is often a path or an address: as much can be typed as a path holds.
  for (const widget of inputs) create.push(`set_edge(h[${widget.control}], ${widget.node.value !== undefined ? (isMultiline(widget) || app.saved.includes(widget.node.value) ? 4095 : 255) : 10});`);
  create.push(...lists.map((list) => list.make));
  if (textControls.length > 0) create.push('update_fonts();');

  // --- right to left ---
  if (rtl) {
    const lines = ['if (g_rtl == rtl) return false;', 'g_rtl = rtl;'];
    for (const widget of controls) lines.push(`direct(h[${widget.control}], ${widget.node.kind === 'select' || widget.node.kind === 'progress' || (isToggle(widget) && !isRow(widget)) || widget.node.kind === 'table'}, rtl);`);
    for (const list of lists) lines.push(`direct(ListView_GetHeader(h[${list.control}]), true, rtl);`);
    lines.push('set_extended_style(g_window, WS_EX_RTLREADING, rtl);');
    if (barred) lines.push('style_bar(g_window, GetMenu(g_window), g_menu_brush, rtl);');
    else if (menu) lines.push('mirror_menu(GetMenu(g_window), rtl);', 'DrawMenuBar(g_window);');
    functions.splice(functions.findIndex((text) => text.startsWith('void refresh_all()')), 0, fn('bool set_rtl(bool rtl)', [...lines, 'return true;']));
  }

  if (dark) {
    const lines = ['theme::apply(g_window);'];
    // The scroll bar of a field of several lines is dark only with the look of Explorer.
    for (const widget of controls.filter((other) => other.bar)) lines.push(`SetWindowTheme(h[${widget.control}], theme::dark() ? L"DarkMode_Explorer" : nullptr, nullptr);`);
    for (const widget of multilines) lines.push(`SetWindowTheme(h[${widget.control}], theme::dark() ? L"DarkMode_Explorer" : nullptr, nullptr);`);
    if (barred) lines.push(`style_bar(g_window, GetMenu(g_window), g_menu_brush, ${rtl ? 'g_rtl' : 'false'});`);
    else if (menu) lines.push(`theme_menu(g_window, GetMenu(g_window), g_menu_brush, ${rtl ? 'g_rtl' : 'false'});`);
    for (const list of lists) lines.push(`theme_list(h[${list.control}]);`);
    functions.push(fn('void apply_theme()', lines));
  }

  // --- painting ---
  if (hasPainting) {
    const paint: string[] = [`fill(dc, area, ${WINDOW_COLOR});`];
    // A run of backgrounds that are always painted is a table: the order stays, as one box covers another.
    let run: { box: number; color: string; radius: string }[] = [];
    let runs = 0;
    const flush = (): void => {
      if (run.length >= 4) {
        const colors = [...new Set(run.map((fill) => fill.color))];
        paint.push(`const COLORREF colors_${runs}[] = {${colors.join(', ')}};`, `static constexpr BoxFill fills_${runs}[] = {${run.map((fill) => `{${fill.box}, ${colors.indexOf(fill.color)}, ${/\d+(?=\)?$)/.exec(fill.radius)![0]}}`).join(', ')}};`, `fill_boxes(dc, boxes, fills_${runs}, ${run.length}, colors_${runs}, S);`);
        ++runs;
      } else paint.push(...run.map((fill) => `fill_round(dc, boxes[${fill.box}], ${fill.color}, ${fill.radius});`));
      run = [];
    };
    const starts = (at: number): void => {
      views.forEach(([, , , first, count], i) => {
        if (count === 0 || first !== at) return;
        flush();
        paint.push('SaveDC(dc);', `IntersectClipRect(dc, 0, views[${i}].area.top, area.right, views[${i}].area.bottom);`);
      });
    };
    const ends = (at: number): void => {
      for (const [, , , first, count] of views) {
        if (count === 0 || first + count - 1 !== at) continue;
        flush();
        paint.push('RestoreDC(dc, -1);');
      }
    };
    for (const widget of boxes) {
      const { node } = widget;
      const box = `boxes[${widget.painted}]`;
      starts(widget.painted!);
      if (node.kind !== 'icon' && !sometimes(node, 'background')) {  // only there to be right clicked
        ends(widget.painted!);
        continue;
      }
      if (node.kind === 'icon') {
        flush();
        const under = app.behind(widget.parent);
        const current = sometimes(node, 'color') ? colored(node, 'color', under, TEXT_COLOR) : TEXT_COLOR;
        paint.push(`draw_icon(dc, ${box}, forge_icons::icon_${node.icon}, opaque(${current}));`);
        ends(widget.painted!);
        continue;
      }
      const call = `fill_round(dc, ${box}, ${app.behind(widget)}, ${radiusOf(node)});`;
      const shows = node.paint.background !== undefined ? 'true' : (node.variants ?? []).filter((variant) => variant.set.background !== undefined).map((variant) => `(${condition(variant.query)})`).join(' || ');
      if (tabled && shows === 'true') run.push({ box: widget.painted!, color: app.behind(widget), radius: radiusOf(node) });
      else {
        flush();
        paint.push(shows === 'true' ? call : `if (${shows}) ${call}`);
      }
      ends(widget.painted!);
    }
    flush();
    functions.push(fn('void paint(HDC dc, const RECT& area)', paint));
  }

  if (customs.length > 0) {
    const lines = ['ButtonLook look = {};', `UINT flags = DT_NOPREFIX;`, 'switch (GetDlgCtrlID(draw.hwndItem)) {'];
    for (const widget of customs) {
      const { node } = widget;
      const under = app.behind(widget.parent);
      const face = sometimes(node, 'background') ? colored(node, 'background', under, 'theme::color(COLOR_BTNFACE)') : 'theme::color(COLOR_BTNFACE)';
      const link = node.link !== undefined;
      const fallback = link ? 'theme::color(COLOR_HOTLIGHT)' : TEXT_COLOR;
      const color = sometimes(node, 'color') ? colored(node, 'color', link ? under : 'look.face', fallback) : fallback;
      lines.push(`  case ${idOf(widget)}:`, `    look.behind = ${under};`, `    look.face = ${face};`, `    look.text = ${color};`);
      const radius = radiusRaw(node);
      if (radius !== '0') lines.push(`    look.radius = ${radius};`);
      if (link) lines.push('    look.link = true;');
      if (node.icon !== undefined) lines.push(`    look.icon = &forge_icons::icon_${node.icon};`);
      if (app.marks(widget)) lines.push('    flags = 0;');
      lines.push('    break;');
    }
    lines.push('}', `draw_button(draw, look, flags, g_dpi, ${rtl ? 'g_rtl' : 'false'});`);
    functions.push(fn('void draw_custom(const DRAWITEMSTRUCT& draw)', lines));
  }

  // --- messages ---
  const cases: string[] = [];
  const when = (message: string, lines: string[]): void => {
    cases.push(`case ${message}:`, ...lines.map((line) => `  ${line}`));
  };
  const scoped = (message: string, lines: string[]): void => {
    cases.push(`case ${message}: {`, ...lines.map((line) => `  ${line}`), '}');
  };
  // The window is already on a monitor, which may have another scale than the main one.
  scoped('WM_CREATE', ['g_window = window;', 'g_dpi = GetDpiForWindow(window);', ...create, ...(dark ? ['apply_theme();'] : []), 'return 0;']);

  // Offers the app for what it opens and opens the Default apps of Windows.
  const chooses = (): string => {
    includes.add('#include "win_system.hpp"');
    const entries = [...schemesOf(ir).map((scheme) => `{${wide(scheme)}, nullptr, true}`), ...filesOf(ir).map((file) => `{${wide(file.extension)}, ${wide(file.name ?? file.extension)}, false}`)];
    if (!globals.some((line) => line.startsWith('constexpr forge::win::Opens'))) globals.push(`constexpr forge::win::Opens kOpens[] = {${entries.join(', ')}};`);
    return `choose_default(${wide(appId)}, ${wide(ir.app.displayName ?? ir.app.name)}, kOpens, ${entries.length});`;
  };

  // What gives a state the text of a std::string that stays.
  const setText = (state: string, value: string): string => `set_state(StateId::${state}, ${translated ? `Text(${value}.c_str())` : `${value}.c_str()`});`;
  if (drives) {
    const offers = ir.flags?.some((flag) => flag.associate) === true && (schemesOf(ir).length > 0 || filesOf(ir).length > 0);
    functions.splice(surfaceAt, 0, ...installFunctions(ir, controls, { set: setText, synced: flagged, saves: states?.storage.includes('void save_flags()') === true, choose: offers ? chooses : undefined }));
  }

  const commands: string[] = [];
  const handlers: string[] = [];
  for (const widget of buttons) {
    const { handler, choose } = widget.node;
    if (handler === undefined && !choose) continue;
    // A button that forge draws also tells of double clicks: only a click runs its action.
    const action = choose ? `choose_${widget.name}();` : handler === CHOOSE_DEFAULT ? chooses() : `${checked ? 'g_refused = false; ' : ''}action_${handler}(g_surface);`;
    handlers.push(`    case ${idOf(widget)}: ${app.custom(widget) ? `if (HIWORD(wparam) == BN_CLICKED) ${action}` : action} break;`);
  }
  handlers.push(...(states?.cases ?? []));
  handlers.push(...typedFields.map((widget) => `    case ${idOf(widget)}: if (HIWORD(wparam) == EN_CHANGE && h[${widget.control}]) on_typed(${held ? placeOf(held, widget.node.value!) : `StateId::${widget.node.value}`}, h[${widget.control}]); break;`));
  handlers.push(...savedFields.map((widget) => `    case ${idOf(widget)}: if (HIWORD(wparam) == EN_CHANGE && h[${widget.control}]) text_typed(${app.saved.indexOf(widget.node.value!)}, h[${widget.control}], ${isMultiline(widget)}); break;`));
  const cancel = app.buttonOfScreen('cancel');
  if (only && handlers.length === 1) commands.push(`if (LOWORD(wparam) == ${idOf(only)}) action_${only.node.handler}(g_surface);`);
  else {
    const chosen = selects.length > 0
      ? selects.map((widget) => `    case ${idOf(widget)}: if (HIWORD(wparam) == CBN_SELCHANGE) choose_${widget.name}(static_cast<int>(SendMessageW(h[${widget.control}], CB_GETCURSEL, 0, 0))); break;`)
      : [];
    if (handlers.length + chosen.length > 0 || menu) {
      const inner = handlers.length + chosen.length > 0 ? ['if (lparam) switch (LOWORD(wparam)) {', ...handlers, ...chosen, '}'] : [];
      if (menu) {
        const pick = `LOWORD(wparam) >= kFirstMenuItem && LOWORD(wparam) < kFirstMenuItem + ${languageChoices(i18n).length + 1}) choose_menu(LOWORD(wparam) - static_cast<int>(kFirstMenuItem));`;
        inner.push(inner.length > 0 ? `else if (${pick}` : `if (!lparam && ${pick}`);
      }
      commands.push(...inner);
    }
  }
  commands.unshift(...(states?.commands ?? []));
  if (barred) commands.unshift('if (!lparam && LOWORD(wparam) >= kFirstCommand) menu_picked(LOWORD(wparam) - kFirstCommand);');
  if (commands.length > 0) when('WM_COMMAND', [...commands, 'return 0;']);
  // A dropdown keeps the height given to it only from the second layout after its font changes (another scale).
  // Written as tables, a window leaves what all of them do alike to common_message (runtime/win_table.hpp).
  const written = !tabled;
  const shell: string[] = [];
  if (sized || dropdowns > 0) {
    if (written) when('WM_SIZE', ['if (wparam != SIZE_MINIMIZED) layout();', 'return 0;']);
    else shell.push('kWindowSize');
  }
  if (stepped) shell.push('kWindowStepped');
  else shell.push('kWindowMinimum');
  if (written && !stepped) {
    scoped('WM_GETMINMAXINFO', ['const SIZE size = window_size();', 'reinterpret_cast<MINMAXINFO*>(lparam)->ptMinTrackSize = {size.cx, size.cy};', 'return 0;']);
  }
  if (written) scoped('WM_DPICHANGED', [
    '// Another scale: Windows suggests the rectangle that keeps the window under the pointer.',
    'g_dpi = HIWORD(wparam);',
    'const RECT* area = reinterpret_cast<const RECT*>(lparam);',
    ...(textControls.length > 0 ? ['update_fonts();'] : []),
    'SetWindowPos(window, nullptr, area->left, area->top, area->right - area->left, area->bottom - area->top, SWP_NOZORDER | SWP_NOACTIVATE);',
    ...(stepped ? ['resize_kept_visible(window, window_size());'] : []),
    'layout();',
    'return 0;',
  ]);

  // Colors. A light window without any of the CSS keeps what a dialog has, high contrast included.
  const colorsOfControls: string[] = [];
  const coloredControls = controls.filter((widget) => !widget.bar && (widget.node.kind === 'text' || widget.node.kind === 'button' || widget.node.kind === 'frame' || isToggle(widget)) && !app.custom(widget) && (app.behind(widget) !== WINDOW_COLOR || (widget.node.kind === 'text' && sometimes(widget.node, 'color'))));
  const texts = controls.some((widget) => widget.node.kind === 'text');
  if (coloredControls.length > 0) {
    colorsOfControls.push(`COLORREF text = ${TEXT_COLOR}, behind = ${WINDOW_COLOR};`, 'switch (GetDlgCtrlID(reinterpret_cast<HWND>(lparam))) {');
    const alike = new Map<string, string[]>();
    for (const widget of coloredControls) {
      const behind = app.behind(widget);
      const body = [
        ...(behind !== WINDOW_COLOR ? [`    behind = ${behind};`] : []),
        ...(sometimes(widget.node, 'color') ? [`    text = ${colored(widget.node, 'color', 'behind', TEXT_COLOR)};`] : []),
        '    break;',
      ].join('\n');
      const key = tabled ? body : `${body}\n${widget.control}`;
      alike.set(key, [...(alike.get(key) ?? []), `  case ${idOf(widget)}:`]);
    }
    for (const [key, ids] of alike) colorsOfControls.push(...ids, ...key.split('\n').filter((line) => !/^\d+$/.test(line)));
    colorsOfControls.push('}', 'return control_colors(wparam, text, behind);');
    scoped(dark || backed ? 'WM_CTLCOLORSTATIC:\ncase WM_CTLCOLORBTN' : 'WM_CTLCOLORSTATIC', colorsOfControls);
  } else if ((dark || hasPainting) && !written) {
    shell.push('kWindowColors');
  } else if (dark || hasPainting) {
    when('WM_CTLCOLORSTATIC:\ncase WM_CTLCOLORBTN', [`return control_colors(wparam, ${TEXT_COLOR}, ${WINDOW_COLOR});`]);
  } else if (texts) {
    when('WM_CTLCOLORSTATIC', [
      '// The colors of a dialog, in high contrast too.',
      'SetTextColor(reinterpret_cast<HDC>(wparam), GetSysColor(COLOR_BTNTEXT));',
      'SetBkColor(reinterpret_cast<HDC>(wparam), GetSysColor(COLOR_3DFACE));',
      'return reinterpret_cast<LRESULT>(GetSysColorBrush(COLOR_3DFACE));',
    ]);
  }
  const boxed = dark && toggles.some((widget) => !isRow(widget));  // check boxes and radios that the dark draws
  if (rows.length > 0) {
    // Rows that are drawn alike share a case.
    const drawn = new Map<string, string[]>();
    for (const widget of rows) {
      const { node } = widget;
      const call = `return draw_row(draw, ${node.icon === undefined ? 'nullptr' : `&forge_icons::icon_${node.icon}`}, ${app.textFlags(widget)}, g_dpi, ${rtl ? 'g_rtl' : 'false'});`;
      drawn.set(call, [...(drawn.get(call) ?? []), `case ${idOf(widget)}:`]);
    }
    scoped('WM_NOTIFY', [
      'const NMCUSTOMDRAW& draw = *reinterpret_cast<const NMCUSTOMDRAW*>(lparam);',
      'if (draw.hdr.code != static_cast<UINT>(NM_CUSTOMDRAW)) break;',
      'switch (static_cast<int>(draw.hdr.idFrom)) {',
      ...[...drawn].flatMap(([call, ids]) => [...ids.map((id) => `  ${id}`), `    ${call}`]),
      '}',
      ...(boxed ? ['if (theme::dark()) return draw_check(draw, g_dpi);'] : []),
      'break;',
    ]);
  } else if (boxed && !written) {
    shell.push('kWindowChecks');
  } else if (boxed) {
    scoped('WM_NOTIFY', ['const NMCUSTOMDRAW& draw = *reinterpret_cast<const NMCUSTOMDRAW*>(lparam);', 'if (draw.hdr.code == static_cast<UINT>(NM_CUSTOMDRAW) && theme::dark()) return draw_check(draw, g_dpi);', 'break;']);
  }
  if (dark && !written) shell.push('kWindowDark', ...(of ? ['kWindowShared'] : []));
  if (written && dark && inputs.length > 0) when('WM_CTLCOLOREDIT', ['if (!theme::dark()) break;', 'return list_colors(wparam);']);
  if (scrolled) {
    scoped('WM_VSCROLL', [`if (!lparam || !scroll_bar(reinterpret_cast<HWND>(lparam), LOWORD(wparam), h, views, ${views.length}, S(20))) break;`, 'layout();', 'return 0;']);
    scoped('WM_MOUSEWHEEL', [`if (!scroll_wheel(window, wparam, lparam, views, ${views.length}, S(48))) break;`, 'layout();', 'return 0;']);
  }
  if (hasPainting && written) {
    when('WM_ERASEBKGND', ['return 1;  // WM_PAINT covers everything']);
    scoped('WM_PAINT', [
      'PAINTSTRUCT info;',
      'const HDC target = BeginPaint(window, &info);',
      'RECT area;',
      'GetClientRect(window, &area);',
      'HDC dc = nullptr;',
      'const HPAINTBUFFER buffer = BeginBufferedPaint(target, &area, BPBF_COMPATIBLEBITMAP, nullptr, &dc);',
      'paint(buffer ? dc : target, area);',
      'if (buffer) EndBufferedPaint(buffer, TRUE);',
      'EndPaint(window, &info);',
      'return 0;',
    ]);
  } else if (dark && !hasPainting && !written) {
    shell.push('kWindowErase');
  } else if (dark && !hasPainting) {
    scoped('WM_ERASEBKGND', ['RECT area;', 'GetClientRect(window, &area);', `fill(reinterpret_cast<HDC>(wparam), area, ${WINDOW_COLOR});`, 'return 1;']);
  }
  if (dark && written) {
    cases.push('case WM_SETTINGCHANGE:', 'case WM_SYSCOLORCHANGE:', 'case WM_THEMECHANGED:', '  if (!theme::changes(message, lparam)) break;', of ? '  theme::update();  // another window may have seen the change first\n  apply_theme();' : '  if (theme::update()) apply_theme();', '  layout();', '  RedrawWindow(window, nullptr, nullptr, RDW_INVALIDATE | RDW_ERASE | RDW_ALLCHILDREN);', '  break;');
    if (dropdowns > 0) when('WM_CTLCOLORLISTBOX', ['if (!theme::dark()) break;', 'return list_colors(wparam);']);
  }
  if (menus) {
    when('WM_INITMENUPOPUP', [`update_menu(reinterpret_cast<HMENU>(wparam), kMenu, ${menus.rows.length}, ${flagsOf});`, 'return 0;']);
    if (menus.places.length > 0) {
      scoped('WM_CONTEXTMENU', [
        'POINT at;',
        `const int found = context_at(window, h, ${boxes.length > 0 ? 'boxes' : 'nullptr'}, kPlaces, ${menus.places.length}, lparam, at);`,
        'if (found < 0) break;',
        `const int row = popup_menu(window, kMenu, kPlaces[found], ${menuWords}, at, ${rtl ? 'g_rtl' : 'false'});`,
        'if (row >= 0) menu_picked(row);',
        'return 0;',
      ]);
    }
  }
  const drawnBar = dark && (menu || barred);
  if (dark && barred) when('WM_MENUCHAR', ['if (!theme::dark() || reinterpret_cast<HMENU>(lparam) != GetMenu(window)) break;', 'return bar_letter(GetMenu(window), LOWORD(wparam));']);
  if (drawnBar) {
    scoped('WM_MEASUREITEM', ['auto& item = *reinterpret_cast<MEASUREITEMSTRUCT*>(lparam);', 'if (item.CtlType != ODT_MENU) break;', `${barred ? 'measure_bar_title' : 'measure_menu_title'}(window, GetMenu(window), item, g_dpi);`, 'return TRUE;']);
    cases.push('case WM_NCPAINT:', 'case WM_NCACTIVATE: {', '  const LRESULT result = DefWindowProcW(window, message, wparam, lparam);', '  if (theme::dark()) draw_menu_border(window);', '  return result;', '}');
  }
  if (customs.length > 0 || drawnBar) {
    const lines = ['const DRAWITEMSTRUCT& draw = *reinterpret_cast<const DRAWITEMSTRUCT*>(lparam);'];
    if (drawnBar) lines.push(`if (draw.CtlType == ODT_MENU) ${barred ? 'draw_bar_title' : 'draw_menu_title'}(GetMenu(window), draw, g_dpi, ${rtl ? 'g_rtl' : 'false'});`);
    if (customs.length > 0) lines.push(drawnBar ? 'else draw_custom(draw);' : 'draw_custom(draw);');
    lines.push('return TRUE;');
    scoped('WM_DRAWITEM', lines);
  }
  if (ownKeys && buttons.some((widget) => widget.node.primary) && !written) shell.push('kWindowDefault');
  else if (ownKeys && buttons.some((widget) => widget.node.primary)) {
    // The dialog keys ask which button looks like the default one.
    when('DM_GETDEFID', ['if (const HWND primary = primary_button()) return MAKELRESULT(GetDlgCtrlID(primary), DC_HASDEFID);', 'return 0;']);
  }
  const primary = ownKeys ? 'primary_button()' : buttons.find((widget) => widget.node.primary) ? `h[${buttons.find((widget) => widget.node.primary)!.control}]` : 'nullptr';
  if (only) {
    when('WM_ACTIVATE', [
      '// Coming back to the window returns the focus to the control that had it.',
      'if (LOWORD(wparam) == WA_INACTIVE) g_focus = GetFocus();',
      `else SetFocus(g_focus ? g_focus : h[${only.control}]);`,
      'return 0;',
    ]);
  } else if (!written) {
    shell.push('kWindowReturns');
  } else {
    when('WM_ACTIVATE', ['if (LOWORD(wparam) == WA_INACTIVE) g_focus = GetFocus();', `else return_focus(window, g_focus, ${primary});`, 'return 0;']);
  }
  const taking = states?.numbers ? ['take_focused_number();'] : [];
  if (second !== undefined && !written) {
    shell.push('kWindowHides', ...(toggles.length > 0 ? ['kWindowToggles'] : []));
    if (drafting) when('WM_CLOSE', ['drop_language();', 'break;']);
    // Of the keys, only what is this window's own comes before the dialog keys.
    const early = [
      ...(states?.numbers ? ['if (key.message == WM_KEYDOWN && key.wParam == VK_RETURN) take_focused_number();'] : []),
      ...(scrolled ? [
        `const bool taken = ${multilines.length > 0 ? 'lines_key(key, window) || ' : ''}common_message(kParts, window, message, wparam, lparam) != 0;`,
        'if (taken && key.message == WM_KEYDOWN) reveal();',
        'return taken;',
      ] : multilines.length > 0 ? ['if (lines_key(key, window)) return true;', 'break;'] : ['break;']),
    ];
    if (early.length > 1) scoped('kKeyMessage', ['MSG& key = *reinterpret_cast<MSG*>(lparam);', ...early]);
  } else if (second !== undefined) {
    // Hidden, not destroyed: it is read again when it is opened. The window it came from gets the keyboard back.
    when('WM_CLOSE', [...(drafting ? ['drop_language();'] : []), 'SetActiveWindow(g_main_window);', 'ShowWindow(window, SW_HIDE);', 'return 0;']);
    // The keys of this window, which the one loop of the program hands over.
    const taken = `${multilines.length > 0 ? 'lines_key(key, window) || ' : ''}handle_key${toggles.length > 0 ? '<true>' : ''}(key, window, ${primary === 'nullptr' ? 'nullptr' : primary}, ${cancel}) || IsDialogMessageW(window, &key)`;
    scoped('kKeyMessage', [
      'MSG& key = *reinterpret_cast<MSG*>(lparam);',
      ...(states?.numbers ? ['if (key.message == WM_KEYDOWN && key.wParam == VK_RETURN) take_focused_number();'] : []),
      ...(scrolled ? [`const bool taken = ${taken};`, 'if (taken && key.message == WM_KEYDOWN) reveal();', 'return taken;'] : [`return ${taken};`]),
    ]);
  } else {
    if (asked || taking.length > 0) when('WM_CLOSE', [...taking, ...(asked ? ['if (!may_leave()) return 0;'] : []), 'break;']);
    when('WM_DESTROY', [...(drives ? ['install_closed(window);'] : []), 'PostQuitMessage(0);', 'return 0;']);
  }
  if (!written) {
    const fallback = buttons.find((widget) => widget.node.primary);
    const button = ownKeys ? 'primary_button' : fallback ? `[] { return h[${fallback.control}]; }` : 'nullptr';
    functions.push(`constexpr WindowParts kParts{&g_window, &g_dpi, &g_focus, layout, ${textControls.length > 0 ? 'update_fonts' : 'nullptr'}, ${dark ? 'apply_theme' : 'nullptr'}, ${hasPainting ? 'paint' : 'nullptr'}, window_size, ${button}, ${second !== undefined && /^h\[/.test(cancel) ? `h + ${cancel.slice(2, -1)}` : 'nullptr'}, ${shell.join(' | ')}};\n`);
  }
  const tray = menus?.tray && trayHook(app.root.node.tray!, menus.tray, { flag: (id) => ir.flags!.findIndex((flag) => flag.id === id), words: menuWords, title: ir.app.displayName ?? ir.app.name, rtl: rtl ? 'g_rtl' : 'false' });
  if (tray) functions.push(tray.table);
  functions.push(fn('LRESULT CALLBACK procedure(HWND window, UINT message, WPARAM wparam, LPARAM lparam)', [
    ...(drives ? ['if (install_busy() && (message == WM_COMMAND || message == WM_CLOSE)) return 0;'] : []),
    ...(tray ? [tray.call] : []),
    ...(cases.length > 0 ? ['switch (message) {', ...cases.join('\n').split('\n').map((line) => `  ${line}`), '}'] : []),
    written ? 'return DefWindowProcW(window, message, wparam, lparam);' : 'return common_message(kParts, window, message, wparam, lparam);',
  ]));

  // --- running ---
  const run: string[] = [];
  // Another window written as tables is made and shown again by the shared code.
  const shared_open = !written && second !== undefined;
  if (screens && translated) run.push('const std::string before = stored_language();');
  if (dark && !shared_open) run.push('theme::update();');
  const classes = [bars.length > 0 ? 'ICC_PROGRESS_CLASS' : '', lists.length > 0 ? 'ICC_LISTVIEW_CLASSES' : ''].filter(Boolean).join(' | ');
  if (classes) run.push(`const INITCOMMONCONTROLSEX common = {sizeof(common), ${classes}};`, 'InitCommonControlsEx(&common);');
  if (hasPainting) run.push('BufferedPaintInit();');
  const background = hasPainting || dark ? 'nullptr' : 'GetSysColorBrush(COLOR_3DFACE)';
  if (!shared_open) run.push(`register_window(procedure, ${background}${second ? `, L"forge-window-${second}"` : ''});`, 'g_dpi = GetDpiForSystem();');
  const situations = drives ? installSteps(ir) : undefined;
  if (drives) run.push('g_install_screens = &kInstallScreens;');
  if (stepped) run.push(...(situations?.situations ? [situations.table, 'g_step = static_cast<std::size_t>(install_step(kSteps));'] : ['g_step = 0;']));
  if (menu || barred) run.push('const HMENU bar = CreateMenu();');
  if (menu) run.push('AppendMenuW(bar, MF_POPUP, reinterpret_cast<UINT_PTR>(CreatePopupMenu()), L"");');
  if (barred) run.push(`fill_bar(bar, kMenu, ${menus.bar}, ${menuWords});`);
  if (!shared_open) run.push('const SIZE size = window_size();', 'const UINT assumed = g_dpi;');
  const title = titled.length > 0 ? wide(titled[0].title && !translated ? textOf(titled[0].title) : '') : wide(translated && windowTitle.kind !== 'literal' ? '' : textOf(windowTitle));
  if (shared_open) run.push(`if (!open_window(kParts, procedure, ${background}, L"forge-window-${second}", ${title}, ${style}, ${menu || barred ? 'bar' : 'nullptr'})) return;`);
  else run.push(`if (!CreateWindowExW(WS_EX_CONTROLPARENT, L"forge-window${second ? `-${second}` : ''}", ${title}, ${style} | WS_CLIPCHILDREN, CW_USEDEFAULT, CW_USEDEFAULT, size.cx, size.cy, ${second ? 'g_main_window' : 'nullptr'}, ${menu || barred ? 'bar' : 'nullptr'}, GetModuleHandleW(nullptr), nullptr)) return${second ? '' : ` ${screens ? 'g_answer' : '1'}`};`);
  if (translated) {
    // A cached language pack is applied before the window shows, so there is no flash of English.
    run.push(...(second ? ['add_refresh_hook(refresh_all);'] : ['set_refresh_hook(refresh_all);', 'start_gui_language();']));
    const states = held ? ir.states.filter((state) => held.includes(state.id)) : ir.states;
    if (tabled && states.length > 4 && states.every((state) => state.initial.kind === 'literal')) {
      run.push(`static constexpr const char* kStates[] = {${states.map((state) => cppString(textOf(state.initial))).join(', ')}};`, `for (int i = 0; i < ${states.length}; ++i) g_states[i] = Text(kStates[i]);`);
    } else for (const state of states) run.push(`g_states[${placeOf(held, state.id)}] = ${textExpr(ir, state.initial)};`);
    run.push('refresh_all();');
  }
  if (!shared_open) run.push(
    'if (g_dpi != assumed) {  // WM_CREATE found another scale than the one the window was sized for',
    '  const SIZE actual = window_size();',
    '  SetWindowPos(g_window, nullptr, 0, 0, actual.cx, actual.cy, SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE);',
    '}',
  );
  if (situations?.situations && titled.length > 0) run.push('retitle();');
  run.push(
    ...(states?.starts ?? []),
    ...(drives ? installStart(ir, controls, setText) : []),
    ...(hooked ? ['forge::add_hook(program_changed);'] : []),
    'layout();',
    ...(second ? ['ShowWindow(g_window, SW_SHOW);'] : [...(of ? ['g_main_window = g_window;'] : []), 'ShowWindow(g_window, SW_SHOWDEFAULT);', '', 'MSG message;', 'while (GetMessageW(&message, nullptr, 0, 0) > 0) {']),
  );
  if (!second && of) {
    run.push(
      '  // The keys of another window of the app are its own to read.',
      '  const HWND top = message.hwnd ? GetAncestor(message.hwnd, GA_ROOT) : nullptr;',
      '  if (top && top != g_window && SendMessageW(top, kKeyMessage, 0, reinterpret_cast<LPARAM>(&message))) continue;',
      '  if (top && top != g_window) {',
      '    TranslateMessage(&message);',
      '    DispatchMessageW(&message);',
      '    continue;',
      '  }',
    );
  }
  if (shared_open) {
    const reload = [...lists.filter((list) => !list.rows).map((list) => `select_row(h[${list.control}], ${list.name});`), ...(states?.reload ?? [])];
    run.unshift(
      ...(drafting ? ['if (!g_window || !IsWindowVisible(g_window)) g_before = g_picked = stored_language();'] : []),
      ...(reload.length > 0 ? ['if (shown_again(kParts, [] {', ...reload.map((line) => `  ${line}`), '})) return;'] : ['if (shown_again(kParts, nullptr)) return;']),
    );
  } else if (second) {
    // Built the first time, shown again afterwards.
    run.unshift(
      ...(drafting ? ['if (!g_window || !IsWindowVisible(g_window)) g_before = g_picked = stored_language();'] : []),
      'if (g_window) {',
      '  if (!IsWindowVisible(g_window)) {',
      ...[...lists.filter((list) => !list.rows).map((list) => `select_row(h[${list.control}], ${list.name});`), ...(states?.reload ?? [])].map((line) => `    ${line}`),
      '    layout();',
      '    ShowWindow(g_window, SW_SHOW);',
      '  }',
      '  SetActiveWindow(g_window);',
      '  return;',
      '}',
    );
  } else {
  if (barred) run.push('  int picked = -1;', `  if (menu_key(message, kMenu, ${menus.bar}, ${flagsOf}, picked)) {`, '      if (picked >= 0) menu_picked(picked);', '      continue;', '  }');
  if (states?.numbers) run.push('  if (message.message == WM_KEYDOWN && message.wParam == VK_RETURN) take_focused_number();');
  if (multilines.length > 0) run.push(scrolled ? '  if (lines_key(message, g_window)) {\n      reveal();\n      continue;\n    }' : '  if (lines_key(message, g_window)) continue;');
  if (ownKeys) {
    run.push(`  if (handle_key${toggles.length > 0 ? '<true>' : ''}(message, g_window, primary_button(), ${cancel})) continue;`);
  } else {
    run.push('  if (message.message == WM_KEYDOWN && message.wParam == VK_RETURN && (message.lParam & (1 << 30))) continue;  // held down: once');
  }
  run.push(
    ...(scrolled
      ? ['  if (IsDialogMessageW(g_window, &message)) {', '    if (message.message == WM_KEYDOWN) reveal();', '    continue;', '  }']
      : ['  if (IsDialogMessageW(g_window, &message)) continue;  // Tab, Enter and Space work as in a dialog']),
    '  TranslateMessage(&message);',
    '  DispatchMessageW(&message);',
    '}',
    ...(hasPainting ? ['BufferedPaintUnInit();'] : []),
    // The app's own window comes next in this process, with another procedure under the same class name.
    ...(screens ? ['UnregisterClassW(L"forge-window", GetModuleHandleW(nullptr));'] : []),
  );
  if (screens) {
    if (translated) run.push(`if (g_answer == SetupAnswer::Cancel${drives ? ' && !install_done()' : ''}) restore_language(before);`);
    run.push('return g_answer;');
  } else run.push('return static_cast<int>(message.wParam);');
  }

  const head = second ? `void forge_app::open_window_${second}()` : screens ? 'forge_app::SetupAnswer forge_app::run_setup_screens()' : 'int forge_app::run_ui(int, char**)';
  const iconHeader = ir.icons ? '#include "forge_icons.hpp"\n' : '';
  const stepsOnly = stepped ? '#include <cstddef>\n' : '';
  return `// Generated by forge. Do not edit.
#include <windows.h>
${[...includes].map((line) => `${line}\n`).join('')}
${stepsOnly}${translated ? '#include <cstddef>\n' : ''}${translated || choosers.length > 0 ? '#include <string>\n' : ''}
#include "forge_app.hpp"
${iconHeader}${screens ? '#include "win_setup.hpp"\n' : ''}${drives ? '#include "win_install.hpp"\n' : ''}#include "win_kit.hpp"
${scrolled ? '#include "win_scroll.hpp"\n' : ''}${menus ? '#include "win_menu.hpp"\n' : ''}${menus?.tray ? '#include "win_tray.hpp"\n' : ''}${lists.length > 0 ? '#include "win_list.hpp"\n' : ''}${texted ? '#include "win_texts.hpp"\n' : ''}${said.length > 0 ? '#include "win_program.hpp"\n' : ''}${table ? '#include "win_layout.hpp"\n' : ''}${tabled ? '#include "win_table.hpp"\n' : ''}
using namespace forge::win;
using namespace forge_app;
${named !== undefined && (tabled || naming) ? '\nnamespace forge_app {\nvoid open_named_window(const char* name);\n}\n' : ''}
namespace {

${globals.join('\n')}

${functions.join('\n')}
}  // namespace
${shared && second === undefined ? `
// Where the windows hear that something was stored.
namespace {
void (*g_saved_hooks[${of!.windows.length + 1}])();
int g_saved_count;
}  // namespace
void forge_app::add_saved_hook(void (*hook)()) { g_saved_hooks[g_saved_count++] = hook; }
void forge_app::saved_changed() {
  for (int i = 0; i < g_saved_count; ++i) g_saved_hooks[i]();
}
` : ''}
${drives ? `const unsigned forge_app::SETUP_SITUATIONS = ${installSteps(ir).situations};\n\n` : ''}${naming ? `void forge_app::open_named_window(const char* name) {\n  ${named}\n}\n\n` : ''}${head} {
${block(run)}}
`;
}

// The radius in pixels of the drawing (CSS pixels: draw_button scales it).
function radiusRaw(node: LayoutNode): string {
  return effective(node, 'radius', String(Math.round(node.paint.radius ?? 0)), (value) => String(Math.round(value as number)), 'g_vw', 'g_vh');
}

// Shows or hides what is shown only at times: controls one after the other under the same condition take one loop.
export function shownAtTimes(controls: readonly Widget[]): string[] {
  const runs: { flag: string; first: number; count: number }[] = [];
  for (const { flag, gone, control } of controls) {
    if (flag === undefined || gone) continue;
    const last = runs.at(-1);
    if (last && last.flag === flag && last.first + last.count === control) ++last.count;
    else runs.push({ flag, first: control!, count: 1 });
  }
  return runs.flatMap(({ flag, first, count }) => {
    const show = (index: string): string => `ShowWindow(h[${index}], ${flag} ? SW_SHOWNA : SW_HIDE);`;
    if (count < 3) return Array.from({ length: count }, (_, i) => show(String(first + i)));
    return [`for (int i = ${first}; i < ${first + count}; ++i) ${show('i')}`];
  });
}

// In an app with language packs: refresh_all() renders every text again (before the window shows, when a state changes
// and when the language changes), and what the dropdown and the menu choose.
// The states a window shows, in the app's order. A window written as tables holds only these, each in its place among
// them: a copy of every state of the app in every window is most of what a small one carries.
function shownStates(app: App): string[] {
  const read = new Set<string>();
  for (const widget of app.controls) {
    const { content, count, kind, value, languages } = widget.node;
    const values = isRow(widget) ? [content, count] : kind === 'text' || kind === 'button' || kind === 'frame' || isToggle(widget) ? [content] : [];
    for (const one of values) if (one?.kind === 'state') read.add(one.state);
    if (kind === 'input' && value !== undefined && languages === undefined && !widget.gone) read.add(value);
  }
  return app.states.filter((id) => read.has(id) && !app.apart(id));
}
// Where a window keeps a state: under its id, or in its place among those the window holds.
const placeOf = (held: string[] | undefined, id: string): string => (held ? String(held.indexOf(id)) : `static_cast<std::size_t>(StateId::${id})`);

function refresh(app: App, words: (value: TextValue, marked?: boolean) => string, drafting = false, tabled = false, held?: string[], fills: string[] = []): string[] {
  const { ir, i18n, controls, menu, rtl, steps } = app;
  const out: string[] = [];
  const parts = (value: TextValue): { message: string; count: number; args: string[] } | undefined => {
    if (value.kind === 'literal') return undefined;
    const found = /^Text::msg\((\d+)(?:, (\d+)(?:, \{(.*)\})?)?\)$/.exec(textExpr(ir, value));
    const args = (value.kind === 'message' ? value.args ?? [] : []).map((arg) => cppString(String(arg)));
    return found && args.length <= 2 ? { message: found[1], count: Number(found[2] ?? 0), args } : undefined;
  };
  const selects = controls.filter((widget) => widget.node.languages !== undefined);
  const choices = languageChoices(i18n);
  const hasOffline = menu || selects.length > 0;
  if (hasOffline) {
    out.push(fn('std::string name_of(const char* value, const Text& name)', ['return render(name) + (*value && language_offline(value) ? render(Text::tr(" (offline)")) : "");']));
  }
  const room = held?.length ?? app.states.length;
  if (room > 0) out.push(`Text g_states[${room}];\n`);
  for (const widget of selects) {
    const values = widget.node.languages ?? [];
    out.push(`const char* const values_${widget.name}[] = {${values.map(([value]) => cppString(value)).join(', ')}};\nconst char* const names_${widget.name}[] = {${values.map(([, name]) => cppString(name)).join(', ')}};\n`);
  }
  if (menu) out.push(`const char* const menu_values[] = {"", ${choices.map(([value]) => cppString(value)).join(', ')}};\n`);

  const lines: string[] = [];
  lines.push(rtl ? 'bool changed = set_rtl(active_rtl());  // mirrored: everything moves' : 'bool changed = false;');
  const put = (widget: Widget, value: TextValue | string): string => {
    const marked = app.marks(widget);
    const text = typeof value === 'string' ? `${marked ? 'render_marked' : 'render'}(${value}).c_str()` : words(value, marked);
    return `changed |= put_text(h[${widget.control}], ${text});`;
  };
  // Many texts that are only a message are a table and one loop.
  const plain: [Widget, string][] = [];
  // In a large window the rows and the states are in it too: {control, message or state, how it is shown}.
  const shownBy: string[] = [];
  // And the messages with arguments, each with up to two.
  const formatted: string[] = [];
  const entry = (widget: Widget, value: TextValue, row: boolean, count: boolean): boolean => {
    if (!tabled || value.kind === 'literal') return false;
    const state = value.kind === 'state' ? value.state : undefined;
    const id = state === undefined ? /^Text::msg\((\d+)\)$/.exec(textExpr(ir, value))?.[1] : held ? placeOf(held, state) : `static_cast<unsigned short>(StateId::${state})`;
    if (id === undefined) {
      const filled = row || value.kind !== 'message' ? undefined : parts(value);
      if (filled) formatted.push(`{${widget.control}, ${filled.message}, ${app.marks(widget)}, ${filled.count}, {${filled.args.join(', ') || 'nullptr'}}}`);
      return filled !== undefined;
    }
    const how = [!count && app.marks(widget) ? 'kTextMarked' : '', row ? 'kTextInRow' : '', count ? 'kTextCount' : '', state !== undefined ? 'kTextState' : ''].filter(Boolean).join(' | ') || '0';
    shownBy.push(`{${widget.control}, ${id}, ${how}}`);
    return true;
  };
  for (const widget of controls) {
    const { content, count } = widget.node;
    if (isRow(widget)) {
      // The text and the count are rendered apart, each into its part of the row.
      [content, count].forEach((value, part) => {
        if (value === undefined || value.kind === 'literal' || app.isApart(value) || entry(widget, value, true, part === 1)) return;
        const marked = part === 0 && app.marks(widget);
        const text = value.kind === 'state' ? `${marked ? 'render_marked' : 'render'}(g_states[${placeOf(held, value.state)}]).c_str()` : words(value, marked);
        lines.push(`changed |= put_row(h[${widget.control}], ${text}, ${part === 1});`);
      });
      continue;
    }
    if (content === undefined || (widget.node.kind !== 'text' && widget.node.kind !== 'button' && widget.node.kind !== 'frame' && !isToggle(widget))) continue;
    if (app.isApart(content) || entry(widget, content, false, false)) continue;
    if (content.kind === 'state') lines.push(put(widget, `g_states[${placeOf(held, content.state)}]`));
    else if (content.kind !== 'literal') {
      const id = /^Text::msg\((\d+)\)$/.exec(textExpr(ir, content))?.[1];
      if (id === undefined) lines.push(put(widget, content));
      else plain.push([widget, id]);
    }
  }
  if (plain.length < 8) lines.push(...plain.map(([widget]) => put(widget, widget.node.content as TextValue)));
  else {
    const marks = plain.some(([widget]) => app.marks(widget));
    const shown = marks ? '(text.marked ? render_marked(message) : render(message))' : 'render(message)';
    lines.push(
      `static constexpr struct { unsigned short control, message;${marks ? ' bool marked;' : ''} } texts[] = {${plain.map(([widget, id]) => `{${widget.control}, ${id}${marks ? `, ${app.marks(widget)}` : ''}}`).join(', ')}};`,
      'for (const auto& text : texts) {',
      '  const Text message = Text::msg(text.message);',
      `  changed |= put_text(h[text.control], ${shown}.c_str());`,
      '}',
    );
  }
  for (const widget of controls) {
    if (widget.node.kind !== 'input' || widget.node.value === undefined || widget.gone || app.saved.includes(widget.node.value)) continue;
    if (tabled && !isMultiline(widget)) shownBy.push(`{${widget.control}, ${held ? placeOf(held, widget.node.value) : `static_cast<unsigned short>(StateId::${widget.node.value})`}, kTextState}`);
    else lines.push(`changed |= ${isMultiline(widget) ? 'put_lines' : 'put_text'}(h[${widget.control}], render(g_states[${placeOf(held, widget.node.value)}]).c_str());`);
  }
  if (shownBy.length > 0) {
    const states = shownBy.some((line) => line.includes('kTextState'));
    lines.push(
      `static constexpr ShownText shown_texts[] = {${shownBy.join(', ')}};`,
      states ? `changed |= show_texts(h, shown_texts, ${shownBy.length}, g_states);` : `changed |= show_texts<Text>(h, shown_texts, ${shownBy.length}, nullptr);`,
    );
  }
  if (formatted.length > 0) lines.push(`static constexpr FilledText filled_texts[] = {${formatted.join(', ')}};`, `changed |= show_filled<Text>(h, filled_texts, ${formatted.length});`);
  // The values of a list, in the language in use; then the chosen one again.
  const listed = controls.filter((widget) => widget.node.options !== undefined && !widget.gone);
  // Of all the lists, one after the other: {message or -1, the text of a literal or the argument of the message, count}.
  const values: string[] = [];
  const lists: string[] = [];
  const written = listed.filter((widget) => {
    const found = !tabled ? [undefined] : widget.node.options!.map((option) => {
      if (option.text.kind === 'literal') return `{-1, ${cppString(option.text.value)}, 0}`;
      const filled = option.text.kind === 'message' ? parts(option.text) : undefined;
      return filled && filled.args.length <= 1 ? `{${filled.message}, ${filled.args[0] ?? 'nullptr'}, ${filled.count}}` : undefined;
    });
    if (found.some((value) => value === undefined)) return true;
    lists.push(`{${widget.control}, ${widget.node.options!.length}, of_${widget.name}}`);
    values.push(...(found as string[]));
    return false;
  });
  if (lists.length > 0) {
    lines.push(
      `static constexpr ListValue values[] = {${values.join(', ')}};`,
      `static constexpr ListOf lists[] = {${lists.join(', ')}};`,
      `changed |= show_lists<Text>(h, values, lists, ${lists.length}, g_flags);`,
    );
  }
  for (const widget of written) {
    const { name, control, node } = widget;
    const count = node.options!.length;
    lines.push(
      '{',
      `  const std::string names[] = {${node.options.map((option) => (option.text.kind === 'literal' ? cppString(option.text.value) : `render(${textExpr(ir, option.text)})`)).join(', ')}};`,
      `  const char* const shown[] = {${node.options.map((_, i) => `names[${i}].c_str()`).join(', ')}};`,
      `  changed |= set_choices(h[${control}], shown, ${count}, 0);`,
      `  show_option(h[${control}], g_flags, of_${name}, ${count});`,
      '}',
    );
  }
  if (fills.length > 0) lines.push('if (g_table_language != active_language()) {', '  g_table_language = active_language();', ...fills.map((fill) => `  ${fill}`), '}');
  if (steps.some((step) => step.title)) lines.push('retitle();');
  else if (ir.root.title && ir.root.title.kind !== 'literal') lines.push(`put_text(g_window, ${words(ir.root.title)});`);
  if (drafting) out.push(fn('void drop_language()', ['if (g_picked == g_before) return;', 'g_picked = g_before;', 'choose_language(g_before);']));
  for (const widget of selects) {
    const count = widget.node.languages?.length ?? 0;
    lines.push(
      '{',
      '  const std::string active = active_language();',
      `  std::string names[${count}];`,
      `  const char* shown[${count}];`,
      '  int selected = 0;',
      `  for (int i = 0; i < ${count}; ++i) {`,
      `    if (active == values_${widget.name}[i]) selected = i;`,
      `    names[i] = name_of(values_${widget.name}[i], Text(names_${widget.name}[i]));`,
      '    shown[i] = names[i].c_str();',
      '  }',
      `  changed |= set_choices(h[${widget.control}], shown, ${count}, selected);`,
      '}',
    );
  }
  if (menu) {
    const count = choices.length + 1;
    lines.push(
      '{',
      '  const std::string stored = stored_language();',
      `  const char* const titles[] = {nullptr, ${choices.map(([, name]) => cppString(name)).join(', ')}};`,
      `  std::string names[${count}];`,
      `  MenuEntry entries[${count}];`,
      `  for (int i = 0; i < ${count}; ++i) {`,
      '    names[i] = i == 0 ? render(Text::tr("Auto (system language)")) : name_of(menu_values[i], Text(titles[i]));',
      '    entries[i] = {names[i].c_str(), menu_values[i] == stored, !*menu_values[i] || !language_offline(menu_values[i])};',
      '  }',
      `  set_menu(g_window, GetMenu(g_window), render(Text::tr("Language")).c_str(), entries, ${count}, kFirstMenuItem, ${rtl ? 'g_rtl' : 'false'}${app.titles > 0 ? `, ${app.titles}` : ''});`,
      '}',
    );
  }
  const bars = controls.filter((widget) => widget.node.progress?.source === 'language-download');
  // One that a state also enables is sync_flags()'s to say.
  const waiting = controls.filter((widget) => widget.node.disabledDuringDownload && widget.node.enabledBy === undefined);
  const both = controls.some((widget) => widget.node.disabledDuringDownload && widget.node.enabledBy !== undefined);
  const views = app.widgets.filter((widget) => widget.node.when !== undefined && !widget.gone);
  if (both) lines.push('sync_flags();');
  if (bars.length + waiting.length + views.length > 0) lines.push('const bool downloading = download_active();');
  const show = (name: string, condition: string): void => {
    lines.push(`if (on_${name} != ${condition}) on_${name} = !on_${name}, changed = true;`);
  };
  for (const widget of bars) {
    show(widget.name, 'downloading');
    lines.push(`if (downloading) set_fraction(h[${widget.control}], download_progress(""));`);
  }
  const primary = controls.some((widget) => widget.node.primary) ? app.buttonOfScreen('primary') : 'nullptr';
  for (const widget of waiting) lines.push(`set_enabled(g_window, h[${widget.control}], !downloading, ${primary});`);
  for (const widget of views) show(widget.name, widget.node.when === 'language-failed' ? 'download_failed()' : 'downloading');
  lines.push('if (changed) layout();');
  if (menu) out.unshift('constexpr UINT kFirstMenuItem = 0x4000;  // above the ids of the controls\n');
  out.push(fn('void refresh_all()', lines));

  if (menu) out.push(fn('void choose_menu(int index)', ['choose_language(menu_values[index]);']));
  for (const widget of selects) {
    const count = widget.node.languages?.length ?? 0;
    out.push(fn(`void choose_${widget.name}(int index)`, [
      '// The user picked a language: an offline one goes back to the active one.',
      `if (index < 0 || index >= ${count}) return;`,
      `if (language_offline(values_${widget.name}[index])) refresh_all();`,
      ...(drafting ? ['else {', `  g_picked = values_${widget.name}[index];`, '  choose_language(g_picked);', '  sync_flags();', '}'] : [`else choose_language(values_${widget.name}[index]);`]),
    ]));
  }
  return out;
}

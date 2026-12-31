import { hasNumbers, numberTables } from './numbers.ts';
import { choiceTable, hasChoices, shows } from './choices.ts';
import type { Ir, Node, TextValue } from '../ir/types.ts';
import { mimeTypes } from './opens.ts';
import { hasMnemonics } from '../i18n/mnemonic.ts';
import { textOf } from '../ir/text.ts';
import { PHYSICAL_UNSET } from '../css/logical.ts';
import { cppString } from './escape.ts';
import { hasRtlPack } from './i18n-options.ts';
import type { I18nGenOptions } from './i18n-options.ts';
import { AUTO, BUTTON_ICON_SIZE, checkProgressSources, effective, languageChoices, layoutOf, paddingMirrors, queryCondition, varies } from './layout.ts';
import type { Align, Changes, LayoutNode } from './layout.ts';
import { asSetupScreens, hasStepTitles, screenTitle, stepIds, withStepMembers } from './steps.ts';
import { endingWithMain, savedTexts, withWindowMembers } from './extra-windows.ts';
import { TABLE_CSS, tableLines, tableSized, withTables } from './linux-table.ts';
import { conditions, isOnBody, programFlagLines, programTexts } from './program.ts';
import { chooserLines, guardWrites, loadTexts, saveTexts, textGlobals, withChoosers, withTexts, WRITING } from './linux-texts.ts';
import { textExpr } from './text-cpp.ts';
import { Menus, takesCtrlQ, withMenus } from './linux-menus.ts';

const AREA_MARGIN = 6;  // above and below the text of an <input lines>
const DEFAULT_WIDTH = 320;
const DEFAULT_HEIGHT = 120;
const INDENT = '  ';

const ALIGN_NAME: Record<Align, string> = { start: 'GTK_ALIGN_START', center: 'GTK_ALIGN_CENTER', end: 'GTK_ALIGN_END', stretch: 'GTK_ALIGN_FILL' };

// The named colors of the GTK theme, which change with it.
const GTK_COLORS: Record<string, string> = { window: '@theme_bg_color', field: '@theme_base_color', text: '@theme_fg_color', 'muted-text': 'alpha(@theme_fg_color, 0.55)', line: 'alpha(@theme_fg_color, 0.2)' };

// '#rrggbbaa' -> a CSS rgba() value.
function rgba(hex: string): string {
  if (hex.startsWith('system:')) return GTK_COLORS[hex.slice(7)];
  const [r, g, b, a] = [1, 3, 5, 7].map((offset) => parseInt(hex.slice(offset, offset + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${Number((a / 255).toFixed(3))})`;
}

const bool = (value: boolean): string => (value ? 'true' : 'false');
// The widget that stands for a node in its parent: the frame of a <group>, the scroller of a view that scrolls.
const outerOf = (node: LayoutNode): string => `${node.role === 'group' ? 'box' : node.scroll ? 'scroll' : 'w'}_${node.id}`;
const XALIGN: Record<string, string> = { start: '0.0f', left: '0.0f', center: '0.5f', right: '1.0f', end: '1.0f' };
const SIDES = ['top', 'right', 'bottom', 'left'];

// The padding declarations: the shorthand, or the sides a variant sets.
function paddingProps(padding: number[]): string[] {
  if (!padding.includes(PHYSICAL_UNSET)) return [`padding: ${padding.map((side) => `${side}px`).join(' ')}`];
  return padding.flatMap((value, i) => (value === PHYSICAL_UNSET ? [] : [`padding-${SIDES[i]}: ${value}px`]));
}

// The CSS declarations for the properties of a style that GTK draws through CSS.
function cssProps(set: Pick<Changes, 'padding' | 'background' | 'radius' | 'color' | 'fontSize' | 'fontWeight'>, padding = true): string[] {
  const props: string[] = [];
  if (set.padding && padding) props.push(...paddingProps(set.padding));
  if (set.background !== undefined) props.push(`background-color: ${rgba(set.background)}`);
  if (set.radius !== undefined) props.push(`border-radius: ${set.radius}px`);
  if (set.color !== undefined) props.push(`color: ${rgba(set.color)}`);
  if (set.fontSize !== undefined) props.push(`font-size: ${set.fontSize}px`);
  if (set.fontWeight !== undefined) props.push(`font-weight: ${set.fontWeight === 700 ? 700 : 400}`);
  return props;
}

function descendants(node: LayoutNode): LayoutNode[] {
  return node.children.flatMap((child) => [child, ...descendants(child)]);
}

// Something in it takes the free space of that direction.
function expands(node: LayoutNode, horizontal: boolean): boolean {
  return node.children.some((child) => (child.grow && node.horizontal === horizontal) || expands(child, horizontal))
    || (node.kind === 'box' && node.justify !== 'start' && node.horizontal === horizontal);
}

function hasVariants(node: LayoutNode): boolean {
  return node.variants !== undefined || node.children.some(hasVariants);
}

// A <select language>, whose items are the languages, and a <select group>, whose items pick a value of a choice.
function hasLanguageList(node: Node): boolean {
  return (node.select !== undefined && 'language' in node.select) || node.children.some(hasLanguageList);
}

function hasPickList(node: Node): boolean {
  return (node.select !== undefined && 'group' in node.select) || node.children.some(hasPickList);
}

// Where a flag is in g_flags.
const flagIndex = (ir: Ir, id: string): number => ir.flags!.findIndex((flag) => flag.id === id);

class Emitter {
  // The first radio of each choice: the others join its group.
  private leaders = new Map<string, string>();
  readonly ir: Ir;
  readonly i18n: boolean;
  steps = false;
  readonly late: string[] = [];  // lines that need the whole window (a fixed default button and cancel button)
  windowSize: [number, number] = [DEFAULT_WIDTH, DEFAULT_HEIGHT];  // the root CSS size: a step without a side of its own uses it
  readonly lines: string[] = [];
  readonly css: string[] = [];
  readonly handlers: (string | undefined)[] = [];
  readonly variantLines: string[] = [];  // the body of the lambda that applies @media variants for a window of w by h
  framed = false;  // the root sits in a plain frame (there are @media variants)
  pulses = false;  // an indeterminate bar needs the pulse timer callback
  readonly rtl: boolean;  // there is a right-to-left language: GTK mirrors the window, forge mirrors the padding

  readonly menus: Menus;

  constructor(ir: Ir, i18n: boolean, rtl: boolean) {
    this.menus = new Menus({
      ir,
      i18n,
      emit: (...lines) => this.emit(...lines),
      flag: (id) => flagIndex(ir, id),
      handler: (id) => this.handlers.push(id) - 1,
    });
    this.ir = ir;
    this.i18n = i18n;
    this.rtl = rtl;
  }

  // In i18n mode a message or a state is bound to the widget and rendered by refresh_all().
  bindContent(node: LayoutNode, v: string, isButton: boolean): boolean {
    const content = node.content;
    if (!this.i18n || content === undefined || content.kind === 'literal') return false;
    // The label inside a button with an icon takes the shortcut letter of the button.
    const kind = isButton ? 'Button' : node.kind === 'button' && hasMnemonics(this.ir.messages) ? 'ButtonLabel' : 'Label';
    if (content.kind === 'state') this.emit(`g_surface.bind_state(Kind::${kind}, ${v}, StateId::${content.state});`);
    else this.emit(`g_surface.bind_text(Kind::${kind}, ${v}, ${textExpr(this.ir, content)});`);
    return true;
  }

  emit(...lines: string[]): void {
    for (const line of lines) this.lines.push(line === '' ? '' : INDENT + line);
  }

  initialText(stateId: string): string {
    const initial = this.ir.states.find((state) => state.id === stateId)?.initial;
    return initial ? textOf(initial) : '';
  }

  // Text shown at creation: a literal, or the initial value of the state it follows.
  textOf(node: LayoutNode): string {
    const { content } = node;
    if (content === undefined) return '';
    return content.kind === 'state' ? this.initialText(content.state) : textOf(content);
  }

  // One CSS rule per widget that needs padding, color, background, radius or font. Each @media variant that
  // sets one of them adds a rule for a class (m0, m1, ...) that apply() puts on the widget while its query matches;
  // the classes are more specific than the base rule and later ones win, which is the cascade order.
  style(node: LayoutNode, v: string): void {
    const { paint, padding } = node;
    const some = [padding, node.paddingRtl ?? padding].some((sides) => sides.some((side) => side > 0));
    const props = cssProps({ ...paint, padding: some ? padding : undefined });
    const mirrored = this.rtl && paddingMirrors(node);
    // In a box whose padding depends on the direction, the variants write padding per direction (below).
    const variants = (node.variants ?? []).map((variant, index) => ({ index, props: cssProps(variant.set, !mirrored), set: variant.set })).filter((variant) => variant.props.length > 0 || (mirrored && variant.set.padding !== undefined));
    // CSS padding is physical in GTK too, so such a box has a rule of its own for right to left.
    const forDirection = (selector: string, direction: 'ltr' | 'rtl', padding: number[] | undefined): void => {
      if (mirrored && padding !== undefined) this.css.push(`${selector}:dir(${direction}) { ${paddingProps(padding).join('; ')}; }`);
    };
    if (props.length === 0 && variants.length === 0) return;
    this.emit(`gtk_widget_set_name(${v}, "${v}");`);
    if (props.length > 0) this.css.push(`#${v} { ${props.join('; ')}; }`);
    forDirection(`#${v}`, 'rtl', some ? node.paddingRtl ?? padding : undefined);
    for (const variant of variants) {
      if (variant.props.length > 0) this.css.push(`#${v}.m${variant.index} { ${variant.props.join('; ')}; }`);
      forDirection(`#${v}.m${variant.index}`, 'ltr', variant.set.padding);
      forDirection(`#${v}.m${variant.index}`, 'rtl', variant.set.paddingRtl ?? variant.set.padding);
      const query = node.variants![variant.index].query;
      this.vary(`if (${queryCondition(query, 'w', 'h')}) gtk_widget_add_css_class(${v}, "m${variant.index}");`, `else gtk_widget_remove_css_class(${v}, "m${variant.index}");`);
    }
  }

  // Lines of the variants lambda: they run on every window size change.
  vary(...lines: string[]): void {
    for (const line of lines) this.variantLines.push(line === '' ? '' : `${INDENT}${INDENT}${line}`);
  }

  size(node: LayoutNode, key: 'width' | 'height'): string {
    return effective(node, key, String(node[key] ?? AUTO), String);
  }

  horizontalOf(parent: LayoutNode): string {
    return varies(parent, 'horizontal') ? `hz_${parent.id}` : bool(parent.horizontal);
  }

  // A child whose size, growth or alignment follows the window: apply() sets them again.
  followsWindow(node: LayoutNode, parent: LayoutNode): boolean {
    return varies(parent, 'horizontal') || varies(node, 'width') || varies(node, 'height') || varies(node, 'grow');
  }

  attachVariants(node: LayoutNode, v: string, parent: LayoutNode): void {
    const hz = this.horizontalOf(parent);
    const crossSet = `${hz} ? height >= 0 : width >= 0`;
    const cross = parent.align === 'stretch' ? `(${crossSet}) ? GTK_ALIGN_START : GTK_ALIGN_FILL` : ALIGN_NAME[parent.align];
    this.vary(
      '{',
      `  const int width = ${this.size(node, 'width')};`,
      `  const int height = ${this.size(node, 'height')};`,
      `  gtk_widget_set_size_request(${v}, width, height);`,
      `  const bool grow = ${effective(node, 'grow', bool(node.grow), bool)};`,
      `  gtk_widget_set_hexpand(${v}, grow && ${hz});`,
      `  gtk_widget_set_vexpand(${v}, grow && !${hz});`,
      `  const GtkAlign cross = ${cross};`,
      `  gtk_widget_set_valign(${v}, ${hz} ? cross : GTK_ALIGN_FILL);`,
      `  gtk_widget_set_halign(${v}, ${hz} ? GTK_ALIGN_FILL : cross);`,
      '}',
    );
  }

  // Applies what varies on a box: direction (with everything that depends on it), gap and the gaps between children.
  boxVariants(node: LayoutNode, v: string, inner: string | undefined): void {
    const id = node.id;
    const between = node.justify === 'space-between';
    const hz = this.horizontalOf(node);
    if (varies(node, 'horizontal')) {
      const orientation = (h: string) => `${h} ? GTK_ORIENTATION_HORIZONTAL : GTK_ORIENTATION_VERTICAL`;
      this.vary(`const bool hz_${id} = ${effective(node, 'horizontal', bool(node.horizontal), bool)};`, `gtk_orientable_set_orientation(GTK_ORIENTABLE(${v}), ${orientation(hz)});`);
      if (inner !== undefined) {
        const align = ALIGN_NAME[node.justify === 'center' ? 'center' : 'end'];
        this.vary(
          `gtk_orientable_set_orientation(GTK_ORIENTABLE(${inner}), ${orientation(hz)});`,
          `gtk_widget_set_halign(${inner}, ${hz} ? ${align} : GTK_ALIGN_FILL);`,
          `gtk_widget_set_valign(${inner}, ${hz} ? GTK_ALIGN_FILL : ${align});`,
          `gtk_widget_set_hexpand(${inner}, ${hz});`,
          `gtk_widget_set_vexpand(${inner}, !${hz});`,
        );
      }
      if (between) {
        for (let index = 0; index < node.children.length - 1; ++index) {
          const spacer = `spacer_${id}_${index}`;
          this.vary(`gtk_orientable_set_orientation(GTK_ORIENTABLE(${spacer}), ${orientation(hz)});`, `gtk_widget_set_hexpand(${spacer}, ${hz});`, `gtk_widget_set_vexpand(${spacer}, !${hz});`);
        }
      }
    }
    if (!varies(node, 'gap') && !(between && varies(node, 'horizontal'))) return;
    const gap = effective(node, 'gap', String(node.gap), String);
    if (!between) {
      this.vary(`gtk_box_set_spacing(GTK_BOX(${inner ?? v}), ${gap});`);
      return;
    }
    // With space-between the box has no spacing: the gap is a margin before every child but the first.
    node.children.slice(1).forEach((child) => {
      const target = outerOf(child);
      this.vary(`gtk_widget_set_margin_start(${target}, ${hz} ? ${gap} : 0);`, `gtk_widget_set_margin_top(${target}, ${hz} ? 0 : ${gap});`);
    });
  }

  // Places `node` (already created as `v`) in `holder`, with its alignment, size and growth.
  attach(node: LayoutNode, v: string, parent: LayoutNode, holder: string, first: boolean): void {
    const cross = parent.horizontal ? 'valign' : 'halign';
    const main = parent.horizontal ? 'h' : 'v';
    if (node.visibleBy !== undefined) this.emit(`g_visible.push_back({${v}, ${flagIndex(this.ir, node.visibleBy)}});`);
    const crossAlign = parent.align === 'stretch' && node.stretchInset === undefined ? 'start' : parent.align;
    this.emit(`gtk_widget_set_${cross}(${v}, ${ALIGN_NAME[crossAlign]});`);
    if (node.width !== undefined || node.height !== undefined) {
      this.emit(`gtk_widget_set_size_request(${v}, ${node.width ?? -1}, ${node.height ?? -1});`);
    }
    if (node.grow) this.emit(`gtk_widget_set_${main}expand(${v}, TRUE);`);
    // GTK hands it up: without this a box that does not grow would take free space for what grows in it.
    else if (expands(node, parent.horizontal)) this.emit(`gtk_widget_set_${main}expand(${v}, FALSE);`);
    // With space-between the box has no spacing (spacers sit between children), so the gap is a margin.
    if (parent.justify === 'space-between' && !first && parent.gap > 0) {
      this.emit(`gtk_widget_set_margin_${parent.horizontal ? 'start' : 'top'}(${v}, ${parent.gap});`);
    }
    this.emit(`gtk_box_append(GTK_BOX(${holder}), ${v});`);
    if (this.followsWindow(node, parent)) this.attachVariants(node, v, parent);
  }

  box(node: LayoutNode, parent: LayoutNode | undefined, holder: string | undefined, first: boolean): void {
    const v = `w_${node.id}`;
    const orientation = node.horizontal ? 'GTK_ORIENTATION_HORIZONTAL' : 'GTK_ORIENTATION_VERTICAL';
    const betweenSpacers = node.justify === 'space-between' && node.children.length > 1;
    this.emit(`GtkWidget* ${v} = gtk_box_new(${orientation}, ${node.justify === 'space-between' ? 0 : node.gap});`);
    this.style(node, v);
    if (parent === undefined && this.framed) {
      // @media measures the window's content: a plain box around the root has no padding, so its size is exact.
      this.emit(
        'GtkWidget* frame = gtk_box_new(GTK_ORIENTATION_VERTICAL, 0);',
        `gtk_widget_set_hexpand(${v}, TRUE);`,
        `gtk_widget_set_vexpand(${v}, TRUE);`,
        `gtk_box_append(GTK_BOX(frame), ${v});`,
        'gtk_window_set_child(GTK_WINDOW(window), frame);',
      );
    } else if (parent === undefined) this.emit(`gtk_window_set_child(GTK_WINDOW(window), ${v});`);
    else if (node.role === 'group') this.frame(node, v, parent, holder!, first);
    else this.attach(node, node.scroll ? this.scroller(node, v) : v, parent, holder!, first);
    // center and end sit in an inner box that takes the free space and aligns its content.
    let children = v;
    if (node.justify === 'center' || node.justify === 'end') {
      children = `inner_${node.id}`;
      const main = node.horizontal ? 'h' : 'v';
      this.emit(
        `GtkWidget* ${children} = gtk_box_new(${orientation}, ${node.gap});`,
        `gtk_widget_set_${main}align(${children}, ${ALIGN_NAME[node.justify]});`,
        `gtk_widget_set_${main}expand(${children}, TRUE);`,
        `gtk_box_append(GTK_BOX(${v}), ${children});`,
      );
    }
    this.boxVariants(node, v, children === v ? undefined : children);
    node.children.forEach((child, index) => {
      if (betweenSpacers && index > 0) {
        const spacer = `spacer_${node.id}_${index - 1}`;
        this.emit(
          '',
          `GtkWidget* ${spacer} = gtk_box_new(${orientation}, 0);`,
          `gtk_widget_set_${node.horizontal ? 'h' : 'v'}expand(${spacer}, TRUE);`,
          `gtk_box_append(GTK_BOX(${v}), ${spacer});`,
        );
      }
      this.emit('');
      this.node(child, node, children, index === 0);
    });
    if (node.role === 'step') {
      const size = [node.step?.width ?? this.windowSize[0], node.step?.height ?? this.windowSize[1]];
      const marked = (flag: 'primary' | 'cancel'): string => {
        const found = descendants(node).find((child) => child[flag]);
        return found ? `w_${found.id}` : 'nullptr';
      };
      this.emit('', `g_surface.add_step(${v}, ${size[0]}, ${size[1]}, ${marked('primary')}, ${marked('cancel')});`);
      if (hasStepTitles(this.ir)) {
        const title = screenTitle(this.ir, node);
        this.emit(this.i18n && title.kind !== 'literal' ? `g_surface.bind_text(Kind::Page, ${v}, ${textExpr(this.ir, title)});` : `g_surface.page_title(${v}, ${cppString(textOf(title))});`);
      }
    }
  }

  text(node: LayoutNode, parent: LayoutNode, holder: string, first: boolean): void {
    const v = `w_${node.id}`;
    const bound = this.i18n && node.content !== undefined && node.content.kind !== 'literal';
    this.emit(`GtkWidget* ${v} = gtk_label_new(${cppString(bound ? '' : this.textOf(node))});`);
    this.emit(`gtk_label_set_xalign(GTK_LABEL(${v}), ${XALIGN[node.paint.textAlign ?? 'start']});`);
    if (node.wrap) {
      this.emit(`gtk_label_set_wrap(GTK_LABEL(${v}), TRUE);`, `gtk_label_set_wrap_mode(GTK_LABEL(${v}), PANGO_WRAP_WORD_CHAR);`);
      if (node.paint.textAlign === 'center') this.emit(`gtk_label_set_justify(GTK_LABEL(${v}), GTK_JUSTIFY_CENTER);`);
    }
    if (varies(node, 'textAlign')) {
      this.vary(`gtk_label_set_xalign(GTK_LABEL(${v}), ${effective(node, 'textAlign', XALIGN[node.paint.textAlign ?? 'start'], (align) => XALIGN[align])});`);
    }
    // GTK mirrors the xalign of a right-to-left label: left and right stay where they are in a left-to-right one.
    if (this.rtl) {
      const direction = (align: string) => (align === 'left' || align === 'right' ? 'GTK_TEXT_DIR_LTR' : 'GTK_TEXT_DIR_NONE');
      const base = direction(node.paint.textAlign ?? 'start');
      if (varies(node, 'textAlign')) this.vary(`gtk_widget_set_direction(${v}, ${effective(node, 'textAlign', base, direction)});`);
      else if (base !== 'GTK_TEXT_DIR_NONE') this.emit(`gtk_widget_set_direction(${v}, ${base});`);
    }
    this.style(node, v);
    if (!this.bindContent(node, v, false) && node.content?.kind === 'state') this.emit(`g_surface.bind(StateId::${node.content.state}, ${v}, false);`);
    this.attach(node, v, parent, holder, first);
  }

  button(node: LayoutNode, parent: LayoutNode, holder: string, first: boolean): void {
    const v = `w_${node.id}`;
    const tag = this.handlers.length;
    if (!node.choose) this.handlers.push(node.handler);
    const bound = this.i18n && node.content !== undefined && node.content.kind !== 'literal';
    if (node.icon === undefined) {
      this.emit(`GtkWidget* ${v} = gtk_button_new_with_label(${cppString(bound ? '' : this.textOf(node))});`);
      this.style(node, v);
      if (!this.bindContent(node, v, true) && node.content?.kind === 'state') this.emit(`g_surface.bind(StateId::${node.content.state}, ${v}, true);`);
    } else {
      this.iconButton(node, v, bound);
    }
    if (node.primary) this.emit(`gtk_widget_add_css_class(${v}, "suggested-action");`);
    if (node.link !== undefined) this.emit(`gtk_widget_add_css_class(${v}, "link");`);
    if (node.primary && !this.steps) this.late.push(`gtk_window_set_default_widget(GTK_WINDOW(window), ${v});`);
    if (node.cancel && !this.steps) this.late.push(`g_surface.set_cancel(${v});`);
    if (node.disabledDuringDownload && this.i18n) this.emit(`g_surface.bind_download_button(${v});`);
    if (node.enabledBy !== undefined) this.emit(`g_enabled.push_back({${v}, ${flagIndex(this.ir, node.enabledBy)}});`);
    if (node.choose) this.emit(...chooserLines(this.ir, node, this.i18n));
    else this.emit(`g_signal_connect(${v}, "clicked", G_CALLBACK(on_click), GINT_TO_POINTER(${tag}));`);
    this.attach(node, v, parent, holder, first);
  }

  // A <checkbox>, or a <radio> of a choice: GTK draws one that is in a group as a radio.
  checkbox(node: LayoutNode, parent: LayoutNode, holder: string, first: boolean): void {
    const v = `w_${node.id}`;
    const flag = flagIndex(this.ir, node.checked!);
    const bound = this.i18n && node.content !== undefined && node.content.kind !== 'literal';
    this.emit(`GtkWidget* ${v} = gtk_check_button_new_with_label(${cppString(bound ? '' : this.textOf(node))});`);
    this.style(node, v);
    if (bound && node.content!.kind !== 'literal') this.emit(`g_surface.bind_text(Kind::Check, ${v}, ${textExpr(this.ir, node.content as TextValue)});`);
    this.check(node, v, flag);
    this.attach(node, v, parent, holder, first);
  }

  // What a check button does with its flag: follows it, joins the radios of its choice and reports what is picked.
  check(node: LayoutNode, v: string, flag: number): void {
    this.emit(`g_checks.push_back({${v}, ${flag}});`);
    const choice = this.ir.flags![flag].choice;
    if (choice) {
      const leader = this.leaders.get(choice.group);
      if (leader) this.emit(`gtk_check_button_set_group(GTK_CHECK_BUTTON(${v}), GTK_CHECK_BUTTON(${leader}));`);
      else this.leaders.set(choice.group, v);
    }
    if (node.enabledBy !== undefined) this.emit(`g_enabled.push_back({${v}, ${flagIndex(this.ir, node.enabledBy)}});`);
    this.emit(`g_signal_connect(${v}, "toggled", G_CALLBACK(on_toggle), GINT_TO_POINTER(${flag}));`);
  }

  // <radio row>: the same grouped check button, so it is still a radio to the keyboard and to screen readers; only
  // the drawing changes. It holds its icon, text and count, and ROW_CSS takes the circle away.
  row(node: LayoutNode, parent: LayoutNode, holder: string, first: boolean): void {
    const v = `w_${node.id}`;
    const content = `content_${node.id}`;
    this.emit(`GtkWidget* ${v} = gtk_check_button_new();`);
    this.style(node, v);
    this.emit(`gtk_widget_add_css_class(${v}, "forge-row");`);
    this.emit(`GtkWidget* ${content} = gtk_box_new(GTK_ORIENTATION_HORIZONTAL, 6);`);
    if (node.icon !== undefined) {
      const image = `image_${node.id}`;
      this.emit(`GtkWidget* ${image} = forge_icons::widget(forge_icons::icon_${node.icon});`);
      this.emit(`gtk_widget_set_size_request(${image}, ${BUTTON_ICON_SIZE}, ${BUTTON_ICON_SIZE});`);
      this.emit(`gtk_widget_set_valign(${image}, GTK_ALIGN_CENTER);`);
      this.emit(`gtk_box_append(GTK_BOX(${content}), ${image});`);
    }
    const labels = [this.rowLabel(node, `text_${node.id}`, content)];
    this.emit(`gtk_widget_set_hexpand(${labels[0]}, TRUE);`);  // the count goes to the end
    if (node.count !== undefined) labels.push(this.rowLabel({ ...node, content: node.count }, `count_${node.id}`, content));
    this.emit(`set_row_child(${v}, ${content});`);
    this.emit(`gtk_accessible_update_relation(GTK_ACCESSIBLE(${v}), GTK_ACCESSIBLE_RELATION_LABELLED_BY, ${labels.join(', ')}, nullptr, -1);`);
    // GTK hands hexpand up: without this the box around the rows would take the free space of the window.
    this.emit(`gtk_widget_set_hexpand(${v}, FALSE);`);
    this.check(node, v, flagIndex(this.ir, node.checked!));
    this.attach(node, v, parent, holder, first);
  }

  rowLabel(node: LayoutNode, v: string, holder: string): string {
    const bound = this.i18n && node.content !== undefined && node.content.kind !== 'literal';
    this.emit(`GtkWidget* ${v} = gtk_label_new(${cppString(bound ? '' : this.textOf(node))});`);
    this.emit(`gtk_label_set_xalign(GTK_LABEL(${v}), 0.0f);`);
    this.emit(`gtk_box_append(GTK_BOX(${holder}), ${v});`);
    if (!this.bindContent(node, v, false) && node.content?.kind === 'state') this.emit(`g_surface.bind(StateId::${node.content.state}, ${v}, false);`);
    return v;
  }

  // overflow: scroll: the box goes up and down inside a scroller, which takes its place in the parent. Its width is the
  // one the box needs, and what is inside must not make it grow.
  scroller(node: LayoutNode, v: string): string {
    const scroll = outerOf(node);
    this.emit(
      `GtkWidget* ${scroll} = gtk_scrolled_window_new();`,
      `gtk_scrolled_window_set_policy(GTK_SCROLLED_WINDOW(${scroll}), GTK_POLICY_NEVER, GTK_POLICY_AUTOMATIC);`,
      `gtk_scrolled_window_set_child(GTK_SCROLLED_WINDOW(${scroll}), ${v});`,
    );
    if (!node.grow) this.emit(`gtk_widget_set_vexpand(${scroll}, FALSE);`);
    return scroll;
  }

  // <group title>: a titled frame around the box of its children.
  frame(node: LayoutNode, v: string, parent: LayoutNode, holder: string, first: boolean): void {
    const frame = outerOf(node);
    const title = node.title!;
    const bound = this.i18n && title.kind !== 'literal';
    this.emit(`GtkWidget* ${frame} = gtk_frame_new(${cppString(bound ? '' : textOf(title))});`);
    if (bound) this.emit(`g_surface.bind_text(Kind::Group, ${frame}, ${textExpr(this.ir, title)});`);
    this.emit(`gtk_frame_set_child(GTK_FRAME(${frame}), ${v});`);
    this.attach(node, frame, parent, holder, first);
  }

  // <input>: a field with the text of its state, which follows what is typed.
  input(node: LayoutNode, parent: LayoutNode, holder: string, first: boolean): void {
    const v = `w_${node.id}`;
    if (node.lines !== undefined) return this.area(node, parent, holder, first);
    if (node.number !== undefined) {
      const flag = flagIndex(this.ir, node.number);
      this.emit(`GtkWidget* ${v} = gtk_entry_new();`);
      this.emit(`gtk_editable_set_text(GTK_EDITABLE(${v}), "${this.ir.flags![flag].number!.initial}");`);
      this.style(node, v);
      this.emit(`g_number_fields.push_back({${v}, ${flag}});`);
      if (node.enabledBy !== undefined) this.emit(`g_enabled.push_back({${v}, ${flagIndex(this.ir, node.enabledBy)}});`);
      this.emit(`g_signal_connect(${v}, "changed", G_CALLBACK(on_number), GINT_TO_POINTER(${flag}));`);
      this.emit(`g_signal_connect(${v}, "activate", G_CALLBACK(on_number_entered), GINT_TO_POINTER(${flag}));`);
      this.emit(`GtkEventController* left_${node.id} = gtk_event_controller_focus_new();`);
      this.emit(`g_signal_connect(left_${node.id}, "leave", G_CALLBACK(on_number_left), GINT_TO_POINTER(${flag}));`);
      this.emit(`gtk_widget_add_controller(${v}, left_${node.id});`);
      this.attach(node, v, parent, holder, first);
      return;
    }
    const initial = this.ir.states.find((state) => state.id === node.value)!.initial;
    this.emit(`GtkWidget* ${v} = gtk_entry_new();`);
    this.emit(`gtk_editable_set_text(GTK_EDITABLE(${v}), ${cppString(textOf(initial))});`);
    this.style(node, v);
    this.emit(`g_surface.add_field(StateId::${node.value}, ${v});`);
    if (node.enabledBy !== undefined) this.emit(`g_enabled.push_back({${v}, ${flagIndex(this.ir, node.enabledBy)}});`);
    this.emit(`g_signal_connect(${v}, "changed", G_CALLBACK(on_typed), GINT_TO_POINTER(static_cast<int>(StateId::${node.value})));`);
    this.attach(node, v, parent, holder, first);
  }

  // <input lines>: a text view in a framed scroller, which is the field: it is what is sized, enabled and styled.
  area(node: LayoutNode, parent: LayoutNode, holder: string, first: boolean): void {
    const v = `w_${node.id}`;
    const text = `text_${node.id}`;
    const initial = this.ir.states.find((state) => state.id === node.value)!.initial;
    this.emit(
      `GtkWidget* ${text} = gtk_text_view_new();`,
      `gtk_text_view_set_wrap_mode(GTK_TEXT_VIEW(${text}), GTK_WRAP_WORD_CHAR);`,
      `gtk_text_view_set_accepts_tab(GTK_TEXT_VIEW(${text}), FALSE);`,
      `gtk_text_view_set_left_margin(GTK_TEXT_VIEW(${text}), 8);`,
      `gtk_text_view_set_right_margin(GTK_TEXT_VIEW(${text}), 8);`,
      `gtk_text_view_set_top_margin(GTK_TEXT_VIEW(${text}), ${AREA_MARGIN});`,
      `gtk_text_view_set_bottom_margin(GTK_TEXT_VIEW(${text}), ${AREA_MARGIN});`,
      `GtkWidget* ${v} = gtk_scrolled_window_new();`,
      `gtk_scrolled_window_set_policy(GTK_SCROLLED_WINDOW(${v}), GTK_POLICY_NEVER, GTK_POLICY_AUTOMATIC);`,
      `gtk_scrolled_window_set_has_frame(GTK_SCROLLED_WINDOW(${v}), TRUE);`,
      `gtk_scrolled_window_set_child(GTK_SCROLLED_WINDOW(${v}), ${text});`,
    );
    // Without a width of its own it is as wide as an entry, not as the little a wrapping text view asks for.
    if (node.width === undefined) this.emit(`gtk_scrolled_window_set_min_content_width(GTK_SCROLLED_WINDOW(${v}), 160);`);
    this.emit(`set_area(${text}, ${cppString(textOf(initial))});`);
    this.style(node, v);
    this.emit(`g_surface.add_area(StateId::${node.value}, ${text});`);
    if (node.enabledBy !== undefined) this.emit(`g_enabled.push_back({${v}, ${flagIndex(this.ir, node.enabledBy)}});`);
    this.emit(`g_signal_connect(gtk_text_view_get_buffer(GTK_TEXT_VIEW(${text})), "changed", G_CALLBACK(on_area_typed), GINT_TO_POINTER(static_cast<int>(StateId::${node.value})));`);
    this.attach(node, v, parent, holder, first);
    // The lines are measured once it is in the window, where the font of the window reaches it.
    const lines = `set_lines(${v}, ${text}, ${node.lines});`;
    if (node.height === undefined) this.emit(lines);
    if (varies(node, 'height')) this.vary(`if (${this.size(node, 'height')} < 0) ${lines}`, `else gtk_scrolled_window_set_min_content_height(GTK_SCROLLED_WINDOW(${v}), -1);`);
  }

  // A button with an icon holds the drawing and, when it has text, a label of its own: setting the button's label
  // would replace both.
  iconButton(node: LayoutNode, v: string, bound: boolean): void {
    const alone = node.content?.kind === 'literal' && node.content.value === '';
    this.emit(`GtkWidget* ${v} = gtk_button_new();`);
    this.style(node, v);
    this.emit(`gtk_widget_add_css_class(${v}, "${alone ? 'image-button' : 'text-button'}");`);
    this.emit(`GtkWidget* content_${node.id} = gtk_box_new(GTK_ORIENTATION_HORIZONTAL, 6);`);
    this.emit(`gtk_widget_set_halign(content_${node.id}, GTK_ALIGN_CENTER);`);
    this.emit(`GtkWidget* image_${node.id} = forge_icons::widget(forge_icons::icon_${node.icon});`);
    this.emit(`gtk_widget_set_size_request(image_${node.id}, ${BUTTON_ICON_SIZE}, ${BUTTON_ICON_SIZE});`);
    this.emit(`gtk_widget_set_valign(image_${node.id}, GTK_ALIGN_CENTER);`);
    this.emit(`gtk_box_append(GTK_BOX(content_${node.id}), image_${node.id});`);
    if (!alone) {
      const label = `text_${node.id}`;
      this.emit(`GtkWidget* ${label} = gtk_label_new(${cppString(bound ? '' : this.textOf(node))});`);
      this.emit(`gtk_box_append(GTK_BOX(content_${node.id}), ${label});`);
      if (!this.bindContent(node, label, false) && node.content?.kind === 'state') this.emit(`g_surface.bind(StateId::${node.content.state}, ${label}, false);`);
    }
    this.emit(`gtk_button_set_child(GTK_BUTTON(${v}), content_${node.id});`);
  }

  // <icon>: a drawing area of its size; the CSS color of the widget is its currentColor.
  icon(node: LayoutNode, parent: LayoutNode, holder: string, first: boolean): void {
    const v = `w_${node.id}`;
    this.emit(`GtkWidget* ${v} = forge_icons::widget(forge_icons::icon_${node.icon});`);
    this.style(node, v);
    this.attach(node, v, parent, holder, first);
  }

  // <select language>: a dropdown of English plus one item per pack; refresh_all() fills and selects it.
  select(node: LayoutNode, parent: LayoutNode, holder: string, first: boolean): void {
    const v = `w_${node.id}`;
    this.emit(`GtkWidget* ${v} = gtk_drop_down_new(nullptr, nullptr);`);
    this.style(node, v);
    for (const [value, name] of node.languages ?? []) this.emit(`g_surface.add_language(${v}, ${cppString(value)}, Text(${cppString(name)}));`);
    this.emit(`g_signal_connect(${v}, "notify::selected", G_CALLBACK(on_language_selected), nullptr);`);
    this.attach(node, v, parent, holder, first);
  }

  // <select group>: a dropdown of the <option>s. g_picks tells which flag each item turns on.
  pick(node: LayoutNode, parent: LayoutNode, holder: string, first: boolean): void {
    const v = `w_${node.id}`;
    const options = node.options!;
    if (this.i18n) {
      this.emit(`GtkWidget* ${v} = gtk_drop_down_new(nullptr, nullptr);`);
      for (const option of options) this.emit(`g_surface.bind_option(${v}, ${textExpr(this.ir, option.text)});`);
    } else {
      this.emit(`const char* const items_${node.id}[] = {${options.map((option) => cppString(textOf(option.text))).join(', ')}, nullptr};`);
      this.emit(`GtkWidget* ${v} = gtk_drop_down_new_from_strings(items_${node.id});`);
    }
    this.style(node, v);
    this.emit(`g_picks.push_back({${v}, {${options.map((option) => flagIndex(this.ir, option.flag)).join(', ')}}});`);
    if (node.enabledBy !== undefined) this.emit(`g_enabled.push_back({${v}, ${flagIndex(this.ir, node.enabledBy)}});`);
    this.emit(`g_signal_connect(${v}, "notify::selected", G_CALLBACK(on_pick), nullptr);`);
    this.attach(node, v, parent, holder, first);
  }

  // <progress>: a GtkProgressBar. Indeterminate bars are pulsed by a timer; a language-download bar starts hidden
  // (a hidden widget takes no space in a GtkBox) and the surface shows it while a download runs.
  progress(node: LayoutNode, parent: LayoutNode, holder: string, first: boolean): void {
    const v = `w_${node.id}`;
    const data = node.progress ?? {};
    this.emit(`GtkWidget* ${v} = gtk_progress_bar_new();`);
    const colors = (node.variants ?? []).map((variant, index) => ({ index, color: variant.set.color })).filter((variant) => variant.color !== undefined);
    if (node.paint.color !== undefined || colors.length > 0) this.emit(`gtk_widget_set_name(${v}, "${v}");`);
    if (node.paint.color !== undefined) this.css.push(`#${v} progress { background-color: ${rgba(node.paint.color)}; background-image: none; }`);
    for (const { index, color } of colors) {
      this.css.push(`#${v}.m${index} progress { background-color: ${rgba(color!)}; background-image: none; }`);
      this.vary(`if (${queryCondition(node.variants![index].query, 'w', 'h')}) gtk_widget_add_css_class(${v}, "m${index}");`, `else gtk_widget_remove_css_class(${v}, "m${index}");`);
    }
    if (data.indeterminate) {
      this.pulses = true;
      this.emit(`g_timeout_add(100, pulse_bar, ${v});`);
    } else if (data.source === 'language-download') {
      this.emit(`gtk_widget_set_visible(${v}, FALSE);`, `g_surface.add_download_bar(${v});`);
    } else {
      const fraction = Number(((data.value ?? 0) / (data.max ?? 1)).toFixed(4));
      this.emit(`gtk_progress_bar_set_fraction(GTK_PROGRESS_BAR(${v}), ${fraction});`);
    }
    this.attach(node, v, parent, holder, first);
  }

  table(node: LayoutNode, parent: LayoutNode, holder: string, first: boolean): void {
    const v = `w_${node.id}`;
    const sized = tableSized(node, parent);
    this.emit(...tableLines(this.ir, node, this.i18n));
    this.style(sized, v);
    this.attach(sized, v, parent, holder, first);
  }

  node(node: LayoutNode, parent: LayoutNode | undefined, holder: string | undefined, first: boolean): void {
    if (node.kind === 'table' && parent) this.table(node, parent, holder!, first);
    else if (node.kind === 'icon' && parent) this.icon(node, parent, holder!, first);
    else if (node.kind === 'progress' && parent) this.progress(node, parent, holder!, first);
    else if (node.options && parent) this.pick(node, parent, holder!, first);
    else if (node.kind === 'select' && parent) this.select(node, parent, holder!, first);
    else if (node.kind === 'text' && parent) this.text(node, parent, holder!, first);
    else if (node.kind === 'button' && parent) this.button(node, parent, holder!, first);
    else if (node.row && parent) this.row(node, parent, holder!, first);
    else if ((node.kind === 'checkbox' || node.kind === 'radio') && parent) this.checkbox(node, parent, holder!, first);
    else if (node.kind === 'input' && parent) this.input(node, parent, holder!, first);
    else this.box(node, parent, holder, first);
    if (node.contextMenu) this.menus.context(outerOf(node), node.contextMenu);
    if (node.when) this.emit(this.i18n ? `g_surface.add_${node.when === 'language-failed' ? 'failed' : 'downloading'}_view(${outerOf(node)});` : `gtk_widget_set_visible(${outerOf(node)}, FALSE);`);
  }
}

// The surface of apps with language packs: texts are Text values rendered again whenever the language changes.
// Shortcut letters (GTK's "_"): on a button's own label, or on the label inside a button with an icon.
function withMnemonics(surface: string, on: boolean): string {
  if (!on) return surface;
  return surface
    .replace('enum class Kind { Label, Button, Window', 'enum class Kind { Label, ButtonLabel, Button, Window')
    .replace(
      '        case Kind::Button: gtk_button_set_label(GTK_BUTTON(bound.object), value.c_str()); break;\n',
      `        case Kind::Button:
          gtk_button_set_use_underline(GTK_BUTTON(bound.object), TRUE);
          gtk_button_set_label(GTK_BUTTON(bound.object), forge_i18n::underline_mnemonic(render_marked(text)).c_str());
          break;
        case Kind::ButtonLabel:
          gtk_label_set_text_with_mnemonic(GTK_LABEL(bound.object), forge_i18n::underline_mnemonic(render_marked(text)).c_str());
          gtk_label_set_mnemonic_widget(GTK_LABEL(bound.object), gtk_widget_get_ancestor(bound.object, GTK_TYPE_BUTTON));
          break;
`,
    );
}

const I18N_SURFACE = `enum class Kind { Label, Button, Window };

class GtkSurface : public Surface {
 public:
  // A widget or window whose text is a fixed message, or follows a state.
  void bind_text(Kind kind, GtkWidget* object, const Text& text) { bound_.push_back({kind, object, -1, text}); }
  void bind_state(Kind kind, GtkWidget* object, StateId state) { bound_.push_back({kind, object, static_cast<int>(state), Text()}); }
  // A choice of a language dropdown (its model is created with the first choice).
  void add_language(GtkWidget* dropdown, const char* value, const Text& name) {
    for (Dropdown& known : dropdowns_) {
      if (known.widget != dropdown) continue;
      known.choices.push_back({value, name});
      return;
    }
    GtkStringList* list = gtk_string_list_new(nullptr);
    gtk_drop_down_set_model(GTK_DROP_DOWN(dropdown), G_LIST_MODEL(list));
    g_object_unref(list);  // the dropdown keeps it
    dropdowns_.push_back({dropdown, list, {{value, name}}, {}});
  }
  std::string language_at(GtkWidget* dropdown, guint index) const {
    for (const Dropdown& known : dropdowns_)
      if (known.widget == dropdown && index < known.choices.size()) return known.choices[index].value;
    return "";
  }
  // A bar that shows the language download: hidden until one runs.
  void add_download_bar(GtkWidget* bar) { bars_.push_back(bar); }
  // True while refresh_all() changes widgets: their change signals must not choose a language again.
  bool refreshing() const { return refreshing_ > 0; }

  void set_state(StateId id, const Text& text) override {
    const std::size_t index = static_cast<std::size_t>(id);
    if (states_.size() <= index) states_.resize(index + 1);
    states_[index] = text;
    refresh_all();
  }

  // Renders every text again: after the window is built, when a state changes and when the language changes.
  void refresh_all() {
    ++refreshing_;
    for (const Bound& bound : bound_) {
      const std::size_t state = static_cast<std::size_t>(bound.state);
      const Text& text = bound.state < 0 ? bound.text : (state < states_.size() ? states_[state] : empty_);
      const std::string value = render(text);
      switch (bound.kind) {
        case Kind::Label: gtk_label_set_text(GTK_LABEL(bound.object), value.c_str()); break;
        case Kind::Button: gtk_button_set_label(GTK_BUTTON(bound.object), value.c_str()); break;
        case Kind::Window: gtk_window_set_title(GTK_WINDOW(bound.object), value.c_str()); break;
      }
    }
    const std::string active = active_language();
    for (Dropdown& dropdown : dropdowns_) {
      std::vector<std::string> names;
      for (const Choice& choice : dropdown.choices) {
        std::string name = render(choice.name);
        if (language_offline(choice.value)) name += render(Text::tr(" (offline)"));
        names.push_back(name);
      }
      if (names != dropdown.shown) {
        std::vector<const char*> items;
        for (const std::string& name : names) items.push_back(name.c_str());
        items.push_back(nullptr);
        gtk_string_list_splice(dropdown.list, 0, static_cast<guint>(dropdown.shown.size()), items.data());
        dropdown.shown = names;
      }
      for (std::size_t i = 0; i < dropdown.choices.size(); ++i)
        if (dropdown.choices[i].value == active) gtk_drop_down_set_selected(GTK_DROP_DOWN(dropdown.widget), static_cast<guint>(i));
    }
    const bool downloading = download_active();
    for (GtkWidget* bar : bars_) {
      gtk_widget_set_visible(bar, downloading);
      if (downloading) gtk_progress_bar_set_fraction(GTK_PROGRESS_BAR(bar), download_progress(""));
    }
    --refreshing_;
  }

 private:
  struct Bound {
    Kind kind;
    GtkWidget* object;
    int state;
    Text text;
  };
  struct Choice {
    std::string value;
    Text name;
  };
  struct Dropdown {
    GtkWidget* widget;
    GtkStringList* list;
    std::vector<Choice> choices;
    std::vector<std::string> shown;
  };
  std::vector<Bound> bound_;
  std::vector<Dropdown> dropdowns_;
  std::vector<GtkWidget*> bars_;
  std::vector<Text> states_;
  Text empty_;
  int refreshing_ = 0;
};
`;

const PLAIN_SURFACE = `class GtkSurface : public Surface {
 public:
  void bind(StateId id, GtkWidget* widget, bool is_button) { bindings_.push_back({id, widget, is_button}); }

  void set_state(StateId id, const char* text) override {
    for (const Binding& binding : bindings_) {
      if (binding.id != id) continue;
      if (binding.is_button) {
        gtk_button_set_label(GTK_BUTTON(binding.widget), text);
      } else {
        gtk_label_set_text(GTK_LABEL(binding.widget), text);
      }
    }
  }

 private:
  struct Binding {
    StateId id;
    GtkWidget* widget;
    bool is_button;
  };
  std::vector<Binding> bindings_;
};
`;

// A change of the dropdown choice: an offline language goes back to the active one, the others are chosen.
const LANGUAGE_SELECTED = `
void on_language_selected(GObject* object, GParamSpec*, gpointer) {
  if (g_surface.refreshing()) return;
  const std::string value = g_surface.language_at(GTK_WIDGET(object), gtk_drop_down_get_selected(GTK_DROP_DOWN(object)));
  if (value.empty()) return;
  if (language_offline(value)) {
    g_surface.refresh_all();
    return;
  }
  choose_language(value);
}
`;

// The options of a <select group> are texts too. Rewriting a list moves its selection, so it is put back.
const OPTION_MEMBERS = `  // An option of a <select group>, in the order of the list (its model is created with the first one).
  void bind_option(GtkWidget* widget, const Text& text) {
    for (Options& known : options_) {
      if (known.widget != widget) continue;
      known.texts.push_back(text);
      return;
    }
    GtkStringList* list = gtk_string_list_new(nullptr);
    gtk_drop_down_set_model(GTK_DROP_DOWN(widget), G_LIST_MODEL(list));
    g_object_unref(list);  // the dropdown keeps it
    options_.push_back({widget, list, {text}, {}});
  }
`;
const OPTION_REFRESH = `    for (Options& options : options_) {
      std::vector<std::string> names;
      for (const Text& text : options.texts) names.push_back(render(text));
      if (names == options.shown) continue;
      std::vector<const char*> items;
      for (const std::string& name : names) items.push_back(name.c_str());
      items.push_back(nullptr);
      const guint kept = gtk_drop_down_get_selected(GTK_DROP_DOWN(options.widget));
      gtk_string_list_splice(options.list, 0, static_cast<guint>(options.shown.size()), items.data());
      options.shown = names;
      gtk_drop_down_set_selected(GTK_DROP_DOWN(options.widget), kept);
    }
`;
const OPTION_FIELDS = `  struct Options {
    GtkWidget* widget;
    GtkStringList* list;
    std::vector<Text> texts;
    std::vector<std::string> shown;
  };
  std::vector<Options> options_;
`;
const withOptions = (surface: string): string =>
  surface
    .replace('  // A bar that shows the language download: hidden', () => `${OPTION_MEMBERS}  // A bar that shows the language download: hidden`)
    .replace('    const bool downloading = download_active();\n', (line) => OPTION_REFRESH + line)
    .replace('  std::vector<Bound> bound_;\n', (line) => OPTION_FIELDS + line);

// The Language menu, in the menu bar of the window (forge.i18n.menu). GTK marks the item whose target is the state of the action.
const MENU_MEMBERS = `  // An item of the Language menu; "" follows the system.
  void add_menu_language(const char* value, const Text& name) { menu_.push_back({value, name}); }
  void show_menu(GtkApplication* app, GtkWidget* window) {
    language_ = g_simple_action_new_stateful("language", G_VARIANT_TYPE_STRING, g_variant_new_string(stored_language().c_str()));
    g_signal_connect(language_, "activate", G_CALLBACK(+[](GSimpleAction*, GVariant* value, gpointer) { choose_language(g_variant_get_string(value, nullptr)); }), nullptr);
    g_action_map_add_action(G_ACTION_MAP(app), G_ACTION(language_));
    menu_model_ = g_menu_new();
    gtk_application_set_menubar(app, G_MENU_MODEL(menu_model_));
    gtk_application_window_set_show_menubar(GTK_APPLICATION_WINDOW(window), TRUE);
  }

`;
const MENU_REFRESH = `    if (menu_model_) {
      g_simple_action_set_state(language_, g_variant_new_string(stored_language().c_str()));
      std::vector<std::string> names{render(Text::tr("Language"))};
      for (const Choice& choice : menu_) names.push_back(render(choice.name) + (!choice.value.empty() && language_offline(choice.value) ? render(Text::tr(" (offline)")) : ""));
      if (names != menu_shown_) {  // an open menu stays open while a download runs
        menu_shown_ = names;
        GMenu* items = g_menu_new();
        for (std::size_t i = 0; i < menu_.size(); ++i) {
          GMenuItem* item = g_menu_item_new(names[i + 1].c_str(), nullptr);
          // An item without a known action is shown disabled.
          const bool offline = !menu_[i].value.empty() && language_offline(menu_[i].value);
          g_menu_item_set_action_and_target(item, offline ? "app.offline" : "app.language", "s", menu_[i].value.c_str());
          g_menu_append_item(items, item);
          g_object_unref(item);
        }
        g_menu_remove_all(menu_model_);
        g_menu_append_submenu(menu_model_, names[0].c_str(), G_MENU_MODEL(items));
        g_object_unref(items);
      }
    }
`;
const MENU_FIELDS = `  std::vector<Choice> menu_;
  std::vector<std::string> menu_shown_;
  GMenu* menu_model_ = nullptr;
  GSimpleAction* language_ = nullptr;
`;
const withMenu = (surface: string): string =>
  surface
    .replace('  // A bar that shows the language download: hidden', () => `${MENU_MEMBERS}  // A bar that shows the language download: hidden`)
    .replace('    const bool downloading = download_active();\n', (line) => MENU_REFRESH + line)
    .replace('  std::vector<Dropdown> dropdowns_;\n', (line) => line + MENU_FIELDS);

// The direction of every widget without one of its own follows the active language. Before GTK is initialized it
// takes the system's, and then there is no widget to mirror yet.
const withDirection = (surface: string, rtl: boolean): string =>
  rtl
    ? surface.replace('    ++refreshing_;\n', (line) => `${line}    if (gtk_is_initialized()) gtk_widget_set_default_direction(active_rtl() ? GTK_TEXT_DIR_RTL : GTK_TEXT_DIR_LTR);\n`)
    : surface;

// GTK does not follow the choice of the desktop by itself: the settings portal has it (1 = dark), also inside a snap.
// FORGE_APPEARANCE=light|dark replaces it, for tests.
const THEME = `
void set_dark(bool dark) { g_object_set(gtk_settings_get_default(), "gtk-application-prefer-dark-theme", dark ? TRUE : FALSE, nullptr); }

// The value comes inside one or two variants.
bool is_dark(GVariant* value) {
  GVariant* inner = g_variant_ref(value);
  while (g_variant_is_of_type(inner, G_VARIANT_TYPE_VARIANT)) {
    GVariant* next = g_variant_get_variant(inner);
    g_variant_unref(inner);
    inner = next;
  }
  const bool dark = g_variant_is_of_type(inner, G_VARIANT_TYPE_UINT32) && g_variant_get_uint32(inner) == 1;
  g_variant_unref(inner);
  return dark;
}

void on_setting(GDBusConnection*, const gchar*, const gchar*, const gchar*, const gchar*, GVariant* values, gpointer) {
  const gchar *space = nullptr, *key = nullptr;
  GVariant* value = nullptr;
  g_variant_get(values, "(&s&sv)", &space, &key, &value);
  if (g_str_equal(space, "org.freedesktop.appearance") && g_str_equal(key, "color-scheme")) set_dark(is_dark(value));
  g_variant_unref(value);
}

void follow_theme(GtkApplication* app) {
  if (const char* forced = g_getenv("FORGE_APPEARANCE"); forced && *forced) return set_dark(g_str_equal(forced, "dark"));
  GDBusConnection* bus = g_application_get_dbus_connection(G_APPLICATION(app));
  if (!bus) return;
  constexpr const char *kName = "org.freedesktop.portal.Desktop", *kPath = "/org/freedesktop/portal/desktop", *kSettings = "org.freedesktop.portal.Settings";
  g_dbus_connection_signal_subscribe(bus, kName, kSettings, "SettingChanged", kPath, nullptr, G_DBUS_SIGNAL_FLAGS_NONE, on_setting, nullptr, nullptr);
  // Before the window shows, so that it does not flash; a desktop without a portal answers at once.
  GVariant* answer = g_dbus_connection_call_sync(bus, kName, kPath, kSettings, "Read", g_variant_new("(ss)", "org.freedesktop.appearance", "color-scheme"),
                                                 G_VARIANT_TYPE("(v)"), G_DBUS_CALL_FLAGS_NONE, 500, nullptr, nullptr);
  if (!answer) return;
  GVariant* value = g_variant_get_child_value(answer, 0);
  set_dark(is_dark(value));
  g_variant_unref(value);
  g_variant_unref(answer);
}
`;

// Without dark mode ("forge": { "darkMode": false }): the light theme, whatever the settings of GTK ask.
const LIGHT = 'g_object_set(gtk_settings_get_default(), "gtk-application-prefer-dark-theme", FALSE, nullptr);';

// Escape presses the cancel button of the visible screen.
const KEYS = `
  GtkEventController* keys = gtk_event_controller_key_new();
  g_signal_connect(keys, "key-pressed", G_CALLBACK(on_key), nullptr);
  gtk_widget_add_controller(window, keys);`;

const ON_KEY = `
gboolean on_key(GtkEventControllerKey*, guint keyval, guint, GdkModifierType, gpointer) {
  return keyval == GDK_KEY_Escape && g_surface.press_cancel() ? TRUE : FALSE;
}
`;

const PULSE_BAR = `
gboolean pulse_bar(gpointer bar) {
  gtk_progress_bar_pulse(GTK_PROGRESS_BAR(bar));
  return G_SOURCE_CONTINUE;
}
`;

// The rows of <radio row>: no circle, the picked one filled with the line color of the theme, light or dark.
const ROW_CSS = `checkbutton.forge-row { padding: 4px 8px; border-radius: 6px; border-spacing: 0; }
checkbutton.forge-row > radio, checkbutton.forge-row > check { min-width: 0; min-height: 0; margin: 0; padding: 0; border: none; box-shadow: none; outline: none; opacity: 0; -gtk-icon-size: 0; }
checkbutton.forge-row:checked { background-color: ${GTK_COLORS.line}; }
checkbutton.forge-row:focus-visible { outline: 2px solid alpha(@theme_fg_color, 0.7); outline-offset: -2px; }`;

// What a row holds takes the place of the label of its check button.
const ROW_CHILD = `
void set_row_child(GtkWidget* row, GtkWidget* content) {
#if GTK_CHECK_VERSION(4, 8, 0)
  gtk_check_button_set_child(GTK_CHECK_BUTTON(row), content);
#else
  gtk_widget_set_parent(content, row);  // where GTK 4.6 puts the label of a check button
#endif
}
`;

const hasRows = (node: Node): boolean => node.row === true || node.children.some(hasRows);

// The states that are on or off: the boxes that show them and the controls they enable.
function withFlags(source: string, ir: Ir, appId: string, translated: boolean): string {
  const flags = ir.flags ?? [];
  const texts = savedTexts(ir, ir.root);
  const saved = flags.map((flag, i) => [flag.save, i] as const).filter(([name]) => name !== undefined);
  const plain = saved.filter(([, i]) => !flags[i].choice && !flags[i].number);
  const numbers = saved.flatMap(([name, i]) => (flags[i].number ? [[name, i, flags[i].number!] as const] : []));
  const chosen = saved.flatMap(([name, i]) => (flags[i].choice ? [[name, i, flags[i].choice!.value] as const] : []));
  // Default for what the app opens: mimeapps.list of the person; the program that had each kind gets it back.
  const associating = (ir.flags ?? []).findIndex((flag) => flag.associate);
  const associate = associating < 0 ? '' : `void set_default(bool on) {
  g_autofree gchar* path = g_build_filename(g_get_user_config_dir(), "mimeapps.list", nullptr);
  g_autofree gchar* kept = g_build_filename(g_get_user_config_dir(), "${appId}", "previous.ini", nullptr);
  g_autofree gchar* folder = g_path_get_dirname(kept);
  g_mkdir_with_parents(folder, 0700);
  g_autoptr(GKeyFile) list = g_key_file_new();
  g_autoptr(GKeyFile) previous = g_key_file_new();
  g_key_file_load_from_file(list, path, static_cast<GKeyFileFlags>(G_KEY_FILE_KEEP_COMMENTS | G_KEY_FILE_KEEP_TRANSLATIONS), nullptr);
  g_key_file_load_from_file(previous, kept, G_KEY_FILE_NONE, nullptr);
  for (const char* type : {${mimeTypes(ir).map((type) => `"${type}"`).join(', ')}}) {
    g_autofree gchar* now = g_key_file_get_string(list, "Default Applications", type, nullptr);
    const bool ours = now && g_str_has_prefix(now, "${appId}.desktop");
    if (on) {
      if (now && !ours) g_key_file_set_string(previous, "previous", type, now);
      g_key_file_set_string(list, "Default Applications", type, "${appId}.desktop");
    } else if (ours) {
      g_autofree gchar* before = g_key_file_get_string(previous, "previous", type, nullptr);
      if (before) g_key_file_set_string(list, "Default Applications", type, before);
      else g_key_file_remove_key(list, "Default Applications", type, nullptr);
    }
  }
  g_key_file_save_to_file(list, path, nullptr);
  g_key_file_save_to_file(previous, kept, nullptr);
}

`;
  // At login: a desktop entry in the autostart folder of the person.
  const starting = (ir.flags ?? []).findIndex((flag) => flag.autostart);
  const autostart = starting < 0 ? '' : `void set_autostart(bool on) {
  g_autofree gchar* folder = g_build_filename(g_get_user_config_dir(), "autostart", nullptr);
  g_autofree gchar* path = g_build_filename(folder, "${appId}.desktop", nullptr);
  if (!on) {
    g_unlink(path);
    return;
  }
  const gchar* image = g_getenv("APPIMAGE");  // the file the person has, not where it is mounted
  g_autofree gchar* program = image ? g_strdup(image) : g_file_read_link("/proc/self/exe", nullptr);
  if (!program) return;
  g_autofree gchar* quoted = g_shell_quote(program);
  g_autofree gchar* entry = g_strdup_printf("[Desktop Entry]\\nType=Application\\nName=%s\\nExec=%s\\n", ${cppString(ir.app.displayName ?? ir.app.name)}, quoted);
  g_mkdir_with_parents(folder, 0700);
  g_file_set_contents(path, entry, -1, nullptr);
}

`;
  // Kept in the configuration folder of the person; a value that does not read as on or off is ignored.
  const kept = saved.length + texts.length > 0;
  const stored = !kept ? '' : `${associate}${autostart}gchar* flags_path() { return g_build_filename(g_get_user_config_dir(), "${appId}", "values.ini", nullptr); }

void load_flags() {
  g_autofree gchar* path = flags_path();
  g_autoptr(GKeyFile) file = g_key_file_new();
  if (!g_key_file_load_from_file(file, path, G_KEY_FILE_NONE, nullptr)) return;
  const std::pair<const char*, int> kept[] = {${plain.map(([name, i]) => `{"${name}", ${i}}`).join(', ')}};
  for (const auto& entry : kept) {
    g_autoptr(GError) error = nullptr;
    const gboolean on = g_key_file_get_boolean(file, "values", entry.first, &error);
    if (!error) g_flags[entry.second] = on;
  }
${chosen.map(([name, i, value]) => `  if (g_autofree gchar* value = g_key_file_get_string(file, "values", "${name}", nullptr); g_strcmp0(value, "${value}") == 0) choose_flag(${i});\n`).join('')}${numbers.map(([name, i, range]) => `  if (const int value = g_key_file_get_integer(file, "values", "${name}", nullptr); value >= ${range.min} && value <= ${range.max} && g_key_file_has_key(file, "values", "${name}", nullptr)) g_number[${i}] = value;\n`).join('')}${loadTexts(texts)}}

void save_flags() {
  g_autofree gchar* path = flags_path();
  g_autofree gchar* folder = g_path_get_dirname(path);
  g_mkdir_with_parents(folder, 0700);
  g_autoptr(GKeyFile) file = g_key_file_new();
  g_key_file_load_from_file(file, path, G_KEY_FILE_NONE, nullptr);
${plain.map(([name, i]) => `  g_key_file_set_boolean(file, "values", "${name}", g_flags[${i}]);\n`).join('')}${chosen.map(([name, i, value]) => `  if (g_flags[${i}]) g_key_file_set_string(file, "values", "${name}", "${value}");\n`).join('')}${numbers.map(([name, i]) => `  g_key_file_set_integer(file, "values", "${name}", static_cast<int>(g_number[${i}]));\n`).join('')}${saveTexts(texts)}  g_key_file_save_to_file(file, path, nullptr);
${starting < 0 ? '' : `  set_autostart(g_flags[${starting}]);\n`}${associating < 0 ? '' : `  set_default(g_flags[${associating}]);\n`}}

`;
  // not() and all of several: nothing changes them, so they are worked out before anything reads them.
  const derived = flags.map((flag, i) => {
    if (!flag.derived) return '';
    const of = (flag.derived.op === 'not' ? [flag.derived.of] : flag.derived.of).map((id) => `g_flags[${flagIndex(ir, id)}]`);
    return `  g_flags[${i}] = ${flag.derived.op === 'not' ? `!${of[0]}` : of.join(' && ')};\n`;
  }).join('');
  // <select group>: the items of each list and the flags they turn on.
  const picks = hasPickList(ir.root);
  const pickSync = !picks ? '' : `  for (const auto& pick : g_picks) {
    guint selected = GTK_INVALID_LIST_POSITION;
    for (std::size_t i = 0; i < pick.second.size(); ++i)
      if (g_flags[pick.second[i]]) selected = static_cast<guint>(i);
    gtk_drop_down_set_selected(GTK_DROP_DOWN(pick.first), selected);
  }
`;
  const onPick = !picks ? '' : `void on_pick(GObject* list, GParamSpec*, gpointer) {
${translated ? '  if (g_surface.refreshing()) return;  // its texts are being written again\n' : ''}  const guint selected = gtk_drop_down_get_selected(GTK_DROP_DOWN(list));
  int flag = -1;
  for (const auto& pick : g_picks)
    if (pick.first == GTK_WIDGET(list) && selected < pick.second.size()) flag = pick.second[selected];
  if (flag < 0 || g_flags[flag]) return;  // sync_flags() set it
  choose_flag(flag);
  sync_flags();${saved.length === 0 ? '' : '\n  save_flags();'}
}

`;
  const marks = source.includes('g_marks.push_back');
  const usable = source.includes('g_usable.push_back');
  // The mark of a menu item: what using a check box or a radio does.
  const onMark = !marks ? '' : `void on_mark(GSimpleAction*, GVariant*, gpointer data) {
  const int flag = GPOINTER_TO_INT(data);
${hasChoices(ir) ? `  if (g_choice[flag] != 0) {
    if (g_flags[flag]) return;  // picked already
    choose_flag(flag);
  } else {
    g_flags[flag] = !g_flags[flag];
  }
` : '  g_flags[flag] = !g_flags[flag];\n'}  sync_flags();${saved.length === 0 ? '' : '\n  save_flags();'}
}

`;
  const actionLists = [marks && 'g_marks', usable && 'g_usable'].filter(Boolean);
  const actionSync = `${marks ? '  for (const auto& item : g_marks) g_simple_action_set_state(item.first, g_variant_new_boolean(g_flags[item.second]));\n' : ''}${usable ? '  for (const auto& item : g_usable) g_simple_action_set_enabled(item.first, g_flags[item.second]);\n' : ''}`;
  const globals = `bool g_flags[${Math.max(flags.length, 1)}] = {${flags.map((flag) => flag.initial).join(', ')}};
std::vector<std::pair<GtkWidget*, int>> g_checks, g_enabled${shows(ir.root) ? ', g_visible' : ''};
${picks ? 'std::vector<std::pair<GtkWidget*, std::vector<int>>> g_picks;\n' : ''}${actionLists.length > 0 ? `std::vector<std::pair<GSimpleAction*, int>> ${actionLists.join(', ')};\n` : ''}
${textGlobals(texts, translated)}${choiceTable(ir)}${numberTables(ir)}${hasNumbers(ir) ? 'std::vector<std::pair<GtkWidget*, int>> g_number_fields;\n\n' : ''}void sync_flags() {
${programFlagLines(ir).map((line) => `  ${line}\n`).join('')}${derived}  for (const auto& box : g_checks) gtk_check_button_set_active(GTK_CHECK_BUTTON(box.first), g_flags[box.second]);
  for (const auto& control : g_enabled) gtk_widget_set_sensitive(control.first, g_flags[control.second]);
${hasNumbers(ir) ? `  for (const auto& field : g_number_fields) {
    if (gtk_widget_get_state_flags(field.first) & GTK_STATE_FLAG_FOCUS_WITHIN) continue;  // being typed in
    long typed = 0;  // a field that is right, or marked wrong, is left as it is
    if (g_flags[field.second] || (read_number(gtk_editable_get_text(GTK_EDITABLE(field.first)), field.second, &typed) && typed == g_number[field.second])) continue;
    gtk_editable_set_text(GTK_EDITABLE(field.first), std::to_string(g_number[field.second]).c_str());
  }
` : ''}${shows(ir.root) ? '  for (const auto& control : g_visible) gtk_widget_set_visible(control.first, g_flags[control.second]);\n' : ''}${pickSync}${actionSync}${texts.length > 0 ? '  show_texts();\n' : ''}}

${stored}${hasNumbers(ir) ? `// What is typed is kept while it is a number of the range; leaving the field with anything else says so.
void on_number(GtkEditable* field, gpointer data) {
  const int flag = GPOINTER_TO_INT(data);
${flags.some((flag) => flag.unsaved) ? '  // What is being typed counts as unsaved. Only then: a field being set by the program is not to be set again.\n  if (gtk_widget_get_state_flags(GTK_WIDGET(field)) & GTK_STATE_FLAG_FOCUS_WITHIN) sync_flags();\n' : ''}  long typed = 0;
  if (!g_flags[flag] || !read_number(gtk_editable_get_text(field), flag, &typed)) return;
  g_flags[flag] = false;  // only the message goes: a part of a number is not taken
  sync_flags();
}

void take_number(GtkWidget* field, int flag) {
  long typed = 0;
  const bool good = read_number(gtk_editable_get_text(GTK_EDITABLE(field)), flag, &typed);
  g_flags[flag] = !good;
  if (!good || typed == g_number[flag]) {
    sync_flags();
    return;
  }
  g_number[flag] = typed;
  sync_flags();${saved.length === 0 ? '' : '\n  save_flags();'}
}

void on_number_left(GtkEventControllerFocus* focus, gpointer data) {
  take_number(gtk_event_controller_get_widget(GTK_EVENT_CONTROLLER(focus)), GPOINTER_TO_INT(data));
}

void on_number_entered(GtkEntry* field, gpointer data) {
  take_number(GTK_WIDGET(field), GPOINTER_TO_INT(data));
}

` : ''}[[maybe_unused]] void on_toggle(GtkCheckButton* box, gpointer data) {  // a window may only follow flags
  const bool active = gtk_check_button_get_active(box);
${hasChoices(ir) ? `  const int flag = GPOINTER_TO_INT(data);
  if (g_choice[flag] != 0) {
    if (!active || g_flags[flag]) return;  // the radio that went off, or sync_flags() set it
    choose_flag(flag);
  } else {
    if (g_flags[flag] == active) return;  // sync_flags() set it
    g_flags[flag] = active;
  }
` : `  if (g_flags[GPOINTER_TO_INT(data)] == active) return;  // sync_flags() set it
  g_flags[GPOINTER_TO_INT(data)] = active;
`}  sync_flags();${saved.length === 0 ? '' : '\n  save_flags();'}
}

${onPick}${onMark}`;
  // Apps with language packs: a box's label is rendered again like any other text.
  const labelled = source
    .replace(/(enum class Kind \{[^}]*Window) \};/, '$1, Check };')
    .replace(/^( +)case Kind::Window: /m, (line, indent: string) => `${indent}case Kind::Check: gtk_check_button_set_label(GTK_CHECK_BUTTON(bound.object), value.c_str()); break;\n${line}`);
  const at = labelled.indexOf('void activate(');
  return `${labelled.slice(0, at)}${labelled.slice(at).replace('  gtk_window_present(GTK_WINDOW(window));', `  ${kept ? 'load_flags();\n  ' : ''}sync_flags();\n  gtk_window_present(GTK_WINDOW(window));`)}`
    .replace('void activate(', () => `${globals}void activate(`)
    .replace('#include "forge_app.hpp"\n', `#include "forge_app.hpp"\n${starting < 0 ? '' : '#include <glib/gstdio.h>\n'}${hasNumbers(ir) || texts.length > 0 ? '#include <string>\n' : ''}#include <utility>\n#include <vector>\n`);
}

// <input lines>: the text views follow their states both ways. What one reports while the program writes it is not
// typed, and the same goes for the entries of an app that has both.
function withAreas(source: string, ir: Ir, translated: boolean): string {
  if (!source.includes('g_surface.add_area(')) return source;
  const helpers = `
${WRITING}
std::string area_text(GtkTextBuffer* buffer) {
  GtkTextIter start, end;
  gtk_text_buffer_get_bounds(buffer, &start, &end);
  g_autofree gchar* text = gtk_text_buffer_get_text(buffer, &start, &end, FALSE);
  return text;
}

void set_area(GtkWidget* area, const char* value) {
  GtkTextBuffer* buffer = gtk_text_view_get_buffer(GTK_TEXT_VIEW(area));
  if (area_text(buffer) == value) return;  // what was typed there: the cursor stays
  g_writing = true;
  gtk_text_buffer_set_text(buffer, value, -1);
  g_writing = false;
}

// As high as \`lines\` lines of the font it is drawn with, plus its margins.
void set_lines(GtkWidget* field, GtkWidget* area, int lines) {
  g_autoptr(PangoLayout) layout = gtk_widget_create_pango_layout(area, "X");
  int line = 0;
  pango_layout_get_pixel_size(layout, nullptr, &line);
  gtk_scrolled_window_set_min_content_height(GTK_SCROLLED_WINDOW(field), lines * line + ${2 * AREA_MARGIN});
}
`;
  let out = source
    .replace('\nclass GtkSurface ', (line) => `${helpers}${line}`)
    .replace(/class GtkSurface : public Surface \{\n public:\n/, (head) => `${head}  void add_area(StateId id, GtkWidget* area) { areas_.push_back({id, area}); }\n  std::vector<std::pair<StateId, GtkWidget*>> areas_;\n`);
  out = translated
    ? out.replace('    --refreshing_;\n', (line) => `    for (const auto& area : areas_) {
      const std::size_t index = static_cast<std::size_t>(area.first);
      if (index < states_.size()) set_area(area.second, render(states_[index]).c_str());
    }
${line}`)
    : out.replace('  void set_state(StateId id, const char* text) override {\n', (line) => `${line}    for (const auto& area : areas_) {
      if (area.first == id) set_area(area.second, text);
    }\n`);
  const typed = translated
    ? `  if (g_writing || g_surface.refreshing()) return;
  const int state = GPOINTER_TO_INT(data);
  g_area_typed[state] = area_text(buffer);
  g_surface.set_state(static_cast<StateId>(state), Text(g_area_typed[state].c_str()));`
    : `  if (g_writing) return;
  const std::string typed = area_text(buffer);
  g_surface.set_state(static_cast<StateId>(GPOINTER_TO_INT(data)), typed.c_str());`;
  return guardWrites(out)
    .replace('void activate(', () => `${translated ? `std::string g_area_typed[${ir.states.length}];  // a Text points at what was typed\n\n` : ''}void on_area_typed(GtkTextBuffer* buffer, gpointer data) {\n${typed}\n}\n\nvoid activate(`)
    .replace('#include "forge_app.hpp"\n', (line) => `${line}#include <string>\n#include <utility>\n#include <vector>\n`);
}

// <input> and <group title>: the fields follow their states both ways, and translated titles follow the language.
function withFields(source: string, ir: Ir, translated: boolean): string {
  let out = source;
  if (out.includes('g_surface.bind_text(Kind::Group, ')) {
    out = out
      .replace(/(enum class Kind \{[^}]*Window[^}]*?) \};/, '$1, Group };')
      .replace(/^( +)case Kind::Window: /m, (line, indent: string) => `${indent}case Kind::Group: gtk_frame_set_label(GTK_FRAME(bound.object), value.c_str()); break;\n${line}`);
  }
  if (!out.includes('g_surface.add_field(')) return out;
  const set = 'if (g_strcmp0(gtk_editable_get_text(GTK_EDITABLE(field.second)), value) != 0) gtk_editable_set_text(GTK_EDITABLE(field.second), value);';
  out = out.replace(/class GtkSurface : public Surface \{\n public:\n/, (head) => `${head}  void add_field(StateId id, GtkWidget* field) { fields_.push_back({id, field}); }\n  std::vector<std::pair<StateId, GtkWidget*>> fields_;\n`);
  out = translated
    ? out.replace('    --refreshing_;\n', `    for (const auto& field : fields_) {
      const std::size_t index = static_cast<std::size_t>(field.first);
      if (index >= states_.size()) continue;
      const std::string rendered = render(states_[index]);
      const char* value = rendered.c_str();
      ${set}
    }
    --refreshing_;\n`)
    : out.replace('  void set_state(StateId id, const char* text) override {\n', (line) => `${line}    for (const auto& field : fields_) {
      if (field.first != id) continue;
      const char* value = text;
      ${set}
    }\n`);
  const typed = translated
    ? `  if (g_surface.refreshing()) return;
  const int state = GPOINTER_TO_INT(data);
  g_typed[state] = gtk_editable_get_text(field);
  g_surface.set_state(static_cast<StateId>(state), Text(g_typed[state].c_str()));`
    : '  g_surface.set_state(static_cast<StateId>(GPOINTER_TO_INT(data)), gtk_editable_get_text(field));';
  return out
    .replace('void activate(', `${translated ? `std::string g_typed[${ir.states.length}];  // a Text points at what was typed\n\n` : ''}void on_typed(GtkEditable* field, gpointer data) {\n${typed}\n}\n\nvoid activate(`)
    .replace('#include "forge_app.hpp"\n', '#include "forge_app.hpp"\n#include <string>\n#include <utility>\n#include <vector>\n');
}

// `quitKey`: forge's own Ctrl+Q, which an app whose menu bar uses those keys does not get, in any of its windows.
export function generateLinuxUi(whole: Ir, appId: string, i18n?: I18nGenOptions, screens = false, quitKey = !takesCtrlQ(whole.root)): string {
  // The program does not run in the screens of setup, whose window is gone when the app opens.
  const ir = screens && whole.program ? { ...whole, flags: whole.flags?.map((flag) => ({ ...flag, program: undefined })) } : whole;
  const { root } = ir;
  if (hasLanguageList(root) && (!i18n || i18n.packs.length === 0)) throw new Error('<select language> needs at least one language pack');
  const translated = i18n !== undefined && i18n.packs.length > 0;
  const menu = translated && i18n.menu;
  checkProgressSources(root, translated);
  const layout = layoutOf(root, languageChoices(i18n));
  const rootWidth = layout.width ?? DEFAULT_WIDTH;
  const rootHeight = layout.height ?? DEFAULT_HEIGHT;
  const steps = stepIds(ir).length > 0;
  const firstStep = layout.children.find((child) => child.role === 'steps')?.children[0]?.step;
  const width = firstStep?.width ?? rootWidth;
  const height = firstStep?.height ?? rootHeight;
  const hasCancel = JSON.stringify(ir.root).includes('"cancel":true');
  const dark = ir.app.darkMode !== false;
  const emitter = new Emitter(ir, translated, hasRtlPack(i18n));
  emitter.windowSize = [rootWidth, rootHeight];
  emitter.steps = steps;
  emitter.framed = hasVariants(layout);
  const rows = hasRows(root);
  if (rows) emitter.css.push(ROW_CSS);
  if (JSON.stringify(ir.root).includes('"kind":"table"')) emitter.css.push(TABLE_CSS);
  emitter.node(layout, undefined, undefined, true);
  if (layout.menubar) {
    emitter.menus.bar(layout.menubar);
    // Measured after the texts are in, at the end.
    emitter.late.push(
      'const int bar_height = menubar_height(bar);',
      `gtk_window_set_default_size(GTK_WINDOW(window), ${width}, ${height} + bar_height);`,
      ...(steps ? [] : [`gtk_widget_set_size_request(window, ${width}, ${height} + bar_height);`]),
    );
  }
  if (layout.tray) {
    const model = emitter.menus.tray(layout.tray.entries);
    const { closeToTray } = layout.tray;
    const keeps = closeToTray === undefined ? 'nullptr' : closeToTray === true ? '[] { return true; }' : `[] { return g_flags[${flagIndex(ir, closeToTray)}]; }`;
    emitter.late.push(`forge_tray::add(app, window, ${model}, ${cppString(appId)}, ${cppString(ir.app.displayName ?? ir.app.name)}, kTrayPixels, kTraySize, ${keeps});`);
  }
  const cases = emitter.handlers
    .map((handler, tag) => (handler === undefined ? '' : `    case ${tag}:\n      action_${handler}(g_surface);\n      break;\n`))
    .join('');
  const menuItems = `
  g_surface.add_menu_language("", Text::tr("Auto (system language)"));${languageChoices(i18n).map(([value, name]) => `\n  g_surface.add_menu_language(${cppString(value)}, Text(${cppString(name)}));`).join('')}
  g_surface.show_menu(app, window);`;
  const listed = (surface: string): string => (hasPickList(root) ? withOptions(surface) : surface);
  const title = root.title;
  const windowTitle =
    translated && title !== undefined && title.kind !== 'literal' && !hasStepTitles(ir)
      ? `g_surface.bind_text(Kind::Window, window, ${textExpr(ir, title)});`
      : `gtk_window_set_title(GTK_WINDOW(window), ${cppString(title ? textOf(title) : (ir.app.displayName ?? ir.app.name))});`;
  // A stored text starts in g_text, and what is stored is read over it: set_state() here would store the initial value.
  const texts = new Set(savedTexts(ir, root).map((state) => state.id));
  const initialStates = translated ? ir.states.filter((state) => !texts.has(state.id)).map((state) => `  g_surface.set_state(StateId::${state.id}, ${textExpr(ir, state.initial)});\n`).join('') : '';
  const css = emitter.css.length === 0 ? '' : `
  static const char* const css = R"css(
${emitter.css.join('\n')}
)css";
  GtkCssProvider* provider = gtk_css_provider_new();
#if GTK_CHECK_VERSION(4, 12, 0)
  gtk_css_provider_load_from_string(provider, css);
#else
  gtk_css_provider_load_from_data(provider, css, -1);
#endif
  gtk_style_context_add_provider_for_display(gdk_display_get_default(), GTK_STYLE_PROVIDER(provider),
                                             GTK_STYLE_PROVIDER_PRIORITY_APPLICATION);
  g_object_unref(provider);
`;
  const ui = withStepMembers(`// Generated by forge. Do not edit.
#include <gtk/gtk.h>

${translated ? '#include <string>\n' : ''}#include <vector>

#include "forge_app.hpp"

using namespace forge_app;

namespace {

${translated ? withMnemonics(withDirection(listed(menu ? withMenu(I18N_SURFACE) : I18N_SURFACE), emitter.rtl), hasMnemonics(ir.messages)) : PLAIN_SURFACE}
GtkSurface g_surface;

void on_click(GtkButton*, gpointer data) {
  switch (GPOINTER_TO_INT(data)) {
${cases}  }
}
${hasCancel ? ON_KEY : ''}${emitter.pulses ? PULSE_BAR : ''}${translated && hasLanguageList(root) ? LANGUAGE_SELECTED : ''}${dark ? THEME : ''}${rows ? ROW_CHILD : ''}
void on_quit(GSimpleAction*, GVariant*, gpointer app) { g_application_quit(G_APPLICATION(app)); }

void activate(GtkApplication* app, gpointer) {
  ${dark ? 'follow_theme(app);' : LIGHT}
  GSimpleAction* quit = g_simple_action_new("quit", nullptr);
  g_signal_connect(quit, "activate", G_CALLBACK(on_quit), app);
  g_action_map_add_action(G_ACTION_MAP(app), G_ACTION(quit));
  g_object_unref(quit);
${quitKey ? '  static const char* const quit_accels[] = {"<Control>q", nullptr};\n  gtk_application_set_accels_for_action(app, "app.quit", quit_accels);\n' : ''}${css}
  GtkWidget* window = gtk_application_window_new(app);
  ${windowTitle}
  gtk_window_set_default_size(GTK_WINDOW(window), ${width}, ${height});
${steps ? '  gtk_window_set_resizable(GTK_WINDOW(window), FALSE);' : `  gtk_widget_set_size_request(window, ${width}, ${height});`}

${emitter.lines.join('\n')}
${menu ? menuItems : ''}${translated ? '\n  g_surface.refresh_all();' : ''}${emitter.late.map((line) => `\n  ${line}`).join('')}${steps ? '\n  g_surface.start_steps(window);' : ''}${hasCancel ? KEYS : ''}
  gtk_window_present(GTK_WINDOW(window));
}

}  // namespace

int forge_app::run_ui(int argc, char** argv) {
  (void)argc;
${translated ? `  // A cached language pack is applied before the window exists, so there is no flash of English.
  set_refresh_hook([] { g_surface.refresh_all(); });
  start_gui_language();
${initialStates}` : ''}  GtkApplication* app = gtk_application_new(${cppString(appId)}, G_APPLICATION_DEFAULT_FLAGS);
  g_signal_connect(app, "activate", G_CALLBACK(activate), nullptr);
  // The command line was already handled by forge: GTK gets only the program name.
  const int status = g_application_run(G_APPLICATION(app), 1, argv);
  g_object_unref(app);
  return status;
}
`, ir, 'linux');
  const framed = emitter.variantLines.length === 0 ? ui : withVariants(ui, emitter, width, height);
  const flagged = withAreas(withFields(ir.flags || texts.size > 0 ? withFlags(framed, ir, appId, translated) : framed, ir, translated), ir, translated);
  const stored = withChoosers(withTexts(flagged, ir, translated), ir, translated);
  const menued = withMenus(withTables(stored, translated), ir, layout.menubar?.length ?? 0);
  const programmed = withProgram(menued, ir, translated, ir.flags !== undefined || texts.size > 0, texts.size > 0);
  const trayed = layout.tray ? withTray(programmed) : programmed;
  const source = screens ? asSetupScreens(trayed, ir, 'linux', appId, translated) : trayed;
  const windowed = endingWithMain(withWindowMembers(source, ir, 'linux'), ir, 'linux');
  return ir.icons ? windowed.replace('#include "forge_app.hpp"\n', '#include "forge_app.hpp"\n#include "forge_icons.hpp"\n#include "icon_linux.hpp"\n') : windowed;
}

// What the program of the app gives this window (see program.ts), and the conditions its actions ask it about.
function withProgram(source: string, ir: Ir, translated: boolean, flagged: boolean, stored: boolean): string {
  let out = source;
  const asked = conditions(ir);
  if (ir.flags?.some((flag) => asked.has(flag.id))) {
    out = out
      .replace(/class GtkSurface : public Surface \{\n public:\n/, (head) => `${head}  bool is_on(FlagId id) override;\n`)
      .replace('void activate(', () => `bool GtkSurface::is_on(FlagId id) { ${isOnBody(ir)} }\n\nvoid activate(`);
  }
  const texts = programTexts(ir, ir.root);
  const listed = out.includes('void refresh_listings()');
  if (!listed && texts.length === 0 && programFlagLines(ir).length === 0) return out;
  // Stored texts have a way to be set without drawing, and sync_flags() then draws them all.
  const drawn = stored ? 'hold' : 'keep';
  if (translated && texts.length > 0 && !stored) {
    out = out.replace('  void set_state(StateId id, const Text& text) override {\n', (line) => `  // For the next refresh_all().
  void keep(StateId id, const Text& text) {
    const std::size_t index = static_cast<std::size_t>(id);
    if (states_.size() <= index) states_.resize(index + 1);
    states_[index] = text;
  }
${line}`);
  }
  const lines = [
    ...(listed ? ['refresh_listings();'] : []),
    ...texts.map((id) => (translated ? `g_surface.${drawn}(StateId::${id}, Text(program_text(StateId::${id})));` : `g_surface.set_state(StateId::${id}, program_text(StateId::${id}));`)),
    ...(translated && texts.length > 0 && !stored ? ['g_surface.refresh_all();'] : []),
    ...(flagged ? ['sync_flags();'] : []),
  ];
  return out
    .replace('void activate(', () => `void from_program() {\n${lines.map((line) => `  ${line}`).join('\n')}\n}\n\nvoid activate(`)
    .replace('  gtk_window_present(GTK_WINDOW(window));', (line) => `  forge::add_hook(from_program);\n${line}`);
}

// <tray>: the runtime, the icon's pixels, and one window however often the app is opened.
const withTray = (source: string): string => source
  .replace('#include "forge_app.hpp"\n', '#include "forge_app.hpp"\n#include "forge_tray_icon.hpp"\n#include "tray_linux.hpp"\n')
  .replace('void activate(GtkApplication* app, gpointer) {\n', 'void activate(GtkApplication* app, gpointer) {\n  if (forge_tray::g_tray.window) {\n    forge_tray::show_window();\n    return;\n  }\n');

// What @media measures is the size of the window's content (not the screen): the root widget's allocation.
const WINDOW_RESIZE = `
// @media: apply() sets what the variants change for a window of w by h; a change of the window size runs it again.
std::function<void(int, int)> g_apply;
int g_applied_w = -1;
int g_applied_h = -1;

void window_resized(GtkWidget* window) {
  GtkWidget* content = gtk_window_get_child(GTK_WINDOW(window));
  int w = content ? gtk_widget_get_width(content) : 0;
  int h = content ? gtk_widget_get_height(content) : 0;
  if (w <= 0 || h <= 0) gtk_window_get_default_size(GTK_WINDOW(window), &w, &h);
  if (!g_apply || (w == g_applied_w && h == g_applied_h)) return;
  g_applied_w = w;
  g_applied_h = h;
  g_apply(w, h);
}

void on_default_size(GObject* window, GParamSpec*, gpointer) { window_resized(GTK_WIDGET(window)); }

gboolean resized_later(gpointer window) {
  window_resized(GTK_WIDGET(window));
  return G_SOURCE_REMOVE;
}

// The default size does not always follow a resize by the user: the surface reports every layout.
void on_surface_layout(GdkSurface*, int, int, gpointer window) { g_idle_add(resized_later, window); }

void on_realize(GtkWidget* window, gpointer) {
  g_signal_connect(gtk_native_get_surface(GTK_NATIVE(window)), "layout", G_CALLBACK(on_surface_layout), window);
}
`;

function withVariants(source: string, emitter: Emitter, width: number, height: number): string {
  const apply = `  g_apply = [=](int w, int h) {
    (void)w;
    (void)h;
${emitter.variantLines.join('\n')}
  };
  g_signal_connect(window, "notify::default-width", G_CALLBACK(on_default_size), nullptr);
  g_signal_connect(window, "notify::default-height", G_CALLBACK(on_default_size), nullptr);
  g_signal_connect(window, "realize", G_CALLBACK(on_realize), nullptr);
  g_applied_w = ${width};
  g_applied_h = ${height};
  g_apply(${width}, ${height});
`;
  return source
    .replace('#include <gtk/gtk.h>\n\n', '#include <gtk/gtk.h>\n\n#include <functional>\n')
    .replace('GtkSurface g_surface;\n', `GtkSurface g_surface;\n${WINDOW_RESIZE}`)
    .replace('  gtk_window_present(GTK_WINDOW(window));', `${apply}  gtk_window_present(GTK_WINDOW(window));`);
}

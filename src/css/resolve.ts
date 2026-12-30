import type { Loc, Rule, Selector, StyleValue } from './parse.ts';
import { PHYSICAL_UNSET, isPadding, paddingSides } from './logical.ts';
import { PROPERTIES } from './properties.ts';
import type { ElementKind } from './properties.ts';
import type { MediaQuery, Variant } from '../ir/types.ts';

export type Style = Record<string, StyleValue>;
export type ElementRef = { classes: string[]; id?: string };

const mediaOf = (rule: Rule): MediaQuery | undefined => {
  const condition = (rule.conditions ?? []).find((c) => c.kind === 'media');
  return condition?.kind === 'media' ? condition.query : undefined;
};

export function resolveStyle(
  kind: ElementKind,
  element: ElementRef,
  rules: Rule[],
  file: string,
): { style: Style; variants: Variant[]; errors: string[] } {
  const matched: { rule: Rule; specificity: number }[] = [];
  for (const rule of rules) {
    const specificity = Math.max(-1, ...rule.selectors.map((sel) => specificityIfMatching(sel, kind, element)));
    if (specificity >= 0) matched.push({ rule, specificity });
  }
  matched.sort((a, b) => a.specificity - b.specificity || a.rule.order - b.rule.order);
  const style: Style = {};
  const errors: { loc: Loc; message: string }[] = [];
  const fail = (loc: Loc, message: string) => errors.push({ loc, message: `${loc[2] ?? file}:${loc[0]}:${loc[1]}: ${message}` });
  // The last place in the cascade where a rule outside @media sets each property: it beats every @media rule before it.
  const lastBase: Record<string, number> = {};
  // Padding is followed per direction and physical side, so that logical and physical declarations compete.
  const sideKey = (rtl: boolean, side: number) => `${rtl}:${side}`;
  matched.forEach(({ rule }, index) => {
    if (mediaOf(rule) !== undefined) return;
    for (const decl of rule.declarations) {
      if (!isPadding(decl.property)) lastBase[decl.property] = index;
      else for (const rtl of [false, true]) for (const [side] of paddingSides(decl.property, decl.value, rtl)) lastBase[sideKey(rtl, side)] = index;
    }
  });
  const found: { query: MediaQuery; style: Style; padding: number[][] }[] = [];
  const base = [[0, 0, 0, 0], [0, 0, 0, 0]];  // left-to-right, right-to-left
  matched.forEach(({ rule }, index) => {
    const query = mediaOf(rule);
    const variantStyle: Style = {};
    const variantPadding = [0, 1].map(() => Array<number>(4).fill(PHYSICAL_UNSET));
    for (const decl of rule.declarations) {
      if (kind === 'step' && (decl.property === 'width' || decl.property === 'height')) {
        fail(decl.loc, `"${decl.property}" cannot be set on <step>: the size of a step comes from its width and height attributes`);
        continue;
      }
      if (!PROPERTIES[decl.property].kinds.includes(kind)) {
        fail(decl.loc, `"${decl.property}" is not supported on <${kind}> in v1`);
        continue;
      }
      const sides = isPadding(decl.property) ? [false, true].map((rtl) => paddingSides(decl.property, decl.value, rtl)) : undefined;
      if (query === undefined) {
        if (sides === undefined) style[camelCase(decl.property)] = decl.value;
        else {
          style.padding ??= [];  // keeps its place among the other properties
          sides.forEach((set, direction) => set.forEach(([side, value]) => (base[direction][side] = value)));
        }
      } else if (kind === 'window' && (decl.property === 'width' || decl.property === 'height')) {
        fail(decl.loc, `"${decl.property}" on <window> cannot change with @media: the window size is what @media measures`);
      } else if (sides === undefined) {
        if ((lastBase[decl.property] ?? -1) < index) variantStyle[camelCase(decl.property)] = decl.value;
      } else {
        sides.forEach((set, direction) => set.forEach(([side, value]) => {
          if ((lastBase[sideKey(direction === 1, side)] ?? -1) >= index) return;
          variantPadding[direction][side] = value;
          variantStyle.padding ??= [];
        }));
      }
    }
    if (query === undefined || Object.keys(variantStyle).length === 0) return;
    const last = found.at(-1);
    if (last && JSON.stringify(last.query) === JSON.stringify(query)) {
      Object.assign(last.style, variantStyle);
      variantPadding.forEach((sides, direction) => sides.forEach((value, side) => {
        if (value !== PHYSICAL_UNSET) last.padding[direction][side] = value;
      }));
    } else found.push({ query, style: variantStyle, padding: variantPadding });
  });
  if (style.padding !== undefined) setPadding(style, base);
  const variants: Variant[] = found.map(({ query, style, padding }) => {
    if (style.padding !== undefined) setPadding(style, padding);
    return { query, style };
  });
  return { style, variants, errors: errors.sort((a, b) => a.loc[0] - b.loc[0] || a.loc[1] - b.loc[1]).map((e) => e.message) };
}

// `padding` is the left-to-right one; `paddingRtl` exists only when the right-to-left window differs.
function setPadding(style: Style, [ltr, rtl]: number[][]): void {
  style.padding = ltr;
  if (rtl.some((value, side) => value !== ltr[side])) style.paddingRtl = rtl;
}

/** Specificity (id 2 > class 1 > type 0) when the selector matches, otherwise -1. */
function specificityIfMatching(sel: Selector, kind: ElementKind, element: ElementRef): number {
  if (sel.kind === 'id') return element.id === sel.name ? 2 : -1;
  if (sel.kind === 'class') return element.classes.includes(sel.name) ? 1 : -1;
  return sel.name === kind ? 0 : -1;
}

function camelCase(property: string): string {
  return property.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

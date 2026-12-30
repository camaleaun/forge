// What the window of a Windows app uses. The runtime compiles only that: the generated CMakeLists.txt defines every
// FORGE_HAS_<FEATURE> as 0 or 1 for the whole program (a source compiled without them has everything).
import type { Ir } from '../ir/types.ts';
import { hasRtlPack } from './i18n-options.ts';
import type { I18nGenOptions } from './i18n-options.ts';
import { languageChoices, layoutOf } from './layout.ts';
import type { Changes, LayoutNode } from './layout.ts';

export const FEATURES = ['select', 'progress', 'steps', 'menu', 'customButton', 'variants', 'background', 'justify', 'grow', 'wrap', 'link'] as const;
export type Feature = (typeof FEATURES)[number];
export type WindowsFeatures = Record<Feature, boolean>;

// The system draws a button; one with colors or a radius of its own is drawn by forge.
export function isCustomButton(node: LayoutNode): boolean {
  const colored = (set: Changes): boolean => set.color !== undefined || set.background !== undefined || set.radius !== undefined;
  return node.kind === 'button' && (node.link !== undefined || colored(node.paint) || (node.variants ?? []).some((variant) => colored(variant.set)));
}

export function windowsFeatures(ir: Ir, i18n?: I18nGenOptions): WindowsFeatures {
  const translated = i18n !== undefined && i18n.packs.length > 0;
  const nodes: LayoutNode[] = [];
  const visit = (node: LayoutNode): void => {
    nodes.push(node);
    node.children.forEach(visit);
  };
  visit(layoutOf(ir.root, languageChoices(i18n)));
  if (ir.setup && ir.app.install !== false) visit(layoutOf(ir.setup, languageChoices(i18n)));
  const some = (test: (node: LayoutNode) => boolean): boolean => nodes.some(test);
  // What the base style or an @media variant sets.
  const sets = (node: LayoutNode, key: 'background' | 'grow'): boolean => (node.variants ?? []).some((variant) => variant.set[key] !== undefined);
  // In a right-to-left app, what follows the direction of the window is applied as a variant too.
  const directed = (node: LayoutNode): boolean => node.paddingRtl !== undefined || node.paint.textAlign === 'left' || node.paint.textAlign === 'right';
  return {
    select: some((node) => node.kind === 'select'),
    progress: some((node) => node.kind === 'progress'),
    steps: some((node) => node.role === 'step'),
    menu: translated && i18n.menu,
    customButton: some(isCustomButton),
    variants: some((node) => (node.variants ?? []).length > 0 || (hasRtlPack(i18n) && directed(node))),
    background: some((node) => node.paint.background !== undefined || sets(node, 'background')),
    justify: some((node) => node.justify !== 'start'),
    grow: some((node) => node.grow || sets(node, 'grow')),
    wrap: some((node) => node.wrap === true),
    link: some((node) => node.link !== undefined),
  };
}

export function featureDefines(features: WindowsFeatures): string[] {
  return FEATURES.map((feature) => `FORGE_HAS_${feature.replace(/[A-Z]/g, '_$&').toUpperCase()}=${features[feature] ? 1 : 0}`);
}

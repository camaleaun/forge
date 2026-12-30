// Logical and physical padding share one cascade, as in CSS, and which physical side "start" is depends on the
// direction: the cascade is therefore run once per direction, over the sides (0 top, 1 right, 2 bottom, 3 left).
import type { StyleValue } from './parse.ts';

export type Side = [side: number, value: number];
export const PHYSICAL_UNSET = -1;  // a side an @media variant does not set

export const isPadding = (property: string): boolean => property === 'padding' || property.startsWith('padding-');

// The physical sides a padding declaration sets in a window of the given direction.
export function paddingSides(property: string, value: StyleValue, rtl: boolean): Side[] {
  const start = rtl ? 1 : 3;
  const end = rtl ? 3 : 1;
  const [first, second] = Array.isArray(value) ? value : [Number(value), Number(value)];
  switch (property) {
    case 'padding': return (value as number[]).map((side, index): Side => [index, side]);
    case 'padding-inline': return [[start, first], [end, second]];
    case 'padding-block': return [[0, first], [2, second]];
    case 'padding-inline-start': return [[start, first]];
    case 'padding-inline-end': return [[end, first]];
    case 'padding-block-start': return [[0, first]];
    default: return [[2, first]];  // padding-block-end
  }
}

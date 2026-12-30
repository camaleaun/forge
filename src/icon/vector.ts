import { apply, invert, multiply } from './matrix.ts';
import type { Matrix } from './matrix.ts';
import { parseSvg } from './svg.ts';
import type { Paint, Rgba, SvgShape } from './svg.ts';

// An interface icon as the targets draw it, resolved at build time: coordinates are absolute (from the top left corner
// of the viewBox), there are only move, line, cubic and close, and every opacity is inside a color. The app that is
// built carries these numbers, never the SVG.
export type IconStop = { offset: number; color: Rgba };
export type IconPaint =
  | { type: 'color'; color: Rgba }
  | { type: 'current'; alpha: number }
  | { type: 'linear'; x1: number; y1: number; x2: number; y2: number; stops: IconStop[] };
export type IconStroke = { width: number; miter: number; cap: SvgShape['lineCap']; join: SvgShape['lineJoin'] };
export type IconPath = {
  commands: string; // one of M, L, C, Z per command
  points: number[]; // x, y pairs: one for M and L, three for C
  evenodd: boolean;
  paint: IconPaint;
  stroke?: IconStroke;
};
export type IconData = { width: number; height: number; paths: IconPath[] };

const round = (n: number): number => Math.round(n * 1000) / 1000 || 0;

export function iconFromSvg(source: string, file: string): IconData {
  const { viewBox, shapes } = parseSvg(source, { file, strict: true });
  const origin: Matrix = [1, 0, 0, 1, -viewBox.x, -viewBox.y];
  const paths: IconPath[] = [];
  for (const shape of shapes) {
    const matrix = multiply(origin, shape.matrix);
    let commands = '';
    const points: number[] = [];
    const point = (x: number, y: number) => points.push(...apply(matrix, [x, y]).map(round));
    for (const subpath of shape.subpaths) {
      commands += 'M';
      point(...subpath.start);
      for (const segment of subpath.segs) {
        commands += segment[0];
        for (let i = 1; i < segment.length; i += 2) point(segment[i] as number, segment[i + 1] as number);
      }
      if (subpath.closed) commands += 'Z';
    }
    // The app counts the commands of a path in 16 bits; an arc becomes up to four of them.
    if (commands.length > 0xffff) throw new Error(`${file}:1:1: a shape has too many segments (at most 65535)`);
    const add = (paint: Paint, opacity: number, stroke?: IconStroke) => {
      const resolved = resolvePaint(paint, opacity * shape.opacity, shape, matrix);
      if (resolved) paths.push({ commands, points, evenodd: shape.fillRule === 'evenodd', paint: resolved, ...(stroke ? { stroke } : {}) });
    };
    add(shape.fill, shape.fillOpacity);
    if (shape.strokeWidth > 0) {
      const scale = Math.sqrt(Math.abs(shape.matrix[0] * shape.matrix[3] - shape.matrix[1] * shape.matrix[2]));
      add(shape.stroke, shape.strokeOpacity, { width: round(shape.strokeWidth * scale), miter: shape.miterLimit ?? 4, cap: shape.lineCap, join: shape.lineJoin });
    }
  }
  return { width: viewBox.width, height: viewBox.height, paths };
}

const faded = ([r, g, b, a]: Rgba, opacity: number): Rgba => [r, g, b, round(a * opacity)];

// Undefined when the paint draws nothing.
function resolvePaint(paint: Paint, opacity: number, shape: SvgShape, matrix: Matrix): IconPaint | undefined {
  if (opacity <= 0 || paint.type === 'none') return undefined;
  if (paint.type === 'current') return { type: 'current', alpha: round(opacity) };
  const solid = (color: Rgba): IconPaint | undefined => (color[3] * opacity > 0 ? { type: 'color', color: faded(color, opacity) } : undefined);
  if (paint.type === 'color') return solid(paint.color);
  if (paint.type !== 'linear') return undefined; // the strict reading has no radial gradients
  let space = matrix;
  if (paint.units === 'objectBoundingBox') {
    const { x, y, width, height } = shape.bbox;
    if (width <= 0 || height <= 0) return undefined;
    space = multiply(space, [width, 0, 0, height, x, y]);
  }
  if (paint.transform) space = multiply(space, paint.transform);
  const dx = paint.x2 - paint.x1, dy = paint.y2 - paint.y1;
  if ((dx === 0 && dy === 0) || !invert(space)) return solid(paint.stops[paint.stops.length - 1].color);
  // The bands of one color run across the gradient's direction, and a transform may slant them: the end point the
  // targets need is the one on the normal of the transformed band.
  const [x1, y1] = apply(space, [paint.x1, paint.y1]);
  const [x2, y2] = apply(space, [paint.x2, paint.y2]);
  const bandX = space[0] * -dy + space[2] * dx, bandY = space[1] * -dy + space[3] * dx;
  const length = Math.hypot(bandX, bandY);
  const nx = bandY / length, ny = -bandX / length;
  const along = (x2 - x1) * nx + (y2 - y1) * ny;
  return {
    type: 'linear',
    x1: round(x1), y1: round(y1), x2: round(x1 + nx * along), y2: round(y1 + ny * along),
    stops: paint.stops.map((stop) => ({ offset: round(stop.offset), color: faded(stop.color, opacity) })),
  };
}

import type { IconData, IconPaint, IconPath } from '../icon/vector.ts';
import type { Rgba } from '../icon/svg.ts';

// The preview's icon: SVG markup written from the parsed data (numbers, fixed words and colors), so nothing a file
// carries besides its drawing can reach the page.
const rgb = ([r, g, b]: Rgba): string => `rgb(${Number(r)},${Number(g)},${Number(b)})`;

function pathData(path: IconPath): string {
  let next = 0;
  const take = (pairs: number) => path.points.slice(next, (next += pairs * 2)).map(Number).join(' ');
  return [...path.commands]
    .map((command) => (command === 'Z' ? 'Z' : command === 'C' ? `C${take(3)}` : `${command === 'L' ? 'L' : 'M'}${take(1)}`))
    .join('');
}

// `gradients` numbers the gradients of the whole page: ids must not repeat.
export function iconSvg(icon: IconData, attrs: string, [width, height]: [number, number], gradients: { next: number }): string {
  const defs: string[] = [];
  const paint = (name: 'fill' | 'stroke', value: IconPaint): string => {
    if (value.type === 'current') return `${name}="currentColor"${value.alpha < 1 ? ` ${name}-opacity="${Number(value.alpha)}"` : ''}`;
    if (value.type === 'color') return `${name}="${rgb(value.color)}"${value.color[3] < 1 ? ` ${name}-opacity="${Number(value.color[3])}"` : ''}`;
    const id = `forge-gradient-${gradients.next++}`;
    const stops = value.stops.map((stop) => `<stop offset="${Number(stop.offset)}" stop-color="${rgb(stop.color)}"${stop.color[3] < 1 ? ` stop-opacity="${Number(stop.color[3])}"` : ''}/>`).join('');
    defs.push(`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${Number(value.x1)}" y1="${Number(value.y1)}" x2="${Number(value.x2)}" y2="${Number(value.y2)}">${stops}</linearGradient>`);
    return `${name}="url(#${id})"`;
  };
  const paths = icon.paths.map((path) => {
    const { stroke } = path;
    const drawn = stroke
      ? `fill="none" ${paint('stroke', path.paint)} stroke-width="${Number(stroke.width)}" stroke-linecap="${stroke.cap}" stroke-linejoin="${stroke.join}" stroke-miterlimit="${Number(stroke.miter)}"`
      : `${paint('fill', path.paint)}${path.evenodd ? ' fill-rule="evenodd"' : ''}`;
    return `<path d="${pathData(path)}" ${drawn}/>`;
  });
  return `<svg${attrs} viewBox="0 0 ${Number(icon.width)} ${Number(icon.height)}" width="${width}" height="${height}" aria-hidden="true">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}${paths.join('')}</svg>`;
}

// Windows .ico writer (PNG images, Windows Vista and newer).

import { encodePng } from '../dmg/png.ts';
import { rasterizeSvg } from './raster.ts';
import { parseSvg } from './svg.ts';

export const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 256];

export function encodeIco(entries: { size: number; png: Uint8Array }[]): Uint8Array {
  const header = Buffer.alloc(6 + 16 * entries.length);
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(entries.length, 4);
  let offset = header.length;
  entries.forEach(({ size, png }, index) => {
    const at = 6 + 16 * index;
    header.writeUInt8(size === 256 ? 0 : size, at); // 0 means 256
    header.writeUInt8(size === 256 ? 0 : size, at + 1);
    header.writeUInt16LE(1, at + 4); // color planes
    header.writeUInt16LE(32, at + 6); // bits per pixel
    header.writeUInt32LE(png.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return new Uint8Array(Buffer.concat([header, ...entries.map((entry) => entry.png)]));
}

export function buildIco(svg: string): Uint8Array {
  const doc = parseSvg(svg);
  return encodeIco(ICO_SIZES.map((size) => ({ size, png: encodePng(size, size, rasterizeSvg(doc, size)) })));
}

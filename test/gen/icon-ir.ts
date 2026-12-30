// The hello IR with every way of showing icons: <icon> with CSS, a button with icon and bound text, an icon-only button.
import { iconFromSvg } from '../../src/icon/vector.ts';
import type { Ir } from '../../src/ir/types.ts';
import { helloIr, node } from './helpers.ts';

const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${body}</svg>`;

// Every kind of paint: a solid path, currentColor (even-odd), a stroke and a gradient.
export const MIXED_SVG = svg(`<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#000"/><stop offset="1" stop-color="#fff" stop-opacity="0.5"/></linearGradient></defs>
<rect width="24" height="24" rx="4" fill="url(#g)"/>
<path d="M2 2H22V22Z" fill="#00f"/>
<path d="M4 4H20V20H4Z M8 8H16V16H8Z" fill="currentColor" fill-opacity="0.5" fill-rule="evenodd"/>
<path d="M4 12H20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`);
// One color of the app: a triangle.
export const MONO_SVG = svg('<path d="M6 4L20 12L6 20Z" fill="currentColor"/>');

export function iconIr(): Ir {
  const ir = helloIr();
  ir.icons = [iconFromSvg(MIXED_SVG, 'mixed.svg'), iconFromSvg(MONO_SVG, 'play.svg')];
  const [text, button] = ir.root.children;
  ir.root.children = [
    node('icon', 'icon_1', { icon: 0, style: { width: 32, color: '#ff0000ff' } }),
    { ...button, id: 'button_2', icon: 0, content: text.content },
    node('button', 'button_3', { icon: 1, content: { kind: 'literal', value: '' } }),
  ];
  return ir;
}

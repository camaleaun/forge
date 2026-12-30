// <icon src={play} /> and <button icon={play}>: an imported .svg becomes drawing data inside the IR.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SvgAsset } from '../../src/ir/asset.ts';
import { buildIr } from '../../src/ir/build.ts';
import { h } from '../../src/ir/runtime.ts';
import { resetStates } from '../../src/ir/state.ts';
import { buildProjectIr } from '../../src/project/build.ts';

const play = new SvgAsset('/app/play.svg');
const stop = new SvgAsset('/app/stop.svg');
const build = (...children: unknown[]) => {
  resetStates();
  const App = () => h('window', { 'forge:loc': [1, 1] }, ...children);
  return buildIr({ file: 'App.tsx', app: { name: 'demo', version: '1.0.0' }, App, target: 'macos' });
};
const at = (props: Record<string, unknown> = {}) => ({ ...props, 'forge:loc': [3, 5] });

describe('given an app that shows icons, when its IR is built', () => {
  it('then icons are numbered by first use and the files are listed for the build to read', () => {
    const { ir, errors, icons } = build(h('icon', at({ src: stop })), h('button', at({ icon: play }), 'Play'), h('button', at({ icon: stop })));
    assert.deepEqual(errors, []);
    assert.deepEqual(icons, ['/app/stop.svg', '/app/play.svg']);
    assert.deepEqual(ir!.root.children.map((n) => [n.kind, n.icon]), [['icon', 0], ['button', 1], ['button', 0]]);
    assert.ok(!JSON.stringify(ir).includes('.svg'), 'no local path goes into the IR');
  });
  it('then an icon that the target leaves out is not listed', () => {
    const { icons } = build(h('only', at({ linux: true }), h('icon', at({ src: play }))));
    assert.deepEqual(icons, []);
  });
  it('then an app without icons has no icon field at all', () => {
    const { ir } = build(h('text', at(), 'Hi'));
    assert.ok(!('icons' in ir!) && !('icon' in ir!.root.children[0]));
  });
  it('then mistakes are reported where they are', () => {
    const errorOf = (child: unknown) => build(child).errors.join('\n');
    assert.match(errorOf(h('icon', at())), /^App\.tsx:3:5: <icon> needs src=\{…\}, an imported \.svg file/);
    assert.match(errorOf(h('icon', at({ src: './play.svg' }))), /<icon> needs src=\{…\}, an imported \.svg file/);
    assert.match(errorOf(h('icon', at({ src: play }), 'x')), /<icon> cannot have children/);
    assert.match(errorOf(h('icon', at({ src: play, name: 'play' }))), /<icon> has no "name" attribute/);
    assert.match(errorOf(h('button', at({ icon: 'play' }), 'Play')), /icon must be an imported \.svg file/);
    assert.match(errorOf(h('text', at({ icon: play }), 'x')), /icon is only supported on <button>/);
    assert.match(errorOf(h('button', at(), h('icon', at({ src: play })), 'Play')), /<button> cannot contain elements \(for an icon use <button icon=\{…\}>\)/);
  });
});

describe('given a project that imports .svg files', () => {
  const project = (svg: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-icons-'));
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.0', type: 'module' }));
    writeFileSync(join(dir, 'App.tsx'), "import play from './play.svg';\nimport './App.css';\nexport default function App() {\n  return (\n    <window>\n      <icon src={play} />\n      <button icon={play}>Play</button>\n    </window>\n  );\n}\n");
    writeFileSync(join(dir, 'App.css'), 'icon { width: 32px; color: #ff0000; }\n');
    writeFileSync(join(dir, 'play.svg'), svg);
    return dir;
  };

  it('when it is loaded, then the IR carries the flattened icons and the style of <icon>', async () => {
    const dir = project('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 0L8 4L0 8Z"/></svg>');
    try {
      const { ir, errors } = await buildProjectIr(dir, 'macos');
      assert.deepEqual(errors, []);
      assert.equal(ir!.icons!.length, 1);
      assert.equal(ir!.icons![0].paths[0].commands, 'MLLZ');
      assert.deepEqual(ir!.root.children[0].style, { width: 32, color: '#ff0000ff' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it('when the file is wrong, then the error names it, relative to the project, with its position', async () => {
    const dir = project('<svg viewBox="0 0 8 8">\n  <line x2="1"/>\n</svg>');
    try {
      const { ir, errors } = await buildProjectIr(dir, 'macos');
      assert.equal(ir, undefined);
      assert.match(errors.join('\n'), /^play\.svg:2:3: unsupported element <line>/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

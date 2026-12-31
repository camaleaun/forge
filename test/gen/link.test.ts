// <link href="https://…">: looks like a link and opens the address in the browser; the app stays as it is.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProjectIr } from '../../src/project/build.ts';
import { generateProject } from '../../src/gen/index.ts';
import { renderPage } from '../../src/dev/render.ts';
import { helloIr } from './helpers.ts';
import { linkIr } from './native/resize-irs.ts';

const fixture = fileURLToPath(new URL('../fixtures/hello-app', import.meta.url));
async function build(href: string) {
  const dir = mkdtempSync(join(tmpdir(), 'forge-link-'));
  try {
    cpSync(fixture, dir, { recursive: true });
    writeFileSync(join(dir, 'App.tsx'), `export default function App() {\n  return (<window title="Hi"><link href="${href}">Project page</link></window>);\n}\n`);
    writeFileSync(join(dir, 'App.css'), '');
    return await buildProjectIr(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const source = (target: string, ir = linkIr()) => [...generateProject(ir, target, {}).values()].join('\n');

describe('given a <link>', () => {
  it('when it has an https address, then it is a button that opens it', async () => {
    const { ir, errors } = await build('https://example.com/a?b=1&c=2');
    assert.deepEqual(errors, []);
    const [link] = ir!.root.children;
    assert.deepEqual([link.kind, link.link], ['button', 'https://example.com/a?b=1&c=2']);
    assert.deepEqual(ir!.handlers.map((handler) => handler.effects), [[{ op: 'open', url: 'https://example.com/a?b=1&c=2' }]]);
  });
  for (const href of ['http://example.com', 'file:///etc/passwd', 'https://exa mple.com', '']) {
    it(`when the address is "${href}", then the build fails with the line`, async () => {
      assert.match((await build(href)).errors.join('\n'), /App\.tsx:2:\d+: .*href must be an https:\/\/ address/);
    });
  }
  it('when the projects are generated, then each opens the address with the system and draws a link', () => {
    assert.match(source('macos'), /openURL:/);
    assert.match(source('macos'), /setContentTintColor:\[NSColor linkColor\]/);
    assert.match(source('linux'), /gtk_widget_add_css_class\(w_link, "link"\)/);
    assert.match(source('linux'), /g_app_info_launch_default_for_uri/);
    assert.match(source('windows'), /look\.link = true;/);
    assert.match(source('windows'), /ShellExecuteA\(nullptr, "open", url,/);
    for (const target of ['macos', 'linux', 'windows']) assert.match(source(target), /out\.open_url\("https:\/\/example\.com\/"\);/);
  });
  it('when an app has no link, then nothing about links is generated', () => {
    for (const target of ['macos', 'linux']) assert.doesNotMatch(source(target, helloIr()), /open_url|linkColor/);
    assert.doesNotMatch(source('windows', helloIr()), /open_url|look\.link|ShellExecute/);
  });
  it('when the preview is rendered, then it is an anchor that opens another tab', () => {
    assert.match(renderPage(linkIr()), /<a id="link" href="https:\/\/example\.com\/" target="_blank" rel="noopener noreferrer"[^>]*>Project page<\/a>/);
  });
});

describe('given a <link> under a paragraph, on macOS', () => {
  it('when the app is generated, then its words start where the text above starts (a button keeps 2 pt aside)', () => {
    const text = source('macos');
    assert.match(text, /@interface ForgeLink : NSButton/);
    assert.match(text, /NSButton\* w_\w+ = \[\[ForgeLink alloc\] init\];/);
    assert.match(text, /alignmentRectInsets/);
  });
});

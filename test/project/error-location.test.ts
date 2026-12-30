import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProjectIr } from '../../src/project/build.ts';

const temporary: string[] = [];
after(() => temporary.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

function broken(find: string, replace: string): string {
  const copy = mkdtempSync(join(tmpdir(), 'forge-location-'));
  temporary.push(copy);
  cpSync(fileURLToPath(new URL('../fixtures/steps-multifile', import.meta.url)), copy, { recursive: true });
  const screen = join(copy, 'screens/Hello.tsx');
  const source = readFileSync(screen, 'utf8');
  assert.ok(source.includes(find), find);
  writeFileSync(screen, source.replace(find, replace));
  return copy;
}

describe('given a mistake in a screen that lives in its own file', () => {
  it('when an element is wrong, then the error names that file', async () => {
    const { errors } = await buildProjectIr(broken('<text', '<bogus/><text'), 'web');
    assert.match(errors.join('\n'), /^screens\/Hello\.tsx:\d+:\d+: unknown element <bogus>/);
  });

  it('when the JSX cannot be read, then the error names that file', async () => {
    const { errors } = await buildProjectIr(broken('</text>', '</view>'), 'web');
    assert.match(errors.join('\n'), /screens\/Hello\.tsx:\d+/);
  });
});

describe('given a mistake in the stylesheet of a screen', () => {
  it('when a property is not supported or a value cannot be read, then the error names that file', async () => {
    const copy = broken('</text>', '</text>'); // an untouched copy
    const sheet = 'screens/Hello.css'; // the screen that has a <text>
    const path = join(copy, sheet);
    const source = readFileSync(path, 'utf8');
    const name = sheet.replaceAll('.', '\\.');
    writeFileSync(path, `${source}\ntext { float: left; }\n`);
    assert.match((await buildProjectIr(copy, 'web')).errors.join('\n'), new RegExp(`^${name}:\\d+:\\d+: `, 'm'));
    writeFileSync(path, `${source}\ntext { color: nope; }\n`);
    assert.match((await buildProjectIr(copy, 'web')).errors.join('\n'), new RegExp(`^${name}:\\d+:\\d+: `, 'm'));
  });
});

describe('given an app with screens that is loaded again in the same process, as forge start does on every change', () => {
  it('when nothing changed, then the screens keep their styles', async () => {
    const copy = broken('</text>', '</text>');
    const first = await buildProjectIr(copy, 'web');
    const second = await buildProjectIr(copy, 'web');
    assert.deepEqual(second.ir, first.ir);
  });

  it('when a screen was edited, then the new text is there', async () => {
    const copy = broken('</text>', '</text>');
    await buildProjectIr(copy, 'web');
    const screen = join(copy, 'screens/Hello.tsx');
    writeFileSync(screen, readFileSync(screen, 'utf8').replace('</text>', '</text><text>Edited</text>'));
    assert.match(JSON.stringify((await buildProjectIr(copy, 'web')).ir), /Edited/);
  });
});

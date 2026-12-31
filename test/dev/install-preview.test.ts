// The preview of setup screens that drive the installation: nothing is installed, but every state can be seen.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderPage } from '../../src/dev/render.ts';
import { installerIr } from '../gen/installer-ir.ts';
import { browser, open } from './preview-dom.ts';

const ir = await installerIr('web');
const html = renderPage(ir, { setup: true });
const load = (search: string) => open(html, browser(), { search });
const step = (page: ReturnType<typeof load>) => page.find('data-step').filter((el) => el.shown).map((el) => el.attrs['data-step']);
const texts = (page: ReturnType<typeof load>) => page.body.all().filter((el) => el.shown).map((el) => el.text).join('|');
const press = (page: ReturnType<typeof load>, handler: string) => page.find('data-click', handler).find((el) => el.shown)!.click();

describe('given the preview of screens that drive the installation', () => {
  it('when a situation is asked for, then its screen shows, with a version that is installed', () => {
    assert.deepEqual(step(load('?setup')), ['welcome']);
    for (const situation of ['update', 'same', 'older', 'remove']) assert.deepEqual(step(load(`?setup&situation=${situation}`)), [situation]);
    assert.match(texts(load('?setup&situation=update')), /0\.0\.9/);
  });
  it('when install is pressed, then the installation is pretended and ends well, or as the address asks', () => {
    const done = load('?setup');
    press(done, 'install');
    assert.match(texts(done), /Done\./);
    assert.doesNotMatch(texts(done), /Installing\.\.\.|Failed:/);
    const failed = load('?setup&install=failed');
    press(failed, 'install');
    assert.match(texts(failed), /Failed:\|The installation failed \(preview\)/);
    const refused = load('?setup&install=refused');
    press(refused, 'install');
    assert.match(texts(refused), /No administrator\./);
  });
  it('when a button has a shield, then it is marked with one', () => {
    assert.match(html, /data-shield/);
    assert.match(html, /\[data-shield\]::before/);
  });
});

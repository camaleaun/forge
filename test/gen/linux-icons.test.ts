// The icons of a button that does nothing now are faded, as the other systems show them.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RUNTIME_DIR } from '../../src/gen/index.ts';

const header = readFileSync(`${RUNTIME_DIR}icon_linux.hpp`, 'utf8');

describe('given an icon on a Linux button', () => {
  it('when the button is disabled, then the icon is drawn faded, and again when that changes', () => {
    assert.match(header, /gtk_widget_is_sensitive\(GTK_WIDGET\(area\)\)/);
    assert.match(header, /cairo_paint_with_alpha\(cr, /);
    assert.match(header, /"state-flags-changed"/);
  });
});

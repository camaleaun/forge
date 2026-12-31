// The runtime headers of a Windows app share one window: each message of the app has a number of its own.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { RUNTIME_DIR } from '../../src/gen/index.ts';

describe('given the runtime headers that a Windows app includes together', () => {
  it('when their window messages are numbered, then no two are the same', () => {
    const numbers = new Map<string, string>();
    for (const file of readdirSync(RUNTIME_DIR).filter((name) => /^win_\w+\.hpp$/.test(name))) {
      for (const [, name, at] of readFileSync(join(RUNTIME_DIR, file), 'utf8').matchAll(/(k\w+Message) = WM_APP \+ (\d+)/g)) {
        assert.equal(numbers.get(at), undefined, `${name} of ${file} and ${numbers.get(at)} are both WM_APP + ${at}`);
        numbers.set(at, `${name} of ${file}`);
      }
    }
    assert.ok(numbers.size >= 3);
  });
});

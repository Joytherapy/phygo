// Favourite pens store (lib/workspace/penFavorites.ts), with a stand-in
// localStorage. Pure, no app.
//   - corrupt or hand-edited storage gives no favourites (or only the valid ones);
//   - the star toggles: save, then remove the same pen;
//   - at most MAX_FAVORITES, the oldest drops off;
//   - colour compare ignores case.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { transform } = require('sucrase');
const src = fs.readFileSync(new URL('../lib/workspace/penFavorites.ts', import.meta.url), 'utf8').replace("'use client'", '');
const js = transform(src, { transforms: ['typescript', 'imports'] }).code;
const fresh = (stored) => {
  const store = new Map(stored === undefined ? [] : [['phygo.workspace.penFavorites', stored]]);
  globalThis.window = { localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) } };
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', js)((n) => (n === 'react' ? { useSyncExternalStore: () => [] } : require(n)), mod, mod.exports);
  return { m: mod.exports, store };
};

test('corrupt or foreign storage is ignored', () => {
  assert.deepEqual(fresh('not json').m.getPenFavorites(), []);
  assert.deepEqual(fresh('{"a":1}').m.getPenFavorites(), []);
  const mixed = JSON.stringify([{ tool: 'pen', color: '#112233', width: 2 }, { tool: 'brush', color: '#000', width: 2 }, { tool: 'pen', color: 'red', width: 2 }, { tool: 'pen', color: '#000', width: 900 }]);
  assert.deepEqual(fresh(mixed).m.getPenFavorites(), [{ tool: 'pen', color: '#112233', width: 2 }]);
});

test('toggle saves then removes; limit drops the oldest; case-insensitive colours', () => {
  const { m, store } = fresh();
  m.togglePenFavorite({ tool: 'pen', color: '#4F7CFF', width: 5.5 });
  assert.equal(m.getPenFavorites().length, 1);
  assert.deepEqual(JSON.parse(store.get('phygo.workspace.penFavorites')), [{ tool: 'pen', color: '#4F7CFF', width: 5.5 }], 'persisted');
  m.togglePenFavorite({ tool: 'pen', color: '#4f7cff', width: 5.5 });
  assert.equal(m.getPenFavorites().length, 0, 'same pen, other case: removed');
  for (let i = 1; i <= m.MAX_FAVORITES + 2; i++) m.togglePenFavorite({ tool: 'pen', color: '#000000', width: i });
  const widths = m.getPenFavorites().map((f) => f.width);
  assert.equal(widths.length, m.MAX_FAVORITES);
  assert.deepEqual(widths, [3, 4, 5, 6, 7, 8], 'oldest dropped');
  assert.equal(m.sameFavorite({ tool: 'pen', color: '#000', width: 2 }, { tool: 'highlighter', color: '#000', width: 2 }), false, 'tool matters');
});

// "Page from a photo" placement (lib/workspace/photoPage.ts): the whole
// photo is on the page, centred, inside a small margin, as large as fits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { transform } = require('sucrase');
const load = (f) => transform(fs.readFileSync(new URL(f, import.meta.url), 'utf8'), { transforms: ['typescript', 'imports'] }).code;
// photoPage imports types.ts: bundle the two by hand.
const typesMod = { exports: {} };
new Function('exports', 'module', 'require', load('../lib/workspace/types.ts'))(typesMod.exports, typesMod, require);
const mod = { exports: {} };
new Function('exports', 'module', 'require', load('../lib/workspace/photoPage.ts'))(mod.exports, mod, (n) => (n === './types' ? typesMod.exports : require(n)));
const { photoPagePlacement } = mod.exports;

const A4 = 210 / 297;
const check = (format, ratio, nw, nh) => {
  const p = photoPagePlacement(format, nw, nh);
  const W = 1000;
  const H = W / ratio;
  const w = p.width * W;
  const h = (w * nh) / nw;
  const x = p.x * W;
  const y = p.y * H;
  const m = 0.04 * W - 0.5;
  assert.ok(x >= m && y >= m && x + w <= W - m && y + h <= H - m, `inside the margin: ${JSON.stringify({ x, y, w, h, H })}`);
  assert.ok(Math.abs(x - (W - x - w)) < 1 && Math.abs(y - (H - y - h)) < 1, 'centred');
  assert.ok(Math.abs(W - 2 * 0.04 * W - w) < 1 || Math.abs(H - 2 * 0.04 * W - h) < 1, 'as large as fits');
};

test('portrait photo (a scanned sheet) on A4', () => check('a4', A4, 3024, 4032));
test('landscape photo on A4', () => check('a4', A4, 4032, 3024));
test('square photo on a square page', () => check('square', 1, 1000, 1000));
test('tall screenshot on letter', () => check('letter', 8.5 / 11, 1170, 2532));

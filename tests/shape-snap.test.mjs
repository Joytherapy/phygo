// "Draw and hold" shape recognition (lib/workspace/shapeSnap.ts), on
// synthetic hand-drawn paths (seeded wobble). Pure functions, no app.
//   - a wobbly straight stroke becomes a line between its ends;
//   - a closed round loop becomes an ellipse, a closed boxy one a rectangle;
//   - scribbles, open curves, a "V" and tiny strokes stay as written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { transform } = require('sucrase');
const src = fs.readFileSync(new URL('../lib/workspace/shapeSnap.ts', import.meta.url), 'utf8');
const { recognizeShape } = await import('data:text/javascript;base64,' + Buffer.from(transform(src, { transforms: ['typescript'] }).code).toString('base64'));

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
const wobble = (pts, a) => pts.map((p) => ({ x: p.x + rnd() * a, y: p.y + rnd() * a }));
const segment = (a, b, n = 30) => Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }));
const ellipse = (cx, cy, rx, ry, turns = 1.03, n = 80) => Array.from({ length: n + 1 }, (_, i) => { const t = (i / n) * Math.PI * 2 * turns - Math.PI / 2; return { x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t) }; });
const box = (x, y, w, h) => [...segment({ x, y }, { x: x + w, y }), ...segment({ x: x + w, y }, { x: x + w, y: y + h }), ...segment({ x: x + w, y: y + h }, { x, y: y + h }), ...segment({ x, y: y + h }, { x, y: y + 6 })];

test('a wobbly straight stroke becomes a line between its ends', () => {
  const pts = wobble(segment({ x: 100, y: 100 }, { x: 400, y: 180 }), 3);
  const s = recognizeShape(pts);
  assert.equal(s?.kind, 'line');
  assert.deepEqual([s.x1, s.y1, s.x2, s.y2], [pts[0].x, pts[0].y, pts.at(-1).x, pts.at(-1).y]);
});

test('closed round loops become ellipses, boxy ones rectangles', () => {
  for (const [rx, ry] of [[80, 80], [140, 60], [40, 90]]) {
    const s = recognizeShape(wobble(ellipse(300, 300, rx, ry), 3));
    assert.equal(s?.kind, 'ellipse', `${rx}x${ry}`);
    assert.ok(Math.abs(s.x2 - s.x1 - 2 * rx) < 12 && Math.abs(s.y2 - s.y1 - 2 * ry) < 12, 'box fits the loop');
  }
  for (const [w, h] of [[200, 120], [90, 90], [300, 60]]) {
    const s = recognizeShape(wobble(box(100, 100, w, h), 2.5));
    assert.equal(s?.kind, 'rect', `${w}x${h}`);
  }
});

test('what is not a shape stays as written', () => {
  // An open arc (a "C").
  assert.equal(recognizeShape(wobble(ellipse(300, 300, 80, 80, 0.6), 2)), null, 'open arc');
  // A "V": two straight strokes.
  assert.equal(recognizeShape([...segment({ x: 100, y: 100 }, { x: 150, y: 250 }), ...segment({ x: 150, y: 250 }, { x: 200, y: 100 })]), null, 'V');
  // Handwriting-like scribble.
  const scribble = Array.from({ length: 120 }, (_, i) => ({ x: 100 + i * 3, y: 200 + Math.sin(i / 3) * 25 + Math.sin(i / 1.3) * 8 }));
  assert.equal(recognizeShape(scribble), null, 'scribble');
  // A triangle: neither a box nor an ellipse.
  const tri = [...segment({ x: 200, y: 100 }, { x: 320, y: 300 }), ...segment({ x: 320, y: 300 }, { x: 80, y: 300 }), ...segment({ x: 80, y: 300 }, { x: 198, y: 104 })];
  assert.equal(recognizeShape(wobble(tri, 2)), null, 'triangle');
  // Handwritten "o" and "0" (about 16-20 px), held: still letters.
  assert.equal(recognizeShape(wobble(ellipse(100, 100, 8, 8), 1)), null, 'o');
  assert.equal(recognizeShape(wobble(ellipse(100, 100, 7, 10), 1)), null, '0');
  // A handwritten "1", held.
  assert.equal(recognizeShape(wobble(segment({ x: 50, y: 50 }, { x: 53, y: 82 }, 10), 0.5)), null, '1');
  // Tiny stroke.
  assert.equal(recognizeShape(segment({ x: 10, y: 10 }, { x: 25, y: 12 }, 8)), null, 'tiny');
});

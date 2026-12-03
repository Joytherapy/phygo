// Undo/redo steps for a page's annotations (lib/workspace/annotationHistory.ts)
// and lasso geometry (lib/workspace/lasso.ts). Pure functions, no app.
//   - undoing an added stroke removes it; redo brings it back under a new id;
//   - undoing a removal (eraser pass, lasso delete) brings the rows back under
//     new ids, and later steps that name those rows follow the new ids;
//   - a move is undone to the old data and redone to the new data;
//   - the lasso takes strokes mostly inside the loop and leaves the rest;
//   - moving shifts every point, keeps pressure, and stays on the page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { transform } = require('sucrase');
const load = async (rel) => {
  const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
  const js = transform(src, { transforms: ['typescript'] }).code;
  return import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
};
const H = await load('../lib/workspace/annotationHistory.ts');
const L = await load('../lib/workspace/lasso.ts');

const T = '2026-11-01T10:00:00.000Z';
const row = (id, points, extra = {}) => ({ id, owner_id: 'u', target_type: 'notebook_page', target_id: 'p', page_number: null, type: 'stroke', data: { tool: 'pen', color: '#000', width: 2, points }, created_at: T, updated_at: T, deleted_at: null, ...extra });
let n = 0;
const newId = () => `new-${++n}`;

test('undo an added stroke, redo it under a new id', () => {
  const a = row('a', [[0.1, 0.1], [0.2, 0.2]]);
  const u = H.undoStep({ added: [a], removed: [], changed: [] }, newId);
  assert.deepEqual(u.remove, ['a']);
  assert.equal(u.create.length, 0);
  assert.deepEqual(H.applyEffect([a], u), []);
  const r = H.redoStep(u.step, newId);
  assert.equal(r.create.length, 1);
  assert.notEqual(r.create[0].id, 'a');
  assert.equal(r.idMap.get('a'), r.create[0].id);
  assert.deepEqual(r.step.added.map((x) => x.id), [r.create[0].id]);
});

test('undo an eraser pass: pieces go, the whole stroke comes back, later steps follow the new id', () => {
  const whole = row('w', [[0.1, 0.5], [0.5, 0.5], [0.9, 0.5]]);
  const left = row('l', [[0.1, 0.5], [0.3, 0.5]]);
  const right = row('r', [[0.7, 0.5], [0.9, 0.5]]);
  const erase = { added: [left, right], removed: [whole], changed: [] };
  const u = H.undoStep(erase, newId);
  assert.deepEqual(u.remove.sort(), ['l', 'r']);
  assert.equal(u.create.length, 1);
  const back = u.create[0].id;
  assert.deepEqual(u.create[0].data, whole.data);
  assert.deepEqual(H.applyEffect([left, right], u).map((x) => x.id), [back]);
  // An older step that moved the whole stroke now points at its new id.
  const olderMove = { added: [], removed: [], changed: [{ id: 'w', before: whole.data, after: whole.data }] };
  assert.equal(H.remapStep(olderMove, u.idMap).changed[0].id, back);
  // Redo removes the restored stroke (by its new id) and re-adds the pieces.
  const r = H.redoStep(u.step, newId);
  assert.deepEqual(r.remove, [back]);
  assert.equal(r.create.length, 2);
});

test('a move is undone to the old data and redone to the new', () => {
  const a = row('a', [[0.1, 0.1, 0.4], [0.2, 0.2, 0.6]]);
  const moved = L.moveAnnotationData(a, 0.1, 0.05);
  const step = { added: [], removed: [], changed: [{ id: 'a', before: a.data, after: moved }] };
  const u = H.undoStep(step, newId);
  assert.deepEqual(u.update, [{ id: 'a', data: a.data }]);
  const r = H.redoStep(u.step, newId);
  assert.deepEqual(r.update, [{ id: 'a', data: moved }]);
  assert.deepEqual(H.applyEffect([{ ...a, data: moved }], u)[0].data, a.data);
});

test('lasso takes what is mostly inside the loop', () => {
  const inside = row('in', [[0.2, 0.2], [0.25, 0.22], [0.3, 0.2]]);
  const clipped = row('clip', [[0.38, 0.2], [0.5, 0.2], [0.6, 0.2], [0.7, 0.2]]);
  const outside = row('out', [[0.8, 0.8], [0.9, 0.9]]);
  const shape = { ...row('sh', []), type: 'shape', data: { kind: 'rect', x1: 0.15, y1: 0.15, x2: 0.3, y2: 0.3, color: '#000', width: 2 } };
  const loop = [{ x: 0.1, y: 0.1 }, { x: 0.4, y: 0.1 }, { x: 0.4, y: 0.35 }, { x: 0.1, y: 0.35 }];
  assert.deepEqual(L.lassoSelect([inside, clipped, outside, shape], loop).sort(), ['in', 'sh']);
  assert.ok(L.polygonArea(loop) > 0.07);
  const b = L.selectionBounds([inside, shape], ['in', 'sh']);
  assert.deepEqual(b, { minX: 0.15, minY: 0.15, maxX: 0.3, maxY: 0.3 });
  assert.deepEqual(L.moveLimits(b), { minDx: -0.15, maxDx: 0.7, minDy: -0.15, maxDy: 0.7 });
});

test('moving keeps pressure and the other stroke settings', () => {
  const a = row('a', [[0.1, 0.1, 0.4], [0.2, 0.2]]);
  const d = L.moveAnnotationData(a, 0.05, -0.05);
  assert.deepEqual(d.points, [[0.15, 0.05, 0.4], [0.25, 0.15]]);
  assert.equal(d.color, '#000');
  const s = L.moveAnnotationData({ ...a, type: 'shape', data: { kind: 'line', x1: 0.1, y1: 0.1, x2: 0.2, y2: 0.3, color: 'red', width: 3 } }, 0.1, 0.1);
  assert.deepEqual([s.x1, s.y1, s.x2, s.y2, s.color], [0.2, 0.2, 0.3, 0.4, 'red']);
});

test('scaling a selection: positions and sizes grow around the corner; limits keep it on the page', async () => {
  const { scaleAnnotationData, scaleLimits } = await load('../lib/workspace/lasso.ts');
  const stroke = { id: 's', type: 'stroke', data: { tool: 'pen', color: '#000', width: 2, points: [[0.2, 0.2, 0.5], [0.3, 0.4]] } };
  const d = scaleAnnotationData(stroke, 0.2, 0.2, 2);
  assert.deepEqual(d.points, [[0.2, 0.2, 0.5], [0.4, 0.6]], 'points scaled from the corner, pressure kept');
  assert.equal(d.width, 4, 'ink width grows with it');

  const note = { id: 'n', type: 'text', data: { x: 0.3, y: 0.3, body: 'ciao', color: '#000' } };
  const n = scaleAnnotationData(note, 0.2, 0.2, 1.5);
  assert.equal(n.x, 0.35);
  assert.equal(n.y, 0.35);
  assert.equal(n.fontSize, 21, 'default 14 px font, scaled');
  assert.equal(n.width, 0.39, 'default box width, scaled');
  assert.equal(n.body, 'ciao');
  assert.equal('height' in n, false, 'no height invented');

  const img = { id: 'i', type: 'image', data: { x: 0.5, y: 0.5, width: 0.2, storageKey: 'k', naturalWidth: 10, naturalHeight: 10, rotation: 30 } };
  const i = scaleAnnotationData(img, 0.5, 0.5, 0.5);
  assert.deepEqual([i.x, i.y, i.width, i.rotation], [0.5, 0.5, 0.1, 30]);

  const shape = { id: 'r', type: 'shape', data: { kind: 'rect', x1: 0.1, y1: 0.1, x2: 0.2, y2: 0.3, color: '#000', width: 3 } };
  const r = scaleAnnotationData(shape, 0.1, 0.1, 2);
  assert.deepEqual([r.x1, r.y1, r.x2, r.y2, r.width], [0.1, 0.1, 0.3, 0.5, 6]);

  // A box from 0.5 to 0.75 wide may grow at most 2x before leaving the page.
  const lim = scaleLimits({ minX: 0.5, minY: 0.1, maxX: 0.75, maxY: 0.2 }, 1000, 1400);
  assert.equal(lim.max, 2);
  assert.ok(lim.min > 0 && lim.min < 0.1, `shrinks to about 16 px (${lim.min})`);
});

test('recolouring: pen ink, shapes and notes change; highlighter and images keep theirs', async () => {
  const { recolorAnnotationData: rc } = await load('../lib/workspace/lasso.ts');
  const red = '#EF4444';
  assert.equal(rc({ type: 'stroke', data: { tool: 'pen', color: '#000', width: 2, points: [[0, 0]] } }, red).color, red);
  assert.equal(rc({ type: 'stroke', data: { tool: 'highlighter', color: '#FDE68A', width: 16, points: [[0, 0]] } }, red), null);
  assert.equal(rc({ type: 'shape', data: { kind: 'line', x1: 0, y1: 0, x2: 1, y2: 1, color: '#000', width: 2 } }, red).color, red);
  const n = rc({ type: 'text', data: { x: 0, y: 0, body: 'b', color: '#000', backgroundColor: '#FEF3C7' } }, red);
  assert.deepEqual([n.color, n.backgroundColor, n.body], [red, '#FEF3C7', 'b'], 'only the text colour changes');
  assert.equal(rc({ type: 'image', data: { x: 0, y: 0, width: 0.2 } }, red), null);
  assert.equal(rc({ type: 'stroke', data: { tool: 'pen', color: red, width: 2, points: [[0, 0]] } }, red), null, 'already that colour: no change');
});

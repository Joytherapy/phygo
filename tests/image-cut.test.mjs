// Lasso "cut this part" of an image (lib/workspace/imageCut.ts). Pure, no app.
//   - the copy shows exactly the part of the photo inside the loop's box,
//     placed over it (same on-screen size and position);
//   - an already cropped or rotated image is cut in its own axes;
//   - a loop round the whole image, or missing it, gives nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { transform } = require('sucrase');
const src = fs.readFileSync(new URL('../lib/workspace/imageCut.ts', import.meta.url), 'utf8');
const { cutImageData } = await import('data:text/javascript;base64,' + Buffer.from(transform(src, { transforms: ['typescript'] }).code).toString('base64'));

const W = 1000;
const H = 1400;
const box = (x0, y0, x1, y1) => [{ x: x0 / W, y: y0 / H }, { x: x1 / W, y: y0 / H }, { x: x1 / W, y: y1 / H }, { x: x0 / W, y: y1 / H }];
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-3, `${msg}: ${a} vs ${b}`);
// On-screen box of an image (unrotated), px.
const screen = (d) => {
  const c = d.crop ?? { l: 0, t: 0, r: 0, b: 0 };
  const w = d.width * W;
  const h = (w * (d.naturalHeight * (1 - c.t - c.b))) / (d.naturalWidth * (1 - c.l - c.r));
  return { x: d.x * W, y: d.y * H, w, h };
};

// A 400 x 300 px photo at (100, 200).
const img = { x: 0.1, y: 200 / H, width: 0.4, storageKey: 'k', naturalWidth: 800, naturalHeight: 600 };

test('the copy is the part inside the loop, placed over it', () => {
  const c = cutImageData(img, box(150, 250, 350, 400), W, H);
  const s = screen(c);
  near(s.x, 150, 'left');
  near(s.y, 250, 'top');
  near(s.w, 200, 'width');
  near(s.h, 150, 'height');
  near(c.crop.l, 50 / 400, 'crop l');
  near(c.crop.t, 50 / 300, 'crop t');
  near(c.crop.r, 150 / 400, 'crop r');
  near(c.crop.b, 100 / 300, 'crop b');
  assert.equal(c.storageKey, 'k', 'same photo');
});

test('a loop past the edge is clipped to the image', () => {
  const s = screen(cutImageData(img, box(0, 0, 300, 350), W, H));
  near(s.x, 100, 'left');
  near(s.y, 200, 'top');
  near(s.w, 200, 'width');
  near(s.h, 150, 'height');
});

test('an already cropped image: the crop adds up', () => {
  const cropped = { ...img, crop: { l: 0.25, t: 0, r: 0.25, b: 0 }, width: 0.2 }; // shows the middle half: 200 x 300 px
  const c = cutImageData(cropped, box(100, 200, 200, 350), W, H); // its left half, top half
  near(c.crop.l, 0.25, 'l');
  near(c.crop.r, 0.5, 'r');
  near(c.crop.t, 0, 't');
  near(c.crop.b, 0.5, 'b');
  const s = screen(c);
  near(s.w, 100, 'width');
  near(s.h, 150, 'height');
});

test('a rotated image is cut in its own axes and keeps its rotation', () => {
  const rotated = { ...img, rotation: 90 };
  // Centre at (300, 350). Rotated 90°, its local x runs down the page.
  // Loop the page area x 250..350, y 200..350: local x -150..0, local y -50..50.
  const c = cutImageData(rotated, box(250, 200, 350, 350), W, H);
  assert.equal(c.rotation, 90);
  near(c.crop.l, 50 / 400, 'l (local x from -200)');
  near(c.crop.r, 0.5, 'r');
  near(c.crop.t, 100 / 300, 't');
  near(c.crop.b, 100 / 300, 'b');
  // Its centre stays where the loop was: page (300, 275).
  const s = screen(c);
  near(s.x + s.w / 2, 300, 'centre x');
  near(s.y + s.h / 2, 275, 'centre y');
});

test('whole image, a miss, or a sliver: nothing', () => {
  assert.equal(cutImageData(img, box(50, 150, 600, 600), W, H), null, 'whole');
  assert.equal(cutImageData(img, box(700, 700, 900, 900), W, H), null, 'miss');
  assert.equal(cutImageData(img, box(150, 250, 155, 400), W, H), null, 'sliver');
});

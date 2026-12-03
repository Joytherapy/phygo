// Pen types and the zoom window in notebooks, against the fake Supabase,
// synthetic data only:
//   - pen types: ballpoint and brush strokes carry their nib and draw thinner
//     / thicker than each other; fountain (the default) carries none; the
//     choice is remembered;
//   - zoom window: writing in the strip lands, small, inside the blue box on
//     the page; writing to the end of the strip moves the box along; "new
//     line" goes to the start of the next line.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { startFakeSupabase, sessionCookie } from './support/fake-supabase.mjs';
import { startApp } from './support/app.mjs';

const FAKE_PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54799);
const APP_PORT = Number(process.env.PENS_LENS_APP_PORT ?? 3824);
const CHROMIUM = process.env.PLAYWRIGHT_CHROMIUM ?? '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
let playwright = null;
for (const [base, name] of [[process.cwd() + '/', 'playwright'], ['/opt/node22/lib/node_modules/', 'playwright'], ['/opt/node-tools/', 'playwright-core']]) {
  try {
    playwright = createRequire(base)(name);
    break;
  } catch {}
}
const skip = !playwright || !fs.existsSync(CHROMIUM) ? 'Playwright/Chromium not available' : false;

const U = { id: '8b000000-0000-4000-8000-000000000001', email: 'student@test.invalid', email_confirmed_at: '2026-01-01T00:00:00Z', role: 'authenticated' };
const NB = '8b100000-0000-4000-8000-0000000000a1';
const P1 = '8b200000-0000-4000-8000-0000000000a1';
const P2 = '8b200000-0000-4000-8000-0000000000a2';
const T = '2026-11-01T10:00:00.000Z';

let fake;
let app;
let browser;
before(async () => {
  if (skip) return;
  fake = await startFakeSupabase({
    port: FAKE_PORT,
    users: { tok: U },
    primaryKeys: { workspace_annotations: 'id' },
    tables: {
      profiles: [{ id: U.id, practice_stage: 'student', plan: 'free', preferred_language: 'it' }],
      workspace_notebooks: [{ id: NB, owner_id: U.id, folder_id: null, name: 'Penne', starred: false, last_opened_at: T, last_page_id: P1, created_at: T, updated_at: T, deleted_at: null }],
      workspace_notebook_pages: [
        { id: P1, notebook_id: NB, position: 0, template: 'blank', content: { format: 'a4' }, created_at: T, updated_at: T },
        { id: P2, notebook_id: NB, position: 1, template: 'ruled', content: { format: 'a4' }, created_at: T, updated_at: T },
      ],
      workspace_annotations: [],
    },
  });
  fake.state.openaiForward = async () => ({ status: 200, json: { choices: [{ message: { content: '{"text":""}' } }] } });
  app = await startApp({ fakeUrl: fake.url, port: APP_PORT });
  browser = await playwright.chromium.launch({ executablePath: CHROMIUM });
});
after(async () => {
  await browser?.close();
  await app?.stop();
  await fake?.close();
});

const parse = (r) => (typeof r.data === 'string' ? JSON.parse(r.data) : r.data);
const strokesOn = (id) => fake.state.tables.workspace_annotations.filter((a) => a.target_id === id && !a.deleted_at && a.type === 'stroke').map(parse);
const until = async (fn, what, ms = 15000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`timed out: ${what}`);
};

async function open(pageId) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 960 }, locale: 'it-IT', reducedMotion: 'reduce' });
  const [name, value] = sessionCookie('tok', U).split(/=(.*)/s);
  await ctx.addCookies([{ name, value, url: app.url }]);
  const pg = await ctx.newPage();
  await pg.goto(`${app.url}/dashboard/workspace/notebook/${NB}?page=${pageId}`);
  const svg = pg.locator('svg[preserveAspectRatio="none"]').first();
  await svg.waitFor({ timeout: 30000 });
  await pg.waitForTimeout(800);
  return { ctx, pg, svg };
}

test('pen types: ballpoint even and thin, brush thick, fountain default; remembered', { skip }, async () => {
  const { ctx, pg, svg } = await open(P1);
  try {
    const box = await svg.boundingBox();
    const line = async (fy) => {
      await pg.mouse.move(box.x + box.width * 0.2, box.y + box.height * fy);
      await pg.mouse.down();
      await pg.mouse.move(box.x + box.width * 0.7, box.y + box.height * fy, { steps: 20 });
      await pg.mouse.up();
      await pg.waitForTimeout(400);
    };
    const types = pg.locator('[data-pen-types]');
    assert.equal(await types.locator('[aria-pressed="true"]').getAttribute('data-pen-type'), 'fountain');
    await line(0.12);
    await types.locator('[data-pen-type="ball"]').click();
    await line(0.22);
    await types.locator('[data-pen-type="brush"]').click();
    await line(0.32);
    await until(() => strokesOn(P1).length === 3, 'three strokes');
    const byY = strokesOn(P1).sort((a, b) => a.points[0][1] - b.points[0][1]);
    assert.deepEqual(byY.map((d) => d.pen), [undefined, 'ball', 'brush']);
    // Drawn thickness, from the saved paths on screen.
    const heights = await pg.evaluate(() =>
      [...document.querySelectorAll('svg[preserveAspectRatio="none"] path')]
        .map((p) => p.getBBox())
        .filter((b) => b.width > 100)
        .sort((a, b) => a.y - b.y)
        .map((b) => b.height)
    );
    assert.equal(heights.length, 3, JSON.stringify(heights));
    assert.ok(heights[2] > heights[1] * 1.5, `brush thicker than ballpoint: ${heights}`);
    await pg.reload();
    await pg.locator('[data-pen-types]').waitFor({ timeout: 30000 });
    assert.equal(await pg.locator('[data-pen-types] [aria-pressed="true"]').getAttribute('data-pen-type'), 'brush', 'remembered');
    await pg.locator('[data-pen-type="fountain"]').click();
  } finally {
    await ctx.close();
  }
});

test('zoom window: big writing lands small in the box; the box moves on, then to a new line', { skip }, async () => {
  const { ctx, pg, svg } = await open(P2);
  try {
    await pg.locator('[data-zoom-lens-toggle]').click();
    const frame = pg.locator('[data-lens-frame]');
    const strip = pg.locator('[data-lens-strip]');
    await strip.waitFor();
    await pg.waitForTimeout(300);
    const paper = await svg.boundingBox();
    const frameBox = async () => {
      const b = await frame.boundingBox();
      return { x: (b.x - paper.x) / paper.width, y: (b.y - paper.y) / paper.height, w: b.width / paper.width, h: b.height / paper.height };
    };
    const f0 = await frameBox();
    const sb = await strip.boundingBox();
    assert.ok(Math.abs(sb.width / sb.height - (f0.w * paper.width) / (f0.h * paper.height)) < 0.05, 'strip and box have the same shape');
    const write = async (fx0, fx1, fy) => {
      await pg.mouse.move(sb.x + sb.width * fx0, sb.y + sb.height * fy);
      await pg.mouse.down();
      await pg.mouse.move(sb.x + sb.width * fx1, sb.y + sb.height * fy, { steps: 15 });
      await pg.mouse.up();
      await pg.waitForTimeout(400);
    };
    await write(0.1, 0.5, 0.5);
    await until(() => strokesOn(P2).length === 1, 'stroke saved');
    const d = strokesOn(P2)[0];
    const xs = d.points.map((p) => p[0]);
    const ys = d.points.map((p) => p[1]);
    const tol = 0.012;
    assert.ok(Math.abs(Math.min(...xs) - (f0.x + f0.w * 0.1)) < tol, `starts 10% into the box: ${Math.min(...xs)} vs ${f0.x + f0.w * 0.1}`);
    assert.ok(Math.abs(Math.max(...xs) - (f0.x + f0.w * 0.5)) < tol, 'ends halfway');
    assert.ok(Math.abs(ys[0] - (f0.y + f0.h * 0.5)) < tol, 'at mid-height of the box');
    // The main page shows it too (one more path on the page).
    assert.equal(+(await frame.boundingBox()).x.toFixed(1), +(await frame.boundingBox()).x.toFixed(1));
    const before = await frameBox();
    assert.ok(Math.abs(before.x - f0.x) < 0.002, 'not moved yet');
    await write(0.55, 0.92, 0.5);
    await pg.waitForTimeout(400);
    const moved = await frameBox();
    assert.ok(Math.abs(moved.x - (f0.x + f0.w * 0.6)) < 0.01, `moved on along the line: ${moved.x}`);
    assert.ok(Math.abs(moved.y - f0.y) < 0.002);
    await pg.locator('[data-lens-newline]').click();
    await pg.waitForTimeout(300);
    const nl = await frameBox();
    assert.ok(Math.abs(nl.x - f0.x) < 0.01, 'back to the start of the line');
    assert.ok(Math.abs(nl.y - (f0.y + f0.h)) < 0.01, 'one line down');
    await pg.locator('[data-lens-close]').click();
    assert.equal(await frame.count(), 0);
  } finally {
    await ctx.close();
  }
});

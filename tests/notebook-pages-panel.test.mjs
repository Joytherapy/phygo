// Notebook page thumbnails and reordering, against the fake Supabase,
// synthetic data only:
//   - GET /thumbnails returns each page's ink, strokes thinned, nothing from
//     deleted strokes, another notebook or another account;
//   - PATCH /pages { order } saves the new order, and refuses an order that
//     misses, repeats or adds a page;
//   - in the browser: open the panel, drag page 3 above page 1 (mouse: press
//     and move), the order is saved and the open page stays open;
//   - with a finger (touch events, as on iPad): press and hold a thumbnail,
//     drag it, it moves; a quick swipe scrolls and moves nothing.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { startFakeSupabase, sessionCookie } from './support/fake-supabase.mjs';
import { startApp } from './support/app.mjs';

const FAKE_PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54800);
const APP_PORT = Number(process.env.NOTEBOOK_PAGES_APP_PORT ?? 3804);
const CHROMIUM = process.env.PLAYWRIGHT_CHROMIUM ?? '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';

let playwright = null;
for (const [base, name] of [[process.cwd() + '/', 'playwright'], ['/opt/node22/lib/node_modules/', 'playwright'], ['/opt/node-tools/', 'playwright-core']]) {
  try {
    playwright = createRequire(base)(name);
    break;
  } catch {}
}
const noBrowser = !playwright || !fs.existsSync(CHROMIUM) ? 'Playwright/Chromium not available' : false;

const U = { id: '8f000000-0000-4000-8000-000000000001', email: 'clinician@test.invalid', email_confirmed_at: '2026-01-01T00:00:00Z', role: 'authenticated' };
const OTHER = '8f000000-0000-4000-8000-000000000099';
const NB = '8f100000-0000-4000-8000-000000000003';
const NB2 = '8f100000-0000-4000-8000-000000000004';
const P = (n) => `8f200000-0000-4000-8000-00000000003${n}`;
const OTHER_PAGE = '8f200000-0000-4000-8000-000000000049';
const T = '2026-11-01T10:00:00.000Z';
const page = (id, notebook_id, position) => ({ id, notebook_id, position, template: 'blank', content: {}, created_at: T, updated_at: T });
const stroke = (id, target_id, extra = {}) => ({
  id, owner_id: U.id, target_type: 'notebook_page', target_id, page_number: null, type: 'stroke',
  data: { tool: 'pen', color: '#111', width: 3, ink: 'v2', points: Array.from({ length: 100 }, (_, i) => [0.1 + i / 400, 0.2, 0.5]) },
  created_at: T, updated_at: T, deleted_at: null, ...extra,
});

let fake;
let app;
before(async () => {
  fake = await startFakeSupabase({
    port: FAKE_PORT,
    users: { 'tok-clin': U },
    primaryKeys: { workspace_annotations: 'id' },
    tables: {
      profiles: [{ id: U.id, practice_stage: 'professional', professional_status: 'verified', plan: 'free', preferred_language: 'it' }],
      workspace_notebooks: [
        { id: NB, owner_id: U.id, folder_id: null, name: 'Quaderno sintetico', starred: false, last_opened_at: T, last_page_id: P(1), created_at: T, updated_at: T, deleted_at: null },
        { id: NB2, owner_id: U.id, folder_id: null, name: 'Altro', starred: false, last_opened_at: T, last_page_id: OTHER_PAGE, created_at: T, updated_at: T, deleted_at: null },
      ],
      workspace_notebook_pages: [page(P(1), NB, 0), page(P(2), NB, 1), page(P(3), NB, 2), page(OTHER_PAGE, NB2, 0)],
      workspace_annotations: [
        stroke('8f300000-0000-4000-8000-000000000031', P(1)),
        stroke('8f300000-0000-4000-8000-000000000032', P(3)),
        stroke('8f300000-0000-4000-8000-000000000033', P(3), { deleted_at: T }),
        stroke('8f300000-0000-4000-8000-000000000034', OTHER_PAGE),
        stroke('8f300000-0000-4000-8000-000000000035', P(2), { owner_id: OTHER }),
      ],
    },
  });
  app = await startApp({ fakeUrl: fake.url, port: APP_PORT });
});
after(async () => {
  await app?.stop();
  await fake?.close();
});

const call = (path, init = {}) =>
  fetch(`${app.url}${path}`, { ...init, headers: { 'content-type': 'application/json', cookie: sessionCookie('tok-clin', U), ...(init.headers || {}) } });
const positions = () =>
  fake.state.tables.workspace_notebook_pages.filter((p) => p.notebook_id === NB).sort((a, b) => a.position - b.position).map((p) => p.id);

test('thumbnails: each page gets its own live ink, thinned', async () => {
  const res = await call(`/api/workspace/notebooks/${NB}/thumbnails`);
  assert.equal(res.status, 200);
  const { pages } = await res.json();
  assert.deepEqual(Object.keys(pages).sort(), [P(1), P(2), P(3)].sort());
  assert.equal(pages[P(1)].length, 1);
  assert.equal(pages[P(2)].length, 0, "another account's stroke is not shown");
  assert.equal(pages[P(3)].length, 1, 'deleted stroke left out');
  const pts = pages[P(1)][0].data.points;
  assert.ok(pts.length <= 33 && pts.length >= 2, `thinned to ${pts.length}`);
  assert.equal(pts[0].length, 2, 'no pressure');
  assert.ok(!JSON.stringify(pages).includes(OTHER_PAGE));
});

test('reorder: saves a full order, refuses a wrong one', async () => {
  for (const bad of [[P(1), P(2)], [P(1), P(1), P(2)], [P(1), P(2), P(3), OTHER_PAGE], 'x']) {
    const res = await call(`/api/workspace/notebooks/${NB}/pages`, { method: 'PATCH', body: JSON.stringify({ order: bad }) });
    assert.equal(res.status, 400, JSON.stringify(bad));
  }
  assert.deepEqual(positions(), [P(1), P(2), P(3)]);
  const res = await call(`/api/workspace/notebooks/${NB}/pages`, { method: 'PATCH', body: JSON.stringify({ order: [P(2), P(3), P(1)] }) });
  assert.equal(res.status, 200);
  assert.deepEqual(positions(), [P(2), P(3), P(1)]);
  await call(`/api/workspace/notebooks/${NB}/pages`, { method: 'PATCH', body: JSON.stringify({ order: [P(1), P(2), P(3)] }) });
});

test('browser, mouse: drag page 3 to the top', { skip: noBrowser }, async () => {
  const browser = await playwright.chromium.launch({ executablePath: CHROMIUM });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'it-IT', reducedMotion: 'reduce' });
    const [name, value] = sessionCookie('tok-clin', U).split(/=(.*)/s);
    await ctx.addCookies([{ name, value, url: app.url }]);
    const pg = await ctx.newPage();
    await pg.goto(`${app.url}/dashboard/workspace/notebook/${NB}`);
    await pg.getByRole('button', { name: 'Pagine', exact: true }).click();
    const panel = pg.locator('[data-page-thumbnails]');
    await panel.waitFor({ timeout: 20000 });
    const thumbs = panel.locator('[data-thumb-id]');
    await thumbs.nth(2).waitFor();
    assert.equal(await thumbs.count(), 3);
    await pg.waitForFunction(() => document.querySelectorAll('[data-page-thumbnails] img[data-thumb-ink]').length >= 2, null, { timeout: 10000 });

    const third = await thumbs.nth(2).boundingBox();
    const first = await thumbs.nth(0).boundingBox();
    await pg.mouse.move(third.x + third.width / 2, third.y + 60);
    await pg.mouse.down();
    await pg.mouse.move(first.x + first.width / 2, first.y + 40, { steps: 12 });
    await pg.locator('[data-thumb-ghost]').waitFor({ timeout: 2000 });
    await pg.mouse.up();
    for (let i = 0; i < 50 && positions()[0] !== P(3); i++) await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual(positions(), [P(3), P(1), P(2)]);
    // Page 1 is still the open page, now second.
    await pg.getByText('2 di 3').waitFor({ timeout: 5000 });

    // Tap a thumbnail: that page opens.
    await pg.waitForTimeout(500); // a click right after a drop is the drop's own
    await thumbs.nth(0).locator('button').first().click();
    await pg.getByText('1 di 3').waitFor({ timeout: 5000 });
  } finally {
    await browser.close();
  }
});

test('browser, finger: press and hold to lift a page; a quick swipe does not move it', { skip: noBrowser }, async () => {
  await call(`/api/workspace/notebooks/${NB}/pages`, { method: 'PATCH', body: JSON.stringify({ order: [P(1), P(2), P(3)] }) });
  const browser = await playwright.chromium.launch({ executablePath: CHROMIUM });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: false, locale: 'it-IT', reducedMotion: 'reduce' });
    const [name, value] = sessionCookie('tok-clin', U).split(/=(.*)/s);
    await ctx.addCookies([{ name, value, url: app.url }]);
    const pg = await ctx.newPage();
    const cdp = await ctx.newCDPSession(pg);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
    await pg.goto(`${app.url}/dashboard/workspace/notebook/${NB}`);
    await pg.getByRole('button', { name: 'Pagine', exact: true }).click();
    const thumbs = pg.locator('[data-page-thumbnails] [data-thumb-id]');
    await thumbs.nth(2).waitFor({ timeout: 20000 });
    const third = await thumbs.nth(2).boundingBox();
    const first = await thumbs.nth(0).boundingBox();
    const sx = third.x + third.width / 2;
    const sy = third.y + 60;

    // Quick swipe (no hold): nothing moves.
    await touch('touchStart', sx, sy);
    for (let i = 1; i <= 6; i++) await touch('touchMove', sx, sy - i * 30);
    await touch('touchEnd');
    await new Promise((r) => setTimeout(r, 400));
    assert.deepEqual(positions(), [P(1), P(2), P(3)], 'a swipe is a scroll, not a move');

    // Hold, then drag to the top.
    await pg.evaluate(() => (document.querySelector('[data-page-thumbnails] .overflow-y-auto').scrollTop = 0));
    const t3 = await thumbs.nth(2).boundingBox();
    await touch('touchStart', t3.x + t3.width / 2, t3.y + 60);
    await new Promise((r) => setTimeout(r, 500));
    await pg.locator('[data-thumb-ghost]').waitFor({ timeout: 2000 });
    const steps = 10;
    for (let i = 1; i <= steps; i++) await touch('touchMove', t3.x + t3.width / 2, t3.y + 60 + ((first.y + 40 - (t3.y + 60)) * i) / steps);
    await touch('touchEnd');
    for (let i = 0; i < 50 && positions()[0] !== P(3); i++) await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual(positions(), [P(3), P(1), P(2)]);
    await pg.getByText('2 di 3').waitFor({ timeout: 5000 }); // page 1 is still open, now second: the lift opened nothing
  } finally {
    await browser.close();
  }
});

test('browser: a page makes way only once the lifted one covers half of it, going down as going up', { skip: noBrowser }, async () => {
  await call(`/api/workspace/notebooks/${NB}/pages`, { method: 'PATCH', body: JSON.stringify({ order: [P(1), P(2), P(3)] }) });
  const browser = await playwright.chromium.launch({ executablePath: CHROMIUM });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'it-IT', reducedMotion: 'reduce' });
    const [name, value] = sessionCookie('tok-clin', U).split(/=(.*)/s);
    await ctx.addCookies([{ name, value, url: app.url }]);
    const pg = await ctx.newPage();
    await pg.goto(`${app.url}/dashboard/workspace/notebook/${NB}`);
    await pg.getByRole('button', { name: 'Pagine', exact: true }).click();
    const thumbs = pg.locator('[data-page-thumbnails] [data-thumb-id]');
    await thumbs.nth(2).waitFor({ timeout: 20000 });
    // Mid-drag the list is not re-rendered: pages slide out of the way with a
    // transform. Page 2 has moved up once it makes way.
    const page2Up = () => pg.evaluate((id) => {
      const el = document.querySelector(`[data-page-thumbnails] [data-thumb-id="${id}"]`);
      return new DOMMatrix(getComputedStyle(el).transform).m42 < -20;
    }, P(2));
    const order = async () => ((await page2Up()) ? [P(2), P(1), P(3)] : [P(1), P(2), P(3)]);
    const a = await thumbs.nth(0).boundingBox();
    const b = await thumbs.nth(1).boundingBox();
    const x = a.x + a.width / 2;
    const y0 = a.y + 60;
    await pg.mouse.move(x, y0);
    await pg.mouse.down();
    // Down by a third of a page: page 2 stays put (it used to swap at once).
    await pg.mouse.move(x, y0 + a.height / 3, { steps: 6 });
    await pg.locator('[data-thumb-ghost]').waitFor({ timeout: 2000 });
    assert.deepEqual(await order(), [P(1), P(2), P(3)], 'no swap before covering half of page 2');
    // Past page 2's middle: it makes way.
    await pg.mouse.move(x, y0 + (b.y - a.y) + 12, { steps: 6 });
    await pg.waitForTimeout(300); // the glide
    assert.deepEqual(await order(), [P(2), P(1), P(3)], 'swapped once over half of page 2');
    // Back up a little: it stays (no flicker back and forth).
    await pg.mouse.move(x, y0 + (b.y - a.y) - a.height / 3, { steps: 4 });
    assert.deepEqual(await order(), [P(2), P(1), P(3)], 'no swap back on a small move');
    await pg.mouse.up();
    for (let i = 0; i < 50 && positions()[0] !== P(2); i++) await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual(positions(), [P(2), P(1), P(3)]);
  } finally {
    await browser.close();
  }
});

test('bookmarks: mark a page, see the ribbon, list only marked pages, unmark', { skip: noBrowser }, async () => {
  const browser = await playwright.chromium.launch({ executablePath: CHROMIUM });
  const row = (id) => fake.state.tables.workspace_notebook_pages.find((p) => p.id === id);
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'it-IT', reducedMotion: 'reduce' });
    const [name, value] = sessionCookie('tok-clin', U).split(/=(.*)/s);
    await ctx.addCookies([{ name, value, url: app.url }]);
    const pg = await ctx.newPage();
    await pg.goto(`${app.url}/dashboard/workspace/notebook/${NB}?page=${P(2)}`);
    const mark = pg.locator('[data-page-bookmark]');
    await mark.waitFor({ timeout: 20000 });
    assert.equal(await mark.getAttribute('aria-pressed'), 'false');
    await mark.click();
    for (let i = 0; i < 50 && !row(P(2)).content?.bookmarked; i++) await new Promise((r) => setTimeout(r, 100));
    assert.equal(row(P(2)).content.bookmarked, true, 'saved on the page');
    assert.equal(await mark.getAttribute('aria-pressed'), 'true');

    await pg.getByRole('button', { name: 'Pagine', exact: true }).click();
    const panel = pg.locator('[data-page-thumbnails]');
    await panel.locator('[data-thumb-id]').nth(2).waitFor();
    assert.equal(await panel.locator('[data-thumb-bookmarked]').count(), 1, 'one ribbon');
    await panel.locator('[data-thumbs-only-bookmarked]').click();
    assert.equal(await panel.locator('[data-thumb-id]').count(), 1, 'only the marked page');
    assert.equal(await panel.locator('[data-thumb-id]').first().getAttribute('data-thumb-id'), P(2));
    await panel.locator('[data-thumbs-only-bookmarked]').click();
    assert.equal(await panel.locator('[data-thumb-id]').count(), 3, 'all pages again');

    // Survives a reload, then unmark.
    await pg.reload();
    await mark.waitFor({ timeout: 20000 });
    assert.equal(await mark.getAttribute('aria-pressed'), 'true');
    await mark.click();
    for (let i = 0; i < 50 && row(P(2)).content?.bookmarked; i++) await new Promise((r) => setTimeout(r, 100));
    assert.equal(row(P(2)).content.bookmarked, undefined, 'unmarked');
  } finally {
    await browser.close();
  }
});

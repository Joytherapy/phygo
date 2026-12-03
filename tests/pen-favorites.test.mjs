// Favourite pens in the notebook toolbar, in a real browser (Playwright)
// against the fake Supabase, synthetic data only:
//   - the star saves the current pen (colour + thickness); a saved pen shows
//     in the toolbar and one tap brings it back, also for the highlighter;
//   - ink drawn after picking a favourite uses its colour and thickness;
//   - favourites survive a reload (this device), and the star removes one.
// Skipped when Playwright/Chromium are not installed on this machine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { startFakeSupabase, sessionCookie } from './support/fake-supabase.mjs';
import { startApp } from './support/app.mjs';

const FAKE_PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54799);
const APP_PORT = Number(process.env.PEN_FAVORITES_APP_PORT ?? 3809);
const CHROMIUM = process.env.PLAYWRIGHT_CHROMIUM ?? '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';

let playwright = null;
for (const [base, name] of [[process.cwd() + '/', 'playwright'], ['/opt/node22/lib/node_modules/', 'playwright'], ['/opt/node-tools/', 'playwright-core']]) {
  try {
    playwright = createRequire(base)(name);
    break;
  } catch {}
}
const skip = !playwright || !fs.existsSync(CHROMIUM) ? 'Playwright/Chromium not available' : false;

const U = { id: '8f000000-0000-4000-8000-000000000001', email: 'clinician@test.invalid', email_confirmed_at: '2026-01-01T00:00:00Z', role: 'authenticated' };
const NB = '8f100000-0000-4000-8000-000000000002';
const PAGE = '8f200000-0000-4000-8000-000000000002';
const T = '2026-11-01T10:00:00.000Z';
const NOTE = '8f300000-0000-4000-8000-000000000077';

let fake;
let app;
let browser;
before(async () => {
  if (skip) return;
  fake = await startFakeSupabase({
    port: FAKE_PORT,
    users: { 'tok-clin': U },
    primaryKeys: { workspace_annotations: 'id' },
    tables: {
      profiles: [{ id: U.id, practice_stage: 'professional', professional_status: 'verified', plan: 'free', preferred_language: 'it' }],
      workspace_notebooks: [{ id: NB, owner_id: U.id, folder_id: null, name: 'Quaderno sintetico', starred: false, last_opened_at: T, last_page_id: PAGE, created_at: T, updated_at: T, deleted_at: null }],
      workspace_notebook_pages: [{ id: PAGE, notebook_id: NB, position: 0, template: 'blank', content: {}, created_at: T, updated_at: T }],
      workspace_annotations: [
        { id: NOTE, owner_id: U.id, target_type: 'notebook_page', target_id: PAGE, page_number: null, type: 'text', data: { x: 0.55, y: 0.38, body: 'Nota sintetica', color: '#111111', fontSize: 14, width: 0.2 }, created_at: T, updated_at: T, deleted_at: null },
      ],
    },
  });
  app = await startApp({ fakeUrl: fake.url, port: APP_PORT });
  browser = await playwright.chromium.launch({ executablePath: CHROMIUM });
});
after(async () => {
  await browser?.close();
  await app?.stop();
  await fake?.close();
});

async function until(check, label) {
  for (let i = 0; i < 80; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`timed out waiting for ${label}`);
}

const live = () => fake.state.tables.workspace_annotations.filter((a) => a.type === 'stroke' && !a.deleted_at);
const firstX = (r) => (typeof r.data === 'string' ? JSON.parse(r.data) : r.data).points[0][0];


const strokes = () => fake.state.tables.workspace_annotations.filter((a) => a.type === 'stroke' && !a.deleted_at);
const parse = (r) => (typeof r.data === 'string' ? JSON.parse(r.data) : r.data);

test('favourite pens: save, pick, draw with it, survive a reload, remove', { skip }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'it-IT', reducedMotion: 'reduce' });
  const [name, value] = sessionCookie('tok-clin', U).split(/=(.*)/s);
  await ctx.addCookies([{ name, value, url: app.url }]);
  const page = await ctx.newPage();
  try {
    await page.goto(`${app.url}/dashboard/workspace/notebook/${NB}`);
    const svg = page.locator('svg[preserveAspectRatio="none"]').first();
    await svg.waitFor({ timeout: 20000 });
    await page.waitForTimeout(500);
    const box = await svg.boundingBox();
    const at = (x, y) => [box.x + x, box.y + y];
    const stroke = async (y) => {
      await page.mouse.move(...at(100, y));
      await page.mouse.down();
      await page.mouse.move(...at(220, y + 10), { steps: 8 });
      await page.mouse.up();
    };
    const favs = page.locator('[data-favorite]');
    const star = (saved) => page.getByRole('button', { name: saved ? 'Togli questa penna dai preferiti' : 'Salva questa penna nei preferiti' });

    // Blue, thickest: save it.
    await page.getByRole('button', { name: 'Penna', exact: true }).click();
    await page.getByRole('button', { name: '#4F7CFF', exact: true }).click();
    await page.getByRole('button', { name: 'Spessore 5.5', exact: true }).click();
    assert.equal(await favs.count(), 0);
    await star(false).click();
    await favs.first().waitFor();
    assert.equal(await favs.first().getAttribute('data-favorite'), 'pen:#4F7CFF:5.5');
    assert.ok(await star(true).count(), 'the star shows it is saved');

    // A highlighter favourite too.
    await page.getByRole('button', { name: 'Evidenziatore', exact: true }).click();
    await page.getByRole('button', { name: '#5CE488', exact: true }).click();
    await star(false).click();
    await until(async () => (await favs.count()) === 2, 'two favourites');

    // Back to the pen with other settings, then pick the blue favourite: draws blue and thick.
    await page.getByRole('button', { name: 'Penna', exact: true }).click();
    await page.getByRole('button', { name: '#EF4444', exact: true }).click();
    await page.getByRole('button', { name: 'Spessore 2', exact: true }).click();
    await page.getByRole('button', { name: 'Evidenziatore', exact: true }).click(); // away from the pen
    await page.locator('[data-favorite="pen:#4F7CFF:5.5"]').click();
    assert.equal(await page.getByRole('button', { name: 'Penna', exact: true }).getAttribute('class').then((c) => c.includes('7C83FF')), true, 'pen tool picked');
    await stroke(300);
    await until(() => strokes().length === 1, 'stroke saved');
    assert.deepEqual([parse(strokes()[0]).color, parse(strokes()[0]).width, parse(strokes()[0]).tool], ['#4F7CFF', 5.5, 'pen']);

    // The highlighter favourite.
    await page.locator('[data-favorite^="highlighter:#5CE488"]').click();
    await stroke(400);
    await until(() => strokes().length === 2, 'marker stroke saved');
    const m = parse(strokes().find((r) => parse(r).tool === 'highlighter'));
    assert.equal(m.color, '#5CE488');

    // Reload: still there. Remove the blue one with the star.
    await page.reload();
    await svg.waitFor({ timeout: 20000 });
    await page.getByRole('button', { name: 'Penna', exact: true }).click();
    await until(async () => (await favs.count()) === 2, 'favourites after reload');
    // iPad portrait: the toolbar still fits (wraps, nothing off screen).
    await page.setViewportSize({ width: 820, height: 1180 });
    await page.waitForTimeout(300);
    const bar = await page.locator('[data-pen-favorites]').boundingBox();
    assert.ok(bar && bar.x >= 0 && bar.x + bar.width <= 820, 'favourites inside the screen');
    await page.screenshot({ path: '/tmp/pen-favorites-ipad.png', clip: { x: 0, y: 0, width: 820, height: 220 } });
    await page.locator('[data-favorite="pen:#4F7CFF:5.5"]').click();
    await star(true).click();
    await until(async () => (await favs.count()) === 1, 'one removed');
    assert.ok(await star(false).count(), 'star empty again');
  } finally {
    await ctx.close();
  }
});

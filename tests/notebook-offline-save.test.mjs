// Notebook strokes survive a lost connection, in a real browser (Playwright)
// against the fake Supabase, synthetic data only:
//   - a stroke drawn while saving fails (connection lost) stays on the page;
//   - after a reload (as if Safari had closed the tab) it is still there,
//     read back from the device;
//   - when the connection returns it reaches the server exactly once.
// Skipped when Playwright/Chromium are not installed on this machine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { startFakeSupabase, sessionCookie } from './support/fake-supabase.mjs';
import { startApp } from './support/app.mjs';

const FAKE_PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54798);
const APP_PORT = Number(process.env.NOTEBOOK_OFFLINE_APP_PORT ?? 3802);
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
const NB = '8f100000-0000-4000-8000-000000000001';
const PAGE = '8f200000-0000-4000-8000-000000000001';
const T = '2026-11-01T10:00:00.000Z';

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
      workspace_annotations: [],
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

const strokes = (page) => page.locator('svg[preserveAspectRatio="none"] path').count();
const rows = () => fake.state.tables.workspace_annotations.filter((a) => a.type === 'stroke' && !a.deleted_at);

test('a stroke written offline survives a reload and is saved once the connection returns', { skip }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'it-IT', reducedMotion: 'reduce' });
  const [name, value] = sessionCookie('tok-clin', U).split(/=(.*)/s);
  await ctx.addCookies([{ name, value, url: app.url }]);
  const page = await ctx.newPage();
  // Saving fails (the server cannot store annotations), as when the
  // connection drops. Done on the fake database rather than by blocking
  // requests in the browser, so requests sent while the page unloads are
  // covered too.
  fake.state.failTables.add('workspace_annotations');
  try {
    await page.goto(`${app.url}/dashboard/workspace/notebook/${NB}`);
    const svg = page.locator('svg[preserveAspectRatio="none"]').first();
    await svg.waitFor({ timeout: 20000 });
    await page.waitForTimeout(500);
    const before = await strokes(page);

    const box = await svg.boundingBox();
    await page.mouse.move(box.x + 120, box.y + 120);
    await page.mouse.down();
    await page.mouse.move(box.x + 320, box.y + 200, { steps: 12 });
    await page.mouse.up();
    await until(async () => (await strokes(page)) === before + 1, 'stroke on the page');
    await page.waitForTimeout(600);
    assert.equal(rows().length, 0, 'nothing stored while saving fails');

    // Safari closes the tab / the page reloads: the stroke comes back from the device.
    await page.reload();
    await svg.waitFor({ timeout: 20000 });
    await until(async () => (await strokes(page)) === before + 1, 'stroke still there after reload');
    assert.equal(rows().length, 0, 'still nothing stored');

    // Connection back.
    fake.state.failTables.delete('workspace_annotations');
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await until(() => rows().length === 1, 'stroke saved on the server');
    await page.waitForTimeout(800);
    assert.equal(rows().length, 1, 'saved exactly once');
    assert.equal(rows()[0].target_id, PAGE);
  } finally {
    await ctx.close();
  }
});

test('a stroke erased right after it is drawn stays deleted on the server', { skip }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'it-IT', reducedMotion: 'reduce' });
  const [name, value] = sessionCookie('tok-clin', U).split(/=(.*)/s);
  await ctx.addCookies([{ name, value, url: app.url }]);
  const page = await ctx.newPage();
  try {
    await page.goto(`${app.url}/dashboard/workspace/notebook/${NB}`);
    const svg = page.locator('svg[preserveAspectRatio="none"]').first();
    await svg.waitFor({ timeout: 20000 });
    await page.waitForTimeout(500);
    const before = await strokes(page);
    const rowsBefore = rows().length;
    const box = await svg.boundingBox();

    // Draw a short horizontal line, then erase across it at once (well within a second).
    await page.mouse.move(box.x + 200, box.y + 400);
    await page.mouse.down();
    await page.mouse.move(box.x + 420, box.y + 400, { steps: 10 });
    await page.mouse.up();
    await until(async () => (await strokes(page)) === before + 1, 'stroke drawn');
    await page.getByRole('button', { name: 'Gomma', exact: true }).click();
    await page.mouse.move(box.x + 180, box.y + 400);
    await page.mouse.down();
    await page.mouse.move(box.x + 440, box.y + 400, { steps: 20 });
    await page.mouse.up();

    await until(async () => (await strokes(page)) === before, 'stroke gone from the page');
    await page.waitForTimeout(1500);
    assert.equal(rows().length, rowsBefore, 'no new live stroke row left on the server');

    await page.reload();
    await svg.waitFor({ timeout: 20000 });
    await page.waitForTimeout(800);
    assert.equal(await strokes(page), before, 'still gone after reload');
  } finally {
    await ctx.close();
  }
});

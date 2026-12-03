// Draw and hold, in a real browser (Playwright) against the fake Supabase,
// synthetic data only:
//   - a round loop drawn with the pen and held still becomes an ellipse
//     (a shape row, no ink row); Undo takes it away;
//   - a straight stroke held still becomes a line;
//   - a stroke that is lifted without holding stays ink, and so does a held
//     scribble that is no shape.
// Skipped when Playwright/Chromium are not installed on this machine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { startFakeSupabase, sessionCookie } from './support/fake-supabase.mjs';
import { startApp } from './support/app.mjs';

const FAKE_PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54799);
const APP_PORT = Number(process.env.NOTEBOOK_SNAP_APP_PORT ?? 3807);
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


const rows = (type) => fake.state.tables.workspace_annotations.filter((a) => a.type === type && !a.deleted_at);
const parse = (r) => (typeof r.data === 'string' ? JSON.parse(r.data) : r.data);

test('draw and hold: loops and lines become shapes, the rest stays ink', { skip }, async () => {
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
    await page.getByRole('button', { name: 'Penna', exact: true }).click();
    const draw = async (pts, holdMs) => {
      await page.mouse.move(...at(...pts[0]));
      await page.mouse.down();
      for (const p of pts.slice(1)) await page.mouse.move(...at(...p));
      if (holdMs) await page.waitForTimeout(holdMs);
      await page.mouse.up();
    };
    const loop = Array.from({ length: 61 }, (_, i) => {
      const t = (i / 60) * Math.PI * 2.05 - Math.PI / 2;
      return [300 + 90 * Math.cos(t) + Math.sin(i * 1.7) * 2, 250 + 60 * Math.sin(t) + Math.cos(i * 2.3) * 2];
    });

    // A loop, held: an ellipse.
    await draw(loop, 800);
    await until(() => rows('shape').length === 1, 'ellipse saved');
    const e = parse(rows('shape')[0]);
    assert.equal(e.kind, 'ellipse');
    const w = box.width;
    assert.ok(Math.abs((e.x2 - e.x1) * w - 180) < 12, `ellipse width about 180 px (${(e.x2 - e.x1) * w})`);
    assert.equal(rows('stroke').length, 0, 'no ink saved for it');
    assert.ok(await page.locator('svg[preserveAspectRatio="none"] ellipse').count(), 'drawn as an ellipse');

    // Undo: gone.
    await page.getByRole('button', { name: 'Annulla', exact: true }).click();
    await until(() => rows('shape').length === 0, 'ellipse undone');

    // The same loop, lifted at once: ink.
    await draw(loop.map(([x, y]) => [x, y + 250]), 0);
    await until(() => rows('stroke').length === 1, 'loop kept as ink');
    assert.equal(rows('shape').length, 0);

    // A straight stroke, held: a line.
    await draw(Array.from({ length: 21 }, (_, i) => [150 + i * 15, 650 + i * 3 + (i % 2)]), 800);
    await until(() => rows('shape').length === 1, 'line saved');
    assert.equal(parse(rows('shape')[0]).kind, 'line');

    // A held scribble: ink.
    await draw(Array.from({ length: 50 }, (_, i) => [600 + i * 6, 250 + Math.sin(i / 2) * 18]), 800);
    await until(() => rows('stroke').length === 2, 'scribble kept as ink');
    assert.equal(rows('shape').length, 1);
  } finally {
    await ctx.close();
  }
});

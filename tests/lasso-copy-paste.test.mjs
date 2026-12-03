// Copy and paste with the lasso (GoodNotes-style), in a real browser
// (Playwright) against the fake Supabase, synthetic data only:
//   - a loop round a stroke and a shape, "Copia", another page: "Incolla"
//     adds the same ink at the same place, selected;
//   - pasted on the page it came from, the copy lands a little down and right;
//   - pasted in another notebook, on a page of another shape (a landscape
//     photo page), the ink keeps its proportions and stays on the page;
//   - nothing copied: no "Incolla".
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { startFakeSupabase, sessionCookie } from './support/fake-supabase.mjs';
import { startApp } from './support/app.mjs';

const FAKE_PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54799);
const APP_PORT = Number(process.env.LASSO_PASTE_APP_PORT ?? 3815);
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
const NB = '8f100000-0000-4000-8000-000000000081';
const NB2 = '8f100000-0000-4000-8000-000000000082';
const P1 = '8f200000-0000-4000-8000-000000000081';
const P2 = '8f200000-0000-4000-8000-000000000082';
const Q1 = '8f200000-0000-4000-8000-000000000083';
const T = '2026-11-01T10:00:00.000Z';
const STROKE = { tool: 'pen', color: '#a1b2c3', width: 3, points: [[0.2, 0.2, 0.5], [0.3, 0.22, 0.5], [0.4, 0.25, 0.5]] };
const SHAPE = { kind: 'rect', color: '#c3b2a1', width: 2, x1: 0.22, y1: 0.27, x2: 0.36, y2: 0.32 };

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
      workspace_notebooks: [
        { id: NB, owner_id: U.id, folder_id: null, name: 'Quaderno uno', starred: false, last_opened_at: T, last_page_id: P1, created_at: T, updated_at: T, deleted_at: null },
        { id: NB2, owner_id: U.id, folder_id: null, name: 'Quaderno due', starred: false, last_opened_at: T, last_page_id: Q1, created_at: T, updated_at: T, deleted_at: null },
      ],
      workspace_notebook_pages: [
        { id: P1, notebook_id: NB, position: 0, template: 'blank', content: { format: 'a4' }, created_at: T, updated_at: T },
        { id: P2, notebook_id: NB, position: 1, template: 'blank', content: { format: 'a4' }, created_at: T, updated_at: T },
        // A landscape photo page (2:1): another shape of page.
        { id: Q1, notebook_id: NB2, position: 0, template: 'blank', content: { background: { storageKey: `${U.id}/panorama.jpg`, naturalWidth: 2000, naturalHeight: 1000 } }, created_at: T, updated_at: T },
      ],
      workspace_annotations: [
        { id: '8f300000-0000-4000-8000-000000000081', owner_id: U.id, target_type: 'notebook_page', target_id: P1, page_number: null, type: 'stroke', data: STROKE, created_at: T, updated_at: T, deleted_at: null },
        { id: '8f300000-0000-4000-8000-000000000082', owner_id: U.id, target_type: 'notebook_page', target_id: P1, page_number: null, type: 'shape', data: SHAPE, created_at: T, updated_at: T, deleted_at: null },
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
const parse = (r) => (typeof r.data === 'string' ? JSON.parse(r.data) : r.data);
const rowsOn = (pageId) => fake.state.tables.workspace_annotations.filter((a) => a.target_id === pageId && !a.deleted_at);
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) < tol, `${msg}: ${a} vs ${b}`);

test('lasso: copy on one page, paste on another, in place; again on the same page, offset; in another notebook, proportions kept', { skip }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'it-IT', reducedMotion: 'reduce' });
  const [name, value] = sessionCookie('tok-clin', U).split(/=(.*)/s);
  await ctx.addCookies([{ name, value, url: app.url }]);
  const page = await ctx.newPage();
  const openPage = async (nb, pageId) => {
    await page.goto(`${app.url}/dashboard/workspace/notebook/${nb}?page=${pageId}`);
    const svg = page.locator('svg[preserveAspectRatio="none"]').first();
    await svg.waitFor({ timeout: 30000 });
    await page.waitForTimeout(800);
    await page.getByRole('button', { name: /^Lazo/ }).click();
    return svg.boundingBox();
  };
  try {
    let box = await openPage(NB, P1);
    assert.equal(await page.locator('[data-lasso-paste]').count(), 0, 'nothing copied yet: no paste');
    // Loop round the stroke and the rectangle.
    const at = (fx, fy) => [box.x + fx * box.width, box.y + fy * box.height];
    await page.mouse.move(...at(0.15, 0.15));
    await page.mouse.down();
    for (const [x, y] of [[0.45, 0.15], [0.45, 0.36], [0.15, 0.36], [0.15, 0.16]]) await page.mouse.move(...at(x, y), { steps: 6 });
    await page.mouse.up();
    await page.locator('[data-lasso-copy]').click();
    await page.getByText('Copiato', { exact: true }).waitFor({ timeout: 2000 });

    // Page 2: paste, in the same place.
    box = await openPage(NB, P2);
    await page.locator('[data-lasso-paste]').click();
    await until(() => rowsOn(P2).length === 2, 'two pasted on page 2');
    const s2 = parse(rowsOn(P2).find((a) => a.type === 'stroke'));
    const r2 = parse(rowsOn(P2).find((a) => a.type === 'shape'));
    assert.deepEqual(s2.points, STROKE.points, 'same ink, same place');
    assert.equal(s2.color, STROKE.color);
    assert.deepEqual([r2.x1, r2.y1, r2.x2, r2.y2], [SHAPE.x1, SHAPE.y1, SHAPE.x2, SHAPE.y2]);
    assert.ok(await page.locator('[data-lasso-selection]').count(), 'the pasted ink is selected, ready to move');

    // Back on page 1, where the originals are: the copy is offset.
    box = await openPage(NB, P1);
    await page.locator('[data-lasso-paste]').click();
    await until(() => rowsOn(P1).length === 4, 'pasted on page 1');
    const strokes1 = rowsOn(P1).filter((a) => a.type === 'stroke').map(parse);
    const copy = strokes1.find((d) => d.points[0][0] !== STROKE.points[0][0]);
    near(copy.points[0][0], 0.25, 1e-6, 'offset right');
    near(copy.points[0][1], 0.25, 1e-6, 'offset down');

    // Another notebook, a landscape photo page: y rescaled, still on the page.
    box = await openPage(NB2, Q1);
    await page.locator('[data-lasso-paste]').click();
    await until(() => rowsOn(Q1).length === 2, 'pasted in the other notebook');
    const s3 = parse(rowsOn(Q1).find((a) => a.type === 'stroke'));
    const k = Math.SQRT2 / 0.5; // A4 height/width over the photo page's
    near(s3.points[0][0], 0.2, 1e-6, 'x kept');
    near(s3.points[2][1] - s3.points[0][1], (0.25 - 0.2) * k, 3e-3, 'proportions kept');
    for (const a of rowsOn(Q1).map(parse)) for (const v of a.points ? a.points.map((p) => p[1]) : [a.y1, a.y2]) assert.ok(v >= 0 && v <= 1, `on the page: ${v}`);
  } finally {
    await ctx.close();
  }
});

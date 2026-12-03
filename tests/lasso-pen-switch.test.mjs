// Field report (iPad, Apple Pencil): after a lasso copy and paste the pen
// "would not switch back" and the lasso kept working. Against the fake
// Supabase, synthetic data only:
//   - a tool is chosen on pointerdown too, so a Pencil tap that never
//     becomes a click still switches it (here: a pen pointerdown alone);
//   - choosing a tool lets go of a note being typed;
//   - the "Incolla" pill goes once used, and can be closed, until something
//     new is copied; the pen writes again after it all.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { startFakeSupabase, sessionCookie } from './support/fake-supabase.mjs';
import { startApp } from './support/app.mjs';

const FAKE_PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54799);
const APP_PORT = Number(process.env.LASSO_PEN_APP_PORT ?? 3827);
const CHROMIUM = process.env.PLAYWRIGHT_CHROMIUM ?? '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
let playwright = null;
for (const [base, name] of [[process.cwd() + '/', 'playwright'], ['/opt/node22/lib/node_modules/', 'playwright'], ['/opt/node-tools/', 'playwright-core']]) {
  try {
    playwright = createRequire(base)(name);
    break;
  } catch {}
}
const skip = !playwright || !fs.existsSync(CHROMIUM) ? 'Playwright/Chromium not available' : false;

const U = { id: '8a000000-0000-4000-8000-000000000001', email: 'student@test.invalid', email_confirmed_at: '2026-01-01T00:00:00Z', role: 'authenticated' };
const NB = '8a100000-0000-4000-8000-0000000000a1';
const P1 = '8a200000-0000-4000-8000-0000000000a1';
const P2 = '8a200000-0000-4000-8000-0000000000a2';
const T = '2026-11-01T10:00:00.000Z';

let fake;
let app;
before(async () => {
  if (skip) return;
  fake = await startFakeSupabase({
    port: FAKE_PORT,
    users: { tok: U },
    primaryKeys: { workspace_annotations: 'id' },
    tables: {
      profiles: [{ id: U.id, practice_stage: 'student', plan: 'free', preferred_language: 'it' }],
      workspace_notebooks: [{ id: NB, owner_id: U.id, folder_id: null, name: 'Spalla', starred: false, last_opened_at: T, last_page_id: P1, created_at: T, updated_at: T, deleted_at: null }],
      workspace_notebook_pages: [
        { id: P1, notebook_id: NB, position: 0, template: 'blank', content: { format: 'a4' }, created_at: T, updated_at: T },
        { id: P2, notebook_id: NB, position: 1, template: 'ruled', content: { format: 'a4', layout: 'cornell' }, created_at: T, updated_at: T },
      ],
      workspace_annotations: [
        { id: '8a300000-0000-4000-8000-000000000001', owner_id: U.id, target_type: 'notebook_page', target_id: P1, page_number: null, type: 'stroke', data: { tool: 'pen', color: '#111111', width: 3, points: [[0.2, 0.15], [0.4, 0.18]] }, created_at: T, updated_at: T, deleted_at: null },
      ],
    },
  });
  fake.state.openaiForward = async () => ({ status: 200, json: { choices: [{ message: { content: '{"text":""}' } }] } });
  app = await startApp({ fakeUrl: fake.url, port: APP_PORT });
});
after(async () => {
  await app?.stop();
  await fake?.close();
});

const strokesOn = (id) => fake.state.tables.workspace_annotations.filter((a) => a.target_id === id && !a.deleted_at && a.type === 'stroke');
const until = async (fn, what, ms = 15000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`timed out: ${what}`);
};

test('after lasso copy and paste: a Pencil touch on the pen switches back, the paste pill goes, the pen writes', { skip }, async () => {
  const browser = await playwright.chromium.launch({ executablePath: CHROMIUM });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 1024 }, locale: 'it-IT', reducedMotion: 'reduce' });
    const [name, value] = sessionCookie('tok', U).split(/=(.*)/s);
    await ctx.addCookies([{ name, value, url: app.url }]);
    const pg = await ctx.newPage();
    await pg.goto(`${app.url}/dashboard/workspace/notebook/${NB}?page=${P1}`);
    const svg = pg.locator('svg[preserveAspectRatio="none"]').first();
    await svg.waitFor({ timeout: 30000 });
    await pg.waitForTimeout(800);
    const active = () => pg.evaluate(() => [...document.querySelectorAll('[data-tool]')].filter((b) => /7C83FF\]\/10/.test(b.className)).map((b) => b.getAttribute('data-tool')));
    await pg.locator('[data-tool="lasso"]').click();
    let box = await svg.boundingBox();
    const at = (fx, fy) => [box.x + fx * box.width, box.y + fy * box.height];
    await pg.mouse.move(...at(0.1, 0.1));
    await pg.mouse.down();
    for (const [x, y] of [[0.5, 0.1], [0.5, 0.25], [0.1, 0.25], [0.1, 0.11]]) await pg.mouse.move(...at(x, y), { steps: 6 });
    await pg.mouse.up();
    await pg.locator('[data-lasso-copy]').click();
    await pg.locator('button[aria-label="Next page"]').click();
    await pg.waitForTimeout(1000);
    await pg.locator('[data-lasso-paste]').click();
    await until(() => strokesOn(P2).length === 1, 'pasted');
    await pg.waitForTimeout(300);
    assert.equal(await pg.locator('[data-lasso-paste]').count(), 0, 'paste pill gone once used');

    // A Pencil touch on the pen: pointerdown only (no click follows).
    await pg.locator('[data-tool="pen"]').evaluate((b) => {
      const r = b.getBoundingClientRect();
      b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'pen', pointerId: 7, clientX: r.x + 5, clientY: r.y + 5, isPrimary: true }));
    });
    await pg.waitForTimeout(200);
    assert.deepEqual(await active(), ['pen']);
    box = await svg.boundingBox();
    await pg.mouse.move(...at(0.3, 0.4));
    await pg.mouse.down();
    await pg.mouse.move(...at(0.6, 0.42), { steps: 10 });
    await pg.mouse.up();
    await until(() => strokesOn(P2).length === 2, 'the pen writes');

    // Back to the lasso: the pill stays closed (nothing new copied); a new copy brings it back; x closes it.
    await pg.locator('[data-tool="lasso"]').click();
    await pg.waitForTimeout(200);
    assert.equal(await pg.locator('[data-lasso-paste]').count(), 0);
    await pg.mouse.move(...at(0.25, 0.35));
    await pg.mouse.down();
    for (const [x, y] of [[0.65, 0.35], [0.65, 0.47], [0.25, 0.47], [0.25, 0.36]]) await pg.mouse.move(...at(x, y), { steps: 6 });
    await pg.mouse.up();
    await pg.locator('[data-lasso-copy]').click();
    await pg.mouse.click(...at(0.85, 0.55)); // deselect (its empty loop note fades)
    await pg.locator('[data-lasso-paste]').waitFor({ timeout: 6000 });
    await pg.locator('[data-lasso-paste-hide]').click();
    assert.equal(await pg.locator('[data-lasso-paste]').count(), 0, 'closed');

    // Typing a note, then the pen: the note lets go of the focus.
    await pg.locator('[data-tool="text"]').click();
    await pg.mouse.click(...at(0.5, 0.6));
    await pg.waitForTimeout(400);
    const focused = await pg.evaluate(() => document.activeElement?.tagName);
    if (focused === 'TEXTAREA') {
      await pg.locator('[data-tool="pen"]').click();
      assert.notEqual(await pg.evaluate(() => document.activeElement?.tagName), 'TEXTAREA');
    }
    assert.deepEqual(await active(), focused === 'TEXTAREA' ? ['pen'] : ['text']);
  } finally {
    await browser.close();
  }
});

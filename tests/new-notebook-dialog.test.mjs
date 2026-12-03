// "New notebook" on an iPad with the keyboard up (a short viewport): the
// keyboard does not open by itself, and when the options don't fit, a
// visible "more options below" scrolls to the templates. Synthetic data only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { startFakeSupabase, sessionCookie } from './support/fake-supabase.mjs';
import { startApp } from './support/app.mjs';

const FAKE_PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54799);
const APP_PORT = Number(process.env.NEW_NOTEBOOK_APP_PORT ?? 3820);
const CHROMIUM = process.env.PLAYWRIGHT_CHROMIUM ?? '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
let playwright = null;
for (const [base, name] of [[process.cwd() + '/', 'playwright'], ['/opt/node22/lib/node_modules/', 'playwright'], ['/opt/node-tools/', 'playwright-core']]) {
  try {
    playwright = createRequire(base)(name);
    break;
  } catch {}
}
const skip = !playwright || !fs.existsSync(CHROMIUM) ? 'Playwright/Chromium not available' : false;
const U = { id: '8d000000-0000-4000-8000-000000000001', email: 'student@test.invalid', email_confirmed_at: '2026-01-01T00:00:00Z', role: 'authenticated' };

let fake;
let app;
before(async () => {
  fake = await startFakeSupabase({
    port: FAKE_PORT,
    users: { tok: U },
    tables: { profiles: [{ id: U.id, practice_stage: 'student', plan: 'free', preferred_language: 'it' }], workspace_folders: [], workspace_documents: [], workspace_notebooks: [], workspace_notebook_pages: [] },
  });
  app = await startApp({ fakeUrl: fake.url, port: APP_PORT });
});
after(async () => {
  await app?.stop();
  await fake?.close();
});

test('new notebook on a touch screen with little room: no keyboard at once, "more options" reaches the templates', { skip }, async () => {
  const browser = await playwright.chromium.launch({ executablePath: CHROMIUM });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 470 }, hasTouch: true, isMobile: true, locale: 'it-IT' });
    const [name, value] = sessionCookie('tok', U).split(/=(.*)/s);
    await ctx.addCookies([{ name, value, url: app.url }]);
    const pg = await ctx.newPage();
    await pg.goto(`${app.url}/dashboard/workspace`);
    await pg.getByRole('button', { name: /Nuovo notebook/ }).first().click();
    const input = pg.getByPlaceholder('Nome del notebook');
    await input.waitFor();
    await pg.waitForTimeout(500);
    assert.equal(await input.evaluate((el) => el === document.activeElement), false, 'the keyboard does not open by itself');
    // Typing the name (keyboard up): the templates are right under it, no scrolling.
    await input.focus();
    const cornell = pg.locator('[data-new-notebook-template="cornell"]');
    const inView = () => cornell.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const box = document.querySelector('[data-new-notebook-options]').getBoundingClientRect();
      return r.top >= box.top && r.bottom <= box.bottom;
    });
    assert.ok(await inView(), 'templates visible without scrolling');
    assert.match(await cornell.innerText(), /Studio \(Cornell\)/);
    // The rest (format, paper colour) is below, and says so.
    const more = pg.locator('[data-new-notebook-more]');
    await more.waitFor({ timeout: 5000 });
    assert.match(await more.innerText(), /Altre opzioni sotto/);
    await cornell.click();
    await pg.locator('[data-cornell-hint]').waitFor();
    await more.click();
    await pg.waitForTimeout(600);
    assert.equal(await more.count(), 0, 'scrolled to the end: no more hint');
    await input.fill('Spalla');
    await pg.getByRole('button', { name: 'Crea' }).click();
    for (let i = 0; i < 50 && !fake.state.tables.workspace_notebooks.length; i++) await pg.waitForTimeout(100);
    assert.equal(fake.state.tables.workspace_notebooks.length, 1);
  } finally {
    await browser.close();
  }
});

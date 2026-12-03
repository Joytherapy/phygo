// Flashcards in notebooks, against the fake Supabase, synthetic data only:
//   - API: checked areas and ids, kept once, review result saved, a Cornell
//     page's card created by its first review, delete;
//   - browser: lasso the question, "Domanda", lasso the answer, "Risposta":
//     the card is kept on the page; "Ripassa" shows the question picture,
//     then the answer; "Da ripassare" brings it back, "Lo sapevo" moves it up
//     a box and to a later day; a Cornell page with writing on both sides is
//     a card by itself; nothing left due today.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { startFakeSupabase, sessionCookie } from './support/fake-supabase.mjs';
import { startApp } from './support/app.mjs';

const FAKE_PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54799);
const APP_PORT = Number(process.env.FLASHCARDS_APP_PORT ?? 3822);
const CHROMIUM = process.env.PLAYWRIGHT_CHROMIUM ?? '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
let playwright = null;
for (const [base, name] of [[process.cwd() + '/', 'playwright'], ['/opt/node22/lib/node_modules/', 'playwright'], ['/opt/node-tools/', 'playwright-core']]) {
  try {
    playwright = createRequire(base)(name);
    break;
  } catch {}
}
const noBrowser = !playwright || !fs.existsSync(CHROMIUM) ? 'Playwright/Chromium not available' : false;

const U = { id: '8c000000-0000-4000-8000-000000000001', email: 'student@test.invalid', email_confirmed_at: '2026-01-01T00:00:00Z', role: 'authenticated' };
const NB = '8c100000-0000-4000-8000-0000000000a1';
const P1 = '8c200000-0000-4000-8000-0000000000a1'; // blank, question at the top, answer lower
const P2 = '8c200000-0000-4000-8000-0000000000a2'; // Cornell with writing both sides
const P3 = '8c200000-0000-4000-8000-0000000000a3'; // Cornell, only notes: not a card
const T = '2026-11-01T10:00:00.000Z';
const stroke = (id, page, points) => ({ id, owner_id: U.id, target_type: 'notebook_page', target_id: page, page_number: null, type: 'stroke', data: { tool: 'pen', color: '#111111', width: 3, points }, created_at: T, updated_at: T, deleted_at: null });

let fake;
let app;
before(async () => {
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
        { id: P3, notebook_id: NB, position: 2, template: 'ruled', content: { format: 'a4', layout: 'cornell' }, created_at: T, updated_at: T },
      ],
      workspace_annotations: [
        stroke('8c300000-0000-4000-8000-000000000001', P1, [[0.2, 0.15, 0.5], [0.5, 0.17, 0.5], [0.6, 0.18, 0.5]]),
        stroke('8c300000-0000-4000-8000-000000000002', P1, [[0.2, 0.5, 0.5], [0.5, 0.52, 0.5], [0.7, 0.55, 0.5]]),
        stroke('8c300000-0000-4000-8000-000000000003', P2, [[0.05, 0.1, 0.5], [0.2, 0.12, 0.5]]),
        stroke('8c300000-0000-4000-8000-000000000004', P2, [[0.4, 0.1, 0.5], [0.8, 0.12, 0.5]]),
        stroke('8c300000-0000-4000-8000-000000000005', P3, [[0.4, 0.1, 0.5], [0.8, 0.12, 0.5]]),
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

const call = (path, init = {}) => fetch(`${app.url}${path}`, { ...init, headers: { 'content-type': 'application/json', cookie: sessionCookie('tok', U), ...(init.headers || {}) } });
const content = (id) => {
  const c = fake.state.tables.workspace_notebook_pages.find((p) => p.id === id).content;
  return typeof c === 'string' ? JSON.parse(c) : c;
};
const until = async (fn, what, ms = 15000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`timed out: ${what}`);
};

test('flashcards API: checked, kept once, review saved, Cornell card made by its first review, delete', async () => {
  const url = `/api/workspace/notebooks/${NB}/pages/${P3}/flashcards`;
  const card = { id: '8c400000-0000-4000-8000-000000000001', q: { x: 0.1, y: 0.1, w: 0.3, h: 0.1 }, a: { x: 0.1, y: 0.4, w: 0.5, h: 0.2 } };
  const send = (method, body, q = '') => call(url + q, { method, body: body && JSON.stringify(body) });
  assert.equal((await send('POST', { ...card, id: 'x' })).status, 400);
  assert.equal((await send('POST', { ...card, q: { x: 0, y: 0, w: 0, h: 0.1 } })).status, 400);
  assert.equal((await send('POST', card)).status, 201);
  assert.equal((await send('POST', card)).status, 200);
  assert.equal(content(P3).flashcards.length, 1);
  assert.equal((await send('PATCH', { id: card.id, box: 9, due: 1 })).status, 400);
  assert.equal((await send('PATCH', { id: card.id, box: 2, due: 123 })).status, 200);
  assert.deepEqual(content(P3).flashcards[0], { ...card, box: 2, due: 123 });
  const cornell = `cornell-${P3}`;
  assert.equal((await send('PATCH', { id: cornell, box: 1, due: 5 })).status, 404, 'unknown, no areas');
  assert.equal((await send('PATCH', { id: cornell, box: 1, due: 5, q: card.q, a: card.a })).status, 200);
  assert.equal(content(P3).flashcards.length, 2);
  assert.equal((await send('DELETE', null, `?id=${card.id}`)).status, 200);
  assert.equal((await send('DELETE', null, `?id=${cornell}`)).status, 200);
  assert.deepEqual(content(P3).flashcards, []);
  assert.equal(content(P3).layout, 'cornell', 'the rest of the page kept');
});

test('browser: make a card with the lasso, review it with the Cornell page', { skip: noBrowser }, async () => {
  const browser = await playwright.chromium.launch({ executablePath: CHROMIUM });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'it-IT', reducedMotion: 'reduce' });
    const [name, value] = sessionCookie('tok', U).split(/=(.*)/s);
    await ctx.addCookies([{ name, value, url: app.url }]);
    const pg = await ctx.newPage();
    const errors = [];
    pg.on('pageerror', (e) => errors.push(String(e)));
    await pg.goto(`${app.url}/dashboard/workspace/notebook/${NB}?page=${P1}`);
    const svg = pg.locator('svg[preserveAspectRatio="none"]').first();
    await svg.waitFor({ timeout: 30000 });
    await pg.waitForTimeout(800);
    // First time: a tip under the Flashcard button; "Prova ora" takes the lasso.
    const tip = pg.locator('[data-flashcards-tip]');
    await tip.waitFor();
    assert.match(await tip.innerText(), /Nuovo: le flashcard[\s\S]*cerchia una domanda[\s\S]*Crea flashcard/);
    assert.equal(await pg.locator('[data-flashcards-review]').innerText(), 'Flashcard', 'the button says what it is');
    assert.equal(await pg.locator('[data-flashcards-due]').count(), 0, 'no badge without cards to review');
    await tip.locator('[data-flashcards-tip-try]').click();
    assert.equal(await tip.count(), 0);
    assert.equal(await pg.evaluate(() => localStorage.getItem('phygo.workspace.tip.flashcards')), '1', 'the tip shows once');
    assert.equal(await pg.getByRole('button', { name: /^Lazo/ }).getAttribute('aria-pressed'), 'true', 'the lasso is on');
    assert.match(await pg.locator('[data-flashcard-pill]').innerText(), /Cerchia col lazo la domanda/);
    const box = await svg.boundingBox();
    const at = (fx, fy) => [box.x + fx * box.width, box.y + fy * box.height];
    const loop = async (y0, y1) => {
      await pg.mouse.move(...at(0.1, y0));
      await pg.mouse.down();
      for (const [x, y] of [[0.8, y0], [0.8, y1], [0.1, y1], [0.1, y0 + 0.01]]) await pg.mouse.move(...at(x, y), { steps: 6 });
      await pg.mouse.up();
    };
    await loop(0.1, 0.25);
    const make = pg.locator('[data-lasso-flashcard]');
    assert.equal(await make.innerText(), 'Crea flashcard');
    await make.click();
    assert.equal(await pg.locator('[data-lasso-empty]').count(), 0, 'the lasso is cleared, no "nothing here" note');
    const pill = pg.locator('[data-flashcard-pill]');
    assert.match(await pill.innerText(), /Ora cerchia la risposta/);
    await loop(0.42, 0.62);
    assert.equal(await make.innerText(), 'È la risposta');
    await make.click();
    await until(() => content(P1).flashcards?.length === 1, 'card kept on the page');
    const card = content(P1).flashcards[0];
    assert.ok(card.q.y < 0.15 && card.q.y + card.q.h > 0.18 && card.q.y + card.q.h < 0.25, JSON.stringify(card.q));
    assert.ok(card.a.y < 0.5 && card.a.y + card.a.h > 0.55, JSON.stringify(card.a));
    await pg.getByText('Flashcard creata').waitFor();
    assert.equal(await pg.locator('[data-flashcards-due]').innerText(), '1', 'badge: one card to review');

    await pg.locator('[data-flashcards-review]').click();
    const review = pg.locator('[data-flashcard-review]');
    await review.locator('[data-review-left]').waitFor({ timeout: 20000 });
    assert.match(await review.locator('[data-review-left]').innerText(), /^2 da ripassare/, 'lasso card + Cornell page with both sides (not the notes-only one)');
    const shown = async () => review.locator('[data-review-card]').getAttribute('data-review-card');
    assert.equal(await pg.evaluate(() => { const r = document.querySelector('[data-review-knew], [data-review-show]').getBoundingClientRect(); const el = document.elementFromPoint(r.right - 5, r.bottom - 5); return !!el.closest('[data-flashcard-review]'); }), true, 'nothing on top of the review');
    const first = await shown();
    assert.equal(first, card.id);
    const q = review.locator('[data-review-question]');
    const qSize = await q.evaluate((img) => [img.naturalWidth, img.naturalHeight]);
    assert.ok(qSize[0] > qSize[1] * 2, `question picture is the wide strip: ${qSize}`);
    assert.equal(await review.locator('[data-review-answer]').count(), 0, 'answer hidden');
    await review.locator('[data-review-show]').click();
    await review.locator('[data-review-answer]').waitFor();
    await review.locator('[data-review-again]').click();
    assert.equal(await shown(), `cornell-${P2}`);
    await review.locator('[data-review-show]').click();
    await review.locator('[data-review-knew]').click();
    assert.equal(await shown(), card.id, 'the "again" card comes back');
    await review.locator('[data-review-show]').click();
    await review.locator('[data-review-knew]').click();
    await review.locator('[data-review-done]').waitFor();
    assert.match(await review.locator('[data-review-done]').innerText(), /ripassato 3 carte/);
    await until(() => content(P1).flashcards[0].box === 2 && content(P2).flashcards?.length === 1, 'reviews saved');
    const day = 86_400_000;
    const c1 = content(P1).flashcards[0];
    assert.ok(Math.abs(c1.due - (Date.now() + 3 * day)) < 60_000, 'again, then knew: box 2, in 3 days');
    const c2 = content(P2).flashcards[0];
    assert.equal(c2.id, `cornell-${P2}`);
    assert.equal(c2.box, 1);
    assert.ok(Math.abs(c2.due - (Date.now() + day)) < 60_000, 'knew at once: box 1, tomorrow');
    await review.locator('[data-review-close]').click();
    // Nothing due now; "review all" is still there.
    await pg.locator('[data-flashcards-review]').click();
    await review.locator('[data-review-done]').waitFor({ timeout: 20000 });
    assert.match(await review.locator('[data-review-done]').innerText(), /niente da ripassare/);
    await review.locator('[data-review-all]').click();
    await review.locator('[data-review-card]').waitFor();
    assert.match(await review.locator('[data-review-left]').innerText(), /^2 /);
    // Another device: the tip lets the page through, and a touch elsewhere puts it away.
    const ctx2 = await browser.newContext({ viewport: { width: 1180, height: 820 }, locale: 'it-IT', reducedMotion: 'reduce' });
    await ctx2.addCookies([{ name, value, url: app.url }]);
    const pg2 = await ctx2.newPage();
    pg2.on('pageerror', (e) => errors.push(String(e)));
    await pg2.goto(`${app.url}/dashboard/workspace/notebook/${NB}?page=${P1}`);
    await pg2.locator('[data-flashcards-tip]').waitFor({ timeout: 30000 });
    assert.equal(await pg2.locator('[data-flashcards-due]').count(), 0, 'all reviewed: nothing due, no badge');
    const tb = await pg2.locator('[data-flashcards-tip]').boundingBox();
    const under = await pg2.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('[data-flashcards-tip]'), [tb.x + 20, tb.y + 40]);
    assert.equal(under, false, 'the tip text does not catch touches');
    await pg2.getByRole('button', { name: /^Lazo/ }).click();
    await pg2.locator('[data-flashcards-tip]').waitFor({ state: 'detached' });
    assert.equal(await pg2.evaluate(() => localStorage.getItem('phygo.workspace.tip.flashcards')), '1');
    await ctx2.close();
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

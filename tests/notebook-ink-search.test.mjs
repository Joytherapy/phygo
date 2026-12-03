// Handwriting search in notebooks, against the fake Supabase and a fake
// OpenAI, synthetic data only:
//   - API: a page's ink picture is read once and the text kept on the page;
//     the same ink (hash) again is answered without reading; no picture = no
//     ink = empty text, nothing read; another account's page is not found;
//   - search finds a word of the handwriting and links to its page;
//   - in the browser: a few seconds after writing stops, the page's ink is
//     sent once and becomes searchable.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { startFakeSupabase, sessionCookie } from './support/fake-supabase.mjs';
import { startApp } from './support/app.mjs';

const FAKE_PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54799);
const APP_PORT = Number(process.env.INK_SEARCH_APP_PORT ?? 3817);
const CHROMIUM = process.env.PLAYWRIGHT_CHROMIUM ?? '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
let playwright = null;
for (const [base, name] of [[process.cwd() + '/', 'playwright'], ['/opt/node22/lib/node_modules/', 'playwright'], ['/opt/node-tools/', 'playwright-core']]) {
  try {
    playwright = createRequire(base)(name);
    break;
  } catch {}
}
const noBrowser = !playwright || !fs.existsSync(CHROMIUM) ? 'Playwright/Chromium not available' : false;

const U = { id: '8f000000-0000-4000-8000-000000000001', email: 'student@test.invalid', email_confirmed_at: '2026-01-01T00:00:00Z', role: 'authenticated' };
const OTHER = { id: '8f000000-0000-4000-8000-000000000002', email: 'other@test.invalid', email_confirmed_at: '2026-01-01T00:00:00Z', role: 'authenticated' };
const NB = '8f100000-0000-4000-8000-0000000000a1';
const NB_OTHER = '8f100000-0000-4000-8000-0000000000a2';
const P1 = '8f200000-0000-4000-8000-0000000000a1';
const P2 = '8f200000-0000-4000-8000-0000000000a2';
const PO = '8f200000-0000-4000-8000-0000000000a3';
const T = '2026-11-01T10:00:00.000Z';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

let fake;
let app;
let calls = [];
before(async () => {
  fake = await startFakeSupabase({
    port: FAKE_PORT,
    users: { 'tok-stud': U, 'tok-other': OTHER },
    primaryKeys: { workspace_annotations: 'id' },
    tables: {
      profiles: [
        { id: U.id, practice_stage: 'student', plan: 'free', preferred_language: 'it' },
        { id: OTHER.id, practice_stage: 'student', plan: 'free', preferred_language: 'it' },
      ],
      workspace_notebooks: [
        { id: NB, owner_id: U.id, folder_id: null, name: 'Spalla', starred: false, last_opened_at: T, last_page_id: P1, created_at: T, updated_at: T, deleted_at: null },
        { id: NB_OTHER, owner_id: OTHER.id, folder_id: null, name: 'Altro', starred: false, last_opened_at: T, last_page_id: PO, created_at: T, updated_at: T, deleted_at: null },
      ],
      workspace_notebook_pages: [
        { id: P1, notebook_id: NB, position: 0, template: 'blank', content: { format: 'a4' }, created_at: T, updated_at: T },
        { id: P2, notebook_id: NB, position: 1, template: 'blank', content: { format: 'a4' }, created_at: T, updated_at: T },
        { id: PO, notebook_id: NB_OTHER, position: 0, template: 'blank', content: { format: 'a4', inkText: { text: 'cuffia dei rotatori segreta', hash: 'x' } }, created_at: T, updated_at: T },
      ],
      workspace_annotations: [],
    },
  });
  fake.state.openaiForward = async (req) => {
    calls.push(req);
    return { status: 200, json: { id: 'x', object: 'chat.completion', created: 0, model: req.model, choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify({ text: 'Cuffia dei rotatori\nsovraspinato' }) } }] } };
  };
  app = await startApp({ fakeUrl: fake.url, port: APP_PORT });
});
after(async () => {
  await app?.stop();
  await fake?.close();
});

const call = (path, init = {}, tok = 'tok-stud', user = U) =>
  fetch(`${app.url}${path}`, { ...init, headers: { 'content-type': 'application/json', cookie: sessionCookie(tok, user), ...(init.headers || {}) } });
const pageRow = (id) => fake.state.tables.workspace_notebook_pages.find((p) => p.id === id);
const content = (id) => {
  const c = pageRow(id).content;
  return typeof c === 'string' ? JSON.parse(c) : c;
};

test('ink-text API: read once, kept on the page, same ink not read again, no ink = empty, others refused', async () => {
  calls = [];
  const post = (pageId, body, nb = NB, tok, user) => call(`/api/workspace/notebooks/${nb}/pages/${pageId}/ink-text`, { method: 'POST', body: JSON.stringify(body) }, tok, user);
  assert.equal((await post(P1, { image: PNG })).status, 400, 'hash required');
  assert.equal((await post(P1, { hash: 'h1', image: 'nope' })).status, 400, 'bad image');
  assert.equal((await post(PO, { hash: 'h1', image: PNG }, NB_OTHER)).status, 404, "another account's page");
  assert.equal(calls.length, 0);

  const res = await post(P1, { hash: 'h1', image: PNG, language: 'it' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { text: 'Cuffia dei rotatori\nsovraspinato' });
  assert.equal(calls.length, 1);
  assert.deepEqual(content(P1).inkText, { text: 'Cuffia dei rotatori\nsovraspinato', hash: 'h1' });
  assert.equal(content(P1).format, 'a4', 'the rest of the page kept');

  const again = await post(P1, { hash: 'h1', image: PNG });
  assert.equal((await again.json()).text, 'Cuffia dei rotatori\nsovraspinato');
  assert.equal(calls.length, 1, 'same ink: not read again');

  const empty = await post(P2, { hash: 'v1-0-x' });
  assert.equal((await empty.json()).text, '');
  assert.equal(calls.length, 1, 'no ink: nothing read');
});

test('search finds handwriting and links to its page; not another account\'s', async () => {
  const res = await call('/api/workspace/search?q=rotatori');
  const { matches } = await res.json();
  const ink = matches.filter((m) => m.kind === 'ink');
  assert.equal(ink.length, 1, JSON.stringify(matches));
  assert.equal(ink[0].pageId, P1);
  assert.equal(ink[0].notebookId, NB);
  assert.equal(ink[0].page, 1);
  assert.match(ink[0].snippet, /rotatori/i);
});

test('browser: writing on a page makes it searchable a few seconds later, sent once', { skip: noBrowser }, async () => {
  calls = [];
  const browser = await playwright.chromium.launch({ executablePath: CHROMIUM });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'it-IT', reducedMotion: 'reduce' });
    const [name, value] = sessionCookie('tok-stud', U).split(/=(.*)/s);
    await ctx.addCookies([{ name, value, url: app.url }]);
    const pg = await ctx.newPage();
    const sent = [];
    pg.on('request', (r) => {
      if (r.url().includes('/ink-text') && r.method() === 'POST') sent.push(JSON.parse(r.postData()));
    });
    await pg.goto(`${app.url}/dashboard/workspace/notebook/${NB}?page=${P2}`);
    const svg = pg.locator('svg[preserveAspectRatio="none"]').first();
    await svg.waitFor({ timeout: 30000 });
    await pg.waitForTimeout(800);
    const box = await svg.boundingBox();
    await pg.mouse.move(box.x + 150, box.y + 150);
    await pg.mouse.down();
    await pg.mouse.move(box.x + 400, box.y + 190, { steps: 15 });
    await pg.mouse.up();
    await pg.waitForTimeout(2000);
    assert.equal(sent.length, 0, 'not while still writing');
    for (let i = 0; i < 100 && !content(P2).inkText?.text; i++) await new Promise((r) => setTimeout(r, 100));
    assert.equal(sent.length, 1, 'sent once');
    assert.match(sent[0].image, /^data:image\/png;base64,/);
    assert.equal(content(P2).inkText.text, 'Cuffia dei rotatori\nsovraspinato');
    await pg.waitForTimeout(7000);
    assert.equal(sent.length, 1, 'no ink change: not sent again');
  } finally {
    await browser.close();
  }
});

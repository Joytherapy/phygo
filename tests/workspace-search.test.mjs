// Workspace search inside notes, against the fake Supabase (synthetic data):
//   API (GET /api/workspace/search):
//   - finds the words of text notes (notebooks and PDFs) and of highlighted
//     PDF passages, ignoring case and accents ("perone" finds "peroné");
//   - leaves out deleted notes, notes in a trashed notebook, other people's
//     notes, handwriting, and queries under 2 letters; signed out is 401;
//   - says where each match is: notebook and page number, or PDF and page.
//   Browser: typing in the Workspace search shows the matches with the word
//   marked, and a match opens its notebook at the right page.
// The browser part is skipped when Playwright/Chromium are not installed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { startFakeSupabase, sessionCookie } from './support/fake-supabase.mjs';
import { startApp } from './support/app.mjs';

const FAKE_PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54799);
const APP_PORT = Number(process.env.SEARCH_APP_PORT ?? 3810);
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
const OTHER = '8f000000-0000-4000-8000-0000000000ff';
const NB = '8f100000-0000-4000-8000-000000000002';
const NB_TRASH = '8f100000-0000-4000-8000-000000000003';
const P1 = '8f200000-0000-4000-8000-000000000001';
const P2 = '8f200000-0000-4000-8000-000000000002';
const PT = '8f200000-0000-4000-8000-000000000009';
const DOC = '8f400000-0000-4000-8000-000000000004';
const T = '2026-11-01T10:00:00.000Z';
const ann = (id, owner, target_type, target_id, page_number, type, data, deleted_at = null) => ({ id, owner_id: owner, target_type, target_id, page_number, type, data, created_at: T, updated_at: T, deleted_at });

let fake;
let app;
let browser;
before(async () => {
  fake = await startFakeSupabase({
    port: FAKE_PORT,
    users: { 'tok-clin': U },
    tables: {
      profiles: [{ id: U.id, practice_stage: 'professional', professional_status: 'verified', plan: 'free', preferred_language: 'it' }],
      workspace_folders: [],
      workspace_documents: [{ id: DOC, owner_id: U.id, folder_id: null, name: 'Anatomia arto inferiore', storage_key: 'k.pdf', mime_type: 'application/pdf', size_bytes: 1, page_count: 9, starred: false, last_opened_at: T, last_page: 1, created_at: T, updated_at: T, deleted_at: null }],
      workspace_notebooks: [
        { id: NB, owner_id: U.id, folder_id: null, name: 'Appunti caviglia', starred: false, last_opened_at: T, last_page_id: P1, created_at: T, updated_at: T, deleted_at: null },
        { id: NB_TRASH, owner_id: U.id, folder_id: null, name: 'Vecchio', starred: false, last_opened_at: T, last_page_id: PT, created_at: T, updated_at: T, deleted_at: T },
      ],
      workspace_notebook_pages: [
        { id: P1, notebook_id: NB, position: 0, template: 'blank', content: {}, created_at: T, updated_at: T },
        { id: P2, notebook_id: NB, position: 1, template: 'blank', content: {}, created_at: T, updated_at: T },
        { id: PT, notebook_id: NB_TRASH, position: 0, template: 'blank', content: {}, created_at: T, updated_at: T },
      ],
      workspace_annotations: [
        ann('8f300000-0000-4000-8000-000000000001', U.id, 'notebook_page', P2, null, 'text', { x: 0.1, y: 0.1, body: 'Il nervo PERONEO comune gira attorno alla testa della fibula', color: '#111' }),
        ann('8f300000-0000-4000-8000-000000000002', U.id, 'document', DOC, 3, 'highlight', { color: '#FFE066', text: 'Il peroné è l’osso laterale della gamba', rects: [] }),
        ann('8f300000-0000-4000-8000-000000000003', U.id, 'notebook_page', P1, null, 'text', { x: 0.1, y: 0.1, body: 'peroneo cancellato', color: '#111' }, T),
        ann('8f300000-0000-4000-8000-000000000004', U.id, 'notebook_page', PT, null, 'text', { x: 0.1, y: 0.1, body: 'peroneo nel cestino', color: '#111' }),
        ann('8f300000-0000-4000-8000-000000000005', OTHER, 'notebook_page', P1, null, 'text', { x: 0.1, y: 0.1, body: 'peroneo di qualcun altro', color: '#111' }),
        ann('8f300000-0000-4000-8000-000000000006', U.id, 'notebook_page', P1, null, 'stroke', { tool: 'pen', color: '#000', width: 2, points: [[0, 0]], body: 'peroneo' }),
        ann('8f300000-0000-4000-8000-000000000007', U.id, 'notebook_page', P1, null, 'text', { x: 0.1, y: 0.1, body: 'Tibiale anteriore', color: '#111' }),
      ],
    },
  });
  app = await startApp({ fakeUrl: fake.url, port: APP_PORT });
  if (!skip) browser = await playwright.chromium.launch({ executablePath: CHROMIUM });
});
after(async () => {
  await browser?.close();
  await app?.stop();
  await fake?.close();
});

const get = (q, cookie = true) => fetch(`${app.url}/api/workspace/search?q=${encodeURIComponent(q)}`, { headers: cookie ? { cookie: sessionCookie('tok-clin', U) } : {} });

test('search API: notes and highlights, accents and case ignored, only live own rows', async () => {
  assert.equal((await get('perone', false)).status, 401);
  assert.deepEqual(await (await get('p')).json(), { matches: [] }, 'one letter: nothing');

  const { matches } = await (await get('perone')).json();
  const ids = matches.map((m) => m.id).sort();
  assert.deepEqual(ids, ['8f300000-0000-4000-8000-000000000001', '8f300000-0000-4000-8000-000000000002']);
  const note = matches.find((m) => m.kind === 'note');
  assert.deepEqual([note.source, note.notebookId, note.name, note.pageId, note.page], ['notebook', NB, 'Appunti caviglia', P2, 2]);
  assert.match(note.snippet, /PERONEO/);
  const hl = matches.find((m) => m.kind === 'highlight');
  assert.deepEqual([hl.source, hl.documentId, hl.name, hl.page], ['document', DOC, 'Anatomia arto inferiore', 3]);

  const tib = (await (await get('TIBIALE')).json()).matches;
  assert.equal(tib.length, 1);
  assert.equal(tib[0].page, 1);
  assert.deepEqual((await (await get('ginocchio')).json()).matches, []);
});

test('search in the browser: matches listed with the word marked; a note opens its page', { skip }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'it-IT', reducedMotion: 'reduce' });
  const [name, value] = sessionCookie('tok-clin', U).split(/=(.*)/s);
  await ctx.addCookies([{ name, value, url: app.url }]);
  const page = await ctx.newPage();
  try {
    await page.goto(`${app.url}/dashboard/workspace`);
    await page.getByPlaceholder('Cerca nel Workspace…').fill('peroné');
    const list = page.locator('[data-search-notes]');
    await list.waitFor({ timeout: 10000 });
    assert.equal(await list.locator('li').count(), 2);
    await page.screenshot({ path: '/tmp/search-results.png' });
    assert.equal(await list.locator('mark').first().textContent(), 'PERONEO'.slice(0, 6));
    await list.getByText('Appunti caviglia').click();
    await page.waitForURL(/notebook\/.+\?page=/);
    await page.getByText('2 di 2').waitFor({ timeout: 15000 });
  } finally {
    await ctx.close();
  }
});

// Turning pages with a finger, like a book (field request, Dec 2026), in a
// real browser (Playwright, touch via CDP) against the fake Supabase,
// synthetic data only:
//   - notebook: a quick swipe left goes to the next page, right to the
//     previous one; a short or up/down drag does not; nothing past the last
//     page; zoomed in, a sideways drag pans instead;
//   - when fingers draw (pen tool, "finger draws too"), a sideways finger
//     stroke is ink, not a page turn; with "only the Pencil writes" on, the
//     same swipe turns the page and draws nothing;
//   - PDF: a swipe turns the page too.
// Skipped when Playwright/Chromium are not installed on this machine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { startFakeSupabase, sessionCookie } from './support/fake-supabase.mjs';
import { startApp } from './support/app.mjs';

const FAKE_PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54799);
const APP_PORT = Number(process.env.PAGE_SWIPE_APP_PORT ?? 3814);
const CHROMIUM = process.env.PLAYWRIGHT_CHROMIUM ?? '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';

let playwright = null;
for (const [base, name] of [[process.cwd() + '/', 'playwright'], ['/opt/node22/lib/node_modules/', 'playwright'], ['/opt/node-tools/', 'playwright-core']]) {
  try {
    playwright = createRequire(base)(name);
    break;
  } catch {}
}
const WORKER = 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs';
const skip = !playwright || !fs.existsSync(CHROMIUM) || !fs.existsSync(WORKER) ? 'Playwright/Chromium not available' : false;

const U = { id: '8f000000-0000-4000-8000-000000000001', email: 'clinician@test.invalid', email_confirmed_at: '2026-01-01T00:00:00Z', role: 'authenticated' };
const NB = '8f100000-0000-4000-8000-000000000061';
const P = ['8f200000-0000-4000-8000-000000000061', '8f200000-0000-4000-8000-000000000062', '8f200000-0000-4000-8000-000000000063'];
const NB2 = '8f100000-0000-4000-8000-000000000062';
const Q = ['8f200000-0000-4000-8000-000000000071', '8f200000-0000-4000-8000-000000000072', '8f200000-0000-4000-8000-000000000073'];
const INK = ['#a1b2c3', '#c3b2a1', '#b2c3a1'];
const DOC = '8f400000-0000-4000-8000-000000000061';
const KEY = `${U.id}/tre.pdf`;
const T = '2026-11-01T10:00:00.000Z';

function pdf(n) {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${Array.from({ length: n }, (_, i) => `${3 + i} 0 R`).join(' ')}] /Count ${n} >>`];
  for (let i = 0; i < n; i++) objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> >>');
  let out = '%PDF-1.4\n';
  const offs = [];
  objs.forEach((o, i) => {
    offs.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((v) => `${String(v).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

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
      workspace_notebooks: [{ id: NB, owner_id: U.id, folder_id: null, name: 'Quaderno sintetico', starred: false, last_opened_at: T, last_page_id: P[0], created_at: T, updated_at: T, deleted_at: null }, { id: NB2, owner_id: U.id, folder_id: null, name: 'Quaderno veloce', starred: false, last_opened_at: T, last_page_id: Q[0], created_at: T, updated_at: T, deleted_at: null }],
      workspace_notebook_pages: [...P.map((id, position) => ({ id, notebook_id: NB, position, template: 'blank', content: { format: 'a4', paperColor: '#FFFFFF' }, created_at: T, updated_at: T })), ...Q.map((id, position) => ({ id, notebook_id: NB2, position, template: 'blank', content: { format: 'a4', paperColor: '#FFFFFF' }, created_at: T, updated_at: T }))],
      workspace_documents: [{ id: DOC, owner_id: U.id, folder_id: null, name: 'PDF sintetico', storage_key: KEY, mime_type: 'application/pdf', size_bytes: 500, page_count: 3, starred: false, last_opened_at: T, last_page: 1, created_at: T, updated_at: T, deleted_at: null }],
      workspace_bookmarks: [],
      workspace_annotations: Q.map((id, i) => ({ id: `8f300000-0000-4000-8000-00000000007${i}`, owner_id: U.id, target_type: 'notebook_page', target_id: id, page_number: null, type: 'stroke', data: { tool: 'pen', color: INK[i], width: 3, points: [[0.2, 0.2, 0.5], [0.5, 0.3, 0.5], [0.7, 0.5, 0.5]] }, created_at: T, updated_at: T, deleted_at: null })),
    },
  });
  fake.state.storage.objects.set(`workspace-files/${KEY}`, { size: 500, contentType: 'application/pdf', body: pdf(3) });
  app = await startApp({ fakeUrl: fake.url, port: APP_PORT });
  browser = await playwright.chromium.launch({ executablePath: CHROMIUM });
});
after(async () => {
  await browser?.close();
  await app?.stop();
  await fake?.close();
});

async function until(check, label) {
  for (let i = 0; i < 60; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`timed out waiting for ${label}`);
}

async function open(path, ready, seenPencil = false, slowAnnotations = 0) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 1024 }, locale: 'it-IT', hasTouch: true });
  const [name, value] = sessionCookie('tok-clin', U).split(/=(.*)/s);
  await ctx.addCookies([{ name, value, url: app.url }]);
  if (seenPencil) await ctx.addInitScript(() => { localStorage.setItem('phygo.workspace.pencilSeen', '1'); localStorage.setItem('phygo.workspace.pencilOnly', '0'); });
  const page = await ctx.newPage();
  if (slowAnnotations) await page.route(/\/api\/workspace\/annotations\?/, async (route) => {
    await new Promise((r) => setTimeout(r, slowAnnotations));
    await route.continue();
  });
  await page.route(/pdf\.worker\.min\.mjs$/, (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(WORKER) }));
  await page.goto(`${app.url}${path}`);
  await page.locator(ready).first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(600);
  const cdp = await ctx.newCDPSession(page);
  // One finger from (x0, y) to (x1, y + dy) in `ms`.
  const swipe = async (x0, x1, y = 500, ms = 120, dy = 0) => {
    const n = 8;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y, id: 1 }] });
    for (let i = 1; i <= n; i++) {
      await new Promise((r) => setTimeout(r, ms / n));
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + ((x1 - x0) * i) / n, y: y + (dy * i) / n, id: 1 }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(500);
  };
  const pinch = async (cx, cy, d0, d1) => {
    const pts = (d) => [{ x: cx - d / 2, y: cy, id: 1 }, { x: cx + d / 2, y: cy, id: 2 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(d0) });
    for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts(d0 + ((d1 - d0) * i) / 10) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(500);
  };
  return { ctx, page, swipe, pinch };
}
const counter = (page) => page.evaluate(() => (document.body.innerText.match(/\b\d+ (di|of) \d+\b/) || [''])[0]);

test('notebook: swipe to turn pages; short, vertical, last page and zoomed do not', { skip }, async () => {
  const { ctx, page, swipe, pinch } = await open(`/dashboard/workspace/notebook/${NB}`, 'svg[preserveAspectRatio="none"]');
  try {
    assert.equal(await counter(page), '1 di 3');
    // Shapes sit in the toolbar itself, not behind a "more" menu.
    for (const name of ['Linea', 'Rettangolo', 'Cerchio']) assert.ok(await page.getByRole('button', { name, exact: true }).isVisible(), name);
    await page.getByRole('button', { name: 'Rettangolo', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: 'Rettangolo', exact: true }).getAttribute('class').then((c) => c.includes('7C83FF')), true, 'rectangle selected');
    // A notebook opens on the pen; with the select tool a finger turns pages.
    await page.getByRole('button', { name: 'Seleziona', exact: true }).click();
    await swipe(900, 500); // quick swipe left
    await until(async () => (await counter(page)) === '2 di 3', 'page 2');
    await swipe(500, 900); // right
    await until(async () => (await counter(page)) === '1 di 3', 'back to page 1');
    await swipe(700, 670); // too short
    await swipe(700, 640, 400, 120, 300); // mostly down
    assert.equal(await counter(page), '1 di 3', 'short or vertical drags do not turn');
    await swipe(500, 900); // nothing before page 1
    assert.equal(await counter(page), '1 di 3');
    // The page is back in place after a refused swipe.
    const t = await page.evaluate(() => document.querySelector('svg[preserveAspectRatio="none"]').closest('.mx-auto').style.transform);
    assert.equal(t, '', 'page back in place');
    await swipe(900, 500);
    await swipe(900, 500);
    await until(async () => (await counter(page)) === '3 di 3', 'page 3');
    await swipe(900, 500);
    assert.equal(await counter(page), '3 di 3', 'nothing after the last page');
    // Zoomed in: a sideways drag pans, no page turn.
    await pinch(683, 500, 100, 300);
    await swipe(500, 900);
    assert.equal(await counter(page), '3 di 3', 'zoomed: no page turn');
  } finally {
    await ctx.close();
  }
});

test('fingers drawing: a swipe is ink; only-Pencil mode: it turns the page', { skip }, async () => {
  const { ctx, page, swipe } = await open(`/dashboard/workspace/notebook/${NB}`, 'svg[preserveAspectRatio="none"]', true);
  const strokes = () => fake.state.tables.workspace_annotations.filter((a) => a.type === 'stroke' && !a.deleted_at);
  try {
    const start = await counter(page);
    await page.getByRole('button', { name: 'Penna', exact: true }).click();
    const n0 = strokes().length;
    await swipe(900, 500);
    await until(() => strokes().length === n0 + 1, 'finger stroke saved');
    assert.equal(await counter(page), start, 'a finger stroke does not turn the page');

    await page.getByRole('button', { name: /^Anche il dito disegna/ }).click();
    await page.getByRole('button', { name: /^Solo Apple Pencil scrive/ }).waitFor();
    // The notebook reopens where the last test left it: turn towards a page that exists.
    if (start.startsWith('1 ')) await swipe(900, 500);
    else await swipe(500, 900);
    await until(async () => (await counter(page)) !== start, 'page turned');
    assert.equal(strokes().length, n0 + 1, 'no ink from the swipe');
  } finally {
    await ctx.close();
  }
});

test('notebook: pages already seen or next door appear at once, even on a slow network', { skip }, async () => {
  // Every annotation request takes 1.5 s; turning to a page must not wait for it.
  const { ctx, page, swipe } = await open(`/dashboard/workspace/notebook/${NB2}`, 'svg[preserveAspectRatio="none"]', false, 1500);
  const ink = (c) => page.evaluate((c) => document.querySelectorAll(`path[fill="${c}"]`).length, c);
  try {
    await until(async () => (await ink(INK[0])) === 1, 'page 1 ink');
    await page.getByRole('button', { name: 'Seleziona', exact: true }).click();
    await page.waitForTimeout(2000); // page 2 is readied in the background meanwhile
    await swipe(900, 500);
    assert.equal(await counter(page), '2 di 3');
    assert.equal(await ink(INK[1]), 1, 'the next page shows its ink at once');
    await swipe(500, 900);
    assert.equal(await counter(page), '1 di 3');
    assert.equal(await ink(INK[0]), 1, 'a page seen before shows its ink at once');
    assert.equal(await ink(INK[1]), 0, 'and not the other page\'s ink');
    // Written here, seen again after a round trip.
    await page.waitForTimeout(2000);
    await swipe(900, 500);
    await swipe(500, 900);
    assert.equal(await ink(INK[0]), 1);
  } finally {
    await ctx.close();
  }
});

test('PDF: swipe to turn pages', { skip }, async () => {
  const { ctx, page, swipe } = await open(`/dashboard/workspace/document/${DOC}`, 'canvas.react-pdf__Page__canvas');
  try {
    assert.equal(await counter(page), '1 di 3');
    await swipe(900, 500);
    await until(async () => (await counter(page)) === '2 di 3', 'page 2');
    await swipe(500, 900);
    await until(async () => (await counter(page)) === '1 di 3', 'page 1');
  } finally {
    await ctx.close();
  }
});

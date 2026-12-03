// PDF reading on iPad (field test, Dec 2026, a 639-page book): the page was
// wider than its room with the thumbnails open (right side cut off), there
// was no pinch zoom, and the thumbnails showed only a window of ~30 pages.
// Real browser (Playwright, touch via CDP) against the fake Supabase,
// synthetic 40-page PDF:
//   - "fit width" fits the page's own area, thumbnails open or not: nothing
//     cut off sideways, and the bottom of the page can be scrolled to;
//   - pinching out zooms in around the fingers (the point under them stays
//     put), the page is redrawn sharp at the new size, its left edge can be
//     scrolled to; pinching in goes below fit width; the - / + / fit
//     buttons agree with it;
//   - a two-finger tap still undoes and does not zoom;
//   - the thumbnails are one list of all 40 pages, only those near view are
//     drawn, and the last page can be reached and opened from it.
// Skipped when Playwright/Chromium are not installed on this machine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { startFakeSupabase, sessionCookie } from './support/fake-supabase.mjs';
import { startApp } from './support/app.mjs';

const FAKE_PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54799);
const APP_PORT = Number(process.env.PDF_ZOOM_APP_PORT ?? 3813);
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
const DOC = '8f400000-0000-4000-8000-000000000051';
const KEY = `${U.id}/libro40.pdf`;
const T = '2026-11-01T10:00:00.000Z';
const PAGES = 40;

// 40 US Letter pages, each with a black block.
function pdf(n) {
  const stream = '0 0 0 rg 100 600 200 100 re f';
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${Array.from({ length: n }, (_, i) => `${4 + i} 0 R`).join(' ')}] /Count ${n} >>`, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
  for (let i = 0; i < n; i++) objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> /Contents 3 0 R >>');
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
      workspace_documents: [{ id: DOC, owner_id: U.id, folder_id: null, name: 'Libro sintetico', storage_key: KEY, mime_type: 'application/pdf', size_bytes: 1000, page_count: PAGES, starred: false, last_opened_at: T, last_page: 1, created_at: T, updated_at: T, deleted_at: null }],
      workspace_bookmarks: [],
      workspace_annotations: [],
    },
  });
  fake.state.storage.objects.set(`workspace-files/${KEY}`, { size: 1000, contentType: 'application/pdf', body: pdf(PAGES) });
  app = await startApp({ fakeUrl: fake.url, port: APP_PORT });
  browser = await playwright.chromium.launch({ executablePath: CHROMIUM });
});
after(async () => {
  await browser?.close();
  await app?.stop();
  await fake?.close();
});

async function until(check, label, n = 80) {
  for (let i = 0; i < n; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`timed out waiting for ${label}`);
}
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

// iPad Pro 12.9" landscape, as in the field report.
async function open() {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 1024 }, locale: 'it-IT', reducedMotion: 'reduce', hasTouch: true });
  const [name, value] = sessionCookie('tok-clin', U).split(/=(.*)/s);
  await ctx.addCookies([{ name, value, url: app.url }]);
  const page = await ctx.newPage();
  await page.route(/pdf\.worker\.min\.mjs$/, (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(WORKER) }));
  await page.goto(`${app.url}/dashboard/workspace/document/${DOC}`);
  await page.locator('.react-pdf__Page__canvas').first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(600);
  const cdp = await ctx.newCDPSession(page);
  return { ctx, page, cdp };
}
// The main page (not a thumbnail) and its scroll area.
const geo = (page) =>
  page.evaluate(() => {
    const thumbs = document.querySelector('[data-pdf-thumbs]');
    const c = [...document.querySelectorAll('canvas.react-pdf__Page__canvas')].find((x) => !thumbs?.contains(x));
    let s = c.parentElement;
    while (s && getComputedStyle(s).overflowY !== 'auto') s = s.parentElement;
    const r = c.getBoundingClientRect();
    const sr = s.getBoundingClientRect();
    return { page: { x: r.left, y: r.top, w: r.width, h: r.height, bw: c.width }, area: { x: sr.left, y: sr.top, w: s.clientWidth, h: s.clientHeight, sw: s.scrollWidth, sh: s.scrollHeight, sl: s.scrollLeft, st: s.scrollTop } };
  });
async function pinch(cdp, cx, cy, d0, d1, steps = 10) {
  const pts = (d) => [{ x: cx - d / 2, y: cy, id: 1 }, { x: cx + d / 2, y: cy, id: 2 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(d0) });
  for (let i = 1; i <= steps; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts(d0 + ((d1 - d0) * i) / steps) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

test('fit width fits, with or without thumbnails; the page bottom can be reached', { skip }, async () => {
  const { ctx, page } = await open();
  try {
    for (const thumbs of [false, true]) {
      if (thumbs) {
        await page.getByRole('button', { name: /miniature|thumbnails/i }).first().click();
        await page.locator('[data-pdf-thumbs]').waitFor();
        await page.waitForTimeout(600);
      }
      const g = await geo(page);
      near(g.page.w, Math.min(g.area.w - 32, 1300), 2, `page fills its area (thumbnails ${thumbs})`);
      assert.ok(g.area.sw <= g.area.w + 1, `nothing cut off sideways (thumbnails ${thumbs}): ${g.area.sw} > ${g.area.w}`);
      assert.ok(g.page.x >= g.area.x, 'left edge visible');
    }
    await page.evaluate(() => {
      const s = [...document.querySelectorAll('div')].find((d) => getComputedStyle(d).overflowY === 'auto' && d.querySelector('canvas.react-pdf__Page__canvas') && !d.matches('[data-pdf-thumbs]'));
      s.scrollTop = s.scrollHeight;
    });
    const g = await geo(page);
    assert.ok(g.page.y + g.page.h <= g.area.y + g.area.h + 1, `page bottom reachable: ${g.page.y + g.page.h} vs ${g.area.y + g.area.h}`);
  } finally {
    await ctx.close();
  }
});

test('pinch zoom: in around the fingers, sharp, left edge reachable; out below fit; buttons agree', { skip }, async () => {
  const { ctx, page, cdp } = await open();
  try {
    const g0 = await geo(page);
    const m = { x: g0.page.x + g0.page.w * 0.3, y: g0.area.y + 300 };
    const fx = (m.x - g0.page.x) / g0.page.w;
    const fy = (m.y - g0.page.y) / g0.page.h;
    await pinch(cdp, m.x, m.y, 100, 250);
    await until(async () => Math.abs((await geo(page)).page.w - g0.page.w * 2.5) < 4, 'page drawn at 2.5x');
    await page.waitForTimeout(400);
    const g1 = await geo(page);
    near((m.x - g1.page.x) / g1.page.w, fx, 0.01, 'x under the fingers kept');
    near((m.y - g1.page.y) / g1.page.h, fy, 0.01, 'y under the fingers kept');
    assert.ok(g1.page.bw >= g1.page.w * 0.99, `redrawn sharp: canvas ${g1.page.bw}px for ${g1.page.w}px`);
    // Left edge reachable.
    await page.evaluate(() => {
      const s = [...document.querySelectorAll('div')].find((d) => getComputedStyle(d).overflowY === 'auto' && d.querySelector('canvas.react-pdf__Page__canvas') && !d.matches('[data-pdf-thumbs]'));
      s.scrollLeft = 0;
    });
    const gl = await geo(page);
    assert.ok(gl.page.x >= gl.area.x, `left edge can be scrolled to: ${gl.page.x} vs ${gl.area.x}`);
    assert.equal(await page.getByRole('button', { name: 'Adatta larghezza' }).getAttribute('class').then((c) => c.includes('#7C83FF')), false, 'fit width off');

    // Pinch in, past fit: half size, centred.
    await page.getByRole('button', { name: 'Adatta larghezza' }).click();
    await until(async () => Math.abs((await geo(page)).page.w - g0.page.w) < 3, 'back to fit');
    const g2 = await geo(page);
    await pinch(cdp, g2.area.x + g2.area.w / 2, g2.area.y + 300, 300, 150);
    await until(async () => Math.abs((await geo(page)).page.w - g0.page.w * 0.5) < 4, 'half size');
    const g3 = await geo(page);
    near(g3.page.x + g3.page.w / 2, g3.area.x + g3.area.w / 2, 3, 'centred');

    // Buttons: + zooms in by a step.
    await page.getByRole('button', { name: 'Zoom avanti', exact: true }).click();
    await until(async () => Math.abs((await geo(page)).page.w - g0.page.w * 0.6) < 4, '+ from 0.5 = 0.6');
  } finally {
    await ctx.close();
  }
});

test('a two-finger tap undoes and does not zoom', { skip }, async () => {
  const { ctx, page, cdp } = await open();
  try {
    const strokes = () => fake.state.tables.workspace_annotations.filter((a) => a.type === 'stroke' && !a.deleted_at);
    const g0 = await geo(page);
    await page.getByRole('button', { name: 'Penna', exact: true }).click();
    await page.mouse.move(g0.page.x + 100, g0.page.y + 100);
    await page.mouse.down();
    await page.mouse.move(g0.page.x + 220, g0.page.y + 140, { steps: 8 });
    await page.mouse.up();
    await until(() => strokes().length === 1, 'stroke saved');
    await page.getByRole('button', { name: /^Seleziona/ }).first().click();
    const cx = g0.area.x + g0.area.w / 2;
    const cy = g0.area.y + 400;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx - 40, y: cy, id: 1 }, { x: cx + 40, y: cy, id: 2 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await until(() => strokes().length === 0, 'undone');
    near((await geo(page)).page.w, g0.page.w, 1, 'zoom unchanged');
  } finally {
    await ctx.close();
  }
});

test('thumbnails: one list of every page, drawn only near view, last page reachable', { skip }, async () => {
  const { ctx, page } = await open();
  try {
    await page.getByRole('button', { name: /miniature|thumbnails/i }).first().click();
    const rail = page.locator('[data-pdf-thumbs]');
    await rail.waitFor();
    await page.waitForTimeout(500);
    const info = await rail.evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight, n: el.querySelectorAll('[data-pdf-thumb]').length }));
    assert.ok(info.sh > info.ch * 3, 'a long list for 40 pages');
    assert.ok(info.n < PAGES, `only pages near view are drawn (${info.n})`);
    await rail.evaluate((el) => (el.scrollTop = el.scrollHeight));
    const last = page.locator(`[data-pdf-thumb="${PAGES}"]`);
    await last.waitFor({ timeout: 5000 });
    await last.click();
    await page.getByText(`${PAGES} of ${PAGES}`).or(page.getByText(`${PAGES} di ${PAGES}`)).first().waitFor({ timeout: 5000 });
    assert.equal(await last.getAttribute('aria-current'), 'page');
  } finally {
    await ctx.close();
  }
});

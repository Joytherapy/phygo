// "Esporta PDF" for a notebook, in a real browser (Playwright) against the
// fake Supabase, synthetic data only: the download is a PDF with one page
// per notebook page, each the shape of its notebook page (A4 portrait, a
// landscape photo page), and the ink is in it (a pixel check on page 1 when
// pdftoppm is installed; set EXPORT_PDF_OUT to keep the file).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startFakeSupabase, sessionCookie } from './support/fake-supabase.mjs';
import { startApp } from './support/app.mjs';

const FAKE_PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54799);
const APP_PORT = Number(process.env.EXPORT_PDF_APP_PORT ?? 3816);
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
const NB = '8f100000-0000-4000-8000-000000000091';
const P = ['8f200000-0000-4000-8000-000000000091', '8f200000-0000-4000-8000-000000000092', '8f200000-0000-4000-8000-000000000093'];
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
      workspace_notebooks: [{ id: NB, owner_id: U.id, folder_id: null, name: 'Spalla: appunti', starred: false, last_opened_at: T, last_page_id: P[0], created_at: T, updated_at: T, deleted_at: null }],
      workspace_notebook_pages: [
        { id: P[0], notebook_id: NB, position: 0, template: 'ruled', content: { format: 'a4', paperColor: '#FFFFFF' }, created_at: T, updated_at: T },
        { id: P[1], notebook_id: NB, position: 1, template: 'ruled', content: { format: 'a4', layout: 'cornell' }, created_at: T, updated_at: T },
        { id: P[2], notebook_id: NB, position: 2, template: 'blank', content: { background: { storageKey: `${U.id}/panorama.jpg`, naturalWidth: 2000, naturalHeight: 1000 } }, created_at: T, updated_at: T },
      ],
      workspace_annotations: [
        // A thick red line across the top of page 1.
        { id: '8f300000-0000-4000-8000-000000000091', owner_id: U.id, target_type: 'notebook_page', target_id: P[0], page_number: null, type: 'stroke', data: { tool: 'pen', color: '#ff0000', width: 12, points: Array.from({ length: 30 }, (_, i) => [0.1 + i * 0.025, 0.1, 0.5]) }, created_at: T, updated_at: T, deleted_at: null },
        { id: '8f300000-0000-4000-8000-000000000092', owner_id: U.id, target_type: 'notebook_page', target_id: P[0], page_number: null, type: 'text', data: { x: 0.1, y: 0.3, body: 'Cuffia dei rotatori', color: '#111111', fontSize: 18, width: 0.4 }, created_at: T, updated_at: T, deleted_at: null },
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

test('export a notebook as PDF: one page per page, each in its shape, with the ink', { skip }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'it-IT', acceptDownloads: true });
  const [name, value] = sessionCookie('tok-clin', U).split(/=(.*)/s);
  await ctx.addCookies([{ name, value, url: app.url }]);
  const page = await ctx.newPage();
  try {
    await page.goto(`${app.url}/dashboard/workspace/notebook/${NB}`);
    await page.locator('[data-export-pdf]').waitFor({ timeout: 30000 });
    await page.waitForTimeout(500);
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.locator('[data-export-pdf]').click()]);
    assert.equal(download.suggestedFilename(), 'Spalla appunti.pdf', 'named after the notebook');
    const file = path.join(process.env.EXPORT_PDF_OUT || os.tmpdir(), `export-${process.pid}.pdf`);
    await download.saveAs(file);
    const pdf = fs.readFileSync(file);
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
    const boxes = [...pdf.toString('latin1').matchAll(/\/MediaBox \[([^\]]+)\]/g)].map((m) => m[1].trim().split(/\s+/).map(Number));
    assert.equal(boxes.length, 3, 'three pages');
    const [w0, h0] = [boxes[0][2] - boxes[0][0], boxes[0][3] - boxes[0][1]];
    const [w2, h2] = [boxes[2][2] - boxes[2][0], boxes[2][3] - boxes[2][1]];
    assert.ok(Math.abs(h0 / w0 - 297 / 210) < 0.01, `A4 portrait: ${w0} x ${h0}`);
    assert.ok(Math.abs(w2 / h2 - 2) < 0.01, `landscape photo page: ${w2} x ${h2}`);
    // The red line is on page 1.
    let pdftoppm = null;
    try {
      pdftoppm = execFileSync('which', ['pdftoppm']).toString().trim();
    } catch {}
    if (pdftoppm) {
      const out = file.replace(/\.pdf$/, '');
      execFileSync(pdftoppm, ['-f', '1', '-l', '1', '-r', '40', file, out]);
      const ppm = fs.readFileSync(fs.readdirSync(path.dirname(out)).map((f) => path.join(path.dirname(out), f)).find((f) => f.startsWith(out) && f.endsWith('.ppm')));
      // P6 header: "P6\n<w> <h>\n255\n"
      const header = ppm.toString('latin1', 0, 30).split(/\s+/);
      const pw = Number(header[1]);
      const ph = Number(header[2]);
      const start = ppm.length - pw * ph * 3;
      let red = 0;
      for (let i = start; i < ppm.length; i += 3) if (ppm[i] > 200 && ppm[i + 1] < 80 && ppm[i + 2] < 80) red++;
      assert.ok(red > 20, `red ink pixels on page 1: ${red}`);
    }
  } finally {
    await ctx.close();
  }
});

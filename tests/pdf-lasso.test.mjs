// Lasso on a PDF, in a real browser (Playwright) against the fake Supabase,
// synthetic data only (a one-page blank PDF made here):
//   - a stroke drawn on the PDF is circled, dragged and saved as one update;
//     Undo puts it back, Redo moves it again;
//   - a text note on the PDF is circled and moved too;
//   - Delete from the selection bar removes the selection, Undo brings it
//     back as one step;
//   - on iPad: circle with the Pencil, drag the selection with a finger.
// Skipped when Playwright/Chromium are not installed on this machine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { startFakeSupabase, sessionCookie } from './support/fake-supabase.mjs';
import { startApp } from './support/app.mjs';

const FAKE_PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54799);
const APP_PORT = Number(process.env.PDF_LASSO_APP_PORT ?? 3806);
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
const DOC = '8f400000-0000-4000-8000-000000000003';
const NOTE = '8f300000-0000-4000-8000-000000000088';
const KEY = `${U.id}/sintetico.pdf`;
const T = '2026-11-01T10:00:00.000Z';

// A one-page blank PDF (US Letter), with a correct xref table.
function blankPdf() {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> >>'];
  let out = '%PDF-1.4\n';
  const offs = [];
  objs.forEach((o, i) => {
    offs.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`;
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
      workspace_documents: [{ id: DOC, owner_id: U.id, folder_id: null, name: 'PDF sintetico', storage_key: KEY, mime_type: 'application/pdf', size_bytes: 400, page_count: 1, starred: false, last_opened_at: T, last_page: 1, created_at: T, updated_at: T, deleted_at: null }],
      workspace_bookmarks: [],
      workspace_annotations: [
        { id: NOTE, owner_id: U.id, target_type: 'document', target_id: DOC, page_number: 1, type: 'text', data: { x: 0.55, y: 0.3, body: 'Nota sul PDF', color: '#111111', fontSize: 14, width: 0.2 }, created_at: T, updated_at: T, deleted_at: null },
      ],
    },
  });
  fake.state.storage.objects.set(`workspace-files/${KEY}`, { size: 400, contentType: 'application/pdf', body: blankPdf() });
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
const strokes = () => fake.state.tables.workspace_annotations.filter((a) => a.type === 'stroke' && !a.deleted_at);
const firstX = (r) => parse(r).points[0][0];
const note = () => fake.state.tables.workspace_annotations.find((r) => r.id === NOTE);

test('PDF lasso: strokes and a text note, move, undo, redo, delete', { skip }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'it-IT', reducedMotion: 'reduce' });
  const [name, value] = sessionCookie('tok-clin', U).split(/=(.*)/s);
  await ctx.addCookies([{ name, value, url: app.url }]);
  const page = await ctx.newPage();
  // The PDF.js worker comes from a CDN in the app; serve the local copy.
  await page.route(/pdf\.worker\.min\.mjs$/, (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(WORKER) }));
  try {
    await page.goto(`${app.url}/dashboard/workspace/document/${DOC}`);
    await page.locator(`[data-text-id="${NOTE}"]`).waitFor({ timeout: 30000 });
    const svg = page.locator('svg[preserveAspectRatio="none"]').first();
    await svg.waitFor({ timeout: 20000 });
    await page.waitForTimeout(500);
    const box = await svg.boundingBox();
    const at = (x, y) => [box.x + x, box.y + y];
    const loop = async (x0, y0, x1, y1) => {
      await page.mouse.move(...at(x0, y0));
      await page.mouse.down();
      for (const [x, y] of [[x1, y0], [x1, y1], [x0, y1], [x0, y0 + 5]]) await page.mouse.move(...at(x, y), { steps: 6 });
      await page.mouse.up();
    };

    // A short stroke.
    await page.getByRole('button', { name: 'Penna', exact: true }).click();
    await page.mouse.move(...at(120, 120));
    await page.mouse.down();
    await page.mouse.move(...at(220, 150), { steps: 10 });
    await page.mouse.up();
    await until(() => strokes().length === 1, 'stroke saved');
    const x0 = firstX(strokes()[0]);
    const id0 = strokes()[0].id;

    // Circle it, drag it right.
    await page.getByRole('button', { name: /^Lazo/ }).click();
    await loop(90, 90, 260, 190);
    await page.locator('[data-lasso-selection]').waitFor({ timeout: 5000 });
    await page.mouse.move(...at(170, 135));
    await page.mouse.down();
    await page.mouse.move(...at(320, 135), { steps: 10 });
    await page.mouse.up();
    await until(() => strokes().length === 1 && firstX(strokes()[0]) > x0 + 0.05, 'moved on the server');
    assert.equal(strokes()[0].id, id0, 'moved in place, not copied');
    const x1 = firstX(strokes()[0]);

    await page.getByRole('button', { name: 'Annulla', exact: true }).click();
    await until(() => Math.abs(firstX(strokes()[0]) - x0) < 1e-4, 'move undone');
    await page.getByRole('button', { name: 'Ripeti', exact: true }).click();
    await until(() => Math.abs(firstX(strokes()[0]) - x1) < 1e-4, 'move redone');

    // The note: circle it, drag it left.
    const nb = await page.locator(`[data-text-id="${NOTE}"]`).boundingBox();
    const ox = nb.x - box.x;
    const oy = nb.y - box.y;
    await loop(ox - 30, oy - 30, ox + nb.width + 30, oy + nb.height + 30);
    await page.locator('[data-lasso-selection]').waitFor({ timeout: 5000 });
    await page.mouse.move(...at(ox + nb.width / 2, oy + nb.height / 2));
    await page.mouse.down();
    await page.mouse.move(...at(ox + nb.width / 2 - 200, oy + nb.height / 2), { steps: 10 });
    await page.mouse.up();
    await until(() => parse(note()).x < 0.5, 'note moved on the server');
    assert.equal(parse(note()).body, 'Nota sul PDF', 'text kept');
    await page.getByRole('button', { name: 'Annulla', exact: true }).click();
    await until(() => Math.abs(parse(note()).x - 0.55) < 1e-4, 'note move undone');

    // Circle the stroke again and delete it from the bar; Undo brings it back.
    const sb = await page.locator('svg[preserveAspectRatio="none"] path:not([data-lasso-loop])').first().boundingBox();
    await loop(sb.x - box.x - 30, sb.y - box.y - 30, sb.x - box.x + sb.width + 30, sb.y - box.y + sb.height + 30);
    await page.getByRole('button', { name: 'Elimina selezione' }).click();
    await until(() => strokes().length === 0, 'deleted on the server');
    await page.getByRole('button', { name: 'Annulla', exact: true }).click();
    await until(() => strokes().length === 1, 'restored on the server');
    assert.ok(Math.abs(firstX(strokes()[0]) - x1) < 1e-4, 'restored where it was');
  } finally {
    await ctx.close();
  }
});

test('PDF, iPad: Pencil circles, a finger drags the selection', { skip }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'it-IT', reducedMotion: 'reduce' });
  const [name, value] = sessionCookie('tok-clin', U).split(/=(.*)/s);
  await ctx.addCookies([{ name, value, url: app.url }]);
  const page = await ctx.newPage();
  await page.route(/pdf\.worker\.min\.mjs$/, (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(WORKER) }));
  try {
    await page.goto(`${app.url}/dashboard/workspace/document/${DOC}`);
    await page.locator(`[data-text-id="${NOTE}"]`).waitFor({ timeout: 30000 });
    await page.waitForTimeout(500);
    const known = new Set(fake.state.tables.workspace_annotations.map((r) => r.id));

    // Synthetic pointer events with the iPad's pointer types.
    const gesture = (type, id, pts) =>
      page.evaluate(
        ({ type, id, pts }) => {
          const svg = document.querySelector('svg[preserveAspectRatio="none"]');
          const r = svg.getBoundingClientRect();
          const ev = (kind, [x, y], target) =>
            target.dispatchEvent(new PointerEvent(kind, { bubbles: true, cancelable: true, pointerId: id, pointerType: type, isPrimary: true, clientX: r.left + x, clientY: r.top + y, pressure: type === 'pen' ? 0.5 : 0, width: type === 'touch' ? 20 : 1, height: type === 'touch' ? 20 : 1 }));
          ev('pointerdown', pts[0], svg);
          for (const p of pts.slice(1)) ev('pointermove', p, window);
          ev('pointerup', pts[pts.length - 1], window);
        },
        { type, id, pts }
      );
    const line = (x0, y0, x1, y1, n = 12) => Array.from({ length: n + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n]);

    await page.getByRole('button', { name: 'Penna', exact: true }).click();
    await gesture('pen', 11, line(300, 500, 400, 520));
    await until(() => strokes().some((r) => !known.has(r.id)), 'pencil stroke saved');
    const row = strokes().find((r) => !known.has(r.id));
    const x0 = firstX(row);

    await page.getByRole('button', { name: /^Lazo/ }).click();
    await gesture('pen', 12, [...line(270, 470, 440, 470, 6), ...line(440, 470, 440, 560, 6), ...line(440, 560, 270, 560, 6), ...line(270, 560, 270, 475, 6)]);
    await page.locator('[data-lasso-selection]').waitFor({ timeout: 5000 });

    await page.waitForTimeout(600); // past the palm window after the Pencil lifts
    await gesture('touch', 13, line(350, 510, 500, 510));
    await until(() => firstX(strokes().find((r) => r.id === row.id)) > x0 + 0.05, 'moved by the finger');
  } finally {
    await ctx.close();
  }
});

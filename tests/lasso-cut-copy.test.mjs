// Lasso: take just a part (field test, Dec 2026: circling part of a photo
// took the whole photo; circling the printed text of a PDF book made the
// loop vanish). Real browser (Playwright) against the fake Supabase,
// synthetic data only:
//   - notebook: a loop round part of a photo offers "Ritaglia questa parte";
//     it adds a copy cropped to that part, over it, and the photo stays;
//     Undo removes the copy. A loop round the whole photo offers no cut.
//   - notebook: a loop round nothing says so, then clears itself.
//   - PDF: a loop round printed content offers "Copia come immagine"; it
//     uploads a PNG of exactly that part of the page (checked pixel by
//     pixel) and puts it over it, selected. Undo removes it.
// Skipped when Playwright/Chromium are not installed on this machine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { startFakeSupabase, sessionCookie } from './support/fake-supabase.mjs';
import { startApp } from './support/app.mjs';

const FAKE_PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54799);
const APP_PORT = Number(process.env.LASSO_CUT_APP_PORT ?? 3811);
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
const NB = '8f100000-0000-4000-8000-000000000011';
const PAGE = '8f200000-0000-4000-8000-000000000011';
const IMG = '8f300000-0000-4000-8000-000000000011';
const DOC = '8f400000-0000-4000-8000-000000000011';
const KEY = `${U.id}/libro.pdf`;
const PHOTO = `${U.id}/foto.png`;
const T = '2026-11-01T10:00:00.000Z';

// A one-page PDF (612 x 792 pt) with a black block at x 100..300, y 92..192
// from the top: the "printed content" to copy.
function pdfWithBlock() {
  const stream = '0 0 0 rg 100 600 200 100 re f';
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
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

const PHOTO_DATA = { storageKey: PHOTO, naturalWidth: 400, naturalHeight: 200, x: 0.1, y: 0.1, width: 0.4 };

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
      workspace_notebooks: [{ id: NB, owner_id: U.id, folder_id: null, name: 'Quaderno sintetico', starred: false, last_opened_at: T, last_page_id: PAGE, created_at: T, updated_at: T, deleted_at: null }],
      workspace_notebook_pages: [{ id: PAGE, notebook_id: NB, position: 0, template: 'blank', content: {}, created_at: T, updated_at: T }],
      workspace_documents: [{ id: DOC, owner_id: U.id, folder_id: null, name: 'Libro sintetico', storage_key: KEY, mime_type: 'application/pdf', size_bytes: 500, page_count: 1, starred: false, last_opened_at: T, last_page: 1, created_at: T, updated_at: T, deleted_at: null }],
      workspace_bookmarks: [],
      workspace_annotations: [
        { id: IMG, owner_id: U.id, target_type: 'notebook_page', target_id: PAGE, page_number: null, type: 'image', data: PHOTO_DATA, created_at: T, updated_at: T, deleted_at: null },
      ],
    },
  });
  fake.state.storage.objects.set(`workspace-files/${KEY}`, { size: 500, contentType: 'application/pdf', body: pdfWithBlock() });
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
const images = () => fake.state.tables.workspace_annotations.filter((a) => a.type === 'image' && !a.deleted_at);
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) < tol, `${msg}: ${a} vs ${b}`);

async function open(path) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'it-IT', reducedMotion: 'reduce' });
  const [name, value] = sessionCookie('tok-clin', U).split(/=(.*)/s);
  await ctx.addCookies([{ name, value, url: app.url }]);
  const page = await ctx.newPage();
  await page.route(/pdf\.worker\.min\.mjs$/, (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(WORKER) }));
  await page.goto(`${app.url}${path}`);
  const svg = page.locator('svg[preserveAspectRatio="none"]').first();
  await svg.waitFor({ timeout: 30000 });
  await page.waitForTimeout(600);
  const box = await svg.boundingBox();
  const at = (x, y) => [box.x + x, box.y + y];
  const loop = async (x0, y0, x1, y1) => {
    await page.mouse.move(...at(x0, y0));
    await page.mouse.down();
    for (const [x, y] of [[x1, y0], [x1, y1], [x0, y1], [x0, y0 + 3]]) await page.mouse.move(...at(x, y), { steps: 6 });
    await page.mouse.up();
  };
  return { ctx, page, box, loop, at };
}

test('notebook: cut out part of a photo; whole photo offers no cut; empty loop says so', { skip }, async () => {
  const { ctx, page, box, loop, at } = await open(`/dashboard/workspace/notebook/${NB}`);
  try {
    await page.getByRole('button', { name: /^Lazo/ }).click();
    const img = await page.locator(`[data-image-id="${IMG}"]`).first().boundingBox();
    const ix = img.x - box.x;
    const iy = img.y - box.y;
    near(img.width / img.height, 2, 0.05, 'photo shown at its aspect');

    // Round the whole photo: selected, no cut offered.
    await loop(ix - 20, iy - 20, ix + img.width + 20, iy + img.height + 20);
    await page.locator('[data-lasso-selection]').waitFor({ timeout: 5000 });
    assert.equal(await page.locator('[data-lasso-cut]').count(), 0, 'no cut for the whole photo');

    // A tap on empty paper clears the selection (a loop starting next to
    // a selection would drag it instead).
    await page.mouse.click(...at(800, 600));
    await page.locator('[data-lasso-selection]').waitFor({ state: 'detached', timeout: 5000 });
    // Round its top-left quarter (starting outside it, as a hand would).
    await loop(ix - 15, iy - 15, ix + img.width / 2, iy + img.height / 2);
    await page.locator('[data-lasso-cut]').first().click();
    await until(() => images().length === 2, 'cut-out saved');
    const orig = images().find((r) => r.id === IMG);
    assert.deepEqual(parse(orig), PHOTO_DATA, 'the photo stays as it was');
    const cut = parse(images().find((r) => r.id !== IMG));
    assert.equal(cut.storageKey, PHOTO, 'same stored photo, no new upload');
    near(cut.crop.l, 0, 0.01, 'crop l');
    near(cut.crop.t, 0, 0.01, 'crop t');
    near(cut.crop.r, 0.5, 0.02, 'crop r');
    near(cut.crop.b, 0.5, 0.02, 'crop b');
    near(cut.x, PHOTO_DATA.x, 0.003, 'x');
    near(cut.y, PHOTO_DATA.y, 0.003, 'y');
    near(cut.width, PHOTO_DATA.width / 2, 0.005, 'width');
    // On screen: the piece sits over the quarter it came from, selected.
    const piece = await page.locator(`[data-image-id="${images().find((r) => r.id !== IMG).id}"]`).first().boundingBox();
    near(piece.x, img.x, 3, 'piece left');
    near(piece.y, img.y, 3, 'piece top');
    near(piece.width, img.width / 2, 3, 'piece width');
    near(piece.height, img.height / 2, 3, 'piece height');
    await page.locator('[data-lasso-selection]').waitFor({ timeout: 5000 });

    await page.getByRole('button', { name: 'Annulla', exact: true }).click();
    await until(() => images().length === 1 && images()[0].id === IMG, 'cut undone');

    // A loop round empty paper: a short "nothing here", then it clears.
    await loop(700, 500, 820, 600);
    await page.locator('[data-lasso-empty]').waitFor({ timeout: 3000 });
    assert.match(await page.locator('[data-lasso-empty]').innerText(), /Niente da selezionare/);
    await page.locator('[data-lasso-empty]').waitFor({ state: 'detached', timeout: 5000 });
    assert.equal(await page.locator('[data-lasso-kept]').count(), 0, 'loop cleared too');
  } finally {
    await ctx.close();
  }
});

test('PDF: copy a part of the printed page as an image', { skip }, async () => {
  const before = images().length;
  const { ctx, page, box, loop } = await open(`/dashboard/workspace/document/${DOC}`);
  try {
    await page.locator('canvas.react-pdf__Page__canvas').waitFor({ timeout: 30000 });
    await page.waitForTimeout(500);
    const k = box.width / 612; // px per PDF point
    await page.getByRole('button', { name: /^Lazo/ }).click();
    // Round the block (100..300 x 92..192 pt) with a margin: 80..320 x 72..212.
    await loop(80 * k, 72 * k, 320 * k, 212 * k);
    const snap = page.locator('[data-lasso-snap]');
    await snap.waitFor({ timeout: 5000 });
    assert.match(await snap.innerText(), /Copia come immagine/);
    assert.ok(await page.locator('[data-lasso-kept]').count(), 'the loop stays visible');
    await snap.click();
    await until(() => images().length === before + 1, 'image saved');
    const row = images().find((r) => r.target_id === DOC);
    const d = parse(row);
    assert.equal(row.page_number, 1);
    near(d.x, 80 / 612, 0.004, 'x');
    near(d.y, 72 / 792, 0.004, 'y');
    near(d.width, 240 / 612, 0.006, 'width');
    near(d.naturalHeight / d.naturalWidth, (140 / 792) * 792 / 240, 0.03, 'aspect of the part');

    // The uploaded PNG is that part of the page: black block inside a white margin.
    const up = fake.state.storage.objects.get(`workspace-files/${d.storageKey}`);
    assert.ok(up?.uploaded, 'uploaded to workspace-files');
    const buf = up.uploaded;
    const start = buf.indexOf(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const end = buf.indexOf(Buffer.from('IEND')) + 8;
    assert.ok(start >= 0 && end > start, 'a PNG');
    const png = buf.subarray(start, end).toString('base64');
    const px = await page.evaluate(async (b64) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + b64;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      const at = (fx, fy) => Array.from(g.getImageData(Math.floor(fx * c.width), Math.floor(fy * c.height), 1, 1).data.slice(0, 3));
      return { w: c.width, h: c.height, centre: at(0.5, 0.5), corner: at(0.02, 0.02), edge: at(0.5, 0.05) };
    }, png);
    assert.equal(px.w, d.naturalWidth);
    assert.equal(px.h, d.naturalHeight);
    assert.ok(px.centre.every((v) => v < 40), `centre is the black block: ${px.centre}`);
    assert.ok(px.corner.every((v) => v > 215), `corner is white paper: ${px.corner}`);
    assert.ok(px.edge.every((v) => v > 215), `top margin is white paper: ${px.edge}`);

    // It sits over the block, selected, ready to move.
    await page.locator('[data-lasso-selection]').waitFor({ timeout: 5000 });
    const el = await page.locator(`[data-image-id="${row.id}"]`).first().boundingBox();
    near(el.x - box.x, 80 * k, 3, 'on screen x');
    near(el.y - box.y, 72 * k, 3, 'on screen y');

    await page.getByRole('button', { name: 'Annulla', exact: true }).click();
    await until(() => images().length === before, 'copy undone');
  } finally {
    await ctx.close();
  }
});

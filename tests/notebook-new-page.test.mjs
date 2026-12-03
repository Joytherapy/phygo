// New page options, colours and the paper ruling, in a real browser
// (Playwright) against the fake Supabase, synthetic data only:
//   - "Nuova pagina" opens a panel: format, template and paper colour are
//     saved on the new page, which opens at that format;
//   - "Pagina da foto": the picked photo is uploaded and IS the new page
//     (the page takes its shape, edge to edge, no paper around it), and the
//     page thumbnail shows it; thumbnails also show photos placed on a page;
//   - "Altri colori": a palette colour and a custom colour draw in that
//     colour, and the colour in use shows among the quick swatches;
//   - the grid's spacing is a share of the paper's width (same squares
//     under the ink on every screen), and the lines are faint.
// Skipped when Playwright/Chromium are not installed on this machine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { startFakeSupabase, sessionCookie } from './support/fake-supabase.mjs';
import { startApp } from './support/app.mjs';

const FAKE_PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54799);
const APP_PORT = Number(process.env.NEW_PAGE_APP_PORT ?? 3812);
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
const NB = '8f100000-0000-4000-8000-000000000021';
const PAGE = '8f200000-0000-4000-8000-000000000021';
const T = '2026-11-01T10:00:00.000Z';

let fake;
let app;
let browser;
before(async () => {
  if (skip) return;
  fake = await startFakeSupabase({
    port: FAKE_PORT,
    users: { 'tok-clin': U },
    primaryKeys: { workspace_annotations: 'id', workspace_notebook_pages: 'id' },
    tables: {
      profiles: [{ id: U.id, practice_stage: 'professional', professional_status: 'verified', plan: 'free', preferred_language: 'it' }],
      workspace_notebooks: [{ id: NB, owner_id: U.id, folder_id: null, name: 'Quaderno sintetico', starred: false, last_opened_at: T, last_page_id: PAGE, created_at: T, updated_at: T, deleted_at: null }],
      workspace_notebook_pages: [{ id: PAGE, notebook_id: NB, position: 0, template: 'grid', content: { format: 'a4', paperColor: '#FFFFFF' }, created_at: T, updated_at: T }],
      workspace_annotations: [],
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

async function until(check, label) {
  for (let i = 0; i < 80; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`timed out waiting for ${label}`);
}
const parse = (r) => (typeof r.data === 'string' ? JSON.parse(r.data) : r.data);
const pages = () => fake.state.tables.workspace_notebook_pages.filter((p) => p.notebook_id === NB).sort((a, b) => a.position - b.position);
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) < tol, `${msg}: ${a} vs ${b}`);

async function open(width = 1280, height = 900) {
  const ctx = await browser.newContext({ viewport: { width, height }, locale: 'it-IT', reducedMotion: 'reduce' });
  const [name, value] = sessionCookie('tok-clin', U).split(/=(.*)/s);
  await ctx.addCookies([{ name, value, url: app.url }]);
  const page = await ctx.newPage();
  await page.goto(`${app.url}/dashboard/workspace/notebook/${NB}`);
  const svg = page.locator('svg[preserveAspectRatio="none"]').first();
  await svg.waitFor({ timeout: 30000 });
  await page.waitForTimeout(500);
  return { ctx, page, svg };
}
// The paper: the svg's parent (sized and ruled by NotebookPageView).
const paperStyle = (page) =>
  page.evaluate(() => {
    const el = document.querySelector('svg[preserveAspectRatio="none"]').parentElement;
    const cs = getComputedStyle(el);
    return { w: el.getBoundingClientRect().width, h: el.getBoundingClientRect().height, size: cs.backgroundSize, image: cs.backgroundImage, color: cs.backgroundColor };
  });

test('grid: spacing follows the paper width, faint lines', { skip }, async () => {
  for (const [vw, vh] of [[1280, 900], [820, 1180]]) {
    const { ctx, page } = await open(vw, vh);
    try {
      const s = await paperStyle(page);
      const sq = parseFloat(s.size);
      near(s.w / sq, 1 / 0.03, 0.2, `squares across at ${vw}px`);
      const alpha = Math.max(...[...s.image.matchAll(/rgba\([^)]*,\s*([0-9.]+)\)/g)].map((m) => Number(m[1])));
      assert.ok(alpha > 0 && alpha <= 0.1, `faint line (alpha ${alpha})`);
    } finally {
      await ctx.close();
    }
  }
});

test('new page: format, template and paper colour', { skip }, async () => {
  const { ctx, page } = await open();
  try {
    await page.getByRole('button', { name: 'Nuova pagina' }).click();
    const menu = page.locator('[data-new-page-menu]');
    await menu.waitFor();
    // Starts from the page on screen.
    assert.equal(await menu.locator('[data-new-page-template="grid"]').getAttribute('aria-pressed'), 'true');
    await menu.locator('[data-new-page-format="square"]').click();
    await menu.locator('[data-new-page-template="ruled"]').click();
    await menu.getByRole('button', { name: '#FBF3DE' }).click();
    await menu.locator('[data-new-page-add]').click();
    await until(() => pages().length === 2, 'page added');
    const added = pages()[1];
    assert.equal(added.template, 'ruled');
    assert.deepEqual(added.content, { format: 'square', paperColor: '#FBF3DE' });
    await menu.waitFor({ state: 'detached' });
    await page.getByText('2 di 2').waitFor();
    await page.waitForTimeout(400);
    const s = await paperStyle(page);
    near(s.w / s.h, 1, 0.01, 'square paper');
    assert.equal(s.color, 'rgb(251, 243, 222)');
    assert.match(s.size, /^\d/, 'ruled');
  } finally {
    await ctx.close();
  }
});

test('page from a photo: the photo is the page, and the thumbnail shows it', { skip }, async () => {
  const { ctx, page } = await open();
  try {
    // A synthetic 300 x 600 photo.
    const b64 = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 300;
      c.height = 600;
      const g = c.getContext('2d');
      g.fillStyle = '#3366cc';
      g.fillRect(0, 0, 300, 600);
      return c.toDataURL('image/png').split(',')[1];
    });
    const known = new Set(pages().map((p) => p.id));
    const annsBefore = fake.state.tables.workspace_annotations.length;
    await page.getByRole('button', { name: 'Nuova pagina' }).click();
    const menu = page.locator('[data-new-page-menu]');
    await menu.locator('[data-new-page-library]').setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
    await until(() => pages().some((p) => !known.has(p.id)), 'page added');
    const added = pages().find((p) => !known.has(p.id));
    assert.equal(added.template, 'blank', 'a photo page has no ruling');
    const bg = added.content.background;
    assert.ok(bg, 'the photo is the page background');
    assert.equal(bg.naturalWidth, 300);
    assert.equal(bg.naturalHeight, 600);
    assert.ok(bg.storageKey.startsWith(`${U.id}/`));
    assert.ok(fake.state.storage.objects.has(`workspace-files/${bg.storageKey}`), 'photo uploaded');
    assert.equal(fake.state.tables.workspace_annotations.length, annsBefore, 'not an image annotation');

    // On screen: the page has the photo's shape, the photo edge to edge.
    const photo = page.locator('[data-page-photo]');
    await photo.waitFor({ timeout: 10000 });
    await page.waitForTimeout(300);
    const s = await paperStyle(page);
    near(s.w / s.h, 0.5, 0.005, 'page shaped like the photo');
    const pb = await photo.boundingBox();
    const sv = await page.locator('svg[preserveAspectRatio="none"]').first().boundingBox();
    near(pb.width, sv.width, 1, 'photo width = page');
    near(pb.height, sv.height, 1, 'photo height = page');
    near(pb.x, sv.x, 1, 'no margin left');
    near(pb.y, sv.y, 1, 'no margin top');
    assert.equal(s.image, 'none', 'no ruling over the photo');

    // The thumbnail shows the photo, page-shaped.
    await page.getByRole('button', { name: 'Pagine' }).click();
    const thumb = page.locator(`[data-thumb-id="${added.id}"] svg`);
    await thumb.locator('[data-thumb-background]').waitFor({ state: 'attached', timeout: 10000 });
    const tb = await thumb.boundingBox();
    near(tb.width / tb.height, 0.5, 0.02, 'thumbnail shaped like the photo');

    // The server refuses a photo outside the caller's own folder.
    const res = await page.evaluate(async (nb) => {
      const r = await fetch(`/api/workspace/notebooks/${nb}/pages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ background: { storageKey: 'someone-else/x.jpg', naturalWidth: 10, naturalHeight: 10 } }) });
      return r.status;
    }, NB);
    assert.equal(res, 400);
  } finally {
    await ctx.close();
  }
});

test('thumbnails show photos placed on a page', { skip }, async () => {
  const id = '8f300000-0000-4000-8000-000000000099';
  fake.state.tables.workspace_annotations.push({ id, owner_id: U.id, target_type: 'notebook_page', target_id: PAGE, page_number: null, type: 'image', data: { storageKey: `${U.id}/foto2.png`, naturalWidth: 400, naturalHeight: 200, x: 0.1, y: 0.1, width: 0.5 }, created_at: T, updated_at: T, deleted_at: null });
  fake.state.storage.objects.set(`workspace-files/${U.id}/foto2.png`, { size: 1, contentType: 'image/png' });
  const { ctx, page } = await open();
  try {
    await page.getByRole('button', { name: 'Pagine' }).click();
    const img = page.locator(`[data-thumb-id="${PAGE}"] [data-thumb-image]`);
    await img.waitFor({ state: 'attached', timeout: 10000 });
    const tb = await page.locator(`[data-thumb-id="${PAGE}"] svg`).first().boundingBox();
    const ib = await img.boundingBox();
    near(ib.x - tb.x, 0.1 * tb.width, 1.5, 'placed where it is on the page');
    near(ib.width, 0.5 * tb.width, 1.5, 'its size');
    near(ib.height, ib.width / 2, 1.5, 'its shape');
  } finally {
    await ctx.close();
  }
});

test('more colours: palette and custom colour draw in that colour', { skip }, async () => {
  const { ctx, page, svg } = await open();
  try {
    const box = await svg.boundingBox();
    const stroke = async (y) => {
      await page.mouse.move(box.x + 200, box.y + y);
      await page.mouse.down();
      await page.mouse.move(box.x + 320, box.y + y + 20, { steps: 8 });
      await page.mouse.up();
    };
    const strokes = () => fake.state.tables.workspace_annotations.filter((a) => a.type === 'stroke' && !a.deleted_at);
    const n0 = strokes().length;
    await page.getByRole('button', { name: 'Penna', exact: true }).click();
    await page.locator('[data-more-colors]').first().click();
    await page.locator('[data-color-palette] [data-palette-color="#14B8A6"]').click();
    await page.locator('[data-color-palette]').waitFor({ state: 'detached' });
    assert.equal(await page.getByRole('button', { name: '#14B8A6', exact: true }).count(), 1, 'colour in use among the quick swatches');
    await stroke(150);
    await until(() => strokes().length === n0 + 1, 'stroke saved');
    assert.equal(parse(strokes().at(-1)).color, '#14B8A6');

    await page.locator('[data-more-colors]').first().click();
    await page.locator('[data-custom-color]').fill('#123456');
    await page.keyboard.press('Escape');
    await stroke(260);
    await until(() => strokes().length === n0 + 2, 'second stroke saved');
    assert.equal(parse(strokes().at(-1)).color, '#123456');
  } finally {
    await ctx.close();
  }
});

test('notebook: pinch in below full width to see the whole page, pinch back', { skip }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 1024 }, locale: 'it-IT', reducedMotion: 'reduce', hasTouch: true });
  const [name, value] = sessionCookie('tok-clin', U).split(/=(.*)/s);
  await ctx.addCookies([{ name, value, url: app.url }]);
  const page = await ctx.newPage();
  try {
    await page.goto(`${app.url}/dashboard/workspace/notebook/${NB}?page=${PAGE}`);
    await page.locator('svg[preserveAspectRatio="none"]').first().waitFor({ timeout: 30000 });
    await page.waitForTimeout(500);
    const cdp = await ctx.newCDPSession(page);
    const pinch = async (cx, cy, d0, d1) => {
      const pts = (d) => [{ x: cx - d / 2, y: cy, id: 1 }, { x: cx + d / 2, y: cy, id: 2 }];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(d0) });
      for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts(d0 + ((d1 - d0) * i) / 10) });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    const w = () => page.locator('svg[preserveAspectRatio="none"]').first().boundingBox().then((b) => b.width);
    const w0 = await w();
    await pinch(683, 500, 300, 150);
    await until(async () => Math.abs((await w()) - w0 * 0.5) < 3, 'half size');
    await pinch(683, 400, 150, 300);
    await until(async () => Math.abs((await w()) - w0) < 3, 'back to full width');
  } finally {
    await ctx.close();
  }
});

test('Cornell page: cue column and summary drawn; stored as a ruled page with layout, read back as Cornell', { skip }, async () => {
  const { ctx, page } = await open();
  try {
    const before = pages().length;
    await page.getByRole('button', { name: 'Nuova pagina' }).click();
    const menu = page.locator('[data-new-page-menu]');
    await menu.waitFor();
    assert.equal(await menu.locator('[data-cornell-hint]').count(), 0, 'no explanation for other templates');
    await menu.locator('[data-new-page-template="cornell"]').click();
    await menu.getByText('Studio (Cornell)').waitFor();
    assert.match(await menu.locator('[data-cornell-hint]').innerText(), /parole chiave e domande.*appunti.*riassunto/is, 'what the page is for, in plain words');
    await menu.locator('[data-new-page-add]').click();
    await until(() => pages().length === before + 1, 'page added');
    const added = pages().find((p) => p.content?.layout === 'cornell');
    assert.ok(added, 'layout stored in content');
    assert.equal(added.template, 'ruled', 'the database keeps a valid template (an older app shows ruled paper)');
    await menu.waitFor({ state: 'detached' });
    await page.waitForTimeout(400);
    const s = await paperStyle(page);
    assert.equal((s.image.match(/linear-gradient/g) || []).length, 3, 'cue column, summary line, ruling');
    // The zones are named on the page, under the ink (not touchable).
    const labels = page.locator('[data-cornell-labels]');
    assert.deepEqual(await labels.locator('span').allInnerTexts(), ['PAROLE CHIAVE E DOMANDE', 'APPUNTI', 'RIASSUNTO']);
    assert.equal(await labels.evaluate((el) => getComputedStyle(el).pointerEvents), 'none');
    // Read back as Cornell.
    const res = await page.evaluate(async (nb) => (await fetch(`/api/workspace/notebooks/${nb}`)).json(), NB);
    assert.equal(res.pages.find((p) => p.id === added.id).template, 'cornell');
    // Changed to grid: the layout goes away.
    const patched = await page.evaluate(
      async ([nb, id]) => (await fetch(`/api/workspace/notebooks/${nb}/pages/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ template: 'grid' }) })).json(),
      [NB, added.id]
    );
    assert.equal(patched.page.template, 'grid');
    const row = fake.state.tables.workspace_notebook_pages.find((p) => p.id === added.id);
    assert.equal(row.template, 'grid');
    assert.equal(row.content.layout, undefined);
    await page.reload();
    await page.locator('svg[preserveAspectRatio="none"]').first().waitFor();
    assert.equal(await page.locator('[data-cornell-labels]').count(), 0, 'no zone names on a grid page');
  } finally {
    await ctx.close();
  }
});

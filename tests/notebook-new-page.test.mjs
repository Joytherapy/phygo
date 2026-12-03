// New page options, colours and the paper ruling, in a real browser
// (Playwright) against the fake Supabase, synthetic data only:
//   - "Nuova pagina" opens a panel: format, template and paper colour are
//     saved on the new page, which opens at that format;
//   - "Pagina da foto": the picked photo is uploaded and fills a new page
//     (whole photo, centred), saved as an image on that page;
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

test('page from a photo: uploaded, fills a new page', { skip }, async () => {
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
    const before = pages().length;
    const known = new Set(pages().map((p) => p.id));
    await page.getByRole('button', { name: 'Nuova pagina' }).click();
    const menu = page.locator('[data-new-page-menu]');
    await menu.locator('[data-new-page-format="a4"]').click();
    await menu.locator('[data-new-page-library]').setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
    await until(() => pages().length === before + 1, 'page added');
    const added = pages().find((p) => !known.has(p.id));
    assert.equal(added.template, 'blank', 'a photo page has no ruling');
    await until(() => fake.state.tables.workspace_annotations.some((a) => a.target_id === added.id && a.type === 'image'), 'photo saved on the new page');
    const img = parse(fake.state.tables.workspace_annotations.find((a) => a.target_id === added.id));
    assert.equal(img.naturalWidth, 300);
    assert.equal(img.naturalHeight, 600);
    assert.ok(fake.state.storage.objects.has(`workspace-files/${img.storageKey}`), 'photo uploaded');
    // Fills the page height (tall photo on A4), centred across.
    const s = await paperStyle(page);
    const el = await page.locator(`[data-image-id]`).first().boundingBox();
    near(el.height, s.h * (1 - (2 * 0.04 * s.w) / s.h), 3, 'photo fills the page height');
    near(el.x + el.width / 2 - (await page.locator('svg[preserveAspectRatio="none"]').first().boundingBox()).x, s.w / 2, 3, 'centred');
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

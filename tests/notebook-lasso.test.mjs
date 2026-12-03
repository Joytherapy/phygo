// Lasso in a notebook, in a real browser (Playwright) against the fake
// Supabase, synthetic data only:
//   - circling a stroke selects it; dragging the selection moves it, saved
//     on the server as one update;
//   - Undo puts it back where it was;
//   - Delete from the selection bar removes it, Undo brings it back (a new
//     row, the deleted one stays deleted).
//   - a text note is circled and moved with the lasso too, and Undo puts it back;
//   - the corner handle scales the selection (ink and a note) from its
//     top-left corner, saved as one step that Undo reverts;
//   - the colour button gives the selection another colour (ink and note,
//     not highlighter), one step that Undo reverts;
//   - "Convert to text" sends the handwriting as a PNG and puts a text note
//     with the answer in its place; Undo brings the ink back; a failure says
//     so and changes nothing;
//   - on iPad (Pencil used, so a finger scrolls): circle with the Pencil,
//     then drag the selection with a FINGER; it moves (field test, Dec 2026:
//     the finger used to scroll the page instead).
// Skipped when Playwright/Chromium are not installed on this machine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { startFakeSupabase, sessionCookie } from './support/fake-supabase.mjs';
import { startApp } from './support/app.mjs';

const FAKE_PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54799);
const APP_PORT = Number(process.env.NOTEBOOK_LASSO_APP_PORT ?? 3803);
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
const NB = '8f100000-0000-4000-8000-000000000002';
const PAGE = '8f200000-0000-4000-8000-000000000002';
const T = '2026-11-01T10:00:00.000Z';
const NOTE = '8f300000-0000-4000-8000-000000000077';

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
      workspace_annotations: [
        { id: NOTE, owner_id: U.id, target_type: 'notebook_page', target_id: PAGE, page_number: null, type: 'text', data: { x: 0.55, y: 0.38, body: 'Nota sintetica', color: '#111111', fontSize: 14, width: 0.2 }, created_at: T, updated_at: T, deleted_at: null },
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

async function until(check, label) {
  for (let i = 0; i < 80; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`timed out waiting for ${label}`);
}

const live = () => fake.state.tables.workspace_annotations.filter((a) => a.type === 'stroke' && !a.deleted_at);
const firstX = (r) => (typeof r.data === 'string' ? JSON.parse(r.data) : r.data).points[0][0];

test('lasso: select, move, undo, delete, undo', { skip }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'it-IT', reducedMotion: 'reduce' });
  const [name, value] = sessionCookie('tok-clin', U).split(/=(.*)/s);
  await ctx.addCookies([{ name, value, url: app.url }]);
  const page = await ctx.newPage();
  try {
    await page.goto(`${app.url}/dashboard/workspace/notebook/${NB}`);
    const svg = page.locator('svg[preserveAspectRatio="none"]').first();
    await svg.waitFor({ timeout: 20000 });
    await page.waitForTimeout(500);
    const box = await svg.boundingBox();
    const at = (x, y) => [box.x + x, box.y + y];

    // A short stroke.
    await page.getByRole('button', { name: 'Penna', exact: true }).click();
    await page.mouse.move(...at(200, 200));
    await page.mouse.down();
    await page.mouse.move(...at(300, 230), { steps: 10 });
    await page.mouse.up();
    await until(() => live().length === 1, 'stroke saved');
    const x0 = firstX(live()[0]);
    const id0 = live()[0].id;

    // Circle it with the lasso.
    await page.getByRole('button', { name: /^Lazo/ }).click();
    await page.mouse.move(...at(170, 170));
    await page.mouse.down();
    for (const [x, y] of [[340, 170], [340, 270], [170, 270], [170, 175]]) await page.mouse.move(...at(x, y), { steps: 6 });
    await page.mouse.up();
    await page.locator('[data-lasso-selection]').waitFor({ timeout: 5000 });

    // Drag it 150px to the right.
    await page.mouse.move(...at(250, 215));
    await page.mouse.down();
    await page.mouse.move(...at(400, 215), { steps: 10 });
    await page.mouse.up();
    await until(() => live().length === 1 && firstX(live()[0]) > x0 + 0.05, 'moved on the server');
    assert.equal(live()[0].id, id0, 'moved in place, not copied');

    // Undo: back where it was.
    await page.getByRole('button', { name: 'Annulla', exact: true }).click();
    await until(() => Math.abs(firstX(live()[0]) - x0) < 1e-4, 'move undone on the server');

    // Select again, delete from the bar.
    await page.mouse.move(...at(170, 170));
    await page.mouse.down();
    for (const [x, y] of [[340, 170], [340, 270], [170, 270], [170, 175]]) await page.mouse.move(...at(x, y), { steps: 6 });
    await page.mouse.up();
    await page.getByRole('button', { name: 'Elimina selezione' }).click();
    await until(() => live().length === 0, 'deleted on the server');

    // Undo: the stroke is back (new row) at its place.
    await page.getByRole('button', { name: 'Annulla', exact: true }).click();
    await until(() => live().length === 1, 'restored on the server');
    assert.notEqual(live()[0].id, id0);
    assert.ok(Math.abs(firstX(live()[0]) - x0) < 1e-4);

    await page.reload();
    await svg.waitFor({ timeout: 20000 });
    await page.waitForTimeout(800);
    assert.equal(await page.locator('svg[preserveAspectRatio="none"] path:not([data-lasso-loop])').count(), 1, 'one stroke after reload');

    // A text note: circle it, drag it, undo.
    const note = () => fake.state.tables.workspace_annotations.find((r) => r.id === NOTE);
    const noteData = () => (typeof note().data === 'string' ? JSON.parse(note().data) : note().data);
    const nb = await page.locator(`[data-text-id="${NOTE}"]`).boundingBox();
    const ox = nb.x - box.x;
    const oy = nb.y - box.y;
    await page.getByRole('button', { name: /^Lazo/ }).click();
    await page.mouse.move(...at(ox - 30, oy - 30));
    await page.mouse.down();
    for (const [x, y] of [[ox + nb.width + 30, oy - 30], [ox + nb.width + 30, oy + nb.height + 30], [ox - 30, oy + nb.height + 30], [ox - 30, oy - 25]]) await page.mouse.move(...at(x, y), { steps: 6 });
    await page.mouse.up();
    await page.locator('[data-lasso-selection]').waitFor({ timeout: 5000 });
    await page.mouse.move(...at(ox + nb.width / 2, oy + nb.height / 2));
    await page.mouse.down();
    await page.mouse.move(...at(ox + nb.width / 2 - 200, oy + nb.height / 2 - 100), { steps: 10 });
    await page.mouse.up();
    await until(() => noteData().x < 0.5, 'note moved on the server');
    assert.equal(noteData().body, 'Nota sintetica', 'text kept');
    const moved = await page.locator(`[data-text-id="${NOTE}"]`).boundingBox();
    assert.ok(Math.abs(moved.x - (nb.x - 200)) < 4, `note on screen where it was dropped (${moved.x} vs ${nb.x - 200})`);
    await page.getByRole('button', { name: 'Annulla', exact: true }).click();
    await until(() => Math.abs(noteData().x - 0.55) < 1e-4, 'note move undone');
  } finally {
    await ctx.close();
  }
});

test('iPad: Pencil circles, a finger drags the selection', { skip }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'it-IT', reducedMotion: 'reduce' });
  const [name, value] = sessionCookie('tok-clin', U).split(/=(.*)/s);
  await ctx.addCookies([{ name, value, url: app.url }]);
  const page = await ctx.newPage();
  try {
    await page.goto(`${app.url}/dashboard/workspace/notebook/${NB}`);
    const svg = page.locator('svg[preserveAspectRatio="none"]').first();
    await svg.waitFor({ timeout: 20000 });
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
    await gesture('pen', 11, line(500, 500, 600, 520));
    await until(() => live().some((r) => !known.has(r.id)), 'pencil stroke saved');
    const row = live().find((r) => !known.has(r.id));
    const x0 = firstX(row);

    await page.getByRole('button', { name: /^Lazo/ }).click();
    await gesture('pen', 12, [...line(470, 470, 640, 470, 6), ...line(640, 470, 640, 560, 6), ...line(640, 560, 470, 560, 6), ...line(470, 560, 470, 475, 6)]);
    await page.locator('[data-lasso-selection]').waitFor({ timeout: 5000 });

    await page.waitForTimeout(600); // past the palm window after the Pencil lifts
    await gesture('touch', 13, line(550, 510, 700, 510));
    await until(() => firstX(live().find((r) => r.id === row.id)) > x0 + 0.05, 'moved by the finger');
  } finally {
    await ctx.close();
  }
});

test('lasso: the corner handle scales ink and a note, Undo reverts it', { skip }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'it-IT', reducedMotion: 'reduce' });
  const [name, value] = sessionCookie('tok-clin', U).split(/=(.*)/s);
  await ctx.addCookies([{ name, value, url: app.url }]);
  const page = await ctx.newPage();
  try {
    await page.goto(`${app.url}/dashboard/workspace/notebook/${NB}`);
    const svg = page.locator('svg[preserveAspectRatio="none"]').first();
    await svg.waitFor({ timeout: 20000 });
    await page.waitForTimeout(500);
    const box = await svg.boundingBox();
    const at = (x, y) => [box.x + x, box.y + y];
    const known = new Set(fake.state.tables.workspace_annotations.map((r) => r.id));
    const noteRow = () => fake.state.tables.workspace_annotations.find((r) => r.id === NOTE);
    const noteData = () => (typeof noteRow().data === 'string' ? JSON.parse(noteRow().data) : noteRow().data);
    const note0 = noteData();

    // A stroke just left of the note.
    const nb = await page.locator(`[data-text-id="${NOTE}"]`).boundingBox();
    const ox = nb.x - box.x;
    const oy = nb.y - box.y;
    await page.getByRole('button', { name: 'Penna', exact: true }).click();
    await page.mouse.move(...at(ox - 120, oy + 5));
    await page.mouse.down();
    await page.mouse.move(...at(ox - 40, oy + 25), { steps: 8 });
    await page.mouse.up();
    await until(() => live().some((r) => !known.has(r.id)), 'stroke saved');
    const row = live().find((r) => !known.has(r.id));
    const data0 = typeof row.data === 'string' ? JSON.parse(row.data) : row.data;

    // Circle both.
    await page.getByRole('button', { name: /^Lazo/ }).click();
    await page.mouse.move(...at(ox - 150, oy - 30));
    await page.mouse.down();
    for (const [x, y] of [[ox + nb.width + 20, oy - 30], [ox + nb.width + 20, oy + nb.height + 30], [ox - 150, oy + nb.height + 30], [ox - 150, oy - 25]]) await page.mouse.move(...at(x, y), { steps: 6 });
    await page.mouse.up();
    const handle = page.locator('[data-lasso-resize]');
    await handle.waitFor({ timeout: 5000 });
    const sel = await page.locator('[data-lasso-selection]').boundingBox();
    const hb = await handle.boundingBox();
    const hx = hb.x + hb.width / 2;
    const hy = hb.y + hb.height / 2;

    // Drag the handle 30% further from the selection's top-left corner.
    const k = 0.3;
    await page.mouse.move(hx, hy);
    await page.mouse.down();
    await page.mouse.move(hx + (hx - sel.x) * k, hy + (hy - sel.y) * k, { steps: 10 });
    // While dragging: everything grows on screen, nothing saved yet.
    const live1 = await page.locator(`[data-text-id="${NOTE}"]`).boundingBox();
    assert.ok(live1.width > nb.width * 1.2, `note grows while dragging (${nb.width} -> ${live1.width})`);
    const selLive = await page.locator('[data-lasso-selection]').boundingBox();
    assert.ok(selLive.width > sel.width * 1.2 && Math.abs(selLive.x - sel.x) < 3, 'box grows from its top-left corner');
    await page.screenshot({ path: '/tmp/lasso-scale-live.png' });
    assert.equal(noteData().fontSize ?? 14, note0.fontSize ?? 14, 'not saved before the lift');
    await page.mouse.up();
    await until(() => Math.abs(noteData().fontSize ?? 14) > 15, 'note scaled on the server');
    const cur = () => {
      const r = fake.state.tables.workspace_annotations.find((x) => x.id === row.id);
      return typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
    };
    const s = cur().width / data0.width;
    assert.ok(s > 1.2 && s < 1.4, `ink width scaled about 1.3x (${s})`);
    assert.ok(Math.abs((noteData().fontSize ?? 14) / (note0.fontSize ?? 14) - s) < 0.02, 'note font scaled by the same factor');
    assert.equal(row.id, live().find((r) => r.id === row.id)?.id, 'scaled in place, not copied');
    // The corner stays put: the stroke's first point is the selection's left edge.
    assert.ok(cur().points[0][0] <= data0.points[0][0] + 1e-4, 'top-left corner fixed');

    // On screen too: the note box grew.
    await page.waitForTimeout(300);
    const nb2 = await page.locator(`[data-text-id="${NOTE}"]`).boundingBox();
    assert.ok(nb2.width > nb.width * 1.2, `note box grew on screen (${nb.width} -> ${nb2.width})`);

    await page.getByRole('button', { name: 'Annulla', exact: true }).click();
    await until(() => (noteData().fontSize ?? 14) === (note0.fontSize ?? 14) && Math.abs(noteData().x - note0.x) < 1e-4, 'scale undone (note)');
    await until(() => cur().width === data0.width, 'scale undone (ink)');
  } finally {
    await ctx.close();
  }
});

test('lasso: recolour the selection, Undo reverts it', { skip }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'it-IT', reducedMotion: 'reduce' });
  const [name, value] = sessionCookie('tok-clin', U).split(/=(.*)/s);
  await ctx.addCookies([{ name, value, url: app.url }]);
  const page = await ctx.newPage();
  try {
    await page.goto(`${app.url}/dashboard/workspace/notebook/${NB}`);
    const svg = page.locator('svg[preserveAspectRatio="none"]').first();
    await svg.waitFor({ timeout: 20000 });
    await page.waitForTimeout(500);
    const box = await svg.boundingBox();
    const at = (x, y) => [box.x + x, box.y + y];
    const parse = (r) => (typeof r.data === 'string' ? JSON.parse(r.data) : r.data);
    const byId = (id) => fake.state.tables.workspace_annotations.find((r) => r.id === id);
    const known = new Set(fake.state.tables.workspace_annotations.map((r) => r.id));

    // A pen stroke and a highlighter stroke, far from everything else.
    await page.getByRole('button', { name: 'Penna', exact: true }).click();
    await page.mouse.move(...at(150, 60));
    await page.mouse.down();
    await page.mouse.move(...at(260, 70), { steps: 8 });
    await page.mouse.up();
    await until(() => live().filter((r) => !known.has(r.id)).length === 1, 'pen stroke saved');
    const pen = live().find((r) => !known.has(r.id));
    known.add(pen.id);
    await page.getByRole('button', { name: 'Evidenziatore', exact: true }).click();
    await page.mouse.move(...at(150, 110));
    await page.mouse.down();
    await page.mouse.move(...at(260, 110), { steps: 8 });
    await page.mouse.up();
    await until(() => live().filter((r) => !known.has(r.id)).length === 1, 'highlighter stroke saved');
    const marker = live().find((r) => !known.has(r.id));
    const pen0 = parse(pen).color;
    const marker0 = parse(marker).color;

    await page.getByRole('button', { name: /^Lazo/ }).click();
    await page.mouse.move(...at(120, 30));
    await page.mouse.down();
    for (const [x, y] of [[300, 30], [300, 140], [120, 140], [120, 35]]) await page.mouse.move(...at(x, y), { steps: 6 });
    await page.mouse.up();
    await page.locator('[data-lasso-selection]').waitFor({ timeout: 5000 });
    await page.getByRole('button', { name: 'Cambia colore', exact: true }).click();
    const red = '#EF4444';
    await page.locator(`[data-lasso-color="${red}"]`).click();
    await until(() => parse(byId(pen.id)).color === red, 'pen stroke recoloured');
    assert.equal(parse(byId(marker.id)).color, marker0, 'highlighter keeps its colour');
    assert.equal(await page.locator('[data-lasso-color]').count(), 0, 'palette closes');
    assert.ok(await page.locator('[data-lasso-selection]').count(), 'still selected');

    await page.getByRole('button', { name: 'Annulla', exact: true }).click();
    await until(() => parse(byId(pen.id)).color === pen0, 'recolour undone');
  } finally {
    await ctx.close();
  }
});

test('lasso: convert handwriting to text, Undo brings the ink back', { skip }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'it-IT', reducedMotion: 'reduce' });
  const [name, value] = sessionCookie('tok-clin', U).split(/=(.*)/s);
  await ctx.addCookies([{ name, value, url: app.url }]);
  const page = await ctx.newPage();
  const seen = [];
  try {
    await page.goto(`${app.url}/dashboard/workspace/notebook/${NB}`);
    const svg = page.locator('svg[preserveAspectRatio="none"]').first();
    await svg.waitFor({ timeout: 20000 });
    await page.waitForTimeout(500);
    const box = await svg.boundingBox();
    const at = (x, y) => [box.x + x, box.y + y];
    const parse = (r) => (typeof r.data === 'string' ? JSON.parse(r.data) : r.data);
    const known = new Set(fake.state.tables.workspace_annotations.map((r) => r.id));
    const fresh = (type) => fake.state.tables.workspace_annotations.filter((r) => !known.has(r.id) && r.type === type && !r.deleted_at);

    // Two strokes of "handwriting" in an empty corner (bottom left).
    await page.getByRole('button', { name: 'Penna', exact: true }).click();
    for (const y of [560, 600]) {
      await page.mouse.move(...at(60, y));
      await page.mouse.down();
      for (let i = 1; i <= 12; i++) await page.mouse.move(...at(60 + i * 10, y + Math.sin(i) * 8));
      await page.mouse.up();
    }
    await until(() => fresh('stroke').length === 2, 'strokes saved');
    const inkIds = fresh('stroke').map((r) => r.id);
    const color = parse(fresh('stroke')[0]).color;

    await page.getByRole('button', { name: /^Lazo/ }).click();
    const circle = async () => {
      await page.mouse.move(...at(40, 530));
      await page.mouse.down();
      for (const [x, y] of [[200, 530], [200, 630], [40, 630], [40, 535]]) await page.mouse.move(...at(x, y), { steps: 6 });
      await page.mouse.up();
      await page.locator('[data-lasso-selection]').waitFor({ timeout: 5000 });
    };
    await circle();

    // A failure first: nothing changes, the bar says so.
    fake.state.openai = () => undefined;
    await page.getByRole('button', { name: 'Converti in testo', exact: true }).click();
    await page.getByText('Non sono riuscito a leggere la scrittura').waitFor({ timeout: 10000 });
    assert.equal(fresh('stroke').length, 2, 'ink kept on failure');
    assert.equal(fresh('text').length, 0);

    // Then it reads.
    fake.state.openaiForward = async (req) => {
      seen.push(req);
      return { status: 200, json: { id: 'x', object: 'chat.completion', created: 0, model: req.model, choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify({ text: 'Ciao\nmondo' }) } }] } };
    };
    await page.getByRole('button', { name: 'Converti in testo', exact: true }).click();
    await until(() => fresh('text').length === 1, 'text note created');
    await until(() => fresh('stroke').length === 0, 'ink removed');
    const note = parse(fresh('text')[0]);
    assert.equal(note.body, 'Ciao\nmondo');
    assert.equal(note.color, color, 'same colour as the ink');
    assert.ok(note.x < 0.1 && note.fontSize >= 12 && note.fontSize <= 40, `note where the ink was (${note.x}, ${note.fontSize}px)`);
    assert.match(seen[0].messages[0].content, /Italian/, 'asks for the page language');
    // The image sent is the handwriting: a PNG, black ink on white, cropped to it.
    const url = seen[0].messages[1].content.find((c) => c.type === 'image_url').image_url.url;
    const png = Buffer.from(url.split(',')[1], 'base64');
    assert.equal(png.subarray(1, 4).toString(), 'PNG');
    fs.writeFileSync('/tmp/handwriting-sent.png', png);
    const dims = [png.readUInt32BE(16), png.readUInt32BE(20)];
    assert.ok(dims[0] > 150 && dims[0] <= 1024 && dims[1] > 50, `cropped to the writing (${dims})`);
    const sent = fake.state.requests.filter((r) => r.path.startsWith('/openai/'));
    assert.ok(sent.length >= 1);
    await page.locator('[data-testid="text-note"]', { hasText: 'Ciao' }).waitFor({ timeout: 5000 });

    // Undo: the ink is back (new rows), the note gone.
    await page.getByRole('button', { name: 'Annulla', exact: true }).click();
    await until(() => fresh('text').length === 0 && fresh('stroke').length === 2, 'conversion undone');
    assert.ok(fresh('stroke').every((r) => !inkIds.includes(r.id)), 'ink brought back as new rows');
  } finally {
    fake.state.openai = undefined;
    fake.state.openaiForward = undefined;
    await ctx.close();
  }
});

// Lecture audio recording in notebooks, against the fake Supabase, synthetic
// data only (Chromium's fake microphone):
//   - API: a recording is listed on its page only with a key in the caller's
//     own folder; the same id twice is kept once; delete removes the audio;
//   - browser: record (with a pause), write meanwhile, stop: the audio is
//     uploaded and listed; the player shows a mark where the writing happened,
//     a tap on it moves the audio there; speed; delete with a confirm.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { startFakeSupabase, sessionCookie } from './support/fake-supabase.mjs';
import { startApp } from './support/app.mjs';

const FAKE_PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54799);
const APP_PORT = Number(process.env.LECTURE_AUDIO_APP_PORT ?? 3819);
const CHROMIUM = process.env.PLAYWRIGHT_CHROMIUM ?? '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
let playwright = null;
for (const [base, name] of [[process.cwd() + '/', 'playwright'], ['/opt/node22/lib/node_modules/', 'playwright'], ['/opt/node-tools/', 'playwright-core']]) {
  try {
    playwright = createRequire(base)(name);
    break;
  } catch {}
}
const noBrowser = !playwright || !fs.existsSync(CHROMIUM) ? 'Playwright/Chromium not available' : false;

const U = { id: '8e000000-0000-4000-8000-000000000001', email: 'student@test.invalid', email_confirmed_at: '2026-01-01T00:00:00Z', role: 'authenticated' };
const NB = '8e100000-0000-4000-8000-0000000000a1';
const P1 = '8e200000-0000-4000-8000-0000000000a1';
const P2 = '8e200000-0000-4000-8000-0000000000a2';
const T = '2026-11-01T10:00:00.000Z';

let fake;
let app;
before(async () => {
  fake = await startFakeSupabase({
    port: FAKE_PORT,
    users: { 'tok-stud': U },
    primaryKeys: { workspace_annotations: 'id' },
    tables: {
      profiles: [{ id: U.id, practice_stage: 'student', plan: 'free', preferred_language: 'it' }],
      workspace_notebooks: [{ id: NB, owner_id: U.id, folder_id: null, name: 'Lezione spalla', starred: false, last_opened_at: T, last_page_id: P2, created_at: T, updated_at: T, deleted_at: null }],
      workspace_notebook_pages: [
        { id: P1, notebook_id: NB, position: 0, template: 'blank', content: { format: 'a4' }, created_at: T, updated_at: T },
        { id: P2, notebook_id: NB, position: 1, template: 'blank', content: { format: 'a4' }, created_at: T, updated_at: T },
      ],
      workspace_annotations: [],
    },
  });
  fake.state.openaiForward = async () => ({ status: 200, json: { choices: [{ message: { content: '{"text":""}' } }] } });
  app = await startApp({ fakeUrl: fake.url, port: APP_PORT });
});
after(async () => {
  await app?.stop();
  await fake?.close();
});

const call = (path, init = {}) => fetch(`${app.url}${path}`, { ...init, headers: { 'content-type': 'application/json', cookie: sessionCookie('tok-stud', U), ...(init.headers || {}) } });
const content = (id) => {
  const c = fake.state.tables.workspace_notebook_pages.find((p) => p.id === id).content;
  return typeof c === 'string' ? JSON.parse(c) : c;
};
const until = async (fn, what, ms = 15000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`timed out: ${what}`);
};

test('recordings API: own folder only, kept once, delete removes the audio', async () => {
  const url = `/api/workspace/notebooks/${NB}/pages/${P1}/recordings`;
  const now = Date.now();
  const rec = { id: '8e300000-0000-4000-8000-000000000001', storageKey: `${U.id}/a.webm`, mime: 'audio/webm;codecs=opus', startedAt: now, durationMs: 5000, segments: [[now, now + 5000]] };
  assert.equal((await call(url, { method: 'POST', body: JSON.stringify({ ...rec, storageKey: 'someone-else/a.webm' }) })).status, 400);
  assert.equal((await call(url, { method: 'POST', body: JSON.stringify({ ...rec, mime: 'text/html' }) })).status, 400);
  assert.equal((await call(url, { method: 'POST', body: JSON.stringify({ ...rec, segments: [[5, 1]] }) })).status, 400);
  assert.equal((await call(`/api/workspace/notebooks/${NB}/pages/8e200000-0000-4000-8000-0000000000ff/recordings`, { method: 'POST', body: JSON.stringify(rec) })).status, 404);
  assert.equal((await call(url, { method: 'POST', body: JSON.stringify(rec) })).status, 201);
  assert.equal((await call(url, { method: 'POST', body: JSON.stringify(rec) })).status, 200);
  assert.equal(content(P1).recordings.length, 1);
  assert.equal(content(P1).format, 'a4');
  fake.state.storage.objects.set(`workspace-files/${U.id}/a.webm`, { size: 3 });
  assert.equal((await call(`${url}?id=${rec.id}`, { method: 'DELETE' })).status, 200);
  assert.deepEqual(content(P1).recordings, []);
  assert.equal(fake.state.storage.objects.has(`workspace-files/${U.id}/a.webm`), false, 'audio removed');
  assert.equal((await call(`${url}?id=${rec.id}`, { method: 'DELETE' })).status, 404);
});

test('browser: record with a pause while writing, stop, play from the mark, speed, delete', { skip: noBrowser }, async () => {
  const browser = await playwright.chromium.launch({ executablePath: CHROMIUM, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'it-IT', reducedMotion: 'reduce', permissions: ['microphone'] });
    const [name, value] = sessionCookie('tok-stud', U).split(/=(.*)/s);
    await ctx.addCookies([{ name, value, url: app.url }]);
    const pg = await ctx.newPage();
    const errors = [];
    pg.on('pageerror', (e) => errors.push(String(e)));
    await pg.goto(`${app.url}/dashboard/workspace/notebook/${NB}?page=${P2}`);
    const svg = pg.locator('svg[preserveAspectRatio="none"]').first();
    await svg.waitFor({ timeout: 30000 });
    await pg.waitForTimeout(600);

    await pg.locator('[data-lecture-audio]').click();
    const menu = pg.locator('[data-lecture-audio-menu]');
    assert.match(await menu.innerText(), /pallini gialli/);
    await menu.locator('[data-record-start]').click();
    const bar = pg.locator('[data-recording-bar]');
    await bar.waitFor();
    await pg.waitForTimeout(2500);
    // Write while recording.
    const box = await svg.boundingBox();
    await pg.mouse.move(box.x + 150, box.y + 150);
    await pg.mouse.down();
    await pg.mouse.move(box.x + 400, box.y + 190, { steps: 12 });
    await pg.mouse.up();
    await pg.waitForTimeout(1200);
    await bar.locator('[data-record-pause]').click();
    assert.match(await bar.innerText(), /In pausa/);
    await pg.waitForTimeout(1500);
    await bar.locator('[data-record-pause]').click();
    await pg.waitForTimeout(1200);
    await bar.locator('[data-record-stop]').click();
    await until(() => content(P2).recordings?.length === 1, 'recording listed on the page');
    const rec = content(P2).recordings[0];
    assert.equal(rec.segments.length, 2, 'the pause splits it');
    assert.ok(rec.durationMs > 4000 && rec.durationMs < 6500, `duration without the pause: ${rec.durationMs}`);
    const obj = fake.state.storage.objects.get(`workspace-files/${rec.storageKey}`);
    assert.ok(obj && obj.size > 1000, 'audio uploaded');
    // supabase-js sends a Blob as a form; the audio type is on its part.
    assert.match(String(obj.contentType) + obj.uploaded.subarray(0, 400).toString('latin1'), /audio\/(webm|mp4|ogg)/);
    await bar.waitFor({ state: 'detached' });
    // Serve the audio bytes themselves (the fake keeps the raw form upload).
    const raw = obj.uploaded;
    const at0 = raw.toString('latin1').search(/Content-Type: audio\//i);
    const head = raw.indexOf('\r\n\r\n', at0);
    const end = raw.lastIndexOf('\r\n--');
    const type = /Content-Type: (audio\/[^\r;]+)/i.exec(raw.subarray(at0, head).toString('latin1'))[1];
    fake.state.storage.objects.set(`workspace-files/${rec.storageKey}`, { ...obj, body: raw.subarray(head + 4, end), contentType: type });

    await pg.locator('[data-lecture-audio]').click();
    await menu.locator(`[data-recording="${rec.id}"] [data-recording-play]`).click();
    const player = pg.locator('[data-recording-player]');
    await player.waitFor();
    const mark = player.locator('[data-player-mark]');
    await mark.first().waitFor();
    assert.equal(await mark.count(), 1, 'one moment of writing');
    const at = Number(await mark.getAttribute('data-player-mark'));
    assert.ok(at > 1500 && at < 4500, `the stroke is ~2.5 s into the audio: ${at}`);
    await player.locator('audio').waitFor({ state: 'attached' });
    await mark.click();
    const seek = Number(await player.locator('[data-player-seek]').inputValue());
    assert.ok(Math.abs(seek - Math.max(0, at - 2000)) <= 250, `moved to just before the writing: ${seek}`);
    await player.locator('[data-player-speed]').click();
    assert.equal(await player.locator('[data-player-speed]').innerText(), '1.5×');
    assert.equal(await player.locator('audio').evaluate((a) => a.playbackRate), 1.5);
    // It plays.
    await player.locator('[data-player-toggle]').click();
    await until(async () => (await player.locator('audio').evaluate((a) => a.currentTime)) > 0.3, 'audio playing');
    assert.doesNotMatch(await player.textContent(), /Non riesco/);
    // On another page: no marks, a hint where to look.
    await pg.locator('button[aria-label="Previous page"]').click();
    await until(async () => /pagina dove hai registrato/.test(await player.textContent()), 'other-page hint');
    await player.locator('[data-player-close]').click();

    await pg.locator('[data-lecture-audio]').click();
    await menu.locator('[data-recording-delete]').click();
    await menu.locator('[data-recording-delete-confirm]').click();
    await until(() => content(P2).recordings.length === 0, 'deleted');
    assert.equal(fake.state.storage.objects.has(`workspace-files/${rec.storageKey}`), false);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

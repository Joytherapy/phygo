// "Convert to text" API (POST /api/workspace/handwriting) against the fake
// Supabase and a fake OpenAI, synthetic data only:
//   - signed out: 401, and OpenAI is not called;
//   - anything but a PNG data URL (or a too large one): 400, OpenAI not called;
//   - a PNG: one gpt-4o-mini vision call with the image at high detail, the
//     page language in the instructions, and the text from its JSON answer;
//   - OpenAI failing: 502, no text.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startFakeSupabase, sessionCookie } from './support/fake-supabase.mjs';
import { startApp } from './support/app.mjs';

const FAKE_PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54799);
const APP_PORT = Number(process.env.HANDWRITING_APP_PORT ?? 3808);
const skip = false;

const U = { id: '8f000000-0000-4000-8000-000000000001', email: 'clinician@test.invalid', email_confirmed_at: '2026-01-01T00:00:00Z', role: 'authenticated' };


let fake;
let app;
before(async () => {
  if (skip) return;
  fake = await startFakeSupabase({
    port: FAKE_PORT,
    users: { 'tok-clin': U },
    tables: { profiles: [{ id: U.id, practice_stage: 'student', plan: 'free', preferred_language: 'it' }] },
  });
  app = await startApp({ fakeUrl: fake.url, port: APP_PORT });
});
after(async () => {
  await app?.stop();
  await fake?.close();
});

const post = (body, cookie = true) =>
  fetch(`${app.url}/api/workspace/handwriting`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie: sessionCookie('tok-clin', U) } : {}) },
    body: JSON.stringify(body),
  });
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('handwriting API: auth, input checks, one vision call, its text', { skip }, async () => {
  const calls = [];
  fake.state.openaiForward = async (req) => {
    calls.push(req);
    return { status: 200, json: { id: 'x', object: 'chat.completion', created: 0, model: req.model, choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify({ text: '  Spalla dx → ROM ridotto  ' }) } }] } };
  };

  assert.equal((await post({ image: PNG }, false)).status, 401, 'signed out');
  for (const image of [undefined, 'hello', 'data:image/jpeg;base64,AAAA', 'data:image/png;base64,' + 'A'.repeat(1_600_000)]) {
    assert.equal((await post({ image })).status, 400, `refused: ${String(image).slice(0, 30)}`);
  }
  assert.equal(calls.length, 0, 'OpenAI not called for refused requests');

  const res = await post({ image: PNG, language: 'it' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { text: 'Spalla dx → ROM ridotto' });
  assert.equal(calls.length, 1);
  const req = calls[0];
  assert.equal(req.model, 'gpt-4o-mini');
  assert.match(req.messages[0].content, /Italian/);
  const img = req.messages[1].content.find((c) => c.type === 'image_url');
  assert.deepEqual(img.image_url, { url: PNG, detail: 'high' });

  fake.state.openaiForward = async () => ({ status: 500, json: { error: { message: 'down' } } });
  const bad = await post({ image: PNG, language: 'it' });
  assert.equal(bad.status, 502);
  fake.state.openaiForward = undefined;
});

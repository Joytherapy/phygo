// POST /api/workspace/annotations with an id made on the device is safe to
// retry (the offline save queue re-sends after a dropped connection):
//   - first POST creates the row (201), a second POST with the same id returns
//     that row (200) and no duplicate is stored;
//   - an id already used by another account is refused (409) and not revealed;
//   - an id that is not a UUID is refused (400).
// Against the fake Supabase, synthetic data only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startFakeSupabase, sessionCookie } from './support/fake-supabase.mjs';
import { startApp } from './support/app.mjs';

const FAKE_PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54797);
const APP_PORT = Number(process.env.ANNOTATION_RETRY_APP_PORT ?? 3801);

const U = { id: '8f000000-0000-4000-8000-000000000001', email: 'clinician@test.invalid', email_confirmed_at: '2026-01-01T00:00:00Z', role: 'authenticated' };
const OTHER = '8f000000-0000-4000-8000-000000000099';
const NB = '8f100000-0000-4000-8000-000000000001';
const PAGE = '8f200000-0000-4000-8000-000000000001';
const STROKE = '8f300000-0000-4000-8000-000000000001';
const FOREIGN = '8f300000-0000-4000-8000-000000000002';
const T = '2026-11-01T10:00:00.000Z';

let fake;
let app;
before(async () => {
  fake = await startFakeSupabase({
    port: FAKE_PORT,
    users: { 'tok-clin': U },
    primaryKeys: { workspace_annotations: 'id' },
    tables: {
      profiles: [{ id: U.id, practice_stage: 'professional', professional_status: 'verified', plan: 'free', preferred_language: 'it' }],
      workspace_notebooks: [{ id: NB, owner_id: U.id, folder_id: null, name: 'Quaderno sintetico', starred: false, last_opened_at: T, last_page_id: PAGE, created_at: T, updated_at: T, deleted_at: null }],
      workspace_notebook_pages: [{ id: PAGE, notebook_id: NB, position: 0, template: 'blank', content: {}, created_at: T, updated_at: T }],
      workspace_annotations: [{ id: FOREIGN, owner_id: OTHER, target_type: 'notebook_page', target_id: PAGE, page_number: null, type: 'stroke', data: { secret: true }, created_at: T, updated_at: T, deleted_at: null }],
    },
  });
  app = await startApp({ fakeUrl: fake.url, port: APP_PORT });
});
after(async () => {
  await app?.stop();
  await fake?.close();
});

const post = (body) =>
  fetch(`${app.url}/api/workspace/annotations`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: sessionCookie('tok-clin', U) },
    body: JSON.stringify(body),
  });
const stroke = (id) => ({ id, target_type: 'notebook_page', target_id: PAGE, type: 'stroke', data: { tool: 'pen', color: '#000', width: 2, points: [[0.1, 0.1, 0.5], [0.2, 0.2, 0.6]] } });

test('re-sending a stroke with the same id does not duplicate it', async () => {
  const first = await post(stroke(STROKE));
  assert.equal(first.status, 201);
  assert.equal((await first.json()).annotation.id, STROKE);
  const again = await post(stroke(STROKE));
  assert.equal(again.status, 200);
  assert.equal((await again.json()).annotation.id, STROKE);
  const rows = fake.state.tables.workspace_annotations.filter((r) => r.id === STROKE);
  assert.equal(rows.length, 1);
});

test("another account's id is refused and not revealed", async () => {
  const res = await post(stroke(FOREIGN));
  assert.equal(res.status, 409);
  assert.ok(!JSON.stringify(await res.json()).includes('secret'));
});

test('an id that is not a UUID is refused', async () => {
  const res = await post(stroke('temp-123'));
  assert.equal(res.status, 400);
});

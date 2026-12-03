// "Da studiare su PHYGO" in the Ask PHYGO panel of a notebook, in a real
// browser (Playwright) against the fake Supabase, synthetic data only:
//   - a notebook named "Protesi di spalla" shows the study card (Spalla as
//     macro topic, the prosthesis sheet, the exercises of its phases) and,
//     under "Approfondisci su PHYGO", links to the shoulder body map, the
//     sheet (with its rehab phases) and the shoulder tests; no AI is called;
//   - "Inserisci la scheda nel foglio" puts the card on the page as a text
//     box, saved, tall enough to show all of it; one section can be inserted
//     alone;
//   - the topic can be changed in the panel; a topic with no content says so;
//   - the condition link opens that sheet in the Conditions library;
//   - the orthopedic tests link opens the shoulder tests.
// Skipped when Playwright/Chromium are not installed on this machine.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { startFakeSupabase, sessionCookie } from './support/fake-supabase.mjs';
import { startApp } from './support/app.mjs';

const FAKE_PORT = Number(process.env.FAKE_SUPABASE_PORT ?? 54801);
const APP_PORT = Number(process.env.TOPIC_PANEL_APP_PORT ?? 3816);
const CHROMIUM = process.env.PLAYWRIGHT_CHROMIUM ?? '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';

let playwright = null;
for (const [base, name] of [[process.cwd() + '/', 'playwright'], ['/opt/node22/lib/node_modules/', 'playwright'], ['/opt/node-tools/', 'playwright-core']]) {
  try {
    playwright = createRequire(base)(name);
    break;
  } catch {}
}
const skip = !playwright || !fs.existsSync(CHROMIUM) ? 'Playwright/Chromium not available' : false;

const U = { id: '8f000000-0000-4000-8000-000000000031', email: 'student@test.invalid', email_confirmed_at: '2026-01-01T00:00:00Z', role: 'authenticated' };
const NB = '8f100000-0000-4000-8000-000000000031';
const PAGE = '8f200000-0000-4000-8000-000000000031';
const T = '2026-11-01T10:00:00.000Z';
const ZS = '8f300000-0000-4000-8000-000000000001';
const ZK = '8f300000-0000-4000-8000-000000000002';

let fake;
let app;
let browser;
before(async () => {
  if (skip) return;
  fake = await startFakeSupabase({
    port: FAKE_PORT,
    users: { 'tok-stu': U },
    primaryKeys: { workspace_annotations: 'id', workspace_notebook_pages: 'id' },
    tables: {
      profiles: [{ id: U.id, practice_stage: 'student', professional_status: null, plan: 'free', preferred_language: 'it' }],
      workspace_notebooks: [{ id: NB, owner_id: U.id, folder_id: null, name: 'Protesi di spalla', starred: false, last_opened_at: T, last_page_id: PAGE, created_at: T, updated_at: T, deleted_at: null }],
      workspace_notebook_pages: [{ id: PAGE, notebook_id: NB, position: 0, template: 'blank', content: { format: 'a4', paperColor: '#FFFFFF' }, created_at: T, updated_at: T }],
      workspace_annotations: [],
      knowledge_base: [
        { id: 35, condition_name: 'Protesi di spalla (totale/inversa, post-operatorio)', condition_keywords: 'protesi di spalla,shoulder arthroplasty', translations: {}, goals: 'Recupero sintetico del ROM.', red_flags: 'Febbre sintetica.', contraindications: 'Precauzione sintetica.', evidence_level: null, source: 'Fonte sintetica 2026', source_date: null },
        { id: 40, condition_name: 'Protesi totale di ginocchio (post-operatorio)', condition_keywords: 'protesi di ginocchio', translations: {} },
        { id: 19, condition_name: 'Capsulite adesiva (spalla congelata)', condition_keywords: 'capsulite adesiva', translations: {} },
      ],
      body_zones: [{ id: ZS, slug: 'shoulder', name: 'Spalla' }, { id: ZK, slug: 'knee', name: 'Ginocchio' }],
      body_zone_conditions: [{ zone_id: ZS, condition_id: 35 }, { zone_id: ZS, condition_id: 19 }, { zone_id: ZK, condition_id: 40 }],
      rehab_phases: [1, 2, 3, 4].map((n) => ({ id: 900 + n, condition_id: 35, phase_number: n, phase_name: `Fase sintetica ${n}`, typical_duration: `${n * 4} settimane`, phase_exercises: `Esercizio sintetico della fase ${n}` })),
      physiology_concepts: [], exercises: [],
      cardiopulmonary_structures: [], oncology_structures: [], pelvic_floor_structures: [], endocrine_structures: [], urinary_structures: [], gastrointestinal_structures: [], immune_structures: [], hematology_structures: [],
      cardiopulmonary_tests: [], oncology_tests: [], pelvic_floor_tests: [], endocrine_tests: [], urinary_tests: [], gastrointestinal_tests: [], immune_tests: [], hematology_tests: [], neuro_tests: [],
      cardiopulmonary_condition_tags: [], endocrine_condition_tags: [], urinary_condition_tags: [], gastrointestinal_condition_tags: [], immune_condition_tags: [], hematology_condition_tags: [], pelvic_floor_condition_tags: [], neurology_condition_tags: [], oncology_condition_tags: [],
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

async function context(width = 1180, height = 820) {
  const ctx = await browser.newContext({ viewport: { width, height }, locale: 'it-IT', reducedMotion: 'reduce' });
  const [name, value] = sessionCookie('tok-stu', U).split(/=(.*)/s);
  await ctx.addCookies([{ name, value, url: app.url }]);
  return ctx;
}

test('a "Protesi di spalla" notebook links to PHYGO content in Ask PHYGO', { skip }, async () => {
  const ctx = await context();
  const page = await ctx.newPage();
  try {
    await page.goto(`${app.url}/dashboard/workspace/notebook/${NB}`);
    await page.locator('svg[preserveAspectRatio="none"]').first().waitFor({ timeout: 30000 });
    await page.getByRole('button', { name: 'Chiedi a PHYGO' }).first().click();
    const panel = page.locator('section[aria-label="Da studiare su PHYGO"]');
    await panel.waitFor({ timeout: 10000 });
    // The study card, shown in the panel.
    const card = panel.locator('[data-study-card]');
    await card.waitFor({ timeout: 15000 });
    const macro = card.locator('[data-card-section="macro"]');
    assert.match(await macro.innerText(), /Macro argomento\s*Spalla/i);
    assert.match(await macro.innerText(), /Anatomia: La spalla è il complesso articolare più mobile del corpo/);
    const topic = await card.locator('[data-card-section="topic"]').innerText();
    assert.match(topic, /Protesi di spalla \(totale\/inversa, post-operatorio\)/);
    assert.match(topic, /Obiettivi: Recupero sintetico del ROM\./);
    assert.match(topic, /Red flag: Febbre sintetica\./);
    assert.match(topic, /Fasi: 1\. Fase sintetica 1 \(4 settimane\) · 2\. Fase sintetica 2/);
    assert.match(await card.locator('[data-card-section="exercises"]').innerText(), /Fase 1: Esercizio sintetico della fase 1/);

    // Insert the whole card into the page.
    await panel.getByRole('button', { name: 'Inserisci la scheda nel foglio' }).click();
    await panel.getByText('Scheda inserita nel foglio').waitFor();
    for (let i = 0; i < 50 && !fake.state.tables.workspace_annotations.some((a) => a.type === 'text'); i++) await page.waitForTimeout(100);
    const saved = fake.state.tables.workspace_annotations.filter((a) => a.type === 'text');
    assert.equal(saved.length, 1, 'one text box saved');
    const data = typeof saved[0].data === 'string' ? JSON.parse(saved[0].data) : saved[0].data;
    assert.ok(data.body.startsWith('SPALLA — Macro argomento\n• Anatomia: '), data.body.slice(0, 60));
    assert.ok(data.body.includes('PROTESI DI SPALLA (TOTALE/INVERSA, POST-OPERATORIO) — Argomento'));
    assert.ok(data.body.endsWith('Materiale di studio PHYGO, non indicazioni cliniche.'));
    assert.ok(data.height > 0.1 && data.y + data.height <= 1, `height ${data.height}`);
    const box = page.locator('[data-testid="text-note"] textarea').first();
    await box.waitFor();
    const fit = await box.evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }));
    assert.ok(fit.scroll <= fit.client + 4, `the whole card is visible in the box (${fit.scroll} vs ${fit.client})`);

    // One section alone.
    await panel.getByRole('button', { name: 'Inserisci: Esercizi' }).click();
    for (let i = 0; i < 50 && fake.state.tables.workspace_annotations.filter((a) => a.type === 'text').length < 2; i++) await page.waitForTimeout(100);
    const second = fake.state.tables.workspace_annotations.filter((a) => a.type === 'text')[1];
    const body2 = (typeof second.data === 'string' ? JSON.parse(second.data) : second.data).body;
    assert.ok(body2.startsWith('ESERCIZI\n• Fase 1: Esercizio sintetico della fase 1'), body2.slice(0, 60));

    // The links, under "Approfondisci su PHYGO".
    await panel.getByRole('button', { name: 'Approfondisci su PHYGO' }).click();
    await panel.locator('[data-topic-section="conditions"]').waitFor();
    const links = await panel.locator('[data-topic-section] a').evaluateAll((as) => as.map((a) => ({ text: a.innerText.replace(/\s+/g, ' ').trim(), href: a.getAttribute('href'), target: a.target })));
    const href = (h) => links.find((l) => l.href === h);
    assert.ok(href('/dashboard/body-map/shoulder'), 'shoulder body map');
    assert.match(href('/dashboard/conditions-library?open=35').text, /4 fasi/);
    assert.ok(href('/dashboard/conditions-library?open=19'), 'other shoulder sheet');
    assert.ok(!href('/dashboard/conditions-library?open=40'), 'no knee prosthesis');
    assert.match(href('/dashboard/clinical-tools?tab=orthopedic&region=shoulder').text, /Test ortopedici: spalla \(\d+\)/);
    assert.ok(links.every((l) => l.target === '_blank'), 'links open beside the notebook');
    assert.ok(links.length >= 4);
    await panel.getByText('Materiale di studio della libreria PHYGO, non indicazioni cliniche.').waitFor();
    assert.ok(!fake.state.requests.some((r) => r.path.includes('chat/completions')), 'no AI call');

    // Change the topic: nothing in PHYGO for it.
    await panel.getByRole('button', { name: 'Modifica argomento' }).click();
    await panel.getByRole('textbox', { name: 'Argomento' }).fill('Lezione 3');
    await panel.getByRole('button', { name: 'Cerca' }).click();
    await panel.getByText('Nessun contenuto di PHYGO trovato', { exact: false }).waitFor({ timeout: 10000 });
    assert.equal(await panel.locator('a').count(), 0);
    assert.equal(await panel.locator('[data-study-card]').count(), 0);
  } finally {
    await ctx.close();
  }
});

test('the links open the sheet and the shoulder tests', { skip }, async () => {
  const ctx = await context();
  const page = await ctx.newPage();
  try {
    await page.goto(`${app.url}/dashboard/conditions-library?open=35`);
    await page.getByText('Recupero sintetico del ROM.').waitFor({ timeout: 20000 });
    await page.goto(`${app.url}/dashboard/clinical-tools?tab=orthopedic&region=shoulder`);
    await page.getByText('Neer Test', { exact: false }).first().waitFor({ timeout: 20000 });
  } finally {
    await ctx.close();
  }
});

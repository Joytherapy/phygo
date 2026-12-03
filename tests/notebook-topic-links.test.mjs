// "Da studiare su PHYGO" (lib/workspace/topicLinks.ts), pure, no app. Data
// shaped like the real tables (names copied from the knowledge base):
//   - "Protesi di spalla" brings the shoulder prosthesis sheet first, the
//     shoulder body map, the shoulder orthopedic tests and exercises, and
//     never a prosthesis of another joint;
//   - a notebook name that names no topic ("Lezione 3") gives nothing;
//   - a sheet's own region wins over a wrong body map tag;
//   - a region name alone does not pick tests by name ("Tallone-Ginocchio");
//   - specific words ("LCA", "Lachman", "Fegato") reach their content;
//   - other languages use the sheet's translated name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { transform } = require('sucrase');
const src = fs.readFileSync(new URL('../lib/workspace/topicLinks.ts', import.meta.url), 'utf8');
const { buildTopicLinks, regionsIn, topicWords } = await import('data:text/javascript;base64,' + Buffer.from(transform(src, { transforms: ['typescript'] }).code).toString('base64'));

const Z = { shoulder: 'z-sh', knee: 'z-kn', hip: 'z-hip', cerv: 'z-cerv', omero: 'z-om' };
const cond = (id, name, keywords = '', en) => ({ id, condition_name: name, condition_keywords: keywords, translations: en ? { en: { condition_name: en } } : {} });
const data = {
  conditions: [
    cond(35, 'Protesi di spalla (totale/inversa, post-operatorio)', 'protesi di spalla,protesi totale di spalla,shoulder arthroplasty', 'Shoulder Arthroplasty (Total/Reverse, Post-Operative)'),
    cond(10, 'Artrosi della spalla (glenoomerale)', 'artrosi spalla, omartrosi'),
    cond(19, 'Capsulite adesiva (spalla congelata)', 'capsulite adesiva,spalla congelata'),
    cond(40, 'Protesi totale di ginocchio (post-operatorio)', 'protesi di ginocchio,knee arthroplasty'),
    cond(41, 'Protesi totale anca (post-operatorio)', 'protesi anca,hip arthroplasty'),
    cond(42, "Amputazione dell'arto inferiore — riabilitazione protesica", ''),
    cond(5, 'Cervicalgia (dolore cervicale)', 'cervicalgia, dolore cervicale, collo, neck pain', 'Neck Pain'),
    cond(60, "Frattura d'anca (post-chirurgica, anziano)", 'frattura di femore, frattura collo del femore'),
    cond(70, 'Ricostruzione del legamento crociato anteriore (LCA)', 'LCA, ACL, crociato anteriore'),
    cond(80, 'Steatosi epatica metabolica (MASLD/MASH)', 'fegato grasso, steatosi'),
  ],
  zones: [
    { id: Z.shoulder, slug: 'shoulder', name: 'Spalla' },
    { id: Z.omero, slug: 'bone-omero', name: 'Omero' },
    { id: Z.knee, slug: 'knee', name: 'Ginocchio' },
    { id: Z.hip, slug: 'hip', name: 'Anca' },
    { id: Z.cerv, slug: 'cervical-spine', name: 'Rachide Cervicale' },
  ],
  zoneConditions: [
    { zone_id: Z.shoulder, condition_id: 35 }, { zone_id: Z.shoulder, condition_id: 10 }, { zone_id: Z.shoulder, condition_id: 19 },
    { zone_id: Z.knee, condition_id: 40 }, { zone_id: Z.knee, condition_id: 70 }, { zone_id: Z.hip, condition_id: 41 }, { zone_id: Z.hip, condition_id: 60 },
    // A wrong tag, as found in the real data: neck pain on the hip zone.
    { zone_id: Z.hip, condition_id: 5 }, { zone_id: Z.cerv, condition_id: 5 },
  ],
  phaseCounts: { 35: 4, 10: 3 },
  physiology: [{ id: 1, name: 'Fatica muscolare: meccanismi periferici e centrali', system: 'muscular' }],
  structures: [{ id: 's1', name: 'Fegato e Metabolismo Epatico', system: 'gastrointestinal' }, { id: 's2', name: 'Anatomia del Cuore', system: 'cardiopulmonary' }],
  systemTests: [{ id: 't1', name: 'Test Tallone-Ginocchio', system: 'brain-map' }, { id: 't2', name: 'Spirometria e Test di Funzionalità Respiratoria', system: 'cardiopulmonary' }],
  orthoTests: [
    { slug: 'shoulder-neer-test', name: 'Neer Test', targets: 'Conflitto subacromiale', region: 'shoulder' },
    { slug: 'shoulder-jobe', name: 'Empty Can Test (Jobe Test)', targets: 'Muscolo/tendine sovraspinato', region: 'shoulder' },
    { slug: 'knee-lachman-test', name: 'Lachman Test', targets: 'Legamento crociato anteriore (LCA)', region: 'knee' },
  ],
  exerciseCounts: { shoulder: 283, quadriceps: 345, hamstrings: 50, hip: 52, glutes: 69 },
};
const section = (r, key) => r.sections.find((s) => s.key === key)?.items ?? [];
const hrefs = (r, key) => section(r, key).map((i) => i.href);

test('"Protesi di spalla": the sheet first, shoulder anatomy, tests and exercises', () => {
  const r = buildTopicLinks('Protesi di spalla', data, 'it');
  assert.deepEqual(r.regions, ['shoulder']);
  const conditions = section(r, 'conditions');
  assert.equal(conditions[0].href, '/dashboard/conditions-library?open=35');
  assert.equal(conditions[0].phases, 4);
  assert.deepEqual(conditions.map((c) => c.href).sort(), ['/dashboard/conditions-library?open=10', '/dashboard/conditions-library?open=19', '/dashboard/conditions-library?open=35'].sort());
  assert.deepEqual(hrefs(r, 'anatomy'), ['/dashboard/body-map/shoulder', '/dashboard/body-map/bone-omero']);
  assert.deepEqual(hrefs(r, 'tests'), ['/dashboard/clinical-tools?tab=orthopedic&region=shoulder']);
  assert.equal(section(r, 'tests')[0].count, 2);
  assert.deepEqual(hrefs(r, 'exercises'), ['/dashboard/exercise-library?region=shoulder']);
  assert.equal(section(r, 'exercises')[0].count, 283);
});

test('no prosthesis of another joint for a shoulder topic', () => {
  const ids = section(buildTopicLinks('Protesi di spalla', data), 'conditions').map((c) => c.href);
  for (const id of [40, 41, 42]) assert.ok(!ids.includes(`/dashboard/conditions-library?open=${id}`), `sheet ${id} not shown`);
});

test('a name that is not a topic gives nothing', () => {
  for (const name of ['Lezione 3', 'Quaderno 1', 'Appunti', 'Senza titolo', '', '   ']) {
    assert.deepEqual(buildTopicLinks(name, data).sections, [], name);
  }
  assert.deepEqual(topicWords('Appunti lezione 3 del prof'), []);
});

test("a sheet's own region wins over a wrong body map tag", () => {
  const r = buildTopicLinks('Frattura del collo del femore', data);
  assert.deepEqual(r.regions, ['hip']);
  const ids = hrefs(r, 'conditions');
  assert.ok(ids.includes('/dashboard/conditions-library?open=60'));
  assert.ok(!ids.includes('/dashboard/conditions-library?open=5'), 'neck pain is not a hip sheet');
});

test('a region name alone does not pick tests or organs by name', () => {
  const r = buildTopicLinks('Anatomia del ginocchio', data);
  assert.ok(!section(r, 'tests').some((t) => t.title === 'Test Tallone-Ginocchio'));
  assert.deepEqual(hrefs(r, 'anatomy'), ['/dashboard/body-map/knee']);
});

test('specific words reach their content', () => {
  assert.equal(hrefs(buildTopicLinks('LCA', data), 'conditions')[0], '/dashboard/conditions-library?open=70');
  assert.deepEqual(section(buildTopicLinks('Lachman', data), 'tests').map((t) => t.title), ['Lachman Test']);
  const liver = buildTopicLinks('Fegato', data);
  assert.deepEqual(hrefs(liver, 'systems'), ['/dashboard/gastrointestinal']);
  assert.deepEqual(hrefs(liver, 'conditions'), ['/dashboard/conditions-library?open=80']);
  assert.deepEqual(hrefs(buildTopicLinks('Spirometria', data), 'tests'), ['/dashboard/cardiopulmonary']);
});

test('a PDF file name works as a topic, and other languages use translated names', () => {
  assert.equal(buildTopicLinks('Protesi_di_spalla.pdf', data).topic, 'Protesi di spalla');
  assert.equal(section(buildTopicLinks('Protesi_di_spalla.pdf', data), 'conditions')[0].href, '/dashboard/conditions-library?open=35');
  const en = buildTopicLinks('Protesi di spalla', data, 'en');
  assert.equal(section(en, 'conditions')[0].title, 'Shoulder Arthroplasty (Total/Reverse, Post-Operative)');
  assert.deepEqual(regionsIn('shoulder arthroplasty'), ['shoulder']);
});

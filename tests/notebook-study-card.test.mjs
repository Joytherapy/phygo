// Study card of a notebook topic (lib/workspace/studyCard.ts), pure, no app:
//   - macro topic (region anatomy), topic (the sheet) and exercises, from the
//     library's own text only, cut at a sentence or clause;
//   - the week-by-week protocol row is not repeated among the phases;
//   - no card when there is nothing to show; plain text for the page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { transform } = require('sucrase');
const load = async (rel) => import('data:text/javascript;base64,' + Buffer.from(transform(fs.readFileSync(new URL(rel, import.meta.url), 'utf8'), { transforms: ['typescript'] }).code).toString('base64'));
const { buildStudyCard, studyCardText, excerpt } = await load('../lib/workspace/studyCard.ts');
const { studyCardNote, estimateHeight } = await load('../lib/workspace/studyCardInsert.ts');

const anatomy = {
  anatomy: 'La spalla è il complesso articolare più mobile del corpo. ' + 'Frase lunga di prova. '.repeat(20),
  innervation: 'Il plesso brachiale (C5-T1) innerva la regione.',
  biomechanics: 'Ritmo scapolo-omerale circa 2:1.',
  clinicalRelevance: 'Conflitto subacromiale frequente.',
};
const condition = {
  id: 35, condition_name: 'Protesi di spalla (totale/inversa, post-operatorio)',
  goals: 'Proteggere la spalla operata, ripristinare mobilità e forza', clinical_tests: 'ROM nel rispetto delle precauzioni',
  outcome_measures: 'Constant Score, ASES', contraindications: 'Evitare stretching aggressivo', red_flags: 'Febbre, sospetta lussazione protesica',
  typical_exercises: 'Mobilizzazione passiva', source: 'JOSPT 2019;49(5):337-346',
};
const phases = [
  { phase_number: 1, phase_name: 'Protezione e mobilità passiva', typical_duration: '0-6 settimane', phase_exercises: 'Pendolari, mobilizzazione passiva' },
  { phase_number: 2, phase_name: 'Mobilità attiva e rinforzo iniziale', typical_duration: '6-12 settimane', phase_exercises: 'Isometrici leggeri, cuffia dei rotatori' },
  { phase_number: 4, phase_name: 'Protocollo pratico dettagliato per settimana', typical_duration: 'Vedi dettaglio', phase_exercises: 'Fase I 0-4 settimane: tutore…' },
];

test('macro topic, topic and exercises', () => {
  const card = buildStudyCard({ lang: 'it', zone: { slug: 'shoulder', name: 'Spalla', anatomy }, condition, phases, exerciseCount: 283, exerciseHref: '/dashboard/exercise-library?region=shoulder' });
  assert.deepEqual(card.sections.map((s) => s.key), ['macro', 'topic', 'exercises']);
  const [macro, topic, ex] = card.sections;
  assert.equal(macro.title, 'Spalla');
  assert.equal(macro.subtitle, 'Macro argomento');
  assert.equal(macro.href, '/dashboard/body-map/shoulder');
  assert.ok(macro.items[0].text.startsWith('La spalla è il complesso articolare più mobile del corpo.'));
  assert.ok(macro.items[0].text.length <= 262, 'anatomy is an excerpt');
  assert.equal(topic.title, condition.condition_name);
  assert.equal(topic.href, '/dashboard/conditions-library?open=35');
  assert.deepEqual(topic.items.map((i) => i.label), ['Obiettivi', 'Valutazione', 'Scale di outcome', 'Precauzioni', 'Red flag', 'Fasi']);
  assert.equal(topic.items.at(-1).text, '1. Protezione e mobilità passiva (0-6 settimane) · 2. Mobilità attiva e rinforzo iniziale (6-12 settimane)');
  assert.deepEqual(ex.items.map((i) => i.label), ['Fase 1', 'Fase 2', 'Libreria esercizi']);
  assert.equal(ex.items.at(-1).text, '283 esercizi per questa regione nella libreria PHYGO');
  assert.equal(card.note, 'Materiale di studio PHYGO, non indicazioni cliniche.');
});

test('only the region, or nothing', () => {
  const region = buildStudyCard({ lang: 'it', zone: { slug: 'shoulder', name: 'Spalla', anatomy }, exerciseCount: 10 });
  assert.deepEqual(region.sections.map((s) => s.key), ['macro', 'exercises']);
  assert.equal(buildStudyCard({ lang: 'it' }), null);
  assert.equal(buildStudyCard({ lang: 'it', zone: { slug: 'x', name: 'X', anatomy: null } }), null);
});

test('excerpts end at a sentence or clause, never inside a parenthesis', () => {
  assert.equal(excerpt('Breve.'), 'Breve.');
  assert.equal(excerpt('Prima frase completa qui. Seconda frase molto lunga ' + 'x '.repeat(200), 50), 'Prima frase completa qui.');
  const cut = excerpt('Il movimento richiede una coordinazione precisa tra articolazioni (ritmo scapolo-omerale, circa 2:1 oltre i 30 gradi di elevazione del braccio) e altro ancora', 90);
  assert.ok(!cut.includes('('), cut);
  assert.ok(cut.endsWith('…'));
});

test('plain text for the page, whole or one section', () => {
  const card = buildStudyCard({ lang: 'it', zone: { slug: 'shoulder', name: 'Spalla', anatomy }, condition, phases });
  const all = studyCardText(card);
  assert.ok(all.startsWith('SPALLA — Macro argomento\n• Anatomia: '));
  assert.ok(all.includes('PROTESI DI SPALLA (TOTALE/INVERSA, POST-OPERATORIO) — Argomento'));
  assert.ok(all.includes('• Red flag: Febbre, sospetta lussazione protesica'));
  assert.ok(all.includes('Fonte: JOSPT 2019;49(5):337-346'));
  assert.ok(all.endsWith('Materiale di studio PHYGO, non indicazioni cliniche.'));
  const ex = studyCardText(card, 'exercises');
  assert.ok(ex.startsWith('ESERCIZI\n• Fase 1: Pendolari'));
  assert.ok(!ex.includes('Spalla') && !ex.includes('Fonte'));
});

test('the text box on the page is tall enough for the card', () => {
  const text = 'riga\n'.repeat(30).trim();
  const note = studyCardNote(text, { width: 800, height: 1131 });
  assert.equal(note.backgroundColor, '#DBEAFE');
  assert.ok(note.height * 1131 >= estimateHeight(text, 800 * 0.9 - 16, 13), 'height covers the text');
  assert.ok(note.y + note.height <= 1, 'stays on the page');
  assert.equal(studyCardNote('x', null).height, undefined);
});

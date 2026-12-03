// "Scheda di studio" for a notebook topic (Ask PHYGO panel): a short,
// schematic summary built ONLY from content already in PHYGO, that the
// student reads beside the page and can insert into it with one tap.
//
//   Macro topic   the body region (body map anatomy: anatomy, innervation,
//                 biomechanics, clinical relevance), e.g. "Spalla";
//   Topic         the condition sheet the topic names (goals, assessment,
//                 outcome scales, precautions, red flags, rehab phases),
//                 e.g. "Protesi di spalla";
//   Exercises     the exercises of each rehab phase (or the sheet's typical
//                 exercises) and how many library exercises the region has.
//
// Pure and deterministic: excerpts of the library's own text, cut at a
// sentence or clause, never generated (no AI): study material, not clinical
// advice, and said so at the bottom.

export type CardLang = 'it' | 'en' | 'es' | 'fr'

export type ZoneAnatomyText = { anatomy: string; innervation: string; biomechanics: string; clinicalRelevance: string }

export type ConditionDetail = {
  id: number
  condition_name: string
  goals?: string | null
  clinical_tests?: string | null
  outcome_measures?: string | null
  contraindications?: string | null
  red_flags?: string | null
  typical_exercises?: string | null
  progression_criteria?: string | null
  source?: string | null
}

export type PhaseDetail = { phase_number: number | null; phase_name: string | null; typical_duration?: string | null; phase_goals?: string | null; phase_exercises?: string | null }

export type CardItem = { label: string; text: string }
export type CardSection = { key: 'macro' | 'topic' | 'exercises'; title: string; subtitle: string; items: CardItem[]; href?: string }
export type StudyCard = { title: string; sections: CardSection[]; source: string | null; note: string }

const L: Record<CardLang, Record<string, string>> = {
  it: {
    macro: 'Macro argomento', topic: 'Argomento', exercises: 'Esercizi',
    anatomy: 'Anatomia', innervation: 'Innervazione', biomechanics: 'Biomeccanica', clinical: 'Rilevanza clinica',
    goals: 'Obiettivi', tests: 'Valutazione', outcomes: 'Scale di outcome', precautions: 'Precauzioni', redFlags: 'Red flag', phases: 'Fasi', progression: 'Criteri di progressione',
    phase: 'Fase', typical: 'Esercizi tipici', library: 'Libreria esercizi', libraryText: '{n} esercizi per questa regione nella libreria PHYGO',
    source: 'Fonte', note: 'Materiale di studio PHYGO, non indicazioni cliniche.',
  },
  en: {
    macro: 'Main topic', topic: 'Topic', exercises: 'Exercises',
    anatomy: 'Anatomy', innervation: 'Innervation', biomechanics: 'Biomechanics', clinical: 'Clinical relevance',
    goals: 'Goals', tests: 'Assessment', outcomes: 'Outcome measures', precautions: 'Precautions', redFlags: 'Red flags', phases: 'Phases', progression: 'Progression criteria',
    phase: 'Phase', typical: 'Typical exercises', library: 'Exercise library', libraryText: '{n} exercises for this region in the PHYGO library',
    source: 'Source', note: 'PHYGO study material, not clinical advice.',
  },
  es: {
    macro: 'Tema general', topic: 'Tema', exercises: 'Ejercicios',
    anatomy: 'Anatomía', innervation: 'Inervación', biomechanics: 'Biomecánica', clinical: 'Relevancia clínica',
    goals: 'Objetivos', tests: 'Valoración', outcomes: 'Escalas de resultado', precautions: 'Precauciones', redFlags: 'Señales de alarma', phases: 'Fases', progression: 'Criterios de progresión',
    phase: 'Fase', typical: 'Ejercicios típicos', library: 'Biblioteca de ejercicios', libraryText: '{n} ejercicios para esta región en la biblioteca PHYGO',
    source: 'Fuente', note: 'Material de estudio de PHYGO, no indicaciones clínicas.',
  },
  fr: {
    macro: 'Thème général', topic: 'Sujet', exercises: 'Exercices',
    anatomy: 'Anatomie', innervation: 'Innervation', biomechanics: 'Biomécanique', clinical: 'Intérêt clinique',
    goals: 'Objectifs', tests: 'Évaluation', outcomes: 'Échelles de résultat', precautions: 'Précautions', redFlags: "Signaux d'alerte", phases: 'Phases', progression: 'Critères de progression',
    phase: 'Phase', typical: 'Exercices types', library: "Bibliothèque d'exercices", libraryText: "{n} exercices pour cette région dans la bibliothèque PHYGO",
    source: 'Source', note: "Matériel d'étude PHYGO, pas des indications cliniques.",
  },
}

/** The first sentences of a text, up to about `max` characters, cut at a
 *  sentence end, else at a clause (comma/semicolon), else at a word. */
export function excerpt(text: string | null | undefined, max = 220): string {
  const t = (text ?? '').replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  const head = t.slice(0, max + 1)
  const sentence = head.search(/[.!?](?=\s)[^.!?]*$/)
  if (sentence >= max * 0.45) return head.slice(0, sentence + 1)
  const clause = Math.max(head.lastIndexOf(', '), head.lastIndexOf('; '))
  const word = head.lastIndexOf(' ')
  return closeParens(clause >= max * 0.45 ? head.slice(0, clause) : head.slice(0, word > 0 ? word : max)) + '…'
}

// A cut inside "( … )" drops the open parenthesis and what follows it.
function closeParens(text: string): string {
  const open = text.lastIndexOf('(')
  if (open > text.lastIndexOf(')')) return text.slice(0, open).replace(/[\s,;:-]+$/, '')
  return text
}

const item = (label: string, text: string | null | undefined, max?: number): CardItem | null => {
  const e = excerpt(text, max)
  return e ? { label, text: e } : null
}
const present = <T,>(xs: (T | null)[]): T[] => xs.filter((x): x is T => x !== null)

export function buildStudyCard(input: {
  lang: CardLang
  zone?: { slug: string; name: string; anatomy: ZoneAnatomyText | null } | null
  condition?: ConditionDetail | null
  phases?: PhaseDetail[]
  exerciseCount?: number
  exerciseHref?: string | null
}): StudyCard | null {
  const l = L[input.lang] ?? L.it
  const sections: CardSection[] = []

  if (input.zone?.anatomy) {
    const a = input.zone.anatomy
    sections.push({
      key: 'macro',
      title: input.zone.name,
      subtitle: l.macro,
      href: `/dashboard/body-map/${input.zone.slug}`,
      items: present([item(l.anatomy, a.anatomy, 260), item(l.innervation, a.innervation, 180), item(l.biomechanics, a.biomechanics, 180), item(l.clinical, a.clinicalRelevance, 200)]),
    })
  }

  const c = input.condition
  // The detailed week-by-week protocol rows repeat the phases at length: the
  // card keeps the numbered phases only.
  const phases = (input.phases ?? []).filter((p) => p.phase_name && !/dettagli|detail/i.test(`${p.phase_name} ${p.typical_duration ?? ''}`))
  if (c) {
    const phaseLine = phases.map((p) => `${p.phase_number ?? ''}. ${p.phase_name}${p.typical_duration ? ` (${excerpt(p.typical_duration, 60)})` : ''}`).join(' · ')
    sections.push({
      key: 'topic',
      title: c.condition_name,
      subtitle: l.topic,
      href: `/dashboard/conditions-library?open=${c.id}`,
      items: present([
        item(l.goals, c.goals),
        item(l.tests, c.clinical_tests),
        item(l.outcomes, c.outcome_measures, 160),
        item(l.precautions, c.contraindications),
        item(l.redFlags, c.red_flags),
        phaseLine ? { label: l.phases, text: phaseLine } : null,
      ]),
    })
  }

  const exItems: CardItem[] = []
  if (phases.length) for (const p of phases) { const e = item(`${l.phase} ${p.phase_number ?? ''}`.trim(), p.phase_exercises, 200); if (e) exItems.push(e) }
  else if (c?.typical_exercises) exItems.push({ label: l.typical, text: excerpt(c.typical_exercises, 260) })
  if (input.exerciseCount) exItems.push({ label: l.library, text: l.libraryText.replace('{n}', String(input.exerciseCount)) })
  if (exItems.length) sections.push({ key: 'exercises', title: l.exercises, subtitle: '', items: exItems, href: input.exerciseHref ?? undefined })

  if (!sections.length) return null
  const title = c?.condition_name ?? input.zone?.name ?? ''
  const source = c?.source ? excerpt(c.source, 160) : null
  return { title, sections, source, note: l.note }
}

/** The card as plain text, for a text box on the notebook page. */
export function studyCardText(card: StudyCard, only?: CardSection['key'], sourceLabel = 'Fonte'): string {
  const out: string[] = []
  for (const s of card.sections) {
    if (only && s.key !== only) continue
    out.push(s.subtitle ? `${s.title.toUpperCase()} — ${s.subtitle}` : s.title.toUpperCase())
    for (const i of s.items) out.push(`• ${i.label}: ${i.text}`)
    out.push('')
  }
  if (!only && card.source) out.push(`${sourceLabel}: ${card.source}`)
  out.push(card.note)
  return out.join('\n').trim()
}

export const cardLabels = (lang: CardLang) => L[lang] ?? L.it

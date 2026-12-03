// Notebook topic -> PHYGO study links (Ask PHYGO panel, "Da studiare su
// PHYGO"). A student names a notebook "Protesi di spalla"; this picks, among
// content that ALREADY exists in PHYGO, what to study next: the body map
// zone, the condition sheets, the clinical tests, the exercises, the
// physiology concepts and the organ pages of the other systems.
//
// Pure and deterministic on purpose (no AI, no patient data): it only links
// to the existing library by words, so it is study material, never a
// clinical suggestion. Silence beats a wrong link: a word that names nothing
// specific ("appunti", "lezione 3", "dolore") gives no result, and a condition
// of another body region is never shown for a regional topic (a knee
// prosthesis is not a link for "protesi di spalla").

export type Lang = 'it' | 'en' | 'es' | 'fr'

export type RegionKey = 'shoulder' | 'elbow' | 'wrist-hand' | 'cervical' | 'thoracic' | 'lumbar' | 'hip' | 'knee' | 'ankle-foot'

export type OrthoRegion = 'knee' | 'shoulder' | 'hip' | 'spine' | 'ankle' | 'elbow-wrist' | 'cervical'

type RegionDef = {
  /** Whole words (normalized) that name the region, in it/en/es/fr. */
  words: string[]
  /** Multi-word phrases that name it. */
  phrases?: string[]
  /** Body map zones, the first is the main one. */
  zones: string[]
  ortho: OrthoRegion
  /** `exercises.body_region` values. */
  exercises: string[]
}

export const REGIONS: Record<RegionKey, RegionDef> = {
  shoulder: {
    words: ['spalla', 'spalle', 'shoulder', 'shoulders', 'hombro', 'hombros', 'epaule', 'epaules', 'glenoomerale', 'scapola', 'scapolare', 'acromion', 'acromioclaveare', 'sovraspinato', 'cuffia', 'scapula', 'scapular', 'glenohumeral', 'omartrosi'],
    phrases: ['cuffia dei rotatori', 'rotator cuff', 'gleno omerale', 'spalla congelata', 'frozen shoulder'],
    zones: ['shoulder', 'bone-clavicola-scapola', 'bone-omero'],
    ortho: 'shoulder',
    exercises: ['shoulder'],
  },
  elbow: {
    words: ['gomito', 'gomiti', 'elbow', 'elbows', 'codo', 'coude', 'epicondilite', 'epitrocleite', 'olecrano', 'epicondylitis'],
    phrases: ['gomito del tennista', 'tennis elbow', 'golfer elbow'],
    zones: ['elbow', 'forearm', 'bone-radio-ulna'],
    ortho: 'elbow-wrist',
    exercises: ['forearm'],
  },
  'wrist-hand': {
    words: ['polso', 'polsi', 'mano', 'mani', 'dita', 'dito', 'pollice', 'wrist', 'hand', 'hands', 'muneca', 'poignet', 'carpale', 'carpo', 'carpal'],
    phrases: ['tunnel carpale', 'carpal tunnel'],
    zones: ['wrist-hand', 'bone-mano', 'forearm'],
    ortho: 'elbow-wrist',
    exercises: ['forearm'],
  },
  cervical: {
    words: ['cervicale', 'cervicali', 'cervicalgia', 'neck', 'cervical', 'cuello', 'whiplash'],
    phrases: ['colpo di frusta', 'rachide cervicale', 'dolore al collo', 'mal di collo'],
    zones: ['cervical-spine', 'bone-cervicale', 'trapezius'],
    ortho: 'cervical',
    exercises: ['cervical-spine', 'trapezius'],
  },
  thoracic: {
    words: ['dorsale', 'dorsali', 'toracico', 'toracica', 'thoracic', 'dorsalgia', 'cifosi', 'scoliosi', 'kyphosis', 'scoliosis'],
    phrases: ['rachide toracico', 'rachide dorsale'],
    zones: ['thoracic-spine', 'bone-dorsale', 'bone-coste-sterno'],
    ortho: 'spine',
    exercises: ['thoracic-spine'],
  },
  lumbar: {
    words: ['lombare', 'lombari', 'lombalgia', 'lombosciatalgia', 'sciatalgia', 'sciatica', 'schiena', 'lumbar', 'lumbago', 'lumbalgia', 'lombaire', 'lombalgie'],
    phrases: ['low back', 'rachide lombare', 'mal di schiena', 'ernia del disco', 'ernia discale'],
    zones: ['lumbar-spine', 'bone-lombare', 'bone-sacro'],
    ortho: 'spine',
    exercises: ['lumbar-spine', 'core-abdomen'],
  },
  hip: {
    words: ['anca', 'hip', 'hips', 'cadera', 'hanche', 'coxartrosi', 'coxofemorale', 'acetabolo', 'trocanterica', 'trocantere', 'gluteo', 'glutei'],
    phrases: ['collo del femore', 'femoral neck'],
    zones: ['hip', 'glutes', 'bone-bacino', 'bone-femore'],
    ortho: 'hip',
    exercises: ['hip', 'glutes'],
  },
  knee: {
    words: ['ginocchio', 'ginocchia', 'knee', 'knees', 'rodilla', 'genou', 'menisco', 'menischi', 'meniscus', 'crociato', 'crociati', 'rotula', 'rotuleo', 'rotulea', 'patella', 'patellar', 'gonartrosi', 'lca', 'acl'],
    phrases: ['femoro rotulea', 'legamento crociato'],
    zones: ['knee', 'quadriceps', 'hamstrings'],
    ortho: 'knee',
    exercises: ['quadriceps', 'hamstrings'],
  },
  'ankle-foot': {
    words: ['caviglia', 'caviglie', 'piede', 'piedi', 'ankle', 'ankles', 'foot', 'feet', 'tobillo', 'cheville', 'pied', 'achille', 'achilleo', 'achillea', 'achilles', 'plantare', 'alluce', 'tallone', 'calcaneare'],
    phrases: ['fascite plantare', 'tendine d achille', 'plantar fasciitis'],
    zones: ['ankle-foot', 'calf', 'bone-piede', 'bone-tibia-perone'],
    ortho: 'ankle',
    exercises: ['ankle-foot', 'calf'],
  },
}

const REGION_KEYS = Object.keys(REGIONS) as RegionKey[]

// Words that name nothing specific on their own: articles and prepositions,
// study words ("appunti", "lezione") and generic clinical words (same idea
// as FRAGMENT_DENYLIST in /api/workspace/knowledge-resolve).
const STOP = new Set([
  'di', 'del', 'della', 'dello', 'dei', 'degli', 'delle', 'da', 'dal', 'dalla', 'la', 'il', 'lo', 'le', 'gli', 'un', 'una', 'uno', 'e', 'ed', 'o', 'a', 'al', 'alla', 'ai', 'agli', 'alle', 'in', 'nel', 'nella', 'nei', 'per', 'con', 'su', 'sul', 'sulla', 'tra', 'fra',
  'the', 'of', 'and', 'or', 'to', 'for', 'with', 'on', 'at', 'an', 'de', 'du', 'des', 'et', 'el', 'los', 'las', 'y', 'en', 'les', 'por', 'para', 'con',
  'appunti', 'appunto', 'note', 'notes', 'lezione', 'lezioni', 'lecture', 'lesson', 'quaderno', 'notebook', 'corso', 'course', 'capitolo', 'chapter', 'cap', 'modulo', 'module', 'ripasso', 'review', 'studio', 'study', 'esame', 'esami', 'exam', 'prova', 'parte', 'part', 'anno', 'semestre', 'prof', 'professore', 'nuovo', 'new', 'pagina', 'page', 'untitled', 'senza', 'titolo', 'apuntes', 'cuaderno',
  'test', 'tests', 'dolore', 'dolori', 'pain', 'terapia', 'terapie', 'therapy', 'trattamento', 'trattamenti', 'treatment', 'valutazione', 'valutazioni', 'assessment', 'sintomo', 'sintomi', 'paziente', 'pazienti', 'patient', 'cura', 'cure', 'patologia', 'patologie', 'malattia', 'malattie', 'disease', 'sindrome', 'syndrome', 'condizione', 'condizioni', 'riabilitazione', 'rehabilitation', 'rehab', 'fisioterapia', 'physiotherapy', 'anatomia', 'anatomy', 'fisiologia', 'physiology', 'clinica', 'clinico', 'clinical', 'esercizi', 'esercizio', 'exercise', 'exercises', 'totale', 'post', 'operatorio', 'acuta', 'acuto', 'cronica', 'cronico',
])

export function normalize(text: string): string {
  return (text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

export function words(text: string): string[] {
  const n = normalize(text)
  return n ? n.split(' ') : []
}

const hasPhrase = (haystack: string, phrase: string) => phrase.length > 0 && ` ${haystack} `.includes(` ${phrase} `)

/** The meaningful words of a topic, without stop words and digits. */
export function topicWords(topic: string): string[] {
  return Array.from(new Set(words(topic).filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w))))
}

/** Body regions a text names ("protesi di spalla" -> shoulder). */
export function regionsIn(text: string): RegionKey[] {
  const n = normalize(text)
  const ws = new Set(n.split(' '))
  return REGION_KEYS.filter((k) => REGIONS[k].words.some((w) => ws.has(w)) || (REGIONS[k].phrases ?? []).some((p) => hasPhrase(n, normalize(p))))
}

// Words that only name a body region ("spalla", "knee"): they pick the region,
// not a sheet. Other region words ("LCA", "menisco", "cuffia") also name
// something specific and count as such.
const regionWordSet = new Set([
  'spalla', 'spalle', 'shoulder', 'shoulders', 'hombro', 'hombros', 'epaule', 'epaules',
  'gomito', 'gomiti', 'elbow', 'elbows', 'codo', 'coude',
  'polso', 'polsi', 'mano', 'mani', 'wrist', 'hand', 'hands', 'muneca', 'poignet',
  'cervicale', 'cervicali', 'neck', 'cervical', 'cuello',
  'dorsale', 'dorsali', 'toracico', 'toracica', 'thoracic',
  'lombare', 'lombari', 'lumbar', 'schiena',
  'anca', 'hip', 'hips', 'cadera', 'hanches',
  'ginocchio', 'ginocchia', 'knee', 'knees', 'rodilla', 'genou',
  'caviglia', 'caviglie', 'piede', 'piedi', 'ankle', 'ankles', 'foot', 'feet', 'tobillo', 'cheville', 'pied',
])

// ── Data the route reads (already in PHYGO) ────────────────────────────────

export type ConditionRow = { id: number; condition_name: string | null; condition_keywords: string | null; translations?: Record<string, any> | null }
export type ZoneRow = { id: string; slug: string; name: string }
export type ZoneConditionRow = { zone_id: string; condition_id: number }
export type NamedRow = { id: number | string; name: string; system: string; category?: string | null; slug?: string | null }

export type TopicData = {
  conditions: ConditionRow[]
  zones: ZoneRow[]
  zoneConditions: ZoneConditionRow[]
  /** Rehab phase count per condition id. */
  phaseCounts: Record<string, number>
  /** physiology_concepts (system = muscular | neurological | cellular). */
  physiology: NamedRow[]
  /** Organ/structure rows of the per-system pages (system = page path). */
  structures: NamedRow[]
  /** Tests of the per-system pages (system = page path). */
  systemTests: NamedRow[]
  /** Orthopedic tests (lib/orthopedicTestsContent.ts), region = ortho tab. */
  orthoTests: { slug: string; name: string; targets: string; region: OrthoRegion }[]
  /** exercises per body_region (not archived). */
  exerciseCounts: Record<string, number>
}

export type TopicItem = { title: string; href: string; subtitle?: string; zoneSlug?: string; orthoRegion?: OrthoRegion; exerciseRegion?: string; count?: number; phases?: number; system?: string }
export type TopicSectionKey = 'anatomy' | 'conditions' | 'tests' | 'exercises' | 'physiology' | 'systems'
export type TopicSection = { key: TopicSectionKey; items: TopicItem[] }
export type TopicResult = {
  topic: string
  regions: RegionKey[]
  sections: TopicSection[]
  /** The sheet the topic names (score >= 60), for the study card. */
  mainConditionId?: number
  /** The body map zone of the first region named, for the study card. */
  mainZone?: { slug: string; name: string }
  /** exercises.body_region of the first region with exercises. */
  mainExerciseRegion?: { region: string; count: number }
}

const MAX_CONDITIONS = 8
const MAX_TESTS = 6

function conditionName(row: ConditionRow, lang: Lang): string {
  const t = lang !== 'it' ? row.translations?.[lang]?.condition_name : null
  return (typeof t === 'string' && t.trim()) || row.condition_name || ''
}

function conditionText(row: ConditionRow): string {
  const tr = row.translations ?? {}
  const others = Object.values(tr)
    .map((v: any) => (v && typeof v.condition_name === 'string' ? v.condition_name : ''))
    .join(' , ')
  return [row.condition_name ?? '', row.condition_keywords ?? '', others].join(' , ')
}

/**
 * How well a condition sheet covers the topic:
 *  100 the topic is the sheet's name or one of its keywords (or contains it);
 *   60 every specific word of the topic is in the sheet;
 *   30 the sheet belongs to the topic's body region (body map) and shares a word;
 *   20 the sheet belongs to the topic's body region (only for a bare region topic);
 *    0 none, or the sheet is about another body region.
 */
export function conditionScore(row: ConditionRow, topic: string, topicRegions: RegionKey[], inRegionZone: boolean): number {
  const topicN = normalize(topic)
  const tw = topicWords(topic)
  if (!topicN || tw.length === 0) return 0
  const text = conditionText(row)
  const textN = normalize(text)
  const sheetRegions = regionsIn(text)
  // A sheet of another region never comes up for a regional topic.
  // (Its own words win over a body map tag: "Cervicalgia" tagged on the hip
  // zone is still not a sheet for "collo del femore".)
  if (topicRegions.length && sheetRegions.length && !sheetRegions.some((r) => topicRegions.includes(r))) return 0

  const specific = tw.filter((w) => !regionWordSet.has(w))
  const meaningful = topicN.split(' ').filter((w) => !STOP.has(w)).join(' ')
  const keywords = (row.condition_keywords ?? '').split(/[,;|]/).map(normalize).filter((k) => k.length >= 4)
  const names = [row.condition_name ?? '', ...Object.values(row.translations ?? {}).map((v: any) => (v && typeof v.condition_name === 'string' ? v.condition_name : ''))].map(normalize).filter(Boolean)

  const topicIsName = names.some((n) => hasPhrase(n, topicN) || (meaningful.length >= 4 && hasPhrase(n, meaningful)))
  const topicIsKeyword = keywords.some((k) => k === topicN || k === meaningful || hasPhrase(k, topicN) || (k.split(' ').length > 1 && hasPhrase(topicN, k)))
  // A one-word, region-only topic ("spalla") is a region, not a condition:
  // it is matched through the body map below, never as "the" sheet.
  if ((topicIsName || topicIsKeyword) && specific.length > 0) return 100

  const textWords = new Set(textN.split(' '))
  if (specific.length > 0) {
    const hits = specific.filter((w) => textWords.has(w)).length
    const regionOk = !topicRegions.length || inRegionZone || sheetRegions.some((r) => topicRegions.includes(r))
    if (hits === specific.length && regionOk) return 60
    if (hits > 0 && inRegionZone) return 30
    if (inRegionZone && topicRegions.length) return 10
    return 0
  }
  return inRegionZone || (topicRegions.length > 0 && sheetRegions.some((r) => topicRegions.includes(r))) ? 20 : 0
}

function nameMatches(name: string, tw: string[]): boolean {
  const n = new Set(words(name))
  const specific = tw.filter((w) => w.length >= 4)
  return specific.length > 0 && specific.some((w) => n.has(w))
}

export function buildTopicLinks(topicRaw: string, data: TopicData, lang: Lang = 'it'): TopicResult {
  const topic = (topicRaw || '').replace(/\.(pdf|docx?|pptx?|txt)$/i, '').replace(/[_]+/g, ' ').trim().slice(0, 120)
  const tw = topicWords(topic)
  const regions = regionsIn(topic)
  const empty: TopicResult = { topic, regions, sections: [] }
  if (tw.length === 0) return empty

  const sections: TopicSection[] = []
  // Region names alone match only the body map; tests, physiology and organ
  // pages need a specific word ("ginocchio" must not bring "Test Tallone-Ginocchio").
  const sw = tw.filter((w) => !regionWordSet.has(w))

  // Anatomy: the body map zone of each region named.
  const zoneBySlug = new Map(data.zones.map((z) => [z.slug, z]))
  const regionZoneIds = new Set<string>()
  const anatomy: TopicItem[] = []
  for (const r of regions) {
    REGIONS[r].zones.forEach((slug, i) => {
      const z = zoneBySlug.get(slug)
      if (!z) return
      regionZoneIds.add(z.id)
      // Main zone + its bones; the muscle zones around it (forearm, quadriceps…)
      // only bring their conditions, not a link of their own.
      if (i === 0 || slug.startsWith('bone-')) anatomy.push({ title: z.name, href: `/dashboard/body-map/${z.slug}`, zoneSlug: z.slug })
    })
  }
  // A zone named directly ("trapezio", "quadricipite").
  for (const z of data.zones) {
    if (anatomy.some((a) => a.zoneSlug === z.slug)) continue
    if (nameMatches(z.name, tw)) {
      anatomy.push({ title: z.name, href: `/dashboard/body-map/${z.slug}`, zoneSlug: z.slug })
      regionZoneIds.add(z.id)
    }
  }

  // Conditions.
  const inZone = new Set(data.zoneConditions.filter((zc) => regionZoneIds.has(zc.zone_id)).map((zc) => String(zc.condition_id)))
  const scored = data.conditions
    .map((row) => ({ row, score: conditionScore(row, topic, regions, inZone.has(String(row.id))) }))
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || conditionName(a.row, lang).localeCompare(conditionName(b.row, lang)))
  // When the topic names a sheet, the region's other sheets follow it (useful
  // to study around it), but nothing weaker than a regional sheet.
  const conditions: TopicItem[] = scored.slice(0, MAX_CONDITIONS).map(({ row }) => {
    const phases = data.phaseCounts[String(row.id)] ?? 0
    return { title: conditionName(row, lang), href: `/dashboard/conditions-library?open=${row.id}`, phases: phases || undefined }
  })

  // Tests: the orthopedic tests of the region, then tests named by the topic.
  const tests: TopicItem[] = []
  const orthoRegions = Array.from(new Set(regions.map((r) => REGIONS[r].ortho)))
  for (const o of orthoRegions) {
    const count = data.orthoTests.filter((t) => t.region === o).length
    if (count) tests.push({ title: '', href: `/dashboard/clinical-tools?tab=orthopedic&region=${o}`, orthoRegion: o, count })
  }
  for (const t of data.orthoTests) {
    if (tests.length >= MAX_TESTS) break
    if (orthoRegions.includes(t.region)) continue
    if (nameMatches(t.name, sw) || nameMatches(t.targets, sw)) tests.push({ title: t.name, href: `/dashboard/clinical-tools?tab=orthopedic&region=${t.region}`, orthoRegion: t.region })
  }
  for (const t of data.systemTests) {
    if (tests.length >= MAX_TESTS) break
    if (nameMatches(t.name, sw)) tests.push({ title: t.name, href: `/dashboard/${t.system}`, system: t.system })
  }

  // Exercises of the region.
  const exercises: TopicItem[] = []
  for (const r of regions) {
    for (const er of REGIONS[r].exercises) {
      const count = data.exerciseCounts[er] ?? 0
      if (count && !exercises.some((e) => e.exerciseRegion === er)) exercises.push({ title: '', href: `/dashboard/exercise-library?region=${encodeURIComponent(er)}`, exerciseRegion: er, zoneSlug: er, count })
    }
  }

  // Physiology: concepts named by the topic; a body region also brings the
  // muscular physiology page.
  const physiology: TopicItem[] = data.physiology
    .filter((p) => nameMatches(p.name, sw))
    .slice(0, 4)
    .map((p) => ({ title: p.name, href: `/dashboard/physiology?system=${p.system}`, system: p.system }))
  if (regions.length && !physiology.some((p) => p.system === 'muscular')) physiology.push({ title: '', href: '/dashboard/physiology?system=muscular', system: 'muscular' })

  // Organ pages of the other systems ("fegato", "rene", "pavimento pelvico").
  const systems: TopicItem[] = data.structures
    .filter((s) => nameMatches(s.name, sw))
    .slice(0, 4)
    .map((s) => ({ title: s.name, href: `/dashboard/${s.system}`, system: s.system }))

  if (anatomy.length) sections.push({ key: 'anatomy', items: anatomy })
  if (conditions.length) sections.push({ key: 'conditions', items: conditions })
  if (tests.length) sections.push({ key: 'tests', items: tests })
  if (exercises.length) sections.push({ key: 'exercises', items: exercises })
  if (systems.length) sections.push({ key: 'systems', items: systems })
  // Physiology alone (a region with nothing else) is not worth a panel.
  if (physiology.length && (sections.length || physiology.some((p) => p.title))) sections.push({ key: 'physiology', items: physiology })

  const main = scored.find((s) => s.score >= 60)
  const firstZoneSlug = regions.length ? REGIONS[regions[0]].zones[0] : null
  const z = firstZoneSlug ? zoneBySlug.get(firstZoneSlug) : null
  const ex = exercises[0]
  return {
    topic,
    regions,
    sections,
    mainConditionId: main ? Number(main.row.id) : undefined,
    mainZone: z ? { slug: z.slug, name: z.name } : undefined,
    mainExerciseRegion: ex?.exerciseRegion ? { region: ex.exerciseRegion, count: ex.count ?? 0 } : undefined,
  }
}

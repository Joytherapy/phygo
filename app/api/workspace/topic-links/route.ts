import { NextRequest, NextResponse } from 'next/server'
import { requireWorkspaceUser } from '@/lib/workspace/authServer'
import { serviceClient } from '@/lib/verification'
import { buildTopicLinks, REGIONS, type Lang, type NamedRow, type TopicData, type OrthoRegion } from '@/lib/workspace/topicLinks'
import { KNEE_TESTS, SHOULDER_TESTS, SPINE_TESTS, HIP_TESTS, ANKLE_TESTS, ELBOW_WRIST_TESTS, CERVICAL_TESTS } from '@/lib/orthopedicTestsContent'

export const dynamic = 'force-dynamic'

// GET /api/workspace/topic-links?topic=<notebook topic>&lang=it|en|es|fr
//
// "Da studiare su PHYGO" in the Ask PHYGO panel: the notebook's topic
// ("Protesi di spalla") turned into links to content that already exists in
// PHYGO (body map, condition sheets, tests, exercises, physiology, organ
// pages). Matching is lib/workspace/topicLinks.ts: by words only, no AI, no
// patient data: study material, never clinical advice. Shared reference
// data, read with the service client and cached in this server process for
// 10 minutes (like /api/workspace/knowledge-resolve); signed-in users only.

const CACHE_TTL_MS = 10 * 60 * 1000
const PAGE = 1000

const STRUCTURE_TABLES: { table: string; path: string }[] = [
  { table: 'cardiopulmonary_structures', path: 'cardiopulmonary' },
  { table: 'oncology_structures', path: 'oncology' },
  { table: 'pelvic_floor_structures', path: 'pelvic-floor' },
  { table: 'endocrine_structures', path: 'endocrine' },
  { table: 'urinary_structures', path: 'urinary' },
  { table: 'gastrointestinal_structures', path: 'gastrointestinal' },
  { table: 'immune_structures', path: 'immune' },
  { table: 'hematology_structures', path: 'hematology' },
]
const TEST_TABLES: { table: string; path: string }[] = [
  { table: 'cardiopulmonary_tests', path: 'cardiopulmonary' },
  { table: 'oncology_tests', path: 'oncology' },
  { table: 'pelvic_floor_tests', path: 'pelvic-floor' },
  { table: 'endocrine_tests', path: 'endocrine' },
  { table: 'urinary_tests', path: 'urinary' },
  { table: 'gastrointestinal_tests', path: 'gastrointestinal' },
  { table: 'immune_tests', path: 'immune' },
  { table: 'hematology_tests', path: 'hematology' },
  { table: 'neuro_tests', path: 'brain-map' },
]

const ORTHO: { region: OrthoRegion; tests: { slug: string; name: string; targets: string }[] }[] = [
  { region: 'knee', tests: KNEE_TESTS },
  { region: 'shoulder', tests: SHOULDER_TESTS },
  { region: 'spine', tests: SPINE_TESTS },
  { region: 'hip', tests: HIP_TESTS },
  { region: 'ankle', tests: ANKLE_TESTS },
  { region: 'elbow-wrist', tests: ELBOW_WRIST_TESTS },
  { region: 'cervical', tests: CERVICAL_TESTS },
]

let cache: { at: number; data: TopicData } | null = null

async function readAll<T>(db: any, table: string, select: string, order = 'id'): Promise<T[]> {
  const rows: T[] = []
  for (let page = 0; ; page++) {
    const { data, error } = await db.from(table).select(select).order(order, { ascending: true }).range(page * PAGE, page * PAGE + PAGE - 1)
    if (error) {
      console.error(`topic-links: ${table} read failed:`, error.code, error.message)
      return rows
    }
    rows.push(...((data ?? []) as T[]))
    if (!data || data.length < PAGE) return rows
  }
}

async function loadData(db: any, cacheable: boolean): Promise<TopicData> {
  if (cacheable && cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.data
  const exerciseRegions = Array.from(new Set(Object.values(REGIONS).flatMap((r) => r.exercises)))
  const [conditions, zones, zoneConditions, phases, physiology, structures, tests, exerciseCounts] = await Promise.all([
    // Only the translated names, not the whole translated sheets.
    readAll<any>(db, 'knowledge_base', 'id, condition_name, condition_keywords, name_en:translations->en->>condition_name, name_es:translations->es->>condition_name, name_fr:translations->fr->>condition_name').then((rows) =>
      rows.map((r) => ({
        id: r.id,
        condition_name: r.condition_name,
        condition_keywords: r.condition_keywords,
        translations: Object.fromEntries((['en', 'es', 'fr'] as const).filter((l) => r[`name_${l}`]).map((l) => [l, { condition_name: r[`name_${l}`] }])),
      }))
    ),
    readAll<any>(db, 'body_zones', 'id, slug, name'),
    readAll<any>(db, 'body_zone_conditions', 'zone_id, condition_id', 'condition_id'),
    readAll<any>(db, 'rehab_phases', 'id, condition_id'),
    readAll<any>(db, 'physiology_concepts', 'id, slug, system, name, category'),
    Promise.all(STRUCTURE_TABLES.map(async (t) => (await readAll<any>(db, t.table, 'id, name')).map((r) => ({ id: r.id, name: r.name, system: t.path }) as NamedRow))),
    Promise.all(TEST_TABLES.map(async (t) => (await readAll<any>(db, t.table, 'id, name')).map((r) => ({ id: r.id, name: r.name, system: t.path }) as NamedRow))),
    Promise.all(
      exerciseRegions.map(async (region) => {
        const { count, error } = await db.from('exercises').select('id', { count: 'exact', head: true }).eq('body_region', region).is('archived_at', null)
        if (error) console.error('topic-links: exercises count failed:', error.code, error.message)
        return [region, count ?? 0] as const
      })
    ),
  ])
  const phaseCounts: Record<string, number> = {}
  for (const p of phases) if (p.condition_id != null) phaseCounts[String(p.condition_id)] = (phaseCounts[String(p.condition_id)] ?? 0) + 1
  const data: TopicData = {
    conditions,
    zones,
    zoneConditions,
    phaseCounts,
    physiology,
    structures: structures.flat().filter((s) => s.name),
    systemTests: tests.flat().filter((t) => t.name),
    orthoTests: ORTHO.flatMap((o) => o.tests.map((t) => ({ slug: t.slug, name: t.name, targets: t.targets, region: o.region }))),
    exerciseCounts: Object.fromEntries(exerciseCounts),
  }
  // Keep only a complete read: an empty knowledge base means a failed read.
  if (cacheable && conditions.length) cache = { at: Date.now(), data }
  return data
}

export async function GET(request: NextRequest) {
  const { unauthorized, supabase } = await requireWorkspaceUser()
  if (unauthorized) return unauthorized
  // Without the service key (preview deployments) the user's own client
  // still reads what is public by RLS: condition sheets, body map, rehab
  // phases and exercises (organ pages, system tests and physiology then
  // stay out). Such a partial read is not cached.
  const service = serviceClient()
  const db = service ?? supabase

  const params = request.nextUrl.searchParams
  const topic = (params.get('topic') || '').slice(0, 120)
  const langParam = params.get('lang')
  const lang: Lang = langParam === 'en' || langParam === 'es' || langParam === 'fr' ? langParam : 'it'
  if (!topic.trim()) return NextResponse.json({ topic: '', regions: [], sections: [] })

  try {
    const data = await loadData(db, Boolean(service))
    return NextResponse.json(buildTopicLinks(topic, data, lang))
  } catch (err) {
    console.error('topic-links error:', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'topic_links_failed' }, { status: 500 })
  }
}

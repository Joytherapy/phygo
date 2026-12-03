import { NextResponse } from 'next/server'
import { requireWorkspaceUser } from '@/lib/workspace/authServer'
import { foldText as fold, snippetAround } from '@/lib/workspace/search'

// GET /api/workspace/search?q=...
//   -> { matches: Array<Match> }
//
// Searches what the user wrote or marked: the text of their text notes (in
// notebooks and PDFs) and the passages they highlighted in PDFs. Owner-only,
// live rows only; notes in a notebook or PDF that is in the trash are left
// out. Matching ignores case and accents ("perone" finds "Peroné").
// Handwriting in notebooks is searched through the text read from it
// (content.inkText, see .../pages/:pageId/ink-text). The full text of PDFs
// is not searched.

type Match =
  | { kind: 'note' | 'highlight' | 'ink'; id: string; snippet: string; source: 'notebook'; notebookId: string; name: string; pageId: string; page: number }
  | { kind: 'note' | 'highlight'; id: string; snippet: string; source: 'document'; documentId: string; name: string; page: number }

const MAX_ROWS = 5000
const MAX_MATCHES = 30
export async function GET(req: Request) {
  const { user, supabase, unauthorized } = await requireWorkspaceUser()
  if (unauthorized) return unauthorized

  const raw = new URL(req.url).searchParams.get('q') ?? ''
  const q = fold(raw.trim()).slice(0, 100)
  if (q.length < 2) return NextResponse.json({ matches: [] })

  const { data: rows, error } = await supabase
    .from('workspace_annotations')
    .select('id, type, target_type, target_id, page_number, data, updated_at')
    .eq('owner_id', user.id)
    .is('deleted_at', null)
    .in('type', ['text', 'highlight'])
    .order('updated_at', { ascending: false })
    .limit(MAX_ROWS)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  // Handwriting: the text read from each page's ink, in the user's notebooks.
  const { data: myNotebooks } = await supabase.from('workspace_notebooks').select('id, name').eq('owner_id', user.id).is('deleted_at', null)
  const inkHits: Array<{ pageId: string; notebookId: string; text: string }> = []
  if (myNotebooks?.length) {
    const { data: inkPages } = await supabase.from('workspace_notebook_pages').select('id, notebook_id, content').in('notebook_id', myNotebooks.map((n) => n.id))
    for (const p of inkPages || []) {
      const c = (typeof p.content === 'string' ? JSON.parse(p.content) : p.content) || {}
      const text = c.inkText?.text
      if (typeof text === 'string' && fold(text).includes(q)) inkHits.push({ pageId: p.id, notebookId: p.notebook_id, text })
    }
  }

  const hits: Array<{ id: string; kind: 'note' | 'highlight'; target_type: string; target_id: string; page_number: number | null; text: string }> = []
  for (const r of rows || []) {
    const d = (typeof r.data === 'string' ? JSON.parse(r.data) : r.data) || {}
    const text = r.type === 'text' ? d.body : d.text
    if (typeof text !== 'string' || !fold(text).includes(q)) continue
    hits.push({ id: r.id, kind: r.type === 'text' ? 'note' : 'highlight', target_type: r.target_type, target_id: r.target_id, page_number: r.page_number, text })
    if (hits.length >= MAX_MATCHES * 3) break
  }
  if (!hits.length && !inkHits.length) return NextResponse.json({ matches: [] })

  // Where each hit lives: notebook pages -> notebooks; documents. Only the
  // user's own, not in the trash.
  const pageIds = Array.from(new Set([...hits.filter((h) => h.target_type === 'notebook_page').map((h) => h.target_id), ...inkHits.map((h) => h.pageId)]))
  const docIds = Array.from(new Set(hits.filter((h) => h.target_type === 'document').map((h) => h.target_id)))
  const pages = pageIds.length
    ? (await supabase.from('workspace_notebook_pages').select('id, notebook_id, position').in('id', pageIds)).data || []
    : []
  const nbIds = Array.from(new Set(pages.map((p) => p.notebook_id)))
  const [nbRes, docRes] = await Promise.all([
    nbIds.length ? supabase.from('workspace_notebooks').select('id, name').eq('owner_id', user.id).is('deleted_at', null).in('id', nbIds) : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
    docIds.length ? supabase.from('workspace_documents').select('id, name').eq('owner_id', user.id).is('deleted_at', null).in('id', docIds) : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
  ])
  const pageById = new Map(pages.map((p) => [p.id, p]))
  const nbById = new Map((nbRes.data || []).map((n) => [n.id, n]))
  const docById = new Map((docRes.data || []).map((d) => [d.id, d]))

  // Page numbers within a notebook: by position among its pages.
  const order = new Map<string, number>()
  if (nbIds.length) {
    const all = (await supabase.from('workspace_notebook_pages').select('id, notebook_id, position').in('notebook_id', Array.from(nbById.keys()))).data || []
    const byNb = new Map<string, Array<{ id: string; position: number }>>()
    for (const p of all) byNb.set(p.notebook_id, [...(byNb.get(p.notebook_id) || []), p])
    for (const list of Array.from(byNb.values())) list.sort((a, b) => a.position - b.position).forEach((p, i) => order.set(p.id, i + 1))
  }

  const matches: Match[] = []
  for (const h of hits) {
    const snippet = snippetAround(h.text, q)
    if (h.target_type === 'notebook_page') {
      const p = pageById.get(h.target_id)
      const nb = p && nbById.get(p.notebook_id)
      if (!p || !nb) continue
      matches.push({ kind: h.kind, id: h.id, snippet, source: 'notebook', notebookId: nb.id, name: nb.name, pageId: p.id, page: order.get(p.id) ?? 1 })
    } else {
      const doc = docById.get(h.target_id)
      if (!doc) continue
      matches.push({ kind: h.kind, id: h.id, snippet, source: 'document', documentId: doc.id, name: doc.name, page: h.page_number || 1 })
    }
    if (matches.length >= MAX_MATCHES) break
  }
  for (const h of inkHits) {
    if (matches.length >= MAX_MATCHES) break
    const nb = nbById.get(h.notebookId)
    if (!nb) continue
    matches.push({ kind: 'ink', id: `ink-${h.pageId}`, snippet: snippetAround(h.text, q), source: 'notebook', notebookId: nb.id, name: nb.name, pageId: h.pageId, page: order.get(h.pageId) ?? 1 })
  }
  return NextResponse.json({ matches })
}

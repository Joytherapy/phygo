import { NextRequest, NextResponse } from 'next/server'
import { requireWorkspaceUser, requireWorkspaceNotebookPageAccess } from '@/lib/workspace/authServer'
import { cleanArea, cleanCardId, type Flashcard } from '@/lib/workspace/flashcards'

// Flashcards kept on a notebook page (content.flashcards), see lib/workspace/flashcards.ts.
//
// POST   { id, q, a }               -> { card }   add (the same id again: kept once)
// PATCH  { id, box, due, q?, a? }   -> { card }   review result (q/a create it: a Cornell page's card)
// DELETE ?id=                       -> { ok }

async function load(params: { id: string; pageId: string }) {
  const { user, supabase, unauthorized } = await requireWorkspaceUser()
  if (unauthorized) return { unauthorized }
  const { page, error } = await requireWorkspaceNotebookPageAccess(supabase, user.id, params.pageId)
  if (error) return { unauthorized: error }
  if (page!.notebook_id !== params.id) return { unauthorized: NextResponse.json({ error: 'not found' }, { status: 404 }) }
  // Re-read just before writing, so changes made meanwhile are kept.
  const { data } = await supabase.from('workspace_notebook_pages').select('content').eq('id', params.pageId).maybeSingle()
  const raw = data?.content
  const content = ((typeof raw === 'string' ? JSON.parse(raw) : raw) || {}) as Record<string, unknown>
  const cards = (Array.isArray(content.flashcards) ? content.flashcards : []) as Flashcard[]
  const write = async (next: Flashcard[]) =>
    (await supabase.from('workspace_notebook_pages').update({ content: { ...content, flashcards: next } }).eq('id', params.pageId)).error
  return { cards, write }
}

export async function POST(req: NextRequest, { params }: { params: { id: string; pageId: string } }) {
  const { unauthorized, cards, write } = await load(params)
  if (unauthorized) return unauthorized
  const body = await req.json().catch(() => null)
  const id = cleanCardId(body?.id)
  const q = cleanArea(body?.q)
  const a = cleanArea(body?.a)
  if (!id || !q || !a) return NextResponse.json({ error: 'invalid card' }, { status: 400 })
  const known = cards!.find((c) => c.id === id)
  if (known) return NextResponse.json({ card: known })
  if (cards!.length >= 200) return NextResponse.json({ error: 'too many cards on this page' }, { status: 400 })
  const card: Flashcard = { id, q, a }
  const error = await write!([...cards!, card])
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ card }, { status: 201 })
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string; pageId: string } }) {
  const { unauthorized, cards, write } = await load(params)
  if (unauthorized) return unauthorized
  const body = await req.json().catch(() => null)
  const id = cleanCardId(body?.id)
  const box = body?.box
  const due = body?.due
  if (!id || !Number.isInteger(box) || box < 1 || box > 5 || typeof due !== 'number' || !Number.isFinite(due)) {
    return NextResponse.json({ error: 'invalid review' }, { status: 400 })
  }
  const known = cards!.find((c) => c.id === id)
  let card: Flashcard
  if (known) card = { ...known, box, due }
  else {
    const q = cleanArea(body?.q)
    const a = cleanArea(body?.a)
    if (!q || !a) return NextResponse.json({ error: 'not found' }, { status: 404 })
    card = { id, q, a, box, due }
  }
  const error = await write!(known ? cards!.map((c) => (c.id === id ? card : c)) : [...cards!, card])
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ card })
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string; pageId: string } }) {
  const { unauthorized, cards, write } = await load(params)
  if (unauthorized) return unauthorized
  const id = req.nextUrl.searchParams.get('id')
  if (!cards!.some((c) => c.id === id)) return NextResponse.json({ error: 'not found' }, { status: 404 })
  const error = await write!(cards!.filter((c) => c.id !== id))
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}

import { NextResponse } from 'next/server'
import { requireWorkspaceUser, requireWorkspaceNotebookPageAccess } from '@/lib/workspace/authServer'
import { consumeHourly, HOURLY_LIMITS, limitResponse } from '@/lib/rateLimit'
import { isPngDataUrl, readHandwriting } from '@/lib/workspace/handwritingOcr'

// POST /api/workspace/notebooks/:id/pages/:pageId/ink-text
//   { hash, image?: PNG data URL of the page's ink, language? } -> { text }
//
// Makes a notebook page's handwriting searchable (GoodNotes-style): the app
// sends a picture of the page's ink when the ink changed, and the text read
// from it is kept on the page (content.inkText = { text, hash }), where the
// Workspace search finds it. `hash` identifies the ink: the same hash again
// is answered from what is stored, without reading anything. No `image` =
// the page has no ink any more.

export async function POST(req: Request, { params }: { params: { id: string; pageId: string } }) {
  const { user, supabase, unauthorized } = await requireWorkspaceUser()
  if (unauthorized) return unauthorized

  const { page, error: accessError } = await requireWorkspaceNotebookPageAccess(supabase, user.id, params.pageId)
  if (accessError) return accessError
  if (page!.notebook_id !== params.id) return NextResponse.json({ error: 'not found' }, { status: 404 })

  const body = await req.json().catch(() => null)
  const hash = typeof body?.hash === 'string' ? body.hash.slice(0, 64) : ''
  if (!hash) return NextResponse.json({ error: 'hash required' }, { status: 400 })
  if (body.image !== undefined && !isPngDataUrl(body.image)) {
    return NextResponse.json({ error: 'image must be a PNG data URL under 1.5 MB' }, { status: 400 })
  }

  const content = (page!.content || {}) as Record<string, unknown>
  const known = content.inkText as { text?: string; hash?: string } | undefined
  if (known && known.hash === hash) return NextResponse.json({ text: known.text ?? '' })

  let text = ''
  if (body.image) {
    const limited = limitResponse(await consumeHourly(`ai:handwriting-index:${user.id}`, HOURLY_LIMITS.handwritingIndex))
    if (limited) return limited
    try {
      text = await readHandwriting(body.image, body.language)
    } catch (error) {
      console.error('ink-text error:', error)
      return NextResponse.json({ error: 'could not read the handwriting' }, { status: 502 })
    }
  }

  // Re-read the content just before writing, so a change made meanwhile
  // (paper, bookmark) is kept.
  const { data: fresh } = await supabase.from('workspace_notebook_pages').select('content').eq('id', params.pageId).maybeSingle()
  const next = { ...((fresh?.content as Record<string, unknown>) || content), inkText: { text, hash } }
  const { error } = await supabase.from('workspace_notebook_pages').update({ content: next }).eq('id', params.pageId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ text })
}

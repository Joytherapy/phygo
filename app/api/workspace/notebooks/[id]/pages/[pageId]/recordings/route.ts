import { NextRequest, NextResponse } from 'next/server'
import { requireWorkspaceUser, requireWorkspaceNotebookPageAccess } from '@/lib/workspace/authServer'
import { cleanRecording, type LectureRecording } from '@/lib/workspace/lectureRecording'

// Lecture recordings (GoodNotes-style "record audio while you write"). The
// audio itself is uploaded by the browser to the caller's own folder of the
// private `workspace-files` bucket; this keeps the list on the page where the
// recording started (content.recordings), so no new table is needed.
//
// POST   .../pages/:pageId/recordings { id, storageKey, mime, startedAt, durationMs, segments } -> { recording }
// DELETE .../pages/:pageId/recordings?id=<recording id>                                       -> { ok } (audio removed too)

async function load(params: { id: string; pageId: string }) {
  const { user, supabase, unauthorized } = await requireWorkspaceUser()
  if (unauthorized) return { unauthorized }
  const { page, error } = await requireWorkspaceNotebookPageAccess(supabase, user.id, params.pageId)
  if (error) return { unauthorized: error }
  if (page!.notebook_id !== params.id) return { unauthorized: NextResponse.json({ error: 'not found' }, { status: 404 }) }
  return { user, supabase }
}

async function freshContent(supabase: Awaited<ReturnType<typeof load>>['supabase'], pageId: string) {
  const { data } = await supabase!.from('workspace_notebook_pages').select('content').eq('id', pageId).maybeSingle()
  const c = data?.content
  return ((typeof c === 'string' ? JSON.parse(c) : c) || {}) as Record<string, unknown>
}

export async function POST(req: NextRequest, { params }: { params: { id: string; pageId: string } }) {
  const { user, supabase, unauthorized } = await load(params)
  if (unauthorized) return unauthorized
  const recording = cleanRecording(await req.json().catch(() => null), user!.id)
  if (!recording) return NextResponse.json({ error: 'invalid recording' }, { status: 400 })

  const content = await freshContent(supabase, params.pageId)
  const list = (Array.isArray(content.recordings) ? content.recordings : []) as LectureRecording[]
  if (list.some((r) => r.id === recording.id)) return NextResponse.json({ recording })
  if (list.length >= 50) return NextResponse.json({ error: 'too many recordings on this page' }, { status: 400 })
  const { error } = await supabase!.from('workspace_notebook_pages').update({ content: { ...content, recordings: [...list, recording] } }).eq('id', params.pageId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ recording }, { status: 201 })
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string; pageId: string } }) {
  const { user, supabase, unauthorized } = await load(params)
  if (unauthorized) return unauthorized
  const id = req.nextUrl.searchParams.get('id')
  const content = await freshContent(supabase, params.pageId)
  const list = (Array.isArray(content.recordings) ? content.recordings : []) as LectureRecording[]
  const gone = list.find((r) => r.id === id)
  if (!gone) return NextResponse.json({ error: 'not found' }, { status: 404 })
  const { error } = await supabase!.from('workspace_notebook_pages').update({ content: { ...content, recordings: list.filter((r) => r.id !== id) } }).eq('id', params.pageId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  // The audio goes too, unless a duplicated page still lists it.
  const { data: others } = await supabase!.from('workspace_notebook_pages').select('id, content').eq('notebook_id', params.id)
  const stillUsed = (others || []).some((p) => p.id !== params.pageId && JSON.stringify(p.content ?? '').includes(gone.storageKey))
  if (!stillUsed && gone.storageKey.startsWith(`${user!.id}/`)) await supabase!.storage.from('workspace-files').remove([gone.storageKey])
  return NextResponse.json({ ok: true })
}

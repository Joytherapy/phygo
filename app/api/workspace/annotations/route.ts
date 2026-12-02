import { NextRequest, NextResponse } from 'next/server'
import { requireWorkspaceUser, requireWorkspaceDocumentAccess, requireWorkspaceNotebookPageAccess } from '@/lib/workspace/authServer'
import type { AnnotationTargetType, AnnotationType } from '@/lib/workspace/types'

// GET  /api/workspace/annotations?targetType=document&targetId=<uuid>
// POST /api/workspace/annotations { id?, target_type, target_id, page_number?, type, data }
//
// `id` (optional, a UUID made on the device) makes POST safe to retry: the
// offline save queue sends the same stroke again after a dropped connection
// or a closed Safari tab, and a second POST with an id the caller already
// saved returns that row (200) instead of a duplicate stroke. An id owned by
// someone else is refused (409) and never revealed.
//
// target_id is NEVER trusted at face value: for target_type='document' it is
// resolved through requireWorkspaceDocumentAccess (owner_id = caller); for
// target_type='notebook_page' through requireWorkspaceNotebookPageAccess
// (ownership derived via the parent notebook, same as its RLS policy) — so
// a target_id supplied by the client can only ever point at that caller's
// own document or notebook page, never someone else's — see PHYGO Workspace
// API/handler audit, §19/§33.
const VALID_TARGET_TYPES: AnnotationTargetType[] = ['document', 'notebook_page']
const VALID_TYPES: AnnotationType[] = ['highlight', 'stroke', 'text', 'shape', 'image', 'knowledge_card']
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(req: NextRequest) {
  const { user, supabase, unauthorized } = await requireWorkspaceUser()
  if (unauthorized) return unauthorized

  const targetType = req.nextUrl.searchParams.get('targetType') as AnnotationTargetType | null
  const targetId = req.nextUrl.searchParams.get('targetId')

  if (!targetType || !VALID_TARGET_TYPES.includes(targetType)) {
    return NextResponse.json({ error: 'targetType must be one of document | notebook_page' }, { status: 400 })
  }
  if (!targetId) return NextResponse.json({ error: 'targetId is required' }, { status: 400 })

  if (targetType === 'document') {
    const { error } = await requireWorkspaceDocumentAccess(supabase, user.id, targetId)
    if (error) return error
  } else {
    const { error } = await requireWorkspaceNotebookPageAccess(supabase, user.id, targetId)
    if (error) return error
  }

  const { data, error: queryError } = await supabase
    .from('workspace_annotations')
    .select('*')
    .eq('owner_id', user.id)
    .eq('target_type', targetType)
    .eq('target_id', targetId)
    .is('deleted_at', null)
    .order('created_at', { ascending: true })

  if (queryError) return NextResponse.json({ error: queryError.message }, { status: 500 })
  return NextResponse.json({ annotations: data })
}

export async function POST(req: NextRequest) {
  const { user, supabase, unauthorized } = await requireWorkspaceUser()
  if (unauthorized) return unauthorized

  const body = await req.json().catch(() => null)
  if (!body) return NextResponse.json({ error: 'invalid body' }, { status: 400 })

  const targetType = body.target_type as AnnotationTargetType
  const targetId = body.target_id as string
  const type = body.type as AnnotationType
  const clientId = body.id === undefined ? null : body.id

  if (clientId !== null && (typeof clientId !== 'string' || !UUID_RE.test(clientId))) {
    return NextResponse.json({ error: 'id must be a UUID' }, { status: 400 })
  }

  if (!targetType || !VALID_TARGET_TYPES.includes(targetType)) {
    return NextResponse.json({ error: 'target_type must be one of document | notebook_page' }, { status: 400 })
  }
  if (!targetId) return NextResponse.json({ error: 'target_id is required' }, { status: 400 })
  if (!type || !VALID_TYPES.includes(type)) {
    return NextResponse.json({ error: 'type must be one of highlight | stroke | text | shape | image | knowledge_card' }, { status: 400 })
  }
  if (!body.data || typeof body.data !== 'object') {
    return NextResponse.json({ error: 'data is required' }, { status: 400 })
  }

  if (targetType === 'document') {
    const { error } = await requireWorkspaceDocumentAccess(supabase, user.id, targetId)
    if (error) return error
  } else {
    const { error } = await requireWorkspaceNotebookPageAccess(supabase, user.id, targetId)
    if (error) return error
  }

  const pageNumber = typeof body.page_number === 'number' ? body.page_number : null
  if (targetType === 'document' && pageNumber === null) {
    return NextResponse.json({ error: 'page_number is required for document annotations' }, { status: 400 })
  }

  const { data, error } = await supabase
    .from('workspace_annotations')
    .insert({
      ...(clientId ? { id: clientId } : {}),
      owner_id: user.id,
      target_type: targetType,
      target_id: targetId,
      page_number: pageNumber,
      type,
      data: body.data,
    })
    .select('*')
    .single()

  if (error && error.code === '23505' && clientId) {
    // Retry of a stroke already saved: hand back the stored row.
    const { data: existing, error: readError } = await supabase
      .from('workspace_annotations')
      .select('*')
      .eq('id', clientId)
      .eq('owner_id', user.id)
      .maybeSingle()
    if (readError) return NextResponse.json({ error: readError.message }, { status: 500 })
    if (!existing) return NextResponse.json({ error: 'id already in use' }, { status: 409 })
    return NextResponse.json({ annotation: existing }, { status: 200 })
  }
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ annotation: data }, { status: 201 })
}

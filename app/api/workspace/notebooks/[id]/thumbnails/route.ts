import { NextRequest, NextResponse } from 'next/server'
import { requireWorkspaceUser, requireWorkspaceNotebookAccess } from '@/lib/workspace/authServer'
import type { ImageAnnotationData, ShapeAnnotationData, StrokeData } from '@/lib/workspace/types'

// GET /api/workspace/notebooks/:id/thumbnails
//   -> { pages: { [pageId]: Array<{ type: 'stroke' | 'shape' | 'image', data }> } }
//
// The ink of every page of one notebook, in one request, for the page
// thumbnails panel. Strokes are thinned to at most MAX_POINTS points (a
// thumbnail is a few hundred pixels wide) and pressure is dropped, so a
// notebook of dozens of written pages stays a small response. Images are
// included (where they sit; the thumbnail signs their URL itself); text
// boxes are not drawn in thumbnails.
const MAX_POINTS = 32

function thin(points: StrokeData['points']): Array<[number, number]> {
  const step = Math.max(1, Math.ceil(points.length / MAX_POINTS))
  const out: Array<[number, number]> = []
  for (let i = 0; i < points.length; i += step) out.push([+points[i][0].toFixed(4), +points[i][1].toFixed(4)])
  const last = points[points.length - 1]
  if (last && (out.length === 0 || out[out.length - 1][0] !== +last[0].toFixed(4) || out[out.length - 1][1] !== +last[1].toFixed(4))) {
    out.push([+last[0].toFixed(4), +last[1].toFixed(4)])
  }
  return out
}

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const { user, supabase, unauthorized } = await requireWorkspaceUser()
  if (unauthorized) return unauthorized

  const { error: accessError } = await requireWorkspaceNotebookAccess(supabase, user.id, params.id)
  if (accessError) return accessError

  const { data: pages, error: pagesError } = await supabase
    .from('workspace_notebook_pages')
    .select('id')
    .eq('notebook_id', params.id)
  if (pagesError) return NextResponse.json({ error: pagesError.message }, { status: 500 })

  const out: Record<string, Array<{ type: 'stroke' | 'shape' | 'image'; data: unknown }>> = {}
  const ids = (pages || []).map((p) => p.id as string)
  for (const id of ids) out[id] = []
  if (!ids.length) return NextResponse.json({ pages: out })

  const { data, error } = await supabase
    .from('workspace_annotations')
    .select('target_id, type, data, created_at')
    .eq('owner_id', user.id)
    .eq('target_type', 'notebook_page')
    .in('target_id', ids)
    .in('type', ['stroke', 'shape', 'image'])
    .is('deleted_at', null)
    .order('created_at', { ascending: true })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  for (const row of data || []) {
    const list = out[row.target_id as string]
    if (!list) continue
    if (row.type === 'stroke') {
      const d = row.data as StrokeData
      if (!d?.points?.length) continue
      list.push({ type: 'stroke', data: { tool: d.tool, color: d.color, width: d.width, points: thin(d.points) } })
    } else if (row.type === 'image') {
      const d = row.data as ImageAnnotationData
      if (!d?.storageKey) continue
      const { storageKey, naturalWidth, naturalHeight, x, y, width, crop, rotation } = d
      list.push({ type: 'image', data: { storageKey, naturalWidth, naturalHeight, x, y, width, crop, rotation } })
    } else {
      list.push({ type: 'shape', data: row.data as ShapeAnnotationData })
    }
  }
  return NextResponse.json({ pages: out })
}

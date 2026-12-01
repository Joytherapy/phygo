import { NextRequest, NextResponse } from 'next/server'
import { requireWorkspaceUser } from '@/lib/workspace/authServer'
import { documentRefusal, getWorkspaceUsage, quotaExceeded } from '@/lib/workspace/quota'

// GET  /api/workspace/quota -> { plan, limits, notebooks, documents, storageBytes }
// POST /api/workspace/quota -> { size_bytes } : 200 { ok: true } when a document
//      of that size fits the caller's plan, else 403 quota_exceeded. The import
//      flow asks this BEFORE uploading, so a refused file is never sent; the
//      documents POST checks again with the stored size.
export async function GET() {
  const { user, supabase, unauthorized } = await requireWorkspaceUser()
  if (unauthorized) return unauthorized
  try {
    return NextResponse.json(await getWorkspaceUsage(supabase, user.id))
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const { user, supabase, unauthorized } = await requireWorkspaceUser()
  if (unauthorized) return unauthorized
  const body = await req.json().catch(() => null)
  const sizeBytes = typeof body?.size_bytes === 'number' && body.size_bytes > 0 ? body.size_bytes : 0
  try {
    const refusal = documentRefusal(await getWorkspaceUsage(supabase, user.id), sizeBytes)
    return refusal ? quotaExceeded(refusal) : NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

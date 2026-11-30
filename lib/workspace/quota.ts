// Workspace quotas per plan (lib/plans.ts): notebooks, imported documents and
// storage bytes. Checked by the workspace API routes before a row is created,
// and by POST /api/workspace/quota before the browser uploads a file.
//
// Storage counts every document row, trash included, because a trashed file
// is still in the bucket until it is deleted for good. size_bytes is written
// by the server from Storage's own metadata (see documents POST), not trusted
// from the client.
import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { limitsFor, normalizePlan, PLAN_LABELS, type PlanId, type PlanLimits } from '@/lib/plans'

export type WorkspaceUsage = {
  plan: PlanId
  limits: PlanLimits
  notebooks: number
  documents: number
  storageBytes: number
}

export async function getWorkspaceUsage(supabase: SupabaseClient, userId: string): Promise<WorkspaceUsage> {
  const [profileRes, notebooksRes, documentsRes, sizesRes] = await Promise.all([
    supabase.from('profiles').select('plan').eq('id', userId).maybeSingle(),
    supabase.from('workspace_notebooks').select('id', { count: 'exact', head: true }).eq('owner_id', userId).is('deleted_at', null),
    supabase.from('workspace_documents').select('id', { count: 'exact', head: true }).eq('owner_id', userId).is('deleted_at', null),
    supabase.from('workspace_documents').select('size_bytes').eq('owner_id', userId),
  ])
  const firstError = profileRes.error || notebooksRes.error || documentsRes.error || sizesRes.error
  if (firstError) throw new Error(firstError.message)

  const plan = normalizePlan(profileRes.data?.plan)
  const storageBytes = (sizesRes.data ?? []).reduce((sum, row) => sum + (Number(row.size_bytes) || 0), 0)
  return {
    plan,
    limits: limitsFor(plan),
    notebooks: notebooksRes.count ?? 0,
    documents: documentsRes.count ?? 0,
    storageBytes,
  }
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(bytes % 1024 ** 3 === 0 ? 0 : 1)} GB`
  return `${Math.round(bytes / 1024 ** 2)} MB`
}

/** Error body + status for a quota refusal. `code` lets the client show an upgrade prompt. */
export function quotaExceeded(message: string) {
  return NextResponse.json({ error: message, code: 'quota_exceeded' }, { status: 403 })
}

/** Returns a refusal message, or null when one more notebook fits. */
export function notebookRefusal(usage: WorkspaceUsage): string | null {
  const max = usage.limits.notebooks
  if (max === null || usage.notebooks < max) return null
  return `Il piano ${PLAN_LABELS[usage.plan]} include ${max} quaderni. Sposta un quaderno nel cestino e svuotalo, oppure passa al piano Studente o Fisio Pro.`
}

/** Returns a refusal message, or null when one more document of `sizeBytes` fits. */
export function documentRefusal(usage: WorkspaceUsage, sizeBytes: number): string | null {
  const max = usage.limits.documents
  if (max !== null && usage.documents >= max) {
    return `Il piano ${PLAN_LABELS[usage.plan]} include ${max} documenti. Passa al piano Studente o Fisio Pro per importarne altri.`
  }
  if (usage.storageBytes + Math.max(0, sizeBytes) > usage.limits.storageBytes) {
    return `Spazio esaurito: usi ${formatBytes(usage.storageBytes)} su ${formatBytes(usage.limits.storageBytes)} del piano ${PLAN_LABELS[usage.plan]}. Svuota il cestino o passa a un piano con più spazio.`
  }
  return null
}

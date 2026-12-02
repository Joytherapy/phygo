'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createSaveQueue, indexedDbStore, memoryStore, type AnnotationCreateBody, type QueueEntry, type SaveQueue } from './saveQueue'
import type { WorkspaceAnnotation } from './types'

// React side of the local-first save queue (see saveQueue.ts): the notebook
// and PDF pages hand every create / update / delete to it instead of calling
// the API directly. The queue writes the change to the device first, so the
// page can show it at once with its final id, and sends it in the
// background; it retries when the connection comes back and flushes when
// Safari puts the page away.
//
// savingStatus keeps the pages' existing indicator: 'saving' while anything
// is still waiting to reach the server, then 'saved' for a moment.

export type SavingStatus = 'idle' | 'saving' | 'saved'

function hasIndexedDb() {
  try {
    return typeof indexedDB !== 'undefined'
  } catch {
    return false
  }
}

export function newAnnotationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  // RFC 4122 v4 from getRandomValues, for browsers without randomUUID.
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/**
 * Lays the changes still waiting on this device over what the server
 * returned for one target, so a stroke written offline (or just before a
 * reload) is on screen after reopening the page.
 */
export function applyPending(
  loaded: WorkspaceAnnotation[],
  pending: QueueEntry[],
  target: { type: 'document' | 'notebook_page'; id: string }
): WorkspaceAnnotation[] {
  const byId = new Map(pending.map((e) => [e.id, e]))
  const out: WorkspaceAnnotation[] = []
  for (const a of loaded) {
    const e = byId.get(a.id)
    if (e?.kind === 'delete') continue
    if (e?.kind === 'update') out.push({ ...a, data: e.data } as WorkspaceAnnotation)
    else if (e?.kind === 'create') out.push({ ...a, data: e.body.data } as WorkspaceAnnotation)
    else out.push(a)
  }
  const now = new Date().toISOString()
  for (const e of pending) {
    if (e.kind !== 'create' || e.body.target_type !== target.type || e.body.target_id !== target.id) continue
    if (loaded.some((a) => a.id === e.id)) continue
    out.push({
      id: e.id,
      owner_id: '',
      target_type: e.body.target_type,
      target_id: e.body.target_id,
      page_number: e.body.page_number ?? null,
      type: e.body.type,
      data: e.body.data,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    } as WorkspaceAnnotation)
  }
  return out
}

// One queue per signed-in user for the whole tab, shared by every page, so
// moving from a notebook to a PDF never leaves a second copy behind.
type Shared = { queue: SaveQueue; listeners: Set<(n: number) => void>; pending: number }
const shared = new Map<string, Shared>()

export function annotationQueue(userId: string): Shared {
  let s = shared.get(userId)
  if (s) return s
  const listeners = new Set<(n: number) => void>()
  const entry: Shared = { queue: null as unknown as SaveQueue, listeners, pending: 0 }
  const onPendingChange = (n: number) => {
    entry.pending = n
    listeners.forEach((l) => l(n))
  }
  const make = (store: ReturnType<typeof memoryStore>) => createSaveQueue({ store, onPendingChange })
  entry.queue = make(hasIndexedDb() ? indexedDbStore(userId) : memoryStore())
  // Private browsing or a blocked IndexedDB: keep working, in memory only.
  entry.queue.pending().catch(() => {
    entry.queue = make(memoryStore())
  })
  shared.set(userId, entry)
  return entry
}

/** Changes still waiting on this device for this user (oldest first). */
export async function pendingAnnotationChanges(userId: string): Promise<QueueEntry[]> {
  try {
    return await annotationQueue(userId).queue.pending()
  } catch {
    return []
  }
}

export function useAnnotationSaveQueue(userId: string | null) {
  const [savingStatus, setSavingStatus] = useState<SavingStatus>('idle')
  const savedTimer = useRef<ReturnType<typeof setTimeout>>()

  useEffect(() => {
    if (!userId) return
    const s = annotationQueue(userId)
    const onPendingChange = (n: number) => {
      clearTimeout(savedTimer.current)
      if (n > 0) {
        setSavingStatus('saving')
      } else {
        setSavingStatus((prev) => (prev === 'saving' ? 'saved' : prev))
        savedTimer.current = setTimeout(() => setSavingStatus('idle'), 1200)
      }
    }
    s.listeners.add(onPendingChange)
    if (s.pending > 0) setSavingStatus('saving')

    const flush = () => void s.queue.flush().catch(() => {})
    const onHide = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    flush()
    window.addEventListener('online', flush)
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      s.listeners.delete(onPendingChange)
      window.removeEventListener('online', flush)
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onHide)
      clearTimeout(savedTimer.current)
    }
  }, [userId])

  const enqueue = useCallback(
    (change: Parameters<SaveQueue['enqueue']>[0]) => {
      if (!userId) return
      void annotationQueue(userId).queue.enqueue(change).catch(() => {})
    },
    [userId]
  )
  const create = useCallback((body: AnnotationCreateBody) => enqueue({ kind: 'create', body }), [enqueue])
  const update = useCallback((id: string, data: Record<string, unknown>) => enqueue({ kind: 'update', id, data }), [enqueue])
  const remove = useCallback((id: string) => enqueue({ kind: 'delete', id }), [enqueue])

  return { savingStatus, create, update, remove }
}

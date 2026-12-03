'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import dynamic from 'next/dynamic'
import { ArrowLeft, Loader2 } from 'lucide-react'
import WorkspaceShell from '@/components/workspace/WorkspaceShell'
import ErrorState from '@/components/workspace/ErrorState'
import { useAskContextLabel, useAskTopic } from '@/contexts/AskContext'
import { getSupabaseBrowserClient } from '@/lib/supabaseBrowserClient'
import { useWorkspaceUi } from '@/lib/i18n/workspaceStrings'
import type { WorkspaceAnnotation, WorkspaceDocument } from '@/lib/workspace/types'
import type { CreatableAnnotation } from '@/components/workspace/pdf/PdfViewer'
import { applyEffect, isEmptyStep, redoStep, remapStep, undoStep, type HistoryStep, type StepEffect } from '@/lib/workspace/annotationHistory'
import { applyPending, newAnnotationId, pendingAnnotationChanges, useAnnotationSaveQueue } from '@/lib/workspace/useAnnotationSaveQueue'

// react-pdf touches `window`/canvas at import time, so it can't run during
// SSR — loaded client-only, same pattern as any browser-only visualization
// elsewhere in the app (e.g. the react-three-fiber anatomy views).
const PdfViewer = dynamic(() => import('@/components/workspace/pdf/PdfViewer'), {
  ssr: false,
  loading: () => (
    <div className="flex items-center justify-center py-24 text-ink/55 dark:text-white/40">
      <Loader2 size={18} className="animate-spin" />
    </div>
  ),
})

export default function WorkspaceDocumentPage() {
  const params = useParams<{ id: string }>()
  const router = useRouter()
  const ui = useWorkspaceUi()
  const supabase = getSupabaseBrowserClient()

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [document, setDocument] = useState<WorkspaceDocument | null>(null)
  const [fileUrl, setFileUrl] = useState<string | null>(null)
  // ?page=<n> (a search result) opens that page; otherwise the last one read.
  const [pageFromUrl] = useState<number | null>(() => {
    if (typeof window === 'undefined') return null
    const n = Number(new URLSearchParams(window.location.search).get('page'))
    return Number.isInteger(n) && n >= 1 ? n : null
  })
  const [annotations, setAnnotations] = useState<WorkspaceAnnotation[]>([])
  const [bookmarks, setBookmarks] = useState<{ id: string; page_number: number }[]>([])
  const [userId, setUserId] = useState<string | null>(null)
  // Every change goes through the on-device save queue (see the notebook
  // page): shown at once with its final id, never lost offline.
  const saveQueue = useAnnotationSaveQueue(userId)
  const savingStatus = saveQueue.savingStatus

  // Ask PHYGO is now the global floating panel (GlobalAskLauncher) — this
  // just tells it what's currently open, so a question asked while reading
  // this document still gets the same "Studying X" context it used to,
  // without this page needing to render or manage the panel itself.
  useAskContextLabel(document ? `Studying "${document.name}" in PHYGO Workspace.` : null)
  // Its name is the topic for "Da studiare su PHYGO" in the Ask panel.
  useAskTopic(document?.name ?? null)

  // Undo/redo covers every annotation type (highlight, pen stroke, line,
  // shape) through the same generic create/delete calls — a single history,
  // kept in memory for this reading session (not persisted across reloads).
  const [undoStack, setUndoStack] = useState<HistoryStep[]>([])
  const [redoStack, setRedoStack] = useState<HistoryStep[]>([])

  const pageChangeTimeout = useRef<ReturnType<typeof setTimeout>>()

  // RACE-CONDITION FIX ("i libri mi dà errore... Cannot read properties of
  // null (reading 'sendWithPromise')" — WorkerTransport.getPage): this page
  // runs under React StrictMode (next.config.js), which deliberately
  // double-invokes effects in dev — mount → cleanup → mount again. The old
  // code had no guard against that: BOTH invocations called load(), each
  // fetching its OWN fresh signed URL and calling setFileUrl with it. If the
  // FIRST invocation's signed URL had already started loading in
  // <Document file={...}> (react-pdf begins fetching/parsing immediately)
  // by the time the SECOND invocation's setFileUrl landed, `file` changed
  // out from under the mounted <Document> — react-pdf destroys the
  // in-progress PDFDocumentProxy (nulling its internal worker transport) to
  // start loading the new URL, and any of the many concurrent getPage()
  // calls already in flight (main page + up to 31 thumbnail pages, see
  // PdfViewer.tsx) against the now-destroyed proxy throw exactly this error
  // when they try to message a transport that no longer exists.
  //
  // This was always a possible race, but a SMALL/fast-loading PDF usually
  // finishes its first load before the second invocation's URL arrives,
  // masking the bug — a HEAVY PDF takes long enough to fetch/parse that the
  // window where a second load() can swap `file` out from under it opens
  // much wider, which is exactly why this only showed up for "PDF pesanti".
  //
  // Fixed with the standard stale-effect guard: each load() call receives
  // an `isStale()` check tied to ITS OWN effect run, and skips every
  // setState call once its own run has been cleaned up — so only the LATEST
  // effect invocation's fetch (never the discarded StrictMode dry-run, and
  // never a stale one from fast in/out navigation) can ever set fileUrl.
  const load = useCallback(
    async (isStale: () => boolean) => {
      setLoading(true)
      setError(null)

      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (isStale()) return
      if (!user) {
        router.push('/login')
        return
      }
      setUserId(user.id)

      const [docRes, urlRes] = await Promise.all([
        fetch(`/api/workspace/documents/${params.id}`),
        fetch(`/api/workspace/documents/${params.id}/signed-url`),
      ])
      const docJson = await docRes.json()
      const urlJson = await urlRes.json()
      if (isStale()) return

      if (!docRes.ok) {
        setError(docJson.error || 'Document not found.')
        setLoading(false)
        return
      }
      if (!urlRes.ok) {
        setError(urlJson.error || 'Could not open this document.')
        setLoading(false)
        return
      }

      const [annRes, bmRes] = await Promise.all([
        fetch(`/api/workspace/annotations?targetType=document&targetId=${params.id}`),
        supabase
          .from('workspace_bookmarks')
          .select('id, page_number')
          .eq('owner_id', user.id)
          .eq('document_id', params.id),
      ])
      const annJson = await annRes.json()
      const pending = await pendingAnnotationChanges(user.id)
      if (isStale()) return

      setDocument(docJson.document)
      setFileUrl(urlJson.url)
      setAnnotations(applyPending(annRes.ok ? annJson.annotations : [], pending, { type: 'document', id: String(params.id) }))
      setBookmarks(bmRes.data || [])
      setLoading(false)

      // Mark as opened "now" — the read side of Continue Studying / Recent.
      fetch(`/api/workspace/documents/${params.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ touch_opened: true }),
      })
    },
    [params.id, router, supabase]
  )

  useEffect(() => {
    let stale = false
    load(() => stale)
    return () => {
      stale = true
      clearTimeout(pageChangeTimeout.current)
    }
  }, [load])

  const handlePageChange = (page: number, numPages: number) => {
    clearTimeout(pageChangeTimeout.current)
    pageChangeTimeout.current = setTimeout(() => {
      // Reading position only: no "Saving…" badge, which is for your annotations.
      const patch: Record<string, unknown> = { last_page: page }
      if (document && !document.page_count) patch.page_count = numPages
      fetch(`/api/workspace/documents/${params.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
    }, 600)
  }

  // Annotations get their final id on the device (a UUID), so they show at
  // once and never need swapping for a server id; the save queue sends them.
  const newRow = (pageNumber: number, annotation: CreatableAnnotation): WorkspaceAnnotation => {
    const now = new Date().toISOString()
    return {
      id: newAnnotationId(),
      owner_id: '',
      target_type: 'document',
      target_id: String(params.id),
      page_number: pageNumber,
      type: annotation.type,
      data: annotation.data,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    }
  }

  const queueCreate = (row: WorkspaceAnnotation) =>
    saveQueue.create({ id: row.id, target_type: 'document', target_id: String(params.id), page_number: row.page_number, type: row.type, data: row.data as Record<string, unknown> })

  const pushStep = (step: HistoryStep) => {
    if (isEmptyStep(step)) return
    setUndoStack((prev) => [...prev, step])
    setRedoStack([]) // a fresh action invalidates whatever could have been redone
  }

  const handleCreateAnnotation = async (pageNumber: number, annotation: CreatableAnnotation) => {
    const row = newRow(pageNumber, annotation)
    setAnnotations((prev) => [...prev, row])
    pushStep({ added: [row], removed: [], changed: [] })
    queueCreate(row)
  }

  // Partial-data update path — used by the Text tool for editing a note's
  // body and for dragging a note to a new position. Merges into the
  // existing `data` object for an instant optimistic update.
  const handleUpdateAnnotation = async (id: string, data: Record<string, unknown>) => {
    const merged = { ...(annotations.find((a) => a.id === id)?.data || {}), ...data }
    setAnnotations((prev) => prev.map((a) => (a.id === id ? { ...a, data: { ...a.data, ...data } } : a)))
    saveQueue.update(id, merged)
  }

  const handleDeleteAnnotation = async (id: string) => {
    setAnnotations((prev) => prev.filter((a) => a.id !== id))
    saveQueue.remove(id)
  }

  /** One gesture that removes some annotations and adds others (an eraser
   *  pass, a lasso delete or duplicate), undone as one step. Returns the new
   *  rows' ids. */
  const handleReplaceAnnotations = (pageNumber: number, removeIds: string[], add: CreatableAnnotation[]): string[] => {
    const removed = annotations.filter((a) => removeIds.includes(a.id))
    const added = add.map((a) => newRow(pageNumber, a))
    const gone = new Set(removed.map((r) => r.id))
    setAnnotations((prev) => [...prev.filter((a) => !gone.has(a.id)), ...added])
    pushStep({ added, removed, changed: [] })
    removed.forEach((r) => saveQueue.remove(r.id))
    added.forEach(queueCreate)
    return added.map((r) => r.id)
  }

  /** A lasso move: new data for each moved annotation, undone as one step. */
  const handleMoveAnnotations = (updates: Array<{ id: string; data: WorkspaceAnnotation['data'] }>) => {
    const byId = new Map(annotations.map((a) => [a.id, a]))
    const changed = updates.filter((u) => byId.has(u.id)).map((u) => ({ id: u.id, before: byId.get(u.id)!.data, after: u.data }))
    if (!changed.length) return
    setAnnotations((prev) => applyEffect(prev, { remove: [], create: [], update: changed.map((c) => ({ id: c.id, data: c.after })) }))
    pushStep({ added: [], removed: [], changed })
    changed.forEach((c) => saveQueue.update(c.id, c.after as Record<string, unknown>))
  }

  const runEffect = (effect: StepEffect) => {
    setAnnotations((prev) => applyEffect(prev, effect))
    effect.remove.forEach((id) => saveQueue.remove(id))
    effect.create.forEach(queueCreate)
    effect.update.forEach((u) => saveQueue.update(u.id, u.data as Record<string, unknown>))
  }

  const handleUndo = async () => {
    if (undoStack.length === 0) return
    const effect = undoStep(undoStack[undoStack.length - 1], newAnnotationId)
    setUndoStack((prev) => prev.slice(0, -1).map((s) => remapStep(s, effect.idMap)))
    setRedoStack((prev) => [...prev.map((s) => remapStep(s, effect.idMap)), effect.step])
    runEffect(effect)
  }

  const handleRedo = async () => {
    if (redoStack.length === 0) return
    const effect = redoStep(redoStack[redoStack.length - 1], newAnnotationId)
    setRedoStack((prev) => prev.slice(0, -1).map((s) => remapStep(s, effect.idMap)))
    setUndoStack((prev) => [...prev.map((s) => remapStep(s, effect.idMap)), effect.step])
    runEffect(effect)
  }

  const handleToggleBookmark = async (pageNumber: number) => {
    const existing = bookmarks.find((b) => b.page_number === pageNumber)
    if (existing) {
      setBookmarks((prev) => prev.filter((b) => b.id !== existing.id))
      await supabase.from('workspace_bookmarks').delete().eq('id', existing.id)
    } else {
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user || !document) return
      const { data } = await supabase
        .from('workspace_bookmarks')
        .insert({ owner_id: user.id, document_id: document.id, page_number: pageNumber })
        .select('id, page_number')
        .single()
      if (data) setBookmarks((prev) => [...prev, data])
    }
  }

  if (loading) {
    return (
      <WorkspaceShell fullscreen>
        <div className="flex flex-1 items-center justify-center text-ink/55 dark:text-white/40">
          <Loader2 size={18} className="animate-spin" />
        </div>
      </WorkspaceShell>
    )
  }

  if (error || !document || !fileUrl) {
    return (
      <WorkspaceShell fullscreen>
        <div className="flex flex-1 items-center justify-center p-6">
          <ErrorState
            message={error || 'Something went wrong while opening this document.'}
            onRetry={() => load(() => false)}
          />
        </div>
      </WorkspaceShell>
    )
  }

  // FULLSCREEN READING MODE (see WorkspaceShell.tsx): the back button + title
  // that used to sit above the reader, inside the normal Navbar+sidebar
  // column, are now a slim header bar INSIDE the fullscreen container
  // itself — the only chrome left above the document — with PdfViewer
  // filling every remaining pixel below it.
  return (
    <WorkspaceShell fullscreen>
      <div className="flex items-center gap-3 border-b border-black/[0.09] dark:border-white/10 px-3 sm:px-4 py-2.5 shrink-0">
        <button
          onClick={() => router.push(document.folder_id ? `/dashboard/workspace/folder/${document.folder_id}` : '/dashboard/workspace')}
          aria-label={ui.nav.workspace}
          title={ui.nav.workspace}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink/60 dark:text-white/50 hover:bg-ink/5 dark:hover:bg-white/10 transition-colors"
        >
          <ArrowLeft size={16} />
        </button>
        <h1 className="font-display text-sm sm:text-base font-semibold tracking-tight text-ink dark:text-white truncate">
          {document.name}
        </h1>
      </div>

      <div className="flex-1 min-h-0">
        <PdfViewer
          fileUrl={fileUrl}
          initialPage={pageFromUrl ?? (document.last_page || 1)}
          annotations={annotations}
          bookmarkedPages={new Set(bookmarks.map((b) => b.page_number))}
          onPageChange={handlePageChange}
          onCreateAnnotation={handleCreateAnnotation}
          onUpdateAnnotation={handleUpdateAnnotation}
          onDeleteAnnotation={handleDeleteAnnotation}
          onReplaceAnnotations={handleReplaceAnnotations}
          onMoveAnnotations={handleMoveAnnotations}
          onToggleBookmark={handleToggleBookmark}
          savingStatus={savingStatus}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          onUndo={handleUndo}
          onRedo={handleRedo}
        />
      </div>
    </WorkspaceShell>
  )
}

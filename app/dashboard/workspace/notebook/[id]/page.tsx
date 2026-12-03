'use client'

import type { Flashcard } from '@/lib/workspace/flashcards'
import type { LectureRecording } from '@/lib/workspace/lectureRecording'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { ArrowLeft, Loader2 } from 'lucide-react'
import WorkspaceShell from '@/components/workspace/WorkspaceShell'
import ErrorState from '@/components/workspace/ErrorState'
import NotebookPageView, { type NotebookCreatableAnnotation } from '@/components/workspace/notebook/NotebookPageView'
import type { NewPageOptions } from '@/components/workspace/notebook/NewPageMenu'
import { getSupabaseBrowserClient } from '@/lib/supabaseBrowserClient'
import { useWorkspaceUi } from '@/lib/i18n/workspaceStrings'
import { useAskContextLabel } from '@/contexts/AskContext'
import { useLanguage } from '@/contexts/LanguageContext'
import { signedUrlFor } from '@/lib/workspace/signedUrl'
import { applyPending, newAnnotationId, pendingAnnotationChanges, useAnnotationSaveQueue } from '@/lib/workspace/useAnnotationSaveQueue'
import { applyEffect, isEmptyStep, redoStep, remapStep, undoStep, type HistoryStep, type StepEffect } from '@/lib/workspace/annotationHistory'
import type {
  NotebookPageBackground,
  NotebookPageContent,
  NotebookPageFormat,
  NotebookPageTemplate,
  TextAnnotationData,
  WorkspaceAnnotation,
  WorkspaceNotebook,
  WorkspaceNotebookPage,
} from '@/lib/workspace/types'

export default function WorkspaceNotebookPageRoute() {
  const params = useParams<{ id: string }>()
  const router = useRouter()
  const ui = useWorkspaceUi()
  const supabase = getSupabaseBrowserClient()

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notebook, setNotebook] = useState<WorkspaceNotebook | null>(null)
  const [pages, setPages] = useState<WorkspaceNotebookPage[]>([])
  const [pageIndex, setPageIndex] = useState(0)
  const [annotations, setAnnotations] = useState<WorkspaceAnnotation[]>([])
  const [pageLoading, setPageLoading] = useState(false)
  const [userId, setUserId] = useState<string | null>(null)
  // Every change goes through the on-device save queue: shown at once with
  // its final id, kept on the iPad until the server confirms it, so going
  // offline or closing Safari mid-save loses nothing.
  const saveQueue = useAnnotationSaveQueue(userId)
  const savingStatus = saveQueue.savingStatus

  // Undo/redo: one step per gesture (a stroke, an eraser pass, a lasso
  // move, delete or duplicate) — see lib/workspace/annotationHistory.ts.
  const [undoStack, setUndoStack] = useState<HistoryStep[]>([])
  const [redoStack, setRedoStack] = useState<HistoryStep[]>([])

  const lastPageTouch = useRef<ReturnType<typeof setTimeout>>()

  const currentPage = pages[pageIndex] as WorkspaceNotebookPage | undefined

  // Tells the global Ask PHYGO panel what's open, same as the PDF document
  // page does — so a question asked while writing in a notebook still gets
  // useful context, even though this page never rendered its own Ask panel.
  useAskContextLabel(
    notebook ? `Writing in the "${notebook.name}" notebook (page ${pageIndex + 1}) in PHYGO Workspace.` : null
  )

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)

    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) {
      router.push('/login')
      return
    }
    setUserId(user.id)

    const res = await fetch(`/api/workspace/notebooks/${params.id}`)
    const json = await res.json()
    if (!res.ok) {
      setError(json.error || 'Notebook not found.')
      setLoading(false)
      return
    }

    const loadedNotebook: WorkspaceNotebook = json.notebook
    const loadedPages: WorkspaceNotebookPage[] = json.pages || []
    setNotebook(loadedNotebook)
    setPages(loadedPages)

    // ?page=<page id> (a search result) opens that page; otherwise the last one read.
    const wanted = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('page') : null
    const wantedIndex = wanted ? loadedPages.findIndex((p) => p.id === wanted) : -1
    const initialIndex = wantedIndex >= 0 ? wantedIndex : Math.max(0, loadedPages.findIndex((p) => p.id === loadedNotebook.last_page_id))
    setPageIndex(initialIndex === -1 ? 0 : initialIndex)
    setLoading(false)

    fetch(`/api/workspace/notebooks/${params.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ touch_opened: true }),
    })
  }, [params.id, router, supabase])

  useEffect(() => {
    load()
  }, [load])

  // Annotations are loaded per page (a notebook page's id IS the target_id
  // — unlike a PDF document, there's no shared parent id + page_number to
  // fetch once for every page at once), and undo/redo is scoped to whatever
  // page is on screen.
  //
  // Turning pages must be instant (swiping back and forth like a book), so
  // every page seen or next to the current one is kept in memory: a page
  // turn shows it at once, then quietly checks the server for changes made
  // elsewhere. Only a page never loaded shows the spinner.
  const pageCache = useRef(new Map<string, WorkspaceAnnotation[]>())
  const switchedFrom = useRef<WorkspaceAnnotation[] | null>(null)
  const leftPage = useRef<WorkspaceNotebookPage | null>(null)
  const loadPageAnnotations = useCallback(
    async (pageId: string): Promise<{ list: WorkspaceAnnotation[]; fromServer: boolean }> => {
      const [server, pending] = await Promise.all([
        fetch(`/api/workspace/annotations?targetType=notebook_page&targetId=${pageId}`)
          .then(async (res) => (res.ok ? ((await res.json()).annotations as WorkspaceAnnotation[]) || [] : null))
          .catch(() => null), // offline
        userId ? pendingAnnotationChanges(userId) : Promise.resolve([]),
      ])
      // Strokes still waiting on this device (written offline or just
      // before a reload) are laid over what the server has — and still show
      // when the server can't be reached.
      return { list: applyPending(server || [], pending, { type: 'notebook_page', id: pageId }), fromServer: !!server }
    },
    [userId]
  )

  useEffect(() => {
    if (!currentPage) return
    setUndoStack([])
    setRedoStack([])
    const pageId = currentPage.id
    const cached = pageCache.current.get(pageId)
    // What is on screen now belongs to the previous page: never cache it
    // under this one (see the effect below).
    switchedFrom.current = annotations
    // Leaving a page: make its new writing searchable now.
    const left = leftPage.current
    if (left && left.id !== pageId && annotations.length && annotations.every((a) => a.target_id === left.id)) indexInk(left, annotations)
    leftPage.current = currentPage
    // Cleared (or swapped for the cached copy) synchronously — otherwise the
    // new page renders for a moment with the PREVIOUS page's annotations.
    setAnnotations(cached ?? [])
    setPageLoading(!cached)
    let stale = false // page changed before this response arrived
    loadPageAnnotations(pageId)
      .then(({ list: loaded }) => {
        if (stale) return
        // Keep anything written while the page was loading instead of
        // wiping it from view.
        setAnnotations((prev) => [...loaded, ...prev.filter((a) => a.target_id === pageId && !loaded.some((l) => l.id === a.id))])
      })
      .catch(() => {})
      .finally(() => {
        if (stale) return
        setPageLoading(false)
        // Ready the pages either side, so the next swipe is instant too.
        for (const p of [pages[pageIndex - 1], pages[pageIndex + 1]]) {
          if (!p || pageCache.current.has(p.id)) continue
          loadPageAnnotations(p.id)
            .then(({ list, fromServer }) => {
              if (fromServer && !pageCache.current.has(p.id)) pageCache.current.set(p.id, list)
            })
            .catch(() => {})
          const bg = (p.content as NotebookPageContent | null)?.background
          if (bg?.storageKey)
            signedUrlFor(bg.storageKey).then((u) => {
              if (u) new Image().src = u // the photo of a photo page, decoded ahead
            })
        }
      })
    return () => {
      stale = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPage?.id, userId])

  // Handwriting search (GoodNotes-style): when a page's ink changed, a
  // picture of it is read as text and kept on the page, where the Workspace
  // search finds it. Sent a few seconds after the writing stops, or when the
  // student leaves the page; only pages whose ink changed.
  const { lang } = useLanguage()
  const inkSent = useRef(new Map<string, string>()) // page id -> ink hash sent
  const indexInk = useCallback(
    async (page: WorkspaceNotebookPage, list: WorkspaceAnnotation[]) => {
      const { inkHash, renderInkPng } = await import('@/lib/workspace/exportNotebookPdf')
      const hash = inkHash(list)
      const stored = ((page.content as Record<string, unknown>)?.inkText as { hash?: string } | undefined)?.hash
      if (hash === stored || inkSent.current.get(page.id) === hash) return
      if (!stored && hash.startsWith('v1-0-')) return // never had ink, still none
      inkSent.current.set(page.id, hash)
      const image = renderInkPng(page, list)
      const res = await fetch(`/api/workspace/notebooks/${params.id}/pages/${page.id}/ink-text`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hash, image: image ?? undefined, language: lang }),
      }).catch(() => null)
      const json = res?.ok ? await res.json().catch(() => null) : null
      if (!json) {
        inkSent.current.delete(page.id) // try again next time
        return
      }
      setPages((prev) => prev.map((p) => (p.id === page.id ? { ...p, content: { ...p.content, inkText: { text: json.text, hash } } } : p)))
    },
    [params.id, lang]
  )
  useEffect(() => {
    if (!currentPage || pageLoading) return
    if (annotations.some((a) => a.target_id !== currentPage.id)) return
    const page = currentPage
    const list = annotations
    const t = window.setTimeout(() => indexInk(page, list), 6000)
    return () => window.clearTimeout(t)
  }, [annotations, currentPage, pageLoading, indexInk])

  // The current page's annotations, as they change, are its cached copy.
  useEffect(() => {
    if (!currentPage || annotations === switchedFrom.current) return
    if (annotations.some((a) => a.target_id !== currentPage.id)) return
    if (pageLoading && annotations.length === 0) return
    pageCache.current.set(currentPage.id, annotations)
  }, [annotations, currentPage, pageLoading])

  useEffect(() => {
    if (!currentPage || !notebook) return
    clearTimeout(lastPageTouch.current)
    lastPageTouch.current = setTimeout(() => {
      fetch(`/api/workspace/notebooks/${params.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ last_page_id: currentPage.id }),
      })
    }, 600)
    return () => clearTimeout(lastPageTouch.current)
  }, [currentPage?.id, notebook, params.id])

  // Strokes get their final id on the device (a UUID), so they show at once
  // and never need swapping for a server id; the save queue sends them.
  const newRow = (annotation: NotebookCreatableAnnotation, pageId: string): WorkspaceAnnotation => {
    const now = new Date().toISOString()
    return {
      id: newAnnotationId(),
      owner_id: '',
      target_type: 'notebook_page',
      target_id: pageId,
      page_number: null,
      type: annotation.type,
      data: annotation.data,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    }
  }

  const queueCreate = (row: WorkspaceAnnotation) =>
    saveQueue.create({ id: row.id, target_type: 'notebook_page', target_id: row.target_id, type: row.type, data: row.data as Record<string, unknown> })

  const pushStep = (step: HistoryStep) => {
    if (isEmptyStep(step)) return
    setUndoStack((prev) => [...prev, step])
    setRedoStack([])
  }

  const handleCreateAnnotation = async (annotation: NotebookCreatableAnnotation) => {
    if (!currentPage) return
    const row = newRow(annotation, currentPage.id)
    setAnnotations((prev) => [...prev, row])
    pushStep({ added: [row], removed: [], changed: [] })
    queueCreate(row)
  }

  // Not part of undo: text and image edits (typing, dragging a box) save as
  // they go, as before.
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
  const handleReplaceAnnotations = (removeIds: string[], add: NotebookCreatableAnnotation[]): string[] => {
    if (!currentPage) return []
    const removed = annotations.filter((a) => removeIds.includes(a.id))
    const added = add.map((a) => newRow(a, currentPage.id))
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

  const handleChangePageSettings = async (patch: { template?: NotebookPageTemplate; format?: NotebookPageFormat; paperColor?: string; bookmarked?: boolean }) => {
    if (!currentPage) return
    setPages((prev) =>
      prev.map((p) =>
        p.id === currentPage.id
          ? {
              ...p,
              template: patch.template ?? p.template,
              content: {
                ...p.content,
                ...(patch.format ? { format: patch.format } : {}),
                ...(patch.paperColor ? { paperColor: patch.paperColor } : {}),
                ...(patch.bookmarked !== undefined ? { bookmarked: patch.bookmarked || undefined } : {}),
              },
            }
          : p
      )
    )
    await fetch(`/api/workspace/notebooks/${params.id}/pages/${currentPage.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ template: patch.template, format: patch.format, paper_color: patch.paperColor, bookmarked: patch.bookmarked }),
    })
  }

  // Add/duplicate/delete all re-fetch the notebook afterward rather than
  // reconciling position shifts client-side — the pages list per notebook
  // is realistically dozens of rows, not worth the bug surface of hand
  // rolling that logic in two places (server + client).
  // New page with the chosen format, template and paper (see NewPageMenu);
  // "page from a photo" makes the uploaded photo the page itself.
  const handleAddPage = async (opts: NewPageOptions, background?: NotebookPageBackground): Promise<boolean> => {
    if (!currentPage) return false
    const res = await fetch(`/api/workspace/notebooks/${params.id}/pages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ after_position: currentPage.position, template: opts.template, format: opts.format, paper_color: opts.paperColor, ...(background ? { background } : {}) }),
    }).catch(() => null)
    if (!res?.ok) return false
    const json = await res.json()
    const pagesRes = await fetch(`/api/workspace/notebooks/${params.id}`)
    const pagesJson = await pagesRes.json()
    const freshPages: WorkspaceNotebookPage[] = pagesJson.pages || []
    setPages(freshPages)
    setPageIndex(Math.max(0, freshPages.findIndex((p) => p.id === json.page.id)))
    return true
  }

  const handleDuplicatePage = async () => {
    if (!currentPage) return
    const res = await fetch(`/api/workspace/notebooks/${params.id}/pages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ duplicate_from_page_id: currentPage.id }),
    })
    const json = await res.json()
    if (!res.ok) return
    const pagesRes = await fetch(`/api/workspace/notebooks/${params.id}`)
    const pagesJson = await pagesRes.json()
    const freshPages: WorkspaceNotebookPage[] = pagesJson.pages || []
    setPages(freshPages)
    setPageIndex(Math.max(0, freshPages.findIndex((p) => p.id === json.page.id)))
  }

  // Thumbnails panel: drag to reorder. Shown at once, then saved; if saving
  // fails the order is read back from the server.
  const handleReorderPages = async (order: string[]) => {
    const byId = new Map(pages.map((p) => [p.id, p]))
    if (order.length !== pages.length || !order.every((id) => byId.has(id))) return
    const openId = currentPage?.id
    setPages(order.map((id, position) => ({ ...byId.get(id)!, position })))
    if (openId) setPageIndex(order.indexOf(openId))
    const res = await fetch(`/api/workspace/notebooks/${params.id}/pages`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ order }),
    }).catch(() => null)
    if (res?.ok) return
    const fresh = await fetch(`/api/workspace/notebooks/${params.id}`).then((r) => r.json()).catch(() => null)
    const freshPages: WorkspaceNotebookPage[] = fresh?.pages || []
    if (!freshPages.length) return
    setPages(freshPages)
    if (openId) setPageIndex(Math.max(0, freshPages.findIndex((p) => p.id === openId)))
  }

  // Any page's annotations: the one on screen, else cached, else loaded.
  const annotationsOf = async (pageId: string) =>
    pageId === currentPage?.id ? annotations : pageCache.current.get(pageId) ?? (await loadPageAnnotations(pageId)).list

  // The whole notebook as a PDF (drawn on the device, see exportNotebookPdf).
  const handleExportPdf = async (onProgress: (done: number, total: number) => void) => {
    if (!notebook) return
    const { exportNotebookPdf } = await import('@/lib/workspace/exportNotebookPdf')
    const blob = await exportNotebookPdf(
      pages,
      annotationsOf,
      onProgress,
      { cue: ui.notebook.cornellCue, notes: ui.notebook.cornellNotes, summary: ui.notebook.cornellSummary }
    )
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${notebook.name.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'notebook'}.pdf`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  const handleFlashcardsChange = useCallback((pageId: string, update: (list: Flashcard[]) => Flashcard[]) => {
    setPages((prev) =>
      prev.map((p) => (p.id === pageId ? { ...p, content: { ...p.content, flashcards: update(((p.content as { flashcards?: Flashcard[] }).flashcards) || []) } } : p))
    )
  }, [])

  const handleRecordingsChange = useCallback((pageId: string, update: (list: LectureRecording[]) => LectureRecording[]) => {
    setPages((prev) =>
      prev.map((p) => (p.id === pageId ? { ...p, content: { ...p.content, recordings: update(((p.content as { recordings?: LectureRecording[] }).recordings) || []) } } : p))
    )
  }, [])

  const handleDeletePage = async () => {
    if (!currentPage || pages.length <= 1) return
    const deletingIndex = pageIndex
    const res = await fetch(`/api/workspace/notebooks/${params.id}/pages/${currentPage.id}`, { method: 'DELETE' })
    if (!res.ok) return
    const pagesRes = await fetch(`/api/workspace/notebooks/${params.id}`)
    const pagesJson = await pagesRes.json()
    const freshPages: WorkspaceNotebookPage[] = pagesJson.pages || []
    setPages(freshPages)
    setPageIndex(Math.min(deletingIndex, freshPages.length - 1))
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

  if (error || !notebook || !currentPage) {
    return (
      <WorkspaceShell fullscreen>
        <div className="flex flex-1 items-center justify-center p-6">
          <ErrorState message={error || 'Something went wrong while opening this notebook.'} onRetry={load} />
        </div>
      </WorkspaceShell>
    )
  }

  // FULLSCREEN READING/WRITING MODE — see WorkspaceShell.tsx and the mirror
  // of this same change in the document page. The back button + title move
  // into a slim header bar inside the fullscreen container itself, and
  // NotebookPageView fills every remaining pixel below it.
  return (
    <WorkspaceShell fullscreen>
      <div className="flex items-center gap-3 border-b border-black/[0.09] dark:border-white/10 px-3 sm:px-4 py-2.5 shrink-0">
        <button
          onClick={() => router.push(notebook.folder_id ? `/dashboard/workspace/folder/${notebook.folder_id}` : '/dashboard/workspace')}
          aria-label={ui.nav.workspace}
          title={ui.nav.workspace}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink/60 dark:text-white/50 hover:bg-ink/5 dark:hover:bg-white/10 transition-colors"
        >
          <ArrowLeft size={16} />
        </button>
        <h1 className="font-display text-sm sm:text-base font-semibold tracking-tight text-ink dark:text-white truncate">
          {notebook.name}
        </h1>
      </div>

      {/* The page view stays mounted while a page's annotations load, so the
          chosen tool, colour and thickness survive page turns (it used to
          unmount and reset to defaults on every page change). */}
      <div className="relative flex-1 min-h-0">
        {pageLoading && (
          <div className="pointer-events-none absolute left-1/2 top-24 z-30 -translate-x-1/2 rounded-full bg-white/90 dark:bg-[#171821]/90 p-2 text-ink/55 dark:text-white/40 shadow-soft">
            <Loader2 size={18} className="animate-spin" />
          </div>
        )}
        {(
          <NotebookPageView
            page={currentPage}
            pageIndex={pageIndex}
            pageCount={pages.length}
            annotations={annotations}
            onCreateAnnotation={handleCreateAnnotation}
            onUpdateAnnotation={handleUpdateAnnotation}
            onDeleteAnnotation={handleDeleteAnnotation}
            onReplaceAnnotations={handleReplaceAnnotations}
            onMoveAnnotations={handleMoveAnnotations}
            onChangePageSettings={handleChangePageSettings}
            savingStatus={savingStatus}
            canUndo={undoStack.length > 0}
            canRedo={redoStack.length > 0}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onPrevPage={() => setPageIndex((i) => Math.max(0, i - 1))}
            onNextPage={() => setPageIndex((i) => Math.min(pages.length - 1, i + 1))}
            onAddPage={handleAddPage}
            onDuplicatePage={handleDuplicatePage}
            onExportPdf={handleExportPdf}
            onDeletePage={handleDeletePage}
            notebookId={notebook.id}
            pages={pages}
            onGoToPage={(id) => setPageIndex(Math.max(0, pages.findIndex((p) => p.id === id)))}
            onReorderPages={handleReorderPages}
            onRecordingsChange={handleRecordingsChange}
            onFlashcardsChange={handleFlashcardsChange}
            annotationsOf={annotationsOf}
          />
        )}
      </div>
    </WorkspaceShell>
  )
}

'use client'

// Review the notebook's flashcards (see lib/workspace/flashcards.ts): the
// question area of the page first, "Show answer", then "Again" or "I knew
// it". Cards due today come first; "Again" brings the card back at the end of
// this session. Pages are drawn as in the PDF export, then cropped.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowRight, Check, GraduationCap, Loader2, RotateCcw, Trash2, X } from 'lucide-react'
import { useWorkspaceUi } from '@/lib/i18n/workspaceStrings'
import { CORNELL_A, CORNELL_Q, cornellCardId, isDue, reviewed, type CardArea, type Flashcard } from '@/lib/workspace/flashcards'
import type { WorkspaceAnnotation, WorkspaceNotebookPage, StrokeData } from '@/lib/workspace/types'

type Card = Flashcard & { pageId: string; cornell?: boolean }

/** Every card of the notebook: the ones made with the lasso, and one per Cornell page. */
export function notebookCards(pages: WorkspaceNotebookPage[]): Card[] {
  const out: Card[] = []
  for (const p of pages) {
    const list = ((p.content as { flashcards?: Flashcard[] })?.flashcards || []) as Flashcard[]
    for (const c of list) if (!c.id.startsWith('cornell-')) out.push({ ...c, pageId: p.id })
    if (p.template === 'cornell') {
      const state = list.find((c) => c.id === cornellCardId(p.id))
      out.push({ id: cornellCardId(p.id), q: CORNELL_Q, a: CORNELL_A, box: state?.box, due: state?.due, pageId: p.id, cornell: true })
    }
  }
  return out
}

const inkIn = (list: WorkspaceAnnotation[], a: CardArea) =>
  list.some(
    (x) =>
      !x.deleted_at &&
      x.type === 'stroke' &&
      (x.data as StrokeData).tool !== 'eraser' &&
      (x.data as StrokeData).points.some(([px, py]) => px >= a.x && px <= a.x + a.w && py >= a.y && py <= a.y + a.h)
  )

function crop(img: HTMLImageElement, a: CardArea): string {
  const W = img.naturalWidth
  const H = img.naturalHeight
  const sx = Math.max(0, a.x * W)
  const sy = Math.max(0, a.y * H)
  const sw = Math.min(W - sx, a.w * W)
  const sh = Math.min(H - sy, a.h * H)
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(sw))
  c.height = Math.max(1, Math.round(sh))
  c.getContext('2d')!.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.9)
}

export default function FlashcardReview({
  notebookId,
  pages,
  annotationsOf,
  onClose,
  onFlashcardsChange,
  onGoToPage,
}: {
  notebookId: string
  pages: WorkspaceNotebookPage[]
  annotationsOf: (pageId: string) => Promise<WorkspaceAnnotation[]>
  onClose: () => void
  onFlashcardsChange: (pageId: string, update: (list: Flashcard[]) => Flashcard[]) => void
  onGoToPage: (pageId: string) => void
}) {
  const ui = useWorkspaceUi()
  const t = ui.cards
  const all = useMemo(() => notebookCards(pages), [pages])
  const [images, setImages] = useState<Map<string, HTMLImageElement> | null>(null)
  const [usable, setUsable] = useState<Card[]>([])
  const [queue, setQueue] = useState<string[] | null>(null)
  const [shown, setShown] = useState(false)
  const [done, setDone] = useState(0)
  const [confirmDelete, setConfirmDelete] = useState(false)

  // Draw the pages that hold cards (once), keep the Cornell ones with writing on both sides.
  useEffect(() => {
    let live = true
    ;(async () => {
      const { renderNotebookPage } = await import('@/lib/workspace/exportNotebookPdf')
      const labels = { cue: ui.notebook.cornellCue, notes: ui.notebook.cornellNotes, summary: ui.notebook.cornellSummary }
      const map = new Map<string, HTMLImageElement>()
      const ok: Card[] = []
      for (const pageId of Array.from(new Set(all.map((c) => c.pageId)))) {
        const page = pages.find((p) => p.id === pageId)
        if (!page) continue
        const list = await annotationsOf(pageId).catch(() => [] as WorkspaceAnnotation[])
        const cards = all.filter((c) => c.pageId === pageId && (!c.cornell || (inkIn(list, CORNELL_Q) && inkIn(list, CORNELL_A))))
        if (!cards.length) continue
        const { jpeg } = await renderNotebookPage(page, list, labels)
        const img = new Image()
        img.src = jpeg
        await img.decode().catch(() => {})
        map.set(pageId, img)
        ok.push(...cards)
      }
      if (!live) return
      setImages(map)
      setUsable(ok)
      const due = ok.filter((c) => isDue(c)).map((c) => c.id)
      setQueue(due)
    })()
    return () => {
      live = false
    }
    // Drawn once per opening; reviews update `pages` meanwhile.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const current = queue?.length ? usable.find((c) => c.id === queue[0]) : null
  const pictures = useMemo(() => {
    const img = current && images?.get(current.pageId)
    return img && current ? { q: crop(img, current.q), a: crop(img, current.a) } : null
  }, [current, images])

  const answer = useCallback(
    async (knew: boolean) => {
      if (!current || !queue) return
      const next = reviewed(current, knew)
      const body = current.cornell ? { id: current.id, ...next, q: current.q, a: current.a } : { id: current.id, ...next }
      fetch(`/api/workspace/notebooks/${notebookId}/pages/${current.pageId}/flashcards`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }).catch(() => {})
      onFlashcardsChange(current.pageId, (list) =>
        list.some((c) => c.id === current.id) ? list.map((c) => (c.id === current.id ? { ...c, ...next } : c)) : [...list, { id: current.id, q: current.q, a: current.a, ...next }]
      )
      setUsable((u) => u.map((c) => (c.id === current.id ? { ...c, ...next } : c)))
      setQueue((q) => (q ? [...q.slice(1), ...(knew ? [] : [current.id])] : q))
      setDone((n) => n + 1)
      setShown(false)
    },
    [current, queue, notebookId, onFlashcardsChange]
  )

  const remove = async () => {
    if (!current || current.cornell) return
    const res = await fetch(`/api/workspace/notebooks/${notebookId}/pages/${current.pageId}/flashcards?id=${current.id}`, { method: 'DELETE' }).catch(() => null)
    if (!res?.ok) return
    onFlashcardsChange(current.pageId, (list) => list.filter((c) => c.id !== current.id))
    setUsable((u) => u.filter((c) => c.id !== current.id))
    setQueue((q) => (q ? q.filter((id) => id !== current.id) : q))
    setConfirmDelete(false)
    setShown(false)
  }

  const pageNo = (id: string) => pages.findIndex((p) => p.id === id) + 1

  return (
    <div role="dialog" aria-label={t.title} data-flashcard-review className="fixed inset-0 z-[90] flex flex-col bg-[#F7F7FB] dark:bg-[#0D0E14] text-ink dark:text-white">
      <div className="flex items-center justify-between gap-2 border-b border-black/[0.07] dark:border-white/10 px-4 py-3">
        <div className="flex items-center gap-2">
          <GraduationCap size={18} className="text-[#7C83FF]" />
          <p className="text-sm font-semibold">{t.title}</p>
          {queue && <span className="text-xs tabular-nums text-ink/50 dark:text-white/50" data-review-left>{t.left.replace('{n}', String(queue.length))}</span>}
        </div>
        <button type="button" onClick={onClose} aria-label={t.close} data-review-close className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-ink/5 dark:hover:bg-white/10">
          <X size={18} />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col items-center overflow-auto px-4 py-5">
        {!queue && (
          <p className="mt-16 flex items-center gap-2 text-sm text-ink/60 dark:text-white/60">
            <Loader2 size={16} className="animate-spin" /> {t.preparing}
          </p>
        )}
        {queue && !usable.length && (
          <div className="mt-12 max-w-md space-y-3 text-center text-sm text-ink/70 dark:text-white/70" data-review-empty>
            <p className="font-semibold">{t.noneTitle}</p>
            <p>{t.howTo}</p>
          </div>
        )}
        {queue && usable.length > 0 && !current && (
          <div className="mt-12 max-w-md space-y-4 text-center" data-review-done>
            <p className="text-base font-semibold">{done ? t.doneTitle.replace('{n}', String(done)) : t.nothingDue}</p>
            <button type="button" onClick={() => setQueue(usable.map((c) => c.id))} data-review-all className="inline-flex items-center gap-2 rounded-xl border border-black/10 dark:border-white/10 px-4 py-2 text-sm font-medium hover:bg-ink/5 dark:hover:bg-white/10">
              <RotateCcw size={15} /> {t.reviewAll.replace('{n}', String(usable.length))}
            </button>
          </div>
        )}
        {current && pictures && (
          <div className="w-full max-w-3xl space-y-3" data-review-card={current.id}>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-ink/50 dark:text-white/50">
              {t.question} · {t.pageN.replace('{n}', String(pageNo(current.pageId)))}
            </p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={pictures.q} alt={t.question} data-review-question className="mx-auto max-h-[38vh] w-auto max-w-full rounded-xl border border-black/10 dark:border-white/10 bg-white shadow-soft" />
            {shown ? (
              <>
                <p className="pt-2 text-[11px] font-semibold uppercase tracking-wide text-ink/50 dark:text-white/50">{t.answer}</p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={pictures.a} alt={t.answer} data-review-answer className="mx-auto max-h-[38vh] w-auto max-w-full rounded-xl border border-black/10 dark:border-white/10 bg-white shadow-soft" />
              </>
            ) : (
              <button type="button" onClick={() => setShown(true)} data-review-show className="flex h-24 w-full items-center justify-center rounded-xl border-2 border-dashed border-[#7C83FF]/40 text-sm font-semibold text-[#7C83FF] hover:bg-[#7C83FF]/5">
                {t.showAnswer}
              </button>
            )}
          </div>
        )}
      </div>

      {current && pictures && (
        <div className="border-t border-black/[0.07] dark:border-white/10 px-4 py-3">
          <div className="mx-auto flex max-w-3xl items-center gap-2">
            {shown ? (
              <>
                <button type="button" onClick={() => answer(false)} data-review-again className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-amber-500/15 text-sm font-semibold text-amber-700 dark:text-amber-300">
                  <RotateCcw size={16} /> {t.again}
                </button>
                <button type="button" onClick={() => answer(true)} data-review-knew className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 text-sm font-semibold text-white">
                  <Check size={16} /> {t.knew}
                </button>
              </>
            ) : (
              <p className="flex-1 text-xs text-ink/50 dark:text-white/50">{t.tryFirst}</p>
            )}
          </div>
          <div className="mx-auto mt-2 flex max-w-3xl items-center justify-between text-xs">
            <button type="button" onClick={() => (onGoToPage(current.pageId), onClose())} data-review-open-page className="flex items-center gap-1 text-ink/60 dark:text-white/60 hover:text-[#7C83FF]">
              {t.openPage} <ArrowRight size={12} />
            </button>
            {!current.cornell &&
              (confirmDelete ? (
                <button type="button" onClick={remove} data-review-delete-confirm className="rounded-lg bg-red-500 px-2 py-1 font-semibold text-white">
                  {t.confirmDelete}
                </button>
              ) : (
                <button type="button" onClick={() => setConfirmDelete(true)} data-review-delete className="flex items-center gap-1 text-ink/50 dark:text-white/50 hover:text-red-500">
                  <Trash2 size={12} /> {t.delete}
                </button>
              ))}
          </div>
        </div>
      )}
    </div>
  )
}

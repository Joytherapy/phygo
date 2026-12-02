'use client'

// Page thumbnails for a notebook (GoodNotes-style page overview): every page
// as a small picture of its paper and ink, tap one to open it, drag one by
// its handle to move it. The order is saved once the page is dropped.
//
// The handle is the only part that drags (touch-action: none on it), so a
// finger anywhere else on the panel still scrolls the list on iPad.

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { GripVertical, X } from 'lucide-react'
import { useWorkspaceUi } from '@/lib/i18n/workspaceStrings'
import {
  NOTEBOOK_PAGE_FORMATS,
  type NotebookPageFormat,
  type ShapeAnnotationData,
  type StrokeData,
  type WorkspaceAnnotation,
  type WorkspaceNotebookPage,
} from '@/lib/workspace/types'

type Ink = { type: 'stroke' | 'shape'; data: StrokeData | ShapeAnnotationData }

const THUMB_W = 132
const PAPER_REF_W = 800 // ink widths are in on-screen px of a page about this wide

/** Moves `id` to the place of `overId` in `order`. */
export function movePage(order: string[], id: string, overId: string): string[] {
  const from = order.indexOf(id)
  const to = order.indexOf(overId)
  if (from < 0 || to < 0 || from === to) return order
  const next = order.slice()
  next.splice(from, 1)
  next.splice(to, 0, id)
  return next
}

function Thumb({ page, ink }: { page: WorkspaceNotebookPage; ink: Ink[] }) {
  const content = (page.content || {}) as { format?: NotebookPageFormat; paperColor?: string }
  const ratio = NOTEBOOK_PAGE_FORMATS[content.format || 'a4'].ratio
  const w = THUMB_W
  const h = Math.round(w / ratio)
  const k = w / PAPER_REF_W
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="block rounded-md" style={{ backgroundColor: content.paperColor || '#FFFFFF' }} aria-hidden>
      {ink.map((a, i) => {
        if (a.type === 'stroke') {
          const d = a.data as StrokeData
          if (!d.points?.length) return null
          const pts = d.points.map((p) => `${(p[0] * w).toFixed(1)},${(p[1] * h).toFixed(1)}`).join(' ')
          const marker = d.tool === 'highlighter'
          return (
            <polyline
              key={i}
              points={d.points.length === 1 ? `${pts} ${pts}` : pts}
              fill="none"
              stroke={d.color}
              strokeOpacity={marker ? 0.5 : 1}
              strokeWidth={Math.max(marker ? 2 : 0.6, d.width * k * (marker ? 1 : 1.3))}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )
        }
        const d = a.data as ShapeAnnotationData
        const common = { stroke: d.color, strokeWidth: Math.max(0.6, d.width * k), fill: 'none' }
        const x1 = d.x1 * w
        const y1 = d.y1 * h
        const x2 = d.x2 * w
        const y2 = d.y2 * h
        if (d.kind === 'line') return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} {...common} />
        if (d.kind === 'rect') return <rect key={i} x={Math.min(x1, x2)} y={Math.min(y1, y2)} width={Math.abs(x2 - x1)} height={Math.abs(y2 - y1)} {...common} />
        return <ellipse key={i} cx={(x1 + x2) / 2} cy={(y1 + y2) / 2} rx={Math.abs(x2 - x1) / 2} ry={Math.abs(y2 - y1) / 2} {...common} />
      })}
    </svg>
  )
}

export default function PageThumbnails({
  notebookId,
  pages,
  currentPageId,
  currentAnnotations,
  onSelect,
  onReorder,
  onClose,
}: {
  notebookId: string
  pages: WorkspaceNotebookPage[]
  currentPageId: string
  /** The open page's annotations as they are on screen (newer than the server's). */
  currentAnnotations: WorkspaceAnnotation[]
  onSelect: (pageId: string) => void
  onReorder: (order: string[]) => void
  onClose: () => void
}) {
  const ui = useWorkspaceUi()
  const [ink, setInk] = useState<Record<string, Ink[]>>({})
  const [order, setOrder] = useState<string[]>(() => pages.map((p) => p.id))
  const [dragging, setDragging] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ id: string; pointerId: number; start: string[] } | null>(null)
  const orderRef = useRef(order)
  orderRef.current = order

  // Follow page changes made elsewhere (add, duplicate, delete), except mid-drag.
  const pageKey = pages.map((p) => p.id).join(',')
  useEffect(() => {
    if (!dragRef.current) setOrder(pages.map((p) => p.id))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageKey])

  useEffect(() => {
    let stale = false
    fetch(`/api/workspace/notebooks/${notebookId}/thumbnails`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!stale && json?.pages) setInk(json.pages)
      })
      .catch(() => {})
    return () => {
      stale = true
    }
  }, [notebookId, pageKey, currentPageId])

  // Keep the open page in view when the panel opens.
  useEffect(() => {
    listRef.current?.querySelector(`[data-thumb-id="${currentPageId}"]`)?.scrollIntoView({ block: 'nearest' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const byId = new Map(pages.map((p) => [p.id, p]))
  const currentInk: Ink[] = currentAnnotations
    .filter((a) => a.type === 'stroke' || a.type === 'shape')
    .map((a) => ({ type: a.type as Ink['type'], data: a.data as Ink['data'] }))

  const onGripDown = (e: ReactPointerEvent, id: string) => {
    e.preventDefault()
    e.stopPropagation()
    ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
    dragRef.current = { id, pointerId: e.pointerId, start: order }
    setDragging(id)
  }

  const onGripMove = (e: ReactPointerEvent) => {
    const d = dragRef.current
    if (!d || e.pointerId !== d.pointerId) return
    const list = listRef.current
    if (list) {
      const r = list.getBoundingClientRect()
      if (e.clientY < r.top + 40) list.scrollTop -= 10
      else if (e.clientY > r.bottom - 40) list.scrollTop += 10
    }
    const el = document.elementsFromPoint(e.clientX, e.clientY).find((x) => (x as HTMLElement).dataset?.thumbId) as HTMLElement | undefined
    const overId = el?.dataset.thumbId
    if (overId && overId !== d.id) setOrder((prev) => movePage(prev, d.id, overId))
  }

  const onGripUp = (e: ReactPointerEvent) => {
    const d = dragRef.current
    if (!d || e.pointerId !== d.pointerId) return
    dragRef.current = null
    setDragging(null)
    if (e.type === 'pointercancel') {
      setOrder(d.start)
      return
    }
    const now = orderRef.current
    if (now.join(',') !== d.start.join(',')) onReorder(now)
  }

  return (
    <div
      className="absolute inset-y-0 left-0 z-40 flex w-[184px] flex-col border-r border-black/[0.09] dark:border-white/10 bg-white/95 dark:bg-[#12131a]/95 backdrop-blur shadow-lift"
      data-page-thumbnails
    >
      <div className="flex items-center justify-between px-3 py-2 shrink-0">
        <span className="text-xs font-semibold text-ink/70 dark:text-white/70">{ui.notebook.pages}</span>
        <button
          onClick={onClose}
          aria-label={ui.notebook.closePages}
          title={ui.notebook.closePages}
          className="flex h-7 w-7 items-center justify-center rounded-lg text-ink/60 dark:text-white/50 hover:bg-ink/5 dark:hover:bg-white/10"
        >
          <X size={14} />
        </button>
      </div>
      <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 pb-4 space-y-3" style={{ touchAction: 'pan-y' }}>
        {order.map((id, i) => {
          const page = byId.get(id)
          if (!page) return null
          const current = id === currentPageId
          const label = ui.notebook.pageN.replace('{n}', String(i + 1))
          return (
            <div key={id} data-thumb-id={id} className={`relative ${dragging === id ? 'opacity-60' : ''}`}>
              <button
                onClick={() => onSelect(id)}
                aria-label={label}
                aria-current={current ? 'page' : undefined}
                className={`block rounded-lg p-1 transition-colors ${current ? 'ring-2 ring-[#7C83FF]' : 'ring-1 ring-black/10 dark:ring-white/10 hover:ring-[#7C83FF]/50'}`}
              >
                <Thumb page={page} ink={current ? currentInk : ink[id] || []} />
              </button>
              <div className="mt-1 flex items-center justify-between">
                <span className="text-[11px] tabular-nums text-ink/50 dark:text-white/40">{i + 1}</span>
                <span
                  role="button"
                  aria-label={ui.notebook.reorderPage}
                  title={ui.notebook.reorderPage}
                  data-thumb-grip
                  className="flex h-8 w-8 cursor-grab items-center justify-center rounded-md text-ink/40 dark:text-white/40 hover:bg-ink/5 dark:hover:bg-white/10 active:cursor-grabbing"
                  style={{ touchAction: 'none' }}
                  onPointerDown={(e) => onGripDown(e, id)}
                  onPointerMove={onGripMove}
                  onPointerUp={onGripUp}
                  onPointerCancel={onGripUp}
                >
                  <GripVertical size={14} />
                </span>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

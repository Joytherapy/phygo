'use client'

// Page thumbnails for a notebook (GoodNotes-style page overview): every page
// as a small picture of its paper and ink. Tap one to open it. To move a
// page, press and hold its thumbnail (as on the iPhone Home Screen), then
// drag: it lifts and follows the finger, the other pages make room live, and
// the order is saved when it is dropped.
//
// On iPad the hold is what tells a move from a scroll: a finger that moves
// before HOLD_MS scrolls the list as usual; once the hold is reached the
// list stops scrolling (touchmove is cancelled) and the page follows the
// finger. With a mouse, pressing and moving a few pixels is enough.

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { useWorkspaceUi } from '@/lib/i18n/workspaceStrings'
import { useSignedUrl } from '@/lib/workspace/signedUrl'
import {
  notebookPageRatio,
  type ImageAnnotationData,
  type NotebookPageContent,
  type ShapeAnnotationData,
  type StrokeData,
  type WorkspaceAnnotation,
  type WorkspaceNotebookPage,
} from '@/lib/workspace/types'

type Ink = { type: 'stroke' | 'shape' | 'image'; data: StrokeData | ShapeAnnotationData | ImageAnnotationData }

const THUMB_W = 132
const HOLD_MS = 160 // press and hold this long to lift a page (touch)
const MOVE_SLOP = 12 // px a finger may wander during the hold
const EDGE = 64 // px from the list's top or bottom where it scrolls by itself
const MAX_SCROLL = 16 // px per frame at the very edge
const GLIDE = 'transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1)'
const PAPER_REF_W = 800 // ink widths are in on-screen px of a page about this wide

/** A photo in a thumbnail: the page's own photo (a photo page), or an image
 *  placed on the page, with its crop and rotation (see ImageAnnotationLayer). */
function ThumbImage({ d, w, h, full }: { d: ImageAnnotationData; w: number; h: number; full?: boolean }) {
  const url = useSignedUrl(d.storageKey)
  if (!url) return null
  if (full) return <image href={url} x={0} y={0} width={w} height={h} preserveAspectRatio="none" data-thumb-background />
  const c = d.crop ?? { l: 0, t: 0, r: 0, b: 0 }
  const nw = d.naturalWidth || 1
  const nh = d.naturalHeight || 1
  const iw = d.width * w
  const ih = (iw * nh * (1 - c.t - c.b)) / (nw * (1 - c.l - c.r))
  const x = d.x * w
  const y = d.y * h
  return (
    <g transform={d.rotation ? `rotate(${d.rotation} ${x + iw / 2} ${y + ih / 2})` : undefined}>
      <svg x={x} y={y} width={iw} height={ih} viewBox={`${c.l * nw} ${c.t * nh} ${(1 - c.l - c.r) * nw} ${(1 - c.t - c.b) * nh}`} preserveAspectRatio="none" data-thumb-image>
        <image href={url} width={nw} height={nh} preserveAspectRatio="none" />
      </svg>
    </g>
  )
}

// Memoized: the list re-renders while a page is dragged, the drawings do not.
const Thumb = memo(function Thumb({ page, ink }: { page: WorkspaceNotebookPage; ink: Ink[] }) {
  const content = (page.content || {}) as NotebookPageContent
  const w = THUMB_W
  const h = Math.round(w / notebookPageRatio(content))
  const k = w / PAPER_REF_W
  const bg = content.background
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="block rounded-md" style={{ backgroundColor: content.paperColor || '#FFFFFF' }} aria-hidden>
      {bg && <ThumbImage d={{ ...bg, x: 0, y: 0, width: 1 }} w={w} h={h} full />}
      {ink.map((a, i) => (a.type === 'image' ? <ThumbImage key={i} d={a.data as ImageAnnotationData} w={w} h={h} /> : null))}
      {ink.map((a, i) => {
        if (a.type === 'image') return null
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
})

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
  // The lifted page. Its position under the finger is not React state: the
  // ghost is moved directly (ghostRef) so dragging re-renders nothing.
  const [drag, setDrag] = useState<{ id: string; x: number; y: number; dx: number; dy: number } | null>(null)
  const ghostRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const orderRef = useRef(order)
  orderRef.current = order
  const suppressClickRef = useRef(false)
  const resetTransformsRef = useRef<HTMLElement[] | null>(null)

  // Follow page changes made elsewhere (add, duplicate, delete), except mid-drag.
  const pageKey = pages.map((p) => p.id).join(',')
  const pageSet = pages.map((p) => p.id).sort().join(',') // reordering needs no new ink
  useEffect(() => {
    if (!pressRef.current?.active) setOrder(pages.map((p) => p.id))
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
  }, [notebookId, pageSet, currentPageId])

  // Keep the open page in view when the panel opens.
  useEffect(() => {
    listRef.current?.querySelector(`[data-thumb-id="${currentPageId}"]`)?.scrollIntoView({ block: 'nearest' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // --- press, hold, drag ---------------------------------------------------

  type Press = {
    id: string
    x0: number
    y0: number
    x: number
    y: number
    dx: number
    dy: number
    h: number
    start: string[]
    active: boolean
    timer: ReturnType<typeof setTimeout> | null
    touchId: number | null
    raf: number
    /** The list as laid out when the page was lifted: ids in order, and
     *  each page's top and height (list coordinates). */
    slots: Array<{ id: string; el: HTMLElement; top: number; h: number }>
    /** The lifted page's slot now (index in `slots`). */
    to: number
  }
  const pressRef = useRef<Press | null>(null)
  const onReorderRef = useRef(onReorder)
  onReorderRef.current = onReorder

  useEffect(() => {
    const list = listRef.current
    if (!list) return

    // While a page is lifted nothing re-renders: the other pages slide out
    // of its way with a CSS transform (GPU only, no layout), and the new
    // order is committed once, on drop. (It used to re-render and reorder
    // the whole list at every crossing, which stuttered on iPad.)
    //
    // The slot: how many of the OTHER pages have their middle, as now shown,
    // above the lifted page's centre. So a page makes way only once the
    // lifted one covers half of it, the same going down as going up.
    const gapOf = (p: Press) => {
      const i = p.slots.findIndex((x) => x.id === p.id)
      const next = p.slots[i + 1] ?? p.slots[i - 1]
      if (!next) return 0
      return next.top > p.slots[i].top ? next.top - (p.slots[i].top + p.slots[i].h) : p.slots[i].top - (next.top + next.h)
    }
    const shiftOf = (p: Press, i: number, to: number) => {
      const from = p.slots.findIndex((x) => x.id === p.id)
      const step = p.h + gapOf(p)
      if (to > from && i > from && i <= to) return -step
      if (to < from && i >= to && i < from) return step
      return 0
    }
    const reslot = (p: Press) => {
      const r = list.getBoundingClientRect()
      const centre = p.y - p.dy + p.h / 2 - r.top + list.scrollTop
      const from = p.slots.findIndex((x) => x.id === p.id)
      let to = 0
      p.slots.forEach((x, i) => {
        if (i === from) return
        if (x.top + shiftOf(p, i, p.to) + x.h / 2 < centre) to++
      })
      if (to === p.to) return
      p.to = to
      p.slots.forEach((x, i) => {
        if (i === from) return
        x.el.style.transition = GLIDE
        x.el.style.transform = shiftOf(p, i, to) ? `translate3d(0, ${shiftOf(p, i, to)}px, 0)` : ''
      })
    }
    const orderOf = (p: Press) => {
      const others = p.slots.map((x) => x.id).filter((id) => id !== p.id)
      return [...others.slice(0, p.to), p.id, ...others.slice(p.to)]
    }
    const place = (p: Press) => {
      const g = ghostRef.current
      if (g) g.style.transform = `translate3d(${p.x - p.dx}px, ${p.y - p.dy}px, 0)`
    }

    // Near the top or bottom the list scrolls by itself, faster the closer
    // the finger is to the edge, even while the finger stays still.
    const tick = () => {
      const p = pressRef.current
      if (!p?.active) return
      const r = list.getBoundingClientRect()
      let v = 0
      if (p.y < r.top + EDGE) v = -MAX_SCROLL * Math.min(1, (r.top + EDGE - p.y) / EDGE)
      else if (p.y > r.bottom - EDGE) v = MAX_SCROLL * Math.min(1, (p.y - (r.bottom - EDGE)) / EDGE)
      if (v) {
        const before = list.scrollTop
        list.scrollTop += v
        if (list.scrollTop !== before) reslot(p)
      }
      p.raf = requestAnimationFrame(tick)
    }

    const begin = (target: EventTarget | null, x: number, y: number, touchId: number | null) => {
      const el = (target as HTMLElement | null)?.closest?.('[data-thumb-id]') as HTMLElement | null
      if (!el || pressRef.current) return
      const r = el.getBoundingClientRect()
      const p: Press = { id: el.dataset.thumbId!, x0: x, y0: y, x, y, dx: x - r.left, dy: y - r.top, h: r.height, start: orderRef.current, active: false, timer: null, touchId, raf: 0, slots: [], to: 0 }
      pressRef.current = p
      if (touchId !== null) p.timer = setTimeout(() => activate(x, y), HOLD_MS)
    }
    const activate = (x: number, y: number) => {
      const p = pressRef.current
      if (!p || p.active) return
      p.active = true
      p.x = x
      p.y = y
      p.slots = Array.from(list.querySelectorAll<HTMLElement>('[data-thumb-id]')).map((el) => ({ id: el.dataset.thumbId!, el, top: el.offsetTop, h: el.offsetHeight }))
      p.to = p.slots.findIndex((x) => x.id === p.id)
      setDrag({ id: p.id, x, y, dx: p.dx, dy: p.dy })
      p.raf = requestAnimationFrame(tick)
    }
    const move = (x: number, y: number, e: Event) => {
      const p = pressRef.current
      if (!p) return
      if (!p.active) {
        const far = Math.hypot(x - p.x0, y - p.y0) > MOVE_SLOP
        if (!far) return
        if (p.touchId !== null) {
          cancel() // the finger moved before the hold: it is a scroll
          return
        }
        activate(x, y) // mouse: pressing and moving starts the drag
      }
      if (e.cancelable) e.preventDefault()
      p.x = x
      p.y = y
      place(p)
      reslot(p)
    }
    const end = (commit: boolean) => {
      const p = pressRef.current
      if (!p) return
      if (p.timer) clearTimeout(p.timer)
      cancelAnimationFrame(p.raf)
      pressRef.current = null
      if (!p.active) return
      suppressClickRef.current = true // the lift is not a tap on the page
      setTimeout(() => (suppressClickRef.current = false), 400)
      const next = orderOf(p)
      if (commit && next.join(',') !== p.start.join(',')) {
        // The pages are already drawn where the new order puts them: commit
        // it and drop the transforms in the same frame (see the layout
        // effect on `order`), so nothing jumps.
        resetTransformsRef.current = p.slots.map((x) => x.el)
        orderRef.current = next
        setOrder(next)
        // Saved (and the page bar updated) once the drop has settled, so
        // that work never stutters the drop itself.
        setTimeout(() => onReorderRef.current(next), 200)
      } else {
        // Not moved, or cancelled: the pages slide back.
        for (const x of p.slots) {
          x.el.style.transition = GLIDE
          x.el.style.transform = ''
        }
      }
      // The ghost settles into the page's slot, then the page shows again.
      const g = ghostRef.current
      const slot = list.querySelector<HTMLElement>(`[data-thumb-id="${p.id}"]`)
      if (!g || !slot) return setDrag(null)
      requestAnimationFrame(() => {
        const r = slot.getBoundingClientRect()
        g.style.transition = 'transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1)'
        g.style.transform = `translate3d(${r.left}px, ${r.top}px, 0)`
        const inner = g.firstElementChild as HTMLElement | null
        if (inner) inner.style.transform = 'none'
        setTimeout(() => setDrag((d) => (d?.id === p.id ? null : d)), 180)
      })
    }
    const cancel = () => {
      const p = pressRef.current
      if (p?.timer) clearTimeout(p.timer)
      if (p) cancelAnimationFrame(p.raf)
      if (p && !p.active) pressRef.current = null
      else end(false)
    }

    const touchOf = (e: TouchEvent) => {
      const id = pressRef.current?.touchId
      return Array.from(e.changedTouches).find((t) => t.identifier === id) ?? null
    }
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return cancel()
      const t = e.touches[0]
      begin(e.target, t.clientX, t.clientY, t.identifier)
    }
    const onTouchMove = (e: TouchEvent) => {
      const t = touchOf(e)
      if (t) move(t.clientX, t.clientY, e)
    }
    const onTouchEnd = (e: TouchEvent) => {
      const t = touchOf(e)
      if (!t) return
      if (pressRef.current?.active && e.cancelable) e.preventDefault()
      end(e.type === 'touchend')
    }
    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return
      begin(e.target, e.clientX, e.clientY, null)
    }
    const onMouseMove = (e: MouseEvent) => {
      if (pressRef.current && pressRef.current.touchId === null) move(e.clientX, e.clientY, e)
    }
    const onMouseUp = () => {
      if (pressRef.current && pressRef.current.touchId === null) end(true)
    }
    const onContextMenu = (e: Event) => {
      if (pressRef.current) e.preventDefault() // no long-press menu on the thumbnail
    }

    list.addEventListener('touchstart', onTouchStart, { passive: true })
    list.addEventListener('touchmove', onTouchMove, { passive: false })
    list.addEventListener('touchend', onTouchEnd, { passive: false })
    list.addEventListener('touchcancel', onTouchEnd, { passive: false })
    list.addEventListener('mousedown', onMouseDown)
    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
    list.addEventListener('contextmenu', onContextMenu)
    return () => {
      cancel()
      list.removeEventListener('touchstart', onTouchStart)
      list.removeEventListener('touchmove', onTouchMove)
      list.removeEventListener('touchend', onTouchEnd)
      list.removeEventListener('touchcancel', onTouchEnd)
      list.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
      list.removeEventListener('contextmenu', onContextMenu)
    }
  }, [])

  // The other pages glide to their new place as the lifted one passes them
  // (FLIP: measure, jump back, animate to zero).
  // The lift: the ghost appears at the page's size and grows a little.
  useLayoutEffect(() => {
    const card = ghostRef.current?.firstElementChild as HTMLElement | null
    if (!card) return
    const raf = requestAnimationFrame(() => (card.style.transform = 'scale(1.06) rotate(-1.5deg)'))
    return () => cancelAnimationFrame(raf)
  }, [drag?.id])

  useLayoutEffect(() => {
    const els = resetTransformsRef.current
    resetTransformsRef.current = null
    if (!els) return
    for (const el of els) {
      el.style.transition = 'none'
      el.style.transform = ''
    }
  }, [order])

  const byId = new Map(pages.map((p) => [p.id, p]))
  const currentInk: Ink[] = useMemo(
    () =>
      currentAnnotations
        .filter((a) => a.type === 'stroke' || a.type === 'shape' || a.type === 'image')
        .map((a) => ({ type: a.type as Ink['type'], data: a.data as Ink['data'] })),
    [currentAnnotations]
  )
  const inkOf = (id: string) => (id === currentPageId ? currentInk : ink[id] || [])
  const dragPage = drag ? byId.get(drag.id) : null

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
      <div
        ref={listRef}
        className="relative flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 pb-4 space-y-3 select-none"
        style={{ touchAction: drag ? 'none' : 'pan-y', WebkitTouchCallout: 'none', WebkitUserSelect: 'none' }}
      >
        {order.map((id, i) => {
          const page = byId.get(id)
          if (!page) return null
          const current = id === currentPageId
          const lifted = drag?.id === id
          const label = ui.notebook.pageN.replace('{n}', String(i + 1))
          return (
            <div key={id} data-thumb-id={id} title={ui.notebook.reorderPage}>
              <button
                onClick={() => {
                  if (!suppressClickRef.current) onSelect(id)
                }}
                aria-label={label}
                aria-current={current ? 'page' : undefined}
                draggable={false}
                className={`block rounded-lg p-1 transition-[box-shadow,opacity] ${
                  lifted
                    ? 'opacity-0' // its slot stays open while it is lifted
                    : current
                    ? 'ring-2 ring-[#7C83FF]'
                    : 'ring-1 ring-black/10 dark:ring-white/10 hover:ring-[#7C83FF]/50'
                }`}
              >
                <Thumb page={page} ink={inkOf(id)} />
              </button>
              <div className="mt-1 text-center text-[11px] tabular-nums text-ink/50 dark:text-white/40">{i + 1}</div>
            </div>
          )
        })}
      </div>
      {drag && dragPage && (
        // The lifted page, under the finger: the outer box follows the
        // finger, the inner one grows a little as it lifts.
        <div
          ref={ghostRef}
          aria-hidden
          data-thumb-ghost
          className="pointer-events-none fixed left-0 top-0 z-[90]"
          style={{ transform: `translate3d(${drag.x - drag.dx}px, ${drag.y - drag.dy}px, 0)`, willChange: 'transform' }}
        >
          <div
            data-thumb-ghost-card
            className="rounded-lg bg-white dark:bg-[#171821] p-1 shadow-2xl ring-2 ring-[#7C83FF]"
            style={{ transformOrigin: `${drag.dx}px ${drag.dy}px`, transition: 'transform 160ms cubic-bezier(0.2, 0.8, 0.2, 1)' }}
          >
            <Thumb page={dragPage} ink={inkOf(dragPage.id)} />
          </div>
        </div>
      )}
    </div>
  )
}

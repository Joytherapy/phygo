'use client'

// Turn the page with a finger, like a book (GoodNotes-style horizontal
// paging): a quick sideways swipe, or a drag past a quarter of the page,
// goes to the next page (swipe left) or the previous one (swipe right).
// The page follows the finger, slides out, and the new page slides in.
//
// Only when it can't mean something else: one finger (never the Pencil, nor
// while the Pencil is writing or near), the page not wider than its area
// (zoomed in, a sideways drag pans instead), no pinch, and no finger ink
// (when fingers draw, or a finger drags a lasso selection, see
// inkInput.fingerInkAt). Vertical drags scroll as before.

import { useEffect, useRef, useState } from 'react'
import { inkInput, penIsBusy } from './inkGestures'

const LOCK_PX = 12 // movement before deciding sideways or up/down
const FLICK_PX = 40
const FLICK_V = 0.35 // px per ms
const OUT_MS = 160
const IN_MS = 200

type Opts = {
  scrollRef: React.RefObject<HTMLElement>
  /** What slides: the page (and its overlays). */
  contentRef: React.RefObject<HTMLElement>
  enabled: boolean
  canPrev: boolean
  canNext: boolean
  onPrev: () => void
  onNext: () => void
}

export function usePageSwipe({ scrollRef, contentRef, enabled, canPrev, canNext, onPrev, onNext }: Opts) {
  const live = useRef({ canPrev, canNext, onPrev, onNext })
  live.current = { canPrev, canNext, onPrev, onNext }
  const [el, setEl] = useState<HTMLElement | null>(null)
  useEffect(() => {
    if (scrollRef.current !== el) setEl(scrollRef.current)
  })

  useEffect(() => {
    if (!el || !enabled) return
    let g: { id: number; x0: number; y0: number; t0: number; dx: number; lock: 'x' | 'y' | null; samples: Array<{ t: number; x: number }> } | null = null
    const isFinger = (t: Touch) => (t as Touch & { touchType?: string }).touchType !== 'stylus'
    const content = () => contentRef.current
    const setX = (x: number, ms = 0) => {
      const c = content()
      if (!c) return
      c.style.transition = ms ? `transform ${ms}ms cubic-bezier(0.2, 0.8, 0.2, 1)` : ''
      c.style.transform = x ? `translateX(${x}px)` : ''
    }
    const cancel = () => {
      if (g?.lock === 'x') setX(0, IN_MS)
      g = null
    }
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || !isFinger(e.touches[0]) || penIsBusy()) return cancel()
      const t = e.touches[0]
      g = { id: t.identifier, x0: t.clientX, y0: t.clientY, t0: performance.now(), dx: 0, lock: null, samples: [{ t: performance.now(), x: t.clientX }] }
    }
    const onMove = (e: TouchEvent) => {
      if (!g) return
      if (e.touches.length !== 1 || inkInput.pinching) return cancel()
      const t = Array.from(e.touches).find((x) => x.identifier === g!.id)
      if (!t) return
      const dx = t.clientX - g.x0
      const dy = t.clientY - g.y0
      if (!g.lock) {
        if (Math.hypot(dx, dy) < LOCK_PX) return
        const sideways = Math.abs(dx) > Math.abs(dy) * 1.5 && el.scrollWidth <= el.clientWidth + 1 && inkInput.fingerInkAt < g.t0
        g.lock = sideways ? 'x' : 'y'
      }
      if (g.lock !== 'x') return
      if (inkInput.fingerInkAt >= g.t0) return cancel()
      // Ours now: no page scroll, and no browser "back" swipe.
      if (e.cancelable) e.preventDefault()
      const now = performance.now()
      g.samples.push({ t: now, x: t.clientX })
      while (g.samples.length > 2 && now - g.samples[0].t > 100) g.samples.shift()
      const { canPrev, canNext } = live.current
      const blocked = (dx > 0 && !canPrev) || (dx < 0 && !canNext)
      g.dx = dx
      setX(blocked ? dx * 0.25 : dx) // resists at the first and last page
    }
    const onEnd = (e: TouchEvent) => {
      if (!g || e.touches.length > 0) return
      const done = g
      g = null
      if (done.lock !== 'x') return
      if (inkInput.fingerInkAt >= done.t0) return setX(0, IN_MS)
      const s = done.samples
      const v = s.length > 1 ? (s[s.length - 1].x - s[0].x) / Math.max(1, s[s.length - 1].t - s[0].t) : 0
      const w = content()?.offsetWidth || el.clientWidth
      const go = Math.abs(done.dx) > w * 0.25 || (Math.abs(done.dx) > FLICK_PX && Math.abs(v) > FLICK_V && Math.sign(v) === Math.sign(done.dx))
      const { canPrev, canNext, onPrev, onNext } = live.current
      const next = done.dx < 0
      if (!go || (next ? !canNext : !canPrev)) return setX(0, IN_MS)
      const dir = next ? -1 : 1
      setX(dir * w, OUT_MS)
      window.setTimeout(() => {
        if (next) onNext()
        else onPrev()
        setX(-dir * w) // the new page waits off the other side…
        requestAnimationFrame(() => requestAnimationFrame(() => setX(0, IN_MS))) // …and slides in
      }, OUT_MS)
    }
    el.addEventListener('touchstart', onStart, { passive: true })
    el.addEventListener('touchmove', onMove, { passive: false })
    el.addEventListener('touchend', onEnd)
    el.addEventListener('touchcancel', cancel)
    return () => {
      el.removeEventListener('touchstart', onStart)
      el.removeEventListener('touchmove', onMove)
      el.removeEventListener('touchend', onEnd)
      el.removeEventListener('touchcancel', cancel)
      const c = contentRef.current
      if (c) {
        c.style.transform = ''
        c.style.transition = ''
      }
    }
  }, [el, enabled, contentRef])
}

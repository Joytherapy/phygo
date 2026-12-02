'use client'

import { useEffect, useRef, useState } from 'react'
import { penIsBusy } from './inkGestures'

const MAX_MS = 300
const MAX_MOVE_PX = 12

/**
 * Two- or three-finger tap (GoodNotes: two = undo, three = redo) on `ref`'s
 * element: the fingers land, barely move and all lift within 300 ms. Never fires for the Pencil, or
 * while the Pencil is writing or was just near the screen (a palm plus a
 * finger is not an undo).
 */
export function useMultiFingerTap(ref: React.RefObject<HTMLElement>, onTap: (fingers: 2 | 3) => void, enabled = true) {
  const onTapRef = useRef(onTap)
  onTapRef.current = onTap
  // The element can mount after this hook (e.g. once a PDF has loaded):
  // re-check it after every render and attach when it changes.
  const [el, setEl] = useState<HTMLElement | null>(null)
  useEffect(() => {
    if (ref.current !== el) setEl(ref.current)
  })
  useEffect(() => {
    if (!el || !enabled) return
    let g: { t0: number; start: Map<number, { x: number; y: number }>; moved: boolean; maxTouches: number } | null = null
    const isFinger = (t: Touch) => (t as Touch & { touchType?: string }).touchType !== 'stylus'
    const onStart = (e: TouchEvent) => {
      const touches = Array.from(e.touches)
      if (touches.some((t) => !isFinger(t))) {
        g = null
        return
      }
      if (touches.length === 1 && !g) {
        g = { t0: e.timeStamp, start: new Map(), moved: false, maxTouches: 1 }
      }
      if (!g) return
      for (const t of Array.from(e.changedTouches)) g.start.set(t.identifier, { x: t.clientX, y: t.clientY })
      g.maxTouches = Math.max(g.maxTouches, touches.length)
    }
    const onMove = (e: TouchEvent) => {
      if (!g) return
      for (const t of Array.from(e.changedTouches)) {
        const s = g.start.get(t.identifier)
        if (s && Math.hypot(t.clientX - s.x, t.clientY - s.y) > MAX_MOVE_PX) g.moved = true
      }
    }
    const onEnd = (e: TouchEvent) => {
      if (!g || e.touches.length > 0) return
      const done = g
      g = null
      const n = done.maxTouches
      if ((n !== 2 && n !== 3) || done.start.size !== n || done.moved) return
      if (e.timeStamp - done.t0 > MAX_MS || penIsBusy()) return
      onTapRef.current(n)
    }
    const onCancel = () => {
      g = null
    }
    el.addEventListener('touchstart', onStart, { passive: true })
    el.addEventListener('touchmove', onMove, { passive: true })
    el.addEventListener('touchend', onEnd, { passive: true })
    el.addEventListener('touchcancel', onCancel, { passive: true })
    return () => {
      el.removeEventListener('touchstart', onStart)
      el.removeEventListener('touchmove', onMove)
      el.removeEventListener('touchend', onEnd)
      el.removeEventListener('touchcancel', onCancel)
    }
  }, [el, enabled])
}

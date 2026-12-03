'use client'

// Two-finger pinch zoom for a page rendered at a size of its own (a PDF
// page, which pdf.js draws at the committed zoom). While the fingers move,
// the page is scaled with a CSS transform straight on the DOM, around the
// point between the fingers, and moving both fingers pans; when they lift,
// `onCommit` gets the new zoom and the page is left at its final size (the
// box keeps that size until the page has re-rendered, see `settle`), with
// the point under the fingers kept in place. Never starts while the Pencil
// is writing or hovering (a palm plus a finger is not a zoom); a two-finger
// tap (undo) barely changes the zoom, and a change under 3% is ignored.

import { useEffect, useRef, useState } from 'react'
import { endPinch, penIsBusy, startPinch } from './inkGestures'

type Opts = {
  scrollRef: React.RefObject<HTMLElement>
  /** Takes up the page's room in the scroll area (sized here during a pinch). */
  boxRef: React.RefObject<HTMLElement>
  /** The page itself, scaled with a transform during a pinch. */
  contentRef: React.RefObject<HTMLElement>
  zoom: number
  min: number
  max: number
  onCommit: (zoom: number) => void
  enabled?: boolean
}

export function usePinchZoom({ scrollRef, boxRef, contentRef, zoom, min, max, onCommit, enabled = true }: Opts) {
  const live = useRef({ zoom, min, max, onCommit })
  live.current = { zoom, min, max, onCommit }
  // The scroll area can mount after this hook (once a PDF has loaded):
  // re-check it after every render and attach when it changes.
  const [el, setEl] = useState<HTMLElement | null>(null)
  useEffect(() => {
    if (scrollRef.current !== el) setEl(scrollRef.current)
  })

  useEffect(() => {
    if (!el || !enabled) return
    let g: { d0: number; z0: number; w0: number; h0: number; px: number; py: number; r: number; m: { x: number; y: number } } | null = null
    const isFinger = (t: Touch) => (t as Touch & { touchType?: string }).touchType !== 'stylus'
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
    const mid = (t: TouchList) => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 })
    const keepUnder = (box: HTMLElement, px: number, py: number, m: { x: number; y: number }) => {
      const r = box.getBoundingClientRect()
      el.scrollLeft += r.left + px - m.x
      el.scrollTop += r.top + py - m.y
    }
    const onStart = (e: TouchEvent) => {
      if (g || e.touches.length !== 2) return
      if (!isFinger(e.touches[0]) || !isFinger(e.touches[1]) || penIsBusy()) return
      const box = boxRef.current
      const content = contentRef.current
      if (!box || !content) return
      e.preventDefault()
      const m = mid(e.touches)
      const r = content.getBoundingClientRect()
      g = { d0: Math.max(dist(e.touches), 1), z0: live.current.zoom, w0: content.offsetWidth, h0: content.offsetHeight, px: m.x - r.left, py: m.y - r.top, r: 1, m }
      box.style.width = `${g.w0}px`
      box.style.height = `${g.h0}px`
      content.style.transformOrigin = '0 0'
      startPinch()
    }
    const onMove = (e: TouchEvent) => {
      if (!g) return
      e.preventDefault()
      if (e.touches.length < 2) return
      const { min, max } = live.current
      const z = Math.min(Math.max((g.z0 * dist(e.touches)) / g.d0, min), max)
      g.r = z / g.z0
      g.m = mid(e.touches)
      const box = boxRef.current
      const content = contentRef.current
      if (!box || !content) return
      box.style.width = `${g.w0 * g.r}px`
      box.style.height = `${g.h0 * g.r}px`
      content.style.transform = `scale(${g.r})`
      keepUnder(box, g.px * g.r, g.py * g.r, g.m)
    }
    const onEnd = (e: TouchEvent) => {
      if (!g || e.touches.length >= 2) return
      const done = g
      g = null
      endPinch()
      const box = boxRef.current
      const content = contentRef.current
      if (content) {
        content.style.transform = ''
        content.style.transformOrigin = ''
      }
      if (!box) return
      if (Math.abs(done.r - 1) < 0.03) {
        box.style.width = ''
        box.style.height = ''
        return
      }
      // Final size now (the page re-renders into it), the pinch point kept.
      let z = done.z0 * done.r
      if (Math.abs(z - 1) < 0.05) z = 1 // snap back to "fit"
      const r = z / done.z0
      box.style.width = `${done.w0 * r}px`
      box.style.height = `${done.h0 * r}px`
      keepUnder(box, done.px * r, done.py * r, done.m)
      live.current.onCommit(z)
    }
    el.addEventListener('touchstart', onStart, { passive: false })
    el.addEventListener('touchmove', onMove, { passive: false })
    el.addEventListener('touchend', onEnd)
    el.addEventListener('touchcancel', onEnd)
    return () => {
      el.removeEventListener('touchstart', onStart)
      el.removeEventListener('touchmove', onMove)
      el.removeEventListener('touchend', onEnd)
      el.removeEventListener('touchcancel', onEnd)
      if (g) endPinch()
    }
  }, [el, boxRef, contentRef, enabled])

  /** Call once the page has re-rendered at the new zoom: the box goes back to fitting it. */
  return function settle() {
    const box = boxRef.current
    if (box) {
      box.style.width = ''
      box.style.height = ''
    }
  }
}

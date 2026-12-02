'use client'

// Ink layer for PDF pages and notebook pages: pen, highlighter, line,
// rectangle, ellipse and a partial eraser.
//
// REWRITE (Dec 2026, "writing on iPad works badly"). Built the way
// GoodNotes-style web canvases do it, with iPad Safari + Apple Pencil as the
// primary target:
//
// INPUT
//   - Pointer events only, with getCoalescedEvents() (every Pencil sample)
//     and getPredictedEvents() where the browser has it (drawn, never saved).
//   - Each gesture is locked to the pointerId that started it.
//   - `touch-action: none` on the layer + non-passive touchstart/touchmove
//     preventDefault, so Safari never scrolls, zooms, selects text or shows
//     the loupe while writing.
//   - PALM REJECTION (pencil-only mode, lib/workspace/pencilMode.ts, turned on
//     by the first Pencil touch): a `touch` pointer never draws. A touch is
//     treated as a palm, and ignored for its whole life, if it lands while
//     the Pencil is down or within PALM_WINDOW_MS of Pencil activity
//     (including Pencil hover), if it is large, or if the Pencil lands while
//     it is down. Any other single finger scrolls the page — scrolling is
//     done by this layer (with momentum), not by Safari, so a palm can never
//     move the page under the pen.
//
// DRAWING
//   - The live stroke is drawn on its own canvas (desynchronized context
//     where supported), synchronously in the pointermove handler: no React
//     state, no requestAnimationFrame hop, nothing else repainted.
//   - Strokes are filled outlines from perfect-freehand: width follows Apple
//     Pencil pressure (strokes saved with `ink: 'v2'`), smoothing/streamline
//     remove hand jitter. Older strokes, mouse and finger strokes render at
//     a uniform width, as before.
//   - The SVG uses a pixel viewBox (kept in sync by a ResizeObserver) so the
//     outlines are never stretched; stored coordinates stay normalized 0..1,
//     so annotations survive zoom and resize.
//   - A single tap saves a dot (the dot on an "i" used to be dropped).
//   - The live stroke stays on screen until the saved one has rendered, so
//     nothing blinks when the pen lifts.
//
// Kept from the previous version: highlighter straight-line snap, partial
// eraser (splits strokes, deletes touched shapes), eraser size cursor,
// line/rect/ellipse tools. Annotations are rows in `workspace_annotations`;
// the PDF itself is never modified.

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { getStroke } from 'perfect-freehand'
import type { AnnotationTool, ShapeAnnotationData, StrokeData, WorkspaceAnnotation } from '@/lib/workspace/types'
import { inkInput, onCancelTouchGestures } from '@/lib/workspace/inkGestures'
import { getEraserMode } from '@/lib/workspace/eraserMode'
import { getPencilState, notePencilUsed, usePencilMode } from '@/lib/workspace/pencilMode'

const MIN_DRAG = 0.004 // shapes: ignore near-zero drags (normalized units)
const DRAWING_TOOLS: AnnotationTool[] = ['pen', 'highlighter', 'line', 'rect', 'ellipse']
const FREEHAND_TOOLS: AnnotationTool[] = ['pen', 'highlighter']
const MIN_POINT_PX = 0.4 // drop samples closer than this to the previous one
const HIGHLIGHT_OPACITY = 0.6
const PALM_WINDOW_MS = 500
const PALM_CONTACT_PX = 40

type Pt = { x: number; y: number; p: number } // normalized x/y + pressure
type Point = { x: number; y: number }
type Bbox = { minX: number; minY: number; maxX: number; maxY: number }
type Size = { w: number; h: number }

function clamp01(n: number) {
  return Math.min(1, Math.max(0, n))
}

function blockEvent(e: Event) {
  if (e.cancelable) e.preventDefault()
}

// --- stroke geometry ----------------------------------------------------

function strokeOptions(width: number, pressured: boolean, last: boolean) {
  return pressured
    ? { size: width * 1.7, thinning: 0.55, smoothing: 0.6, streamline: 0.3, simulatePressure: false, last }
    : { size: width, thinning: 0, smoothing: 0.6, streamline: 0.3, simulatePressure: false, last }
}

const avg = (a: number, b: number) => (a + b) / 2

// perfect-freehand outline -> SVG path (quadratic midpoint form, as in the
// library's README).
function outlineToPath(points: number[][]): string {
  const len = points.length
  if (len < 4) return ''
  let a = points[0]
  let b = points[1]
  const c = points[2]
  let d = `M${a[0].toFixed(2)},${a[1].toFixed(2)} Q${b[0].toFixed(2)},${b[1].toFixed(2)} ${avg(b[0], c[0]).toFixed(2)},${avg(b[1], c[1]).toFixed(2)} T`
  for (let i = 2, max = len - 1; i < max; i++) {
    a = points[i]
    b = points[i + 1]
    d += `${avg(a[0], b[0]).toFixed(2)},${avg(a[1], b[1]).toFixed(2)} `
  }
  return d + 'Z'
}

/** True when points[i] repeats one of the 32 samples before it. */
function isRepeat(points: Array<[number, number, number?]>, i: number): boolean {
  const [x, y] = points[i]
  for (let j = i - 1, k = 0; j >= 0 && k < 32; j--, k++) {
    if (points[j][0] === x && points[j][1] === y) return true
  }
  return false
}

function strokePath(points: Array<[number, number, number?]>, data: Pick<StrokeData, 'tool' | 'width' | 'ink'>, size: Size, last = true): string {
  if (!points.length || size.w === 0) return ''
  const pressured = data.ink === 'v2' && data.tool !== 'highlighter'
  const input: number[][] = []
  for (let i = 0; i < points.length; i++) {
    const pt = points[i]
    if (pressured && isRepeat(points, i)) continue // strokes saved before the iPad dedupe fix
    input.push([pt[0] * size.w, pt[1] * size.h, pt[2] ?? 0.5])
  }
  return outlineToPath(getStroke(input, strokeOptions(data.width, pressured, last)))
}

// HIGHLIGHTER STRAIGHT-LINE ASSIST: a nearly straight marker drag snaps to a
// straight segment (underlining text). The pen keeps full freehand.
function isNearlyStraight(points: Point[]): boolean {
  if (points.length < 3) return true
  const p0 = points[0]
  const p1 = points[points.length - 1]
  const dx = p1.x - p0.x
  const dy = p1.y - p0.y
  const len = Math.hypot(dx, dy)
  if (len < 0.002) return false
  let maxDev = 0
  for (let i = 1; i < points.length - 1; i++) {
    const t = ((points[i].x - p0.x) * dx + (points[i].y - p0.y) * dy) / (len * len)
    const dist = Math.hypot(points[i].x - (p0.x + t * dx), points[i].y - (p0.y + t * dy))
    if (dist > maxDev) maxDev = dist
  }
  return maxDev < Math.max(0.004, len * 0.05)
}

// --- eraser helpers -----------------------------------------------------

/** Stable per-annotation key: survives the temp-id -> server-id swap. */
const keyOf = (a: WorkspaceAnnotation) => a.client_key ?? a.id

function splitRuns<T>(points: Array<T | null>): T[][] {
  const runs: T[][] = []
  let current: T[] = []
  for (const p of points) {
    if (p) current.push(p)
    else {
      if (current.length >= 2) runs.push(current)
      current = []
    }
  }
  if (current.length >= 2) runs.push(current)
  return runs
}

function strokeBbox(points: Array<[number, number, number?]>): Bbox {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const pt of points) {
    if (pt[0] < minX) minX = pt[0]
    if (pt[0] > maxX) maxX = pt[0]
    if (pt[1] < minY) minY = pt[1]
    if (pt[1] > maxY) maxY = pt[1]
  }
  return { minX, minY, maxX, maxY }
}

function shapeBbox(d: ShapeAnnotationData): Bbox {
  return { minX: Math.min(d.x1, d.x2), minY: Math.min(d.y1, d.y2), maxX: Math.max(d.x1, d.x2), maxY: Math.max(d.y1, d.y2) }
}

function bboxNear(b: Bbox, p: Point, rx: number, ry: number) {
  return p.x + rx >= b.minX && p.x - rx <= b.maxX && p.y + ry >= b.minY && p.y - ry <= b.maxY
}

function withinEllipse(p: Point, c: Point, rx: number, ry: number) {
  const dx = (p.x - c.x) / rx
  const dy = (p.y - c.y) / ry
  return dx * dx + dy * dy <= 1
}

function shapeSamplePoints(d: ShapeAnnotationData): Point[] {
  if (d.kind === 'line') {
    const pts: Point[] = []
    for (let i = 0; i <= 8; i++) pts.push({ x: d.x1 + ((d.x2 - d.x1) * i) / 8, y: d.y1 + ((d.y2 - d.y1) * i) / 8 })
    return pts
  }
  const x = Math.min(d.x1, d.x2)
  const y = Math.min(d.y1, d.y2)
  const w = Math.abs(d.x2 - d.x1)
  const h = Math.abs(d.y2 - d.y1)
  const pts: Point[] = []
  if (d.kind === 'rect') {
    for (let i = 0; i <= 8; i++) {
      const t = i / 8
      pts.push({ x: x + t * w, y }, { x: x + t * w, y: y + h }, { x, y: y + t * h }, { x: x + w, y: y + t * h })
    }
    return pts
  }
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2
    pts.push({ x: x + w / 2 + (w / 2) * Math.cos(a), y: y + h / 2 + (h / 2) * Math.sin(a) })
  }
  return pts
}

function findScrollParent(el: Element | null): HTMLElement | null {
  let node = el?.parentElement ?? null
  while (node && node !== document.body) {
    const style = getComputedStyle(node)
    const scrollY = /(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight
    const scrollX = /(auto|scroll)/.test(style.overflowX) && node.scrollWidth > node.clientWidth
    if (scrollY || scrollX) return node
    node = node.parentElement
  }
  return (document.scrollingElement as HTMLElement) ?? null
}

type DrawGesture = { kind: 'draw'; pointerId: number; pointerType: string; tool: AnnotationTool; color: string; width: number; points: Pt[]; start: Point; end: Point; lastTs: number }
type EraseGesture = { kind: 'erase'; pointerId: number; pointerType: string }
type PanGesture = { kind: 'pan'; pointerId: number; el: HTMLElement; lastX: number; lastY: number; samples: Array<{ t: number; x: number; y: number }> }

export default function AnnotationCanvas({
  annotations,
  tool,
  color,
  width,
  onCreateStroke,
  onCreateShape,
  onDelete,
  pageIsDark = false,
  eraserSize = 26,
}: {
  annotations: WorkspaceAnnotation[] // this page's 'stroke' + 'shape' annotations only
  tool: AnnotationTool
  color: string
  width: number
  onCreateStroke: (data: StrokeData) => void
  onCreateShape: (data: ShapeAnnotationData) => void
  onDelete: (id: string) => void
  /** Is the paper dark? Picks the highlighter blend mode (not the app theme). */
  pageIsDark?: boolean
  /** On-screen diameter (px) of the eraser. */
  eraserSize?: number
}) {
  const svgRef = useRef<SVGSVGElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null)
  const linePreviewRef = useRef<SVGLineElement>(null)
  const rectPreviewRef = useRef<SVGRectElement>(null)
  const ellipsePreviewRef = useRef<SVGEllipseElement>(null)
  const eraserCursorRef = useRef<SVGCircleElement>(null)
  const annotationElRefs = useRef<Map<string, SVGGraphicsElement>>(new Map())

  const [size, setSize] = useState<Size>({ w: 0, h: 0 })
  const sizeRef = useRef<Size>({ w: 0, h: 0 })
  const rectRef = useRef<DOMRect | null>(null)
  const { pencilOnly } = usePencilMode()

  const drawRef = useRef<DrawGesture | null>(null)
  const eraseRef = useRef<EraseGesture | null>(null)
  const panRef = useRef<PanGesture | null>(null)
  const palmIdsRef = useRef<Set<number>>(new Set())
  const lastPenAtRef = useRef(0)
  const momentumRef = useRef<number | null>(null)
  const awaitingCommitRef = useRef(false)

  const eraseTouchedStrokesRef = useRef<Map<string, { points: Array<[number, number, number?] | null>; original: StrokeData }>>(new Map())
  const eraseTouchedShapesRef = useRef<Set<string>>(new Set())
  const eraseBboxRef = useRef<Map<string, Bbox>>(new Map())

  const isDrawingTool = DRAWING_TOOLS.includes(tool)
  const eraserActive = tool === 'eraser'
  const active = isDrawingTool || eraserActive

  // Latest props for the window-level handlers (which are attached once).
  const propsRef = useRef({ annotations, tool, color, width, onCreateStroke, onCreateShape, onDelete, eraserSize })
  propsRef.current = { annotations, tool, color, width, onCreateStroke, onCreateShape, onDelete, eraserSize }

  // --- sizing ---------------------------------------------------------------

  const syncCanvasSize = (w: number, h: number) => {
    const canvas = canvasRef.current
    if (!canvas) return
    // The page can be pinch-zoomed with a CSS transform: render the live
    // stroke at the zoomed resolution so it isn't blurry before it's saved.
    const rect = svgRef.current?.getBoundingClientRect()
    const zoom = rect && w > 0 ? Math.min(Math.max(rect.width / w, 1), 4) : 1
    const dpr = Math.min(window.devicePixelRatio || 1, 3) * zoom
    const pw = Math.round(w * dpr)
    const ph = Math.round(h * dpr)
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw
      canvas.height = ph
      ctxRef.current = null
    }
    if (!ctxRef.current) {
      const ctx = (canvas.getContext('2d', { desynchronized: true } as CanvasRenderingContext2DSettings) ||
        canvas.getContext('2d')) as CanvasRenderingContext2D | null
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctxRef.current = ctx
    }
  }

  useLayoutEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const apply = () => {
      const r = svg.getBoundingClientRect()
      const w = svg.clientWidth || r.width
      const h = svg.clientHeight || r.height
      if (w === sizeRef.current.w && h === sizeRef.current.h) return
      sizeRef.current = { w, h }
      setSize({ w, h })
      syncCanvasSize(w, h)
    }
    apply()
    const ro = new ResizeObserver(apply)
    ro.observe(svg)
    return () => ro.disconnect()
  }, [])

  const measure = () => {
    const r = svgRef.current?.getBoundingClientRect() ?? null
    rectRef.current = r
    return r
  }

  const toNorm = (clientX: number, clientY: number): Point | null => {
    const r = rectRef.current
    if (!r || r.width === 0 || r.height === 0) return null
    return { x: clamp01((clientX - r.left) / r.width), y: clamp01((clientY - r.top) / r.height) }
  }

  const toPx = (p: Point): Point => ({ x: p.x * sizeRef.current.w, y: p.y * sizeRef.current.h })

  // --- live ink canvas ------------------------------------------------------

  const clearLive = () => {
    const canvas = canvasRef.current
    const ctx = ctxRef.current
    if (!canvas || !ctx) return
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.restore()
  }

  const drawLive = (g: DrawGesture, predicted: Pt[] = []) => {
    const ctx = ctxRef.current
    if (!ctx) return
    const pressured = g.pointerType === 'pen' && g.tool === 'pen'
    const pts = predicted.length ? g.points.concat(predicted) : g.points
    const d = strokePath(
      pts.map((q): [number, number, number] => [q.x, q.y, q.p]),
      { tool: g.tool as StrokeData['tool'], width: g.width, ink: pressured ? 'v2' : undefined },
      sizeRef.current,
      false
    )
    clearLive()
    if (!d) return
    ctx.fillStyle = g.color
    ctx.fill(new Path2D(d))
  }

  const hideShapePreviews = () => {
    for (const el of [linePreviewRef.current, rectPreviewRef.current, ellipsePreviewRef.current]) {
      if (el) el.style.display = 'none'
    }
  }

  const updateShapePreview = (g: DrawGesture) => {
    const a = toPx(g.start)
    const b = toPx(g.end)
    if (g.tool === 'line' && linePreviewRef.current) {
      const el = linePreviewRef.current
      el.setAttribute('x1', String(a.x))
      el.setAttribute('y1', String(a.y))
      el.setAttribute('x2', String(b.x))
      el.setAttribute('y2', String(b.y))
      el.style.display = ''
    } else if (g.tool === 'rect' && rectPreviewRef.current) {
      const el = rectPreviewRef.current
      el.setAttribute('x', String(Math.min(a.x, b.x)))
      el.setAttribute('y', String(Math.min(a.y, b.y)))
      el.setAttribute('width', String(Math.abs(b.x - a.x)))
      el.setAttribute('height', String(Math.abs(b.y - a.y)))
      el.style.display = ''
    } else if (g.tool === 'ellipse' && ellipsePreviewRef.current) {
      const el = ellipsePreviewRef.current
      el.setAttribute('cx', String((a.x + b.x) / 2))
      el.setAttribute('cy', String((a.y + b.y) / 2))
      el.setAttribute('rx', String(Math.abs(b.x - a.x) / 2))
      el.setAttribute('ry', String(Math.abs(b.y - a.y) / 2))
      el.style.display = ''
    }
  }

  // --- drawing gesture ------------------------------------------------------

  const pushSample = (g: DrawGesture, clientX: number, clientY: number, pressure: number) => {
    const n = toNorm(clientX, clientY)
    if (!n) return
    if (!FREEHAND_TOOLS.includes(g.tool)) {
      g.end = n
      return
    }
    const last = g.points[g.points.length - 1]
    if (last) {
      const dx = (n.x - last.x) * sizeRef.current.w
      const dy = (n.y - last.y) * sizeRef.current.h
      if (dx * dx + dy * dy < MIN_POINT_PX * MIN_POINT_PX) return
      // iPad Safari can hand the same coalesced samples over twice; a repeat
      // of a recent sample would fold the line back on itself (beads, holes,
      // jumps), so it is dropped.
      for (let i = g.points.length - 2, k = 0; i >= 0 && k < 32; i--, k++) {
        if (g.points[i].x === n.x && g.points[i].y === n.y) return
      }
    }
    // A Pencil reports pressure 0 on lift: keep the previous pressure instead
    // of a fake 0.5 blob at the end of the line.
    const p = g.pointerType === 'pen' ? (pressure > 0 ? Math.max(0.05, pressure) : last?.p ?? 0.5) : 0.5
    g.points.push({ x: n.x, y: n.y, p })
  }

  const endDraw = (save: boolean) => {
    const g = drawRef.current
    drawRef.current = null
    document.removeEventListener('touchmove', blockEvent)
    hideShapePreviews()
    if (!g) return
    const p = propsRef.current

    if (FREEHAND_TOOLS.includes(g.tool)) {
      if (!save || g.points.length === 0) {
        clearLive()
        return
      }
      let pts = g.points
      if (pts.length === 1) pts = [pts[0], { ...pts[0] }] // a dot
      const snapped = g.tool === 'highlighter' && pts.length > 2 && isNearlyStraight(pts)
      if (snapped) {
        pts = [pts[0], pts[pts.length - 1]]
        clearLive()
      } else {
        drawLive(g) // final, without predicted points
        awaitingCommitRef.current = true // cleared once the saved stroke renders
      }
      const pressured = g.pointerType === 'pen' && g.tool === 'pen'
      const data: StrokeData = {
        tool: g.tool as 'pen' | 'highlighter',
        color: g.color,
        width: g.width,
        points: pts.map((q): [number, number, number?] =>
          pressured ? [+q.x.toFixed(5), +q.y.toFixed(5), +q.p.toFixed(3)] : [+q.x.toFixed(5), +q.y.toFixed(5)]
        ),
      }
      if (pressured) data.ink = 'v2'
      p.onCreateStroke(data)
      return
    }

    if (!save) return
    const dx = Math.abs(g.end.x - g.start.x)
    const dy = Math.abs(g.end.y - g.start.y)
    if (dx < MIN_DRAG && dy < MIN_DRAG) return
    const kind = g.tool === 'line' ? 'line' : g.tool === 'rect' ? 'rect' : g.tool === 'ellipse' ? 'ellipse' : null
    if (!kind) return
    p.onCreateShape({ kind, x1: g.start.x, y1: g.start.y, x2: g.end.x, y2: g.end.y, color: g.color, width: g.width })
  }

  // --- eraser gesture -------------------------------------------------------

  const eraseAt = (samples: Point[]) => {
    const r = rectRef.current
    if (!r || r.width === 0 || samples.length === 0) return
    const { annotations: anns, eraserSize: es } = propsRef.current
    const wholeStroke = getEraserMode() === 'stroke'
    const rx = es / 2 / r.width
    const ry = es / 2 / r.height
    for (const a of anns) {
      const k = keyOf(a)
      if (a.type === 'stroke') {
        const data = a.data as StrokeData
        if (!data.points?.length) continue
        let bbox = eraseBboxRef.current.get(k)
        if (!bbox) {
          bbox = strokeBbox(data.points)
          eraseBboxRef.current.set(k, bbox)
        }
        if (!samples.some((s) => bboxNear(bbox!, s, rx, ry))) continue
        let working = eraseTouchedStrokesRef.current.get(k)
        if (!working) {
          working = { points: data.points.slice(), original: data }
          eraseTouchedStrokesRef.current.set(k, working)
        }
        let changed = false
        for (let i = 0; i < working.points.length; i++) {
          const wp = working.points[i]
          if (!wp) continue
          if (samples.some((s) => withinEllipse({ x: wp[0], y: wp[1] }, s, rx, ry))) {
            working.points[i] = null
            changed = true
          }
        }
        if (changed && wholeStroke) working.points.fill(null) // touching a stroke erases all of it
        if (changed) {
          const el = annotationElRefs.current.get(k)
          if (el) {
            const runs = splitRuns(working.points)
            el.setAttribute('d', runs.map((run) => strokePath(run, data, sizeRef.current)).join(' '))
          }
        }
      } else if (a.type === 'shape') {
        if (eraseTouchedShapesRef.current.has(k)) continue
        const data = a.data as ShapeAnnotationData
        let bbox = eraseBboxRef.current.get(k)
        if (!bbox) {
          bbox = shapeBbox(data)
          eraseBboxRef.current.set(k, bbox)
        }
        if (!samples.some((s) => bboxNear(bbox!, s, rx, ry))) continue
        if (shapeSamplePoints(data).some((sp) => samples.some((s) => withinEllipse(sp, s, rx, ry)))) {
          eraseTouchedShapesRef.current.add(k)
          const el = annotationElRefs.current.get(k)
          if (el) el.style.display = 'none'
        }
      }
    }
  }

  const endErase = () => {
    if (!eraseRef.current) return
    eraseRef.current = null
    const p = propsRef.current
    // Touched annotations are tracked by their stable key: a stroke saved
    // while it was being erased has changed id (temp -> server) since, and
    // deleting the old temp id would leave the whole stroke on the page.
    const idOf = new Map(p.annotations.map((a) => [keyOf(a), a.id]))
    for (const k of eraseTouchedShapesRef.current) {
      const id = idOf.get(k)
      if (id) p.onDelete(id)
    }
    for (const [k, working] of eraseTouchedStrokesRef.current) {
      const id = idOf.get(k)
      if (!id) continue // already gone
      const runs = splitRuns(working.points)
      p.onDelete(id)
      for (const run of runs) {
        const data: StrokeData = { tool: working.original.tool, color: working.original.color, width: working.original.width, points: run }
        if (working.original.ink) data.ink = working.original.ink
        p.onCreateStroke(data)
      }
    }
    eraseTouchedStrokesRef.current = new Map()
    eraseTouchedShapesRef.current = new Set()
    eraseBboxRef.current = new Map()
  }

  const moveEraserCursor = (clientX: number, clientY: number) => {
    const c = eraserCursorRef.current
    const r = svgRef.current?.getBoundingClientRect()
    if (!c || !r) return
    c.setAttribute('cx', String(clientX - r.left))
    c.setAttribute('cy', String(clientY - r.top))
    c.setAttribute('r', String(propsRef.current.eraserSize / 2))
    c.style.display = ''
  }

  // --- finger scrolling (pencil-only mode) ------------------------------------

  const stopMomentum = () => {
    if (momentumRef.current != null) cancelAnimationFrame(momentumRef.current)
    momentumRef.current = null
  }

  const endPan = (withMomentum: boolean) => {
    const g = panRef.current
    panRef.current = null
    if (!g || !withMomentum) return
    const now = performance.now()
    const recent = g.samples.filter((s) => now - s.t < 80)
    if (recent.length < 2) return
    const first = recent[0]
    const last = recent[recent.length - 1]
    const dt = Math.max(1, last.t - first.t)
    let vx = (last.x - first.x) / dt
    let vy = (last.y - first.y) / dt
    let prev = now
    const step = (t: number) => {
      const elapsed = t - prev
      prev = t
      g.el.scrollLeft -= vx * elapsed
      g.el.scrollTop -= vy * elapsed
      const decay = Math.pow(0.92, elapsed / 16)
      vx *= decay
      vy *= decay
      if (Math.abs(vx) < 0.02 && Math.abs(vy) < 0.02) {
        momentumRef.current = null
        return
      }
      momentumRef.current = requestAnimationFrame(step)
    }
    momentumRef.current = requestAnimationFrame(step)
  }

  // --- window-level pointer handlers -----------------------------------------

  const onWindowMove = (e: PointerEvent) => {
    if (e.pointerType === 'pen') lastPenAtRef.current = inkInput.lastPenAt = performance.now()

    const draw = drawRef.current
    if (draw && e.pointerId === draw.pointerId) {
      measure() // the page may have moved; keep the line on the paper
      const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : []
      // Only samples newer than the last batch: WebKit can redeliver a batch.
      const batchStart = draw.lastTs
      for (const ev of events.length ? events : [e]) {
        const ts = ev.timeStamp || 0
        if (ts > 0 && batchStart > 0 && ts <= batchStart) continue
        pushSample(draw, ev.clientX, ev.clientY, ev.pressure)
        if (ts > draw.lastTs) draw.lastTs = ts
      }
      if (FREEHAND_TOOLS.includes(draw.tool)) {
        const predicted: Pt[] = []
        const pe = typeof e.getPredictedEvents === 'function' ? e.getPredictedEvents() : []
        for (const ev of pe.slice(0, 2)) {
          const n = toNorm(ev.clientX, ev.clientY)
          if (n) predicted.push({ x: n.x, y: n.y, p: draw.pointerType === 'pen' && ev.pressure > 0 ? Math.max(0.05, ev.pressure) : draw.points[draw.points.length - 1]?.p ?? 0.5 })
        }
        drawLive(draw, predicted)
      } else {
        updateShapePreview(draw)
      }
      return
    }

    const erase = eraseRef.current
    if (erase && e.pointerId === erase.pointerId) {
      measure()
      const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : []
      const samples: Point[] = []
      for (const ev of events.length ? events : [e]) {
        const n = toNorm(ev.clientX, ev.clientY)
        if (n) samples.push(n)
      }
      eraseAt(samples)
      moveEraserCursor(e.clientX, e.clientY)
      return
    }

    const pan = panRef.current
    if (pan && e.pointerId === pan.pointerId) {
      const dx = e.clientX - pan.lastX
      const dy = e.clientY - pan.lastY
      pan.lastX = e.clientX
      pan.lastY = e.clientY
      pan.el.scrollLeft -= dx
      pan.el.scrollTop -= dy
      pan.samples.push({ t: performance.now(), x: e.clientX, y: e.clientY })
      if (pan.samples.length > 12) pan.samples.shift()
    }
  }

  const onWindowUp = (e: PointerEvent) => {
    palmIdsRef.current.delete(e.pointerId)
    if (e.pointerType === 'pen') {
      inkInput.penDown = false
      inkInput.lastPenAt = performance.now()
    }
    if (drawRef.current && e.pointerId === drawRef.current.pointerId) {
      // A pen pointercancel (iOS system gesture) still keeps what was written.
      endDraw(e.type === 'pointerup' || drawRef.current.pointerType === 'pen')
    } else if (eraseRef.current && e.pointerId === eraseRef.current.pointerId) {
      endErase()
    } else if (panRef.current && e.pointerId === panRef.current.pointerId) {
      endPan(e.type === 'pointerup')
    }
    if (!drawRef.current && !eraseRef.current && !panRef.current) detachWindow()
  }

  const latestRef = useRef({ move: onWindowMove, up: onWindowUp })
  latestRef.current = { move: onWindowMove, up: onWindowUp }
  const stable = useRef({
    move: (e: PointerEvent) => latestRef.current.move(e),
    up: (e: PointerEvent) => latestRef.current.up(e),
    attached: false,
  }).current

  const attachWindow = () => {
    if (stable.attached) return
    stable.attached = true
    window.addEventListener('pointermove', stable.move)
    window.addEventListener('pointerup', stable.up)
    window.addEventListener('pointercancel', stable.up)
  }
  function detachWindow() {
    if (!stable.attached) return
    stable.attached = false
    window.removeEventListener('pointermove', stable.move)
    window.removeEventListener('pointerup', stable.up)
    window.removeEventListener('pointercancel', stable.up)
  }

  // --- pointerdown ---------------------------------------------------------------

  const handlePointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!active) return
    e.preventDefault()
    stopMomentum()
    const type = e.pointerType
    const now = performance.now()

    if (type === 'pen') {
      notePencilUsed()
      lastPenAtRef.current = inkInput.lastPenAt = now
      inkInput.penDown = true
      // Anything touching the glass right now is a palm.
      if (panRef.current) {
        palmIdsRef.current.add(panRef.current.pointerId)
        panRef.current = null
      }
      if (drawRef.current && drawRef.current.pointerType === 'touch') endDraw(false) // palm got there first
    }

    if (type === 'touch') {
      if (inkInput.pinching) {
        palmIdsRef.current.add(e.pointerId) // a finger of the pinch
        return
      }
      const big = (e.width || 0) > PALM_CONTACT_PX || (e.height || 0) > PALM_CONTACT_PX
      const nearPen = now - lastPenAtRef.current < PALM_WINDOW_MS
      const penDown = drawRef.current?.pointerType === 'pen' || eraseRef.current?.pointerType === 'pen'
      if (getPencilState().pencilOnly) {
        if (big || nearPen || penDown || panRef.current) {
          palmIdsRef.current.add(e.pointerId)
          return
        }
        const el = findScrollParent(svgRef.current)
        if (!el) return
        panRef.current = { kind: 'pan', pointerId: e.pointerId, el, lastX: e.clientX, lastY: e.clientY, samples: [{ t: now, x: e.clientX, y: e.clientY }] }
        attachWindow()
        return
      }
      // Finger draws (no Pencil used yet): a second finger is not writing.
      if (drawRef.current || eraseRef.current) {
        if (drawRef.current?.pointerType === 'touch') endDraw(false)
        return
      }
    }

    if (drawRef.current || eraseRef.current) return // one gesture at a time

    measure()
    const n = toNorm(e.clientX, e.clientY)
    if (!n) return
    const p = propsRef.current

    if (p.tool === 'eraser') {
      eraseRef.current = { kind: 'erase', pointerId: e.pointerId, pointerType: type }
      eraseTouchedStrokesRef.current = new Map()
      eraseTouchedShapesRef.current = new Set()
      eraseBboxRef.current = new Map()
      eraseAt([n])
      attachWindow()
      return
    }

    awaitingCommitRef.current = false
    syncCanvasSize(sizeRef.current.w, sizeRef.current.h)
    const g: DrawGesture = {
      kind: 'draw',
      pointerId: e.pointerId,
      pointerType: type,
      tool: p.tool,
      color: p.color,
      width: p.width,
      points: [],
      start: n,
      end: n,
      lastTs: e.timeStamp || 0,
    }
    drawRef.current = g
    if (FREEHAND_TOOLS.includes(g.tool)) {
      pushSample(g, e.clientX, e.clientY, e.pressure)
      drawLive(g)
    } else {
      updateShapePreview(g)
    }
    if (type === 'pen') document.addEventListener('touchmove', blockEvent, { passive: false })
    attachWindow()
  }

  // --- effects -----------------------------------------------------------------

  // Native non-passive touch listeners: Safari must never turn a touch on the
  // ink layer into a scroll, zoom, selection or loupe.
  useEffect(() => {
    const svg = svgRef.current
    if (!svg || !active) return
    svg.addEventListener('touchstart', blockEvent, { passive: false })
    svg.addEventListener('touchmove', blockEvent, { passive: false })
    return () => {
      svg.removeEventListener('touchstart', blockEvent)
      svg.removeEventListener('touchmove', blockEvent)
    }
  }, [active])

  // A two-finger pinch started on the page: drop what a finger was doing.
  const cancelTouchRef = useRef<() => void>(() => {})
  cancelTouchRef.current = () => {
    panRef.current = null
    stopMomentum()
    if (drawRef.current?.pointerType === 'touch') endDraw(false)
    if (eraseRef.current?.pointerType === 'touch') endErase()
    if (!drawRef.current && !eraseRef.current) detachWindow()
  }
  useEffect(() => onCancelTouchGestures(() => cancelTouchRef.current()), [])

  // Tool change or unmount mid-gesture.
  useEffect(() => {
    return () => {
      if (drawRef.current) endDraw(false)
      if (eraseRef.current) endErase()
      panRef.current = null
      stopMomentum()
      detachWindow()
      document.removeEventListener('touchmove', blockEvent)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool])

  // The saved stroke is now rendered: drop the live copy (no blink on lift).
  useLayoutEffect(() => {
    if (!awaitingCommitRef.current) return
    awaitingCommitRef.current = false
    if (!drawRef.current) clearLive()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [annotations])

  // Safety net if the save failed and nothing new rendered.
  useEffect(() => {
    if (!awaitingCommitRef.current) return
    const t = setTimeout(() => {
      if (awaitingCommitRef.current && !drawRef.current) {
        awaitingCommitRef.current = false
        clearLive()
      }
    }, 2000)
    return () => clearTimeout(t)
  })

  // --- rendering -----------------------------------------------------------------

  const register = (id: string) => (el: SVGGraphicsElement | null) => {
    if (el) annotationElRefs.current.set(id, el)
    else annotationElRefs.current.delete(id)
  }

  const rendered = useMemo(() => {
    if (size.w === 0) return null
    return annotations.map((a) => {
      if (a.type === 'stroke') {
        const data = a.data as StrokeData
        if (!data.points?.length) return null
        const isMarker = data.tool === 'highlighter'
        return (
          <path
            key={keyOf(a)}
            ref={register(keyOf(a))}
            d={strokePath(data.points, data, size)}
            fill={data.color}
            opacity={isMarker ? HIGHLIGHT_OPACITY : 1}
            className={isMarker ? (pageIsDark ? 'mix-blend-screen' : 'mix-blend-multiply') : undefined}
            style={{ pointerEvents: 'none' }}
          />
        )
      }
      if (a.type === 'shape') {
        const d = a.data as ShapeAnnotationData
        const x1 = d.x1 * size.w
        const y1 = d.y1 * size.h
        const x2 = d.x2 * size.w
        const y2 = d.y2 * size.h
        const common = { stroke: d.color, strokeWidth: d.width, fill: 'none', style: { pointerEvents: 'none' as const } }
        if (d.kind === 'line') return <line key={keyOf(a)} ref={register(keyOf(a))} x1={x1} y1={y1} x2={x2} y2={y2} strokeLinecap="round" {...common} />
        if (d.kind === 'rect')
          return <rect key={keyOf(a)} ref={register(keyOf(a))} x={Math.min(x1, x2)} y={Math.min(y1, y2)} width={Math.abs(x2 - x1)} height={Math.abs(y2 - y1)} {...common} />
        return <ellipse key={keyOf(a)} ref={register(keyOf(a))} cx={(x1 + x2) / 2} cy={(y1 + y2) / 2} rx={Math.abs(x2 - x1) / 2} ry={Math.abs(y2 - y1) / 2} {...common} />
      }
      return null
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [annotations, pageIsDark, size])

  const previewCommon = { stroke: color, strokeWidth: width, fill: 'none', opacity: 0.85, style: { display: 'none', pointerEvents: 'none' as const } }

  return (
    <>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${size.w || 1} ${size.h || 1}`}
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full select-none"
        style={{
          pointerEvents: active ? 'auto' : 'none',
          touchAction: active ? 'none' : undefined,
          WebkitTouchCallout: 'none',
          WebkitUserSelect: 'none',
          cursor: eraserActive ? 'none' : isDrawingTool ? 'crosshair' : undefined,
        }}
        data-pencil-only={pencilOnly ? 'true' : undefined}
        onPointerDown={handlePointerDown}
        onPointerMove={(e) => {
          if (e.pointerType === 'pen') lastPenAtRef.current = performance.now() // Pencil hover counts as "pen nearby"
          if (eraserActive && !eraseRef.current) moveEraserCursor(e.clientX, e.clientY)
        }}
        onPointerLeave={() => {
          if (eraserCursorRef.current && !eraseRef.current) eraserCursorRef.current.style.display = 'none'
        }}
      >
        {rendered}
        {tool === 'line' && <line ref={linePreviewRef} strokeLinecap="round" {...previewCommon} />}
        {tool === 'rect' && <rect ref={rectPreviewRef} {...previewCommon} />}
        {tool === 'ellipse' && <ellipse ref={ellipsePreviewRef} {...previewCommon} />}
        {eraserActive && (
          <circle
            ref={eraserCursorRef}
            r={eraserSize / 2}
            fill="rgba(148,163,184,0.25)"
            stroke="rgba(71,85,105,0.7)"
            strokeWidth={1}
            style={{ display: 'none', pointerEvents: 'none' }}
          />
        )}
      </svg>
      {/* Live stroke layer — own compositing layer, same opacity/blend as a saved stroke. */}
      <canvas
        ref={canvasRef}
        aria-hidden
        className={`absolute inset-0 h-full w-full ${tool === 'highlighter' ? (pageIsDark ? 'mix-blend-screen' : 'mix-blend-multiply') : ''}`}
        style={{ pointerEvents: 'none', willChange: 'transform', opacity: tool === 'highlighter' ? HIGHLIGHT_OPACITY : 1 }}
      />
    </>
  )
}

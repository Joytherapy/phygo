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
// LASSO (notebooks): circle strokes and shapes to select them, then drag the
// selection to move it, or delete / duplicate it from the small bar above it.
// Moving is a CSS-free SVG transform while the finger or Pencil is down
// (nothing re-renders), saved once on lift as one undo step.
//
// Kept from the previous version: highlighter straight-line snap, partial
// eraser (splits strokes, deletes touched shapes), eraser size cursor,
// line/rect/ellipse tools. Annotations are rows in `workspace_annotations`;
// the PDF itself is never modified.

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { ClipboardCopy, ClipboardPaste, Copy, Crop, GraduationCap, Loader2, Palette, Scissors, Trash2, Type, X } from 'lucide-react'
import { getStroke } from 'perfect-freehand'
import { isRepeat, outlineToPath, strokeOptions } from '@/lib/workspace/inkPath'
import type { AnnotationTool, ImageAnnotationData, ShapeAnnotationData, StrokeData, TextAnnotationData, WorkspaceAnnotation } from '@/lib/workspace/types'
import { PEN_COLORS, PEN_COLORS_ON_DARK } from '@/lib/workspace/types'
import { recognizeShape, type SnappedShape } from '@/lib/workspace/shapeSnap'
import { inkInput, onCancelTouchGestures } from '@/lib/workspace/inkGestures'
import { getEraserMode } from '@/lib/workspace/eraserMode'
import { getPenType } from '@/lib/workspace/penType'
import { getPencilState, notePencilUsed, usePencilMode } from '@/lib/workspace/pencilMode'
import { useWorkspaceUi } from '@/lib/i18n/workspaceStrings'
import { useLanguage } from '@/contexts/LanguageContext'
import { cutImageData } from '@/lib/workspace/imageCut'
import { uploadWorkspaceImage } from '@/lib/workspace/uploadImage'
import { copyToClip, getClip, placeClip, useClip } from '@/lib/workspace/inkClipboard'
import { lassoSelect, moveAnnotationData, moveLimits, polygonArea, recolorAnnotationData, scaleAnnotationData, scaleLimits, selectionBounds, type BoxBounds, type MovableData } from '@/lib/workspace/lasso'

const SEL_PAD = 8 // px between the selection and its box
const HANDLE_HIT_PX = 24 // reach of the resize handle for a fingertip
const HOLD_SNAP_MS = 500 // pen held still this long at the end of a stroke: try a shape
const HOLD_MOVE_PX = 5 // tremor allowed while holding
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

/** The copied selection whose paste pill was used or closed (see `clip`). */
let dismissedClip: unknown = null

function blockEvent(e: Event) {
  if (e.cancelable) e.preventDefault()
}

// --- stroke geometry ----------------------------------------------------

function strokePath(points: Array<[number, number, number?]>, data: Pick<StrokeData, 'tool' | 'width' | 'ink' | 'pen'>, size: Size, last = true): string {
  if (!points.length || size.w === 0) return ''
  const pressured = data.ink === 'v2' && data.tool !== 'highlighter'
  const input: number[][] = []
  for (let i = 0; i < points.length; i++) {
    const pt = points[i]
    if (pressured && isRepeat(points, i)) continue // strokes saved before the iPad dedupe fix
    input.push([pt[0] * size.w, pt[1] * size.h, pt[2] ?? 0.5])
  }
  return outlineToPath(getStroke(input, strokeOptions(data.width, pressured, last, data.tool === 'highlighter' ? 'fountain' : data.pen ?? 'fountain')))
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

type DrawGesture = {
  kind: 'draw'
  pointerId: number
  pointerType: string
  tool: AnnotationTool
  color: string
  width: number
  points: Pt[]
  start: Point
  end: Point
  lastTs: number
  /** Pen: where the tip last came to rest (client px) and the timer that
   *  turns the stroke into a shape if it stays there (see shapeSnap). */
  hold?: { x: number; y: number; timer: ReturnType<typeof setTimeout> | null }
  /** The shape the stroke became (normalized); saved instead of the ink. */
  snap?: SnappedShape
}
type EraseGesture = { kind: 'erase'; pointerId: number; pointerType: string }
type ReplaceAdd =
  | { type: 'stroke'; data: StrokeData }
  | { type: 'shape'; data: ShapeAnnotationData }
  | { type: 'text'; data: TextAnnotationData }
  | { type: 'image'; data: ImageAnnotationData }

/** The DOM element of a text note or image on the page (see their layers). */
const boxSelector = (id: string) => `[data-image-id="${id}"], [data-text-id="${id}"]`

type LassoGesture = { kind: 'lasso'; pointerId: number; pointerType: string; points: Point[] }
type MoveGesture = {
  kind: 'move'
  pointerId: number
  pointerType: string
  start: Point
  dx: number
  dy: number
  limits: { minDx: number; maxDx: number; minDy: number; maxDy: number }
  /** Set when the gesture started on the resize handle: the selection is
   *  scaled by `s` around its top-left corner instead of moved. */
  scale?: { ox: number; oy: number; s: number; min: number; max: number; centres: Map<string, { x: number; y: number }> }
}
type PanGesture = { kind: 'pan'; pointerId: number; el: HTMLElement; lastX: number; lastY: number; samples: Array<{ t: number; x: number; y: number }> }

export default function AnnotationCanvas({
  annotations,
  tool,
  color,
  width,
  onCreateStroke,
  onCreateShape,
  onDelete,
  onReplace,
  onMove,
  boxes = [],
  pageIsDark = false,
  eraserSize = 26,
  flashcard,
}: {
  annotations: WorkspaceAnnotation[] // this page's 'stroke' + 'shape' annotations only
  tool: AnnotationTool
  color: string
  width: number
  onCreateStroke: (data: StrokeData) => void
  onCreateShape: (data: ShapeAnnotationData) => void
  onDelete: (id: string) => void
  /** One undoable change: remove these annotations, add these. Returns the
   *  new ids. When given, an eraser pass is saved through it as one step. */
  onReplace?: (removeIds: string[], add: ReplaceAdd[]) => string[]
  /** Lasso move, saved as one step. The lasso tool needs onReplace and onMove. */
  onMove?: (updates: Array<{ id: string; data: MovableData }>) => void
  /** Text notes and images on this page: the lasso selects and moves them
   *  too (they are drawn by their own layers; the eraser leaves them alone). */
  boxes?: WorkspaceAnnotation[]
  /** Is the paper dark? Picks the highlighter blend mode (not the app theme). */
  pageIsDark?: boolean
  /** On-screen diameter (px) of the eraser. */
  eraserSize?: number
  /** Notebooks: the lasso selection can become a flashcard's question, then
   *  its answer (the area it covers, 0..1 of the page). */
  flashcard?: { label: string; onPick: (area: { x: number; y: number; w: number; h: number }) => void }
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
  const lassoRef = useRef<LassoGesture | null>(null)
  const moveRef = useRef<MoveGesture | null>(null)
  const lassoPathRef = useRef<SVGPathElement>(null)
  const selectionBoxRef = useRef<SVGGElement>(null)
  const selectionBarRef = useRef<HTMLDivElement>(null)
  const movedPendingRef = useRef(false)
  const [selected, setSelected] = useState<string[]>([])
  // The last lasso loop, kept for what it can do besides selecting: cut out
  // the part of an image it went round, or copy that part of a PDF page as
  // an image (when it held nothing to select). Cleared by the next touch.
  const [loop, setLoop] = useState<Point[] | null>(null)
  const [snapState, setSnapState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const [loopOnPdf, setLoopOnPdf] = useState(false)
  const ui = useWorkspaceUi()
  const { lang } = useLanguage()
  const palmIdsRef = useRef<Set<number>>(new Set())
  const lastPenAtRef = useRef(0)
  const momentumRef = useRef<number | null>(null)
  const awaitingCommitRef = useRef(false)

  const eraseTouchedStrokesRef = useRef<Map<string, { points: Array<[number, number, number?] | null>; original: StrokeData }>>(new Map())
  const eraseTouchedShapesRef = useRef<Set<string>>(new Set())
  const eraseBboxRef = useRef<Map<string, Bbox>>(new Map())

  const isDrawingTool = DRAWING_TOOLS.includes(tool)
  const eraserActive = tool === 'eraser'
  const lassoActive = tool === 'lasso'
  const active = isDrawingTool || eraserActive || lassoActive
  const busy = () => !!(drawRef.current || eraseRef.current || panRef.current || lassoRef.current || moveRef.current)

  // The lasso selection, minus anything that has left the page since (undo,
  // another device).
  const selectable = useMemo(() => (boxes.length ? [...annotations, ...boxes] : annotations), [annotations, boxes])
  const liveSelected = useMemo(() => {
    if (!selected.length) return selected
    const ids = new Set(selectable.map((a) => a.id))
    const kept = selected.filter((id) => ids.has(id))
    return kept.length === selected.length ? selected : kept
  }, [selected, selectable])

  // Latest props for the window-level handlers (which are attached once).
  const propsRef = useRef({ annotations, selectable, tool, color, width, onCreateStroke, onCreateShape, onDelete, onReplace, onMove, eraserSize, selected: liveSelected })
  propsRef.current = { annotations, selectable, tool, color, width, onCreateStroke, onCreateShape, onDelete, onReplace, onMove, eraserSize, selected: liveSelected }

  /** Text notes and images, measured where they are on screen (normalized). */
  const measureBoxes = (ids?: string[]): BoxBounds => {
    const out: BoxBounds = new Map()
    const svg = svgRef.current
    const paper = svg?.parentElement
    if (!svg || !paper) return out
    const r = svg.getBoundingClientRect()
    if (!r.width || !r.height) return out
    const wanted = ids ? new Set(ids) : null
    for (const a of propsRef.current.selectable) {
      if (a.type !== 'text' && a.type !== 'image') continue
      if (wanted && !wanted.has(a.id)) continue
      const el = paper.querySelector(boxSelector(a.id)) as HTMLElement | null
      if (!el) continue
      const b = el.getBoundingClientRect()
      out.set(a.id, { minX: (b.left - r.left) / r.width, minY: (b.top - r.top) / r.height, maxX: (b.right - r.left) / r.width, maxY: (b.bottom - r.top) / r.height })
    }
    return out
  }
  /** On-screen centres (px, page coordinates) of the selected notes and images. */
  const boxCentres = () => {
    const out = new Map<string, { x: number; y: number }>()
    const svg = svgRef.current
    const paper = svg?.parentElement
    const r = svg?.getBoundingClientRect()
    if (!paper || !r) return out
    const zoom = r.width / (sizeRef.current.w || r.width)
    const set = new Set(propsRef.current.selected)
    for (const a of propsRef.current.selectable) {
      if ((a.type !== 'text' && a.type !== 'image') || !set.has(a.id)) continue
      const el = paper.querySelector(boxSelector(a.id)) as HTMLElement | null
      if (!el) continue
      const q = el.getBoundingClientRect()
      out.set(a.id, { x: (q.left + q.width / 2 - r.left) / zoom, y: (q.top + q.height / 2 - r.top) / zoom })
    }
    return out
  }

  const boundsOfSelection = () => {
    const p = propsRef.current
    return p.selected.length ? selectionBounds(p.selectable, p.selected, measureBoxes(p.selected)) : null
  }

  // The selection's box, measured after each render (text notes and images
  // are only sized on screen).
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [toText, setToText] = useState<'idle' | 'busy' | 'failed'>('idle')
  useEffect(() => setToText((t) => (t === 'busy' ? t : 'idle')), [liveSelected])
  useEffect(() => setPaletteOpen(false), [liveSelected]) // a new selection starts with the palette closed
  const [selectedBounds, setSelectedBounds] = useState<ReturnType<typeof selectionBounds>>(null)
  const lastSelectableRef = useRef(selectable)
  useLayoutEffect(() => {
    // The moved annotations have rendered at their new place: drop the drag
    // offset (before measuring, so the box is measured where they now are).
    if (movedPendingRef.current && lastSelectableRef.current !== selectable) {
      movedPendingRef.current = false
      setMoveTransform(0, 0)
    }
    lastSelectableRef.current = selectable
    const b = boundsOfSelection()
    setSelectedBounds((prev) =>
      prev === b || (prev && b && prev.minX === b.minX && prev.minY === b.minY && prev.maxX === b.maxX && prev.maxY === b.maxY) ? prev : b
    )
  })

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
      { tool: g.tool as StrokeData['tool'], width: g.width, ink: pressured ? 'v2' : undefined, pen: g.tool === 'pen' && getPenType() !== 'fountain' ? (getPenType() as 'ball' | 'brush') : undefined },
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

  // --- draw and hold: a held pen stroke becomes a clean shape -----------------

  const armHold = (g: DrawGesture, x: number, y: number) => {
    if (g.tool !== 'pen' || g.snap) return
    const h = g.hold
    if (h && Math.hypot(x - h.x, y - h.y) <= HOLD_MOVE_PX) return // still resting
    if (h?.timer) clearTimeout(h.timer)
    g.hold = { x, y, timer: setTimeout(() => trySnap(g), HOLD_SNAP_MS) }
  }

  const trySnap = (g: DrawGesture) => {
    if (drawRef.current !== g || g.snap) return
    const { w, h } = sizeRef.current
    if (!w || !h) return
    const shape = recognizeShape(g.points.map((q) => ({ x: q.x * w, y: q.y * h })))
    if (!shape) return
    g.snap = { ...shape, x1: shape.x1 / w, y1: shape.y1 / h, x2: shape.x2 / w, y2: shape.y2 / h }
    clearLive()
    showSnapPreview(g)
  }

  const showSnapPreview = (g: DrawGesture) => {
    const sn = g.snap
    if (!sn) return
    updateShapePreview({ ...g, tool: sn.kind, start: { x: sn.x1, y: sn.y1 }, end: { x: sn.x2, y: sn.y2 } })
  }

  const endDraw = (save: boolean) => {
    const g = drawRef.current
    drawRef.current = null
    if (g?.hold?.timer) clearTimeout(g.hold.timer)
    document.removeEventListener('touchmove', blockEvent)
    hideShapePreviews()
    if (!g) return
    const p = propsRef.current

    if (g.snap) {
      clearLive()
      if (save) p.onCreateShape({ ...g.snap, color: g.color, width: g.width })
      return
    }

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
      const nib = getPenType()
      if (g.tool === 'pen' && nib !== 'fountain') data.pen = nib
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
    if (p.onReplace) {
      // One undo step for the whole pass: the touched strokes and shapes go,
      // the pieces left over come in.
      const removeIds: string[] = []
      const add: Array<{ type: 'stroke'; data: StrokeData }> = []
      for (const k of eraseTouchedShapesRef.current) {
        const id = idOf.get(k)
        if (id) removeIds.push(id)
      }
      for (const [k, working] of eraseTouchedStrokesRef.current) {
        const id = idOf.get(k)
        if (!id || !working.points.some((pt) => pt === null)) continue // already gone, or not actually erased
        removeIds.push(id)
        for (const run of splitRuns(working.points)) {
          const data: StrokeData = { tool: working.original.tool, color: working.original.color, width: working.original.width, points: run, ...(working.original.ink ? { ink: working.original.ink } : {}), ...(working.original.pen ? { pen: working.original.pen } : {}) }
          if (working.original.ink) data.ink = working.original.ink
          add.push({ type: 'stroke', data })
        }
      }
      if (removeIds.length) p.onReplace(removeIds, add)
      eraseTouchedStrokesRef.current = new Map()
      eraseTouchedShapesRef.current = new Set()
      eraseBboxRef.current = new Map()
      return
    }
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
        const data: StrokeData = { tool: working.original.tool, color: working.original.color, width: working.original.width, points: run, ...(working.original.ink ? { ink: working.original.ink } : {}), ...(working.original.pen ? { pen: working.original.pen } : {}) }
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

  // --- lasso ------------------------------------------------------------------

  const setLassoPath = (pts: Point[]) => {
    const el = lassoPathRef.current
    if (!el) return
    if (pts.length < 2) {
      el.style.display = 'none'
      return
    }
    el.setAttribute('d', 'M' + pts.map((q) => { const v = toPx(q); return `${v.x.toFixed(1)},${v.y.toFixed(1)}` }).join(' L') + ' Z')
    el.style.display = ''
  }

  const endLasso = (save: boolean) => {
    const g = lassoRef.current
    lassoRef.current = null
    setLassoPath([])
    if (!g || !save) return
    const r = rectRef.current
    const areaPx = r ? polygonArea(g.points) * r.width * r.height : 0
    // A tap (or a scribble too small to be a loop) just clears the selection.
    if (g.points.length < 3 || areaPx < 100) {
      setSelected([])
      setLoop(null)
      return
    }
    setSelected(lassoSelect(propsRef.current.selectable, g.points, measureBoxes()))
    setLoop(g.points)
    setLoopOnPdf(!!pdfCanvas())
    setSnapState('idle')
  }

  /** The page's own PDF rendering (react-pdf), when this canvas is over one. */
  const pdfCanvas = () => (svgRef.current?.parentElement?.querySelector('canvas.react-pdf__Page__canvas') as HTMLCanvasElement | null) ?? null

  /** The cut-out copy the loop makes of an image (only when exactly one image
   *  is partly inside it, and nothing else is selected). */
  const loopCut = useMemo(() => {
    if (!loop || !size.w || !size.h) return null
    const cuts: Array<{ id: string; data: ImageAnnotationData }> = []
    for (const a of selectable) {
      if (a.type !== 'image') continue
      const data = cutImageData(a.data as ImageAnnotationData, loop, size.w, size.h)
      if (data) cuts.push({ id: a.id, data })
    }
    if (cuts.length !== 1) return null
    return liveSelected.every((id) => id === cuts[0].id) ? cuts[0] : null
  }, [loop, selectable, size, liveSelected])

  const cutLoop = () => {
    const p = propsRef.current
    if (!loopCut || !p.onReplace) return
    setLoop(null)
    setSelected(p.onReplace([], [{ type: 'image', data: loopCut.data }]))
  }

  /** "Copy as image": the part of the PDF page inside the loop's box becomes
   *  an image on the page, right over it and selected, ready to move. */
  const snapLoop = async () => {
    const src = pdfCanvas()
    if (!loop || !src || !src.width || !propsRef.current.onReplace || snapState === 'busy') return
    let minX = 1
    let minY = 1
    let maxX = 0
    let maxY = 0
    for (const q of loop) {
      minX = Math.min(minX, Math.max(0, q.x))
      minY = Math.min(minY, Math.max(0, q.y))
      maxX = Math.max(maxX, Math.min(1, q.x))
      maxY = Math.max(maxY, Math.min(1, q.y))
    }
    const sw = (maxX - minX) * src.width
    const sh = (maxY - minY) * src.height
    if (sw < 4 || sh < 4) return
    const k = Math.min(1, 2048 / Math.max(sw, sh))
    const out = document.createElement('canvas')
    out.width = Math.max(1, Math.round(sw * k))
    out.height = Math.max(1, Math.round(sh * k))
    const ctx = out.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, out.width, out.height)
    ctx.drawImage(src, minX * src.width, minY * src.height, sw, sh, 0, 0, out.width, out.height)
    setSnapState('busy')
    const blob = await new Promise<Blob | null>((res) => out.toBlob(res, 'image/png'))
    const up = blob ? await uploadWorkspaceImage(blob, 'png') : null
    if (!up || 'error' in up) {
      setSnapState('failed')
      return
    }
    setSnapState('idle')
    setLoop(null)
    const cur = propsRef.current
    if (!cur.onReplace) return
    const data: ImageAnnotationData = { storageKey: up.storageKey, naturalWidth: out.width, naturalHeight: out.height, x: minX, y: minY, width: maxX - minX }
    setSelected(cur.onReplace([], [{ type: 'image', data }]))
  }

  /** Shifts (or scales, see MoveGesture.scale) the selected ink on screen
   *  while it is dragged (no re-render). */
  const setMoveTransform = (dxPx: number, dyPx: number, sc?: { s: number; oxPx: number; oyPx: number; centres: Map<string, { x: number; y: number }> }) => {
    if (sc && sc.s !== 1) return setScaleTransform(sc.s, sc.oxPx, sc.oyPx, sc.centres)
    const t = dxPx || dyPx ? `translate(${dxPx.toFixed(2)} ${dyPx.toFixed(2)})` : null
    const { annotations: anns, selectable, selected: sel } = propsRef.current
    const set = new Set(sel)
    const els: Array<Element | null> = anns.filter((a) => set.has(a.id)).map((a) => annotationElRefs.current.get(keyOf(a)) ?? null)
    els.push(selectionBoxRef.current)
    for (const el of els) {
      if (!el) continue
      if (t) el.setAttribute('transform', t)
      else el.removeAttribute('transform')
    }
    // Text notes and images: CSS `translate`, which leaves their own
    // `transform` (an image's rotation) alone.
    const paper = svgRef.current?.parentElement
    if (!paper) return
    for (const a of selectable) {
      if ((a.type !== 'text' && a.type !== 'image') || !set.has(a.id)) continue
      const el = paper.querySelector(boxSelector(a.id)) as HTMLElement | null
      if (el) {
        el.style.translate = t ? `${dxPx.toFixed(2)}px ${dyPx.toFixed(2)}px` : ''
        el.style.scale = ''
      }
    }
  }

  /** The selection scaled by `s` around (oxPx, oyPx), on screen only. Text
   *  notes and images grow around their own centre (CSS `scale`, which keeps
   *  an image's rotation) and are shifted so that centre lands where the
   *  scaling puts it. */
  const setScaleTransform = (s: number, oxPx: number, oyPx: number, centres: Map<string, { x: number; y: number }>) => {
    const t = `matrix(${s.toFixed(4)} 0 0 ${s.toFixed(4)} ${(oxPx * (1 - s)).toFixed(2)} ${(oyPx * (1 - s)).toFixed(2)})`
    const { annotations: anns, selectable, selected: sel } = propsRef.current
    const set = new Set(sel)
    const els: Array<Element | null> = anns.filter((a) => set.has(a.id)).map((a) => annotationElRefs.current.get(keyOf(a)) ?? null)
    els.push(selectionBoxRef.current)
    for (const el of els) el?.setAttribute('transform', t)
    const paper = svgRef.current?.parentElement
    if (!paper) return
    for (const a of selectable) {
      if ((a.type !== 'text' && a.type !== 'image') || !set.has(a.id)) continue
      const el = paper.querySelector(boxSelector(a.id)) as HTMLElement | null
      const c = centres.get(a.id)
      if (!el || !c) continue
      el.style.translate = `${((s - 1) * (c.x - oxPx)).toFixed(2)}px ${((s - 1) * (c.y - oyPx)).toFixed(2)}px`
      el.style.scale = s.toFixed(4)
    }
  }

  /** Where the resize handle is (normalized), for the selection box `b`. */
  const handleAt = (b: { maxX: number; maxY: number }) => {
    const { w, h } = sizeRef.current
    return w && h ? { x: b.maxX + SEL_PAD / w, y: b.maxY + SEL_PAD / h } : null
  }
  const onHandle = (n: Point): boolean => {
    const p = propsRef.current
    if (p.tool !== 'lasso' || !p.selected.length || !p.onMove) return false
    const b = boundsOfSelection()
    const r = rectRef.current
    const h = b && handleAt(b)
    if (!h || !r) return false
    return Math.hypot((n.x - h.x) * r.width, (n.y - h.y) * r.height) <= HANDLE_HIT_PX
  }

  const endMove = (save: boolean) => {
    const g = moveRef.current
    moveRef.current = null
    document.removeEventListener('touchmove', blockEvent)
    if (selectionBarRef.current) selectionBarRef.current.style.visibility = ''
    if (!g) return
    const p = propsRef.current
    const movedPx = g.scale ? Math.abs(g.scale.s - 1) * 100 : Math.hypot(g.dx * sizeRef.current.w, g.dy * sizeRef.current.h)
    if (!save || movedPx < 1 || !p.onMove) {
      setMoveTransform(0, 0)
      return
    }
    const set = new Set(p.selected)
    const sc = g.scale
    const updates = p.selectable
      .filter((a) => set.has(a.id))
      .map((a) => ({ id: a.id, data: sc ? scaleAnnotationData(a, sc.ox, sc.oy, sc.s) : moveAnnotationData(a, g.dx, g.dy) }))
    // The shift stays on screen until the moved ink has rendered (no jump back).
    movedPendingRef.current = true
    p.onMove(updates)
  }

  /** Is this point (normalized) on the current lasso selection's box? */
  const onSelection = (n: Point): boolean => {
    const p = propsRef.current
    if (p.tool !== 'lasso' || !p.selected.length) return false
    const b = boundsOfSelection()
    const r = rectRef.current
    if (!b || !r) return false
    const padX = 16 / r.width
    const padY = 16 / r.height
    return (n.x >= b.minX - padX && n.x <= b.maxX + padX && n.y >= b.minY - padY && n.y <= b.maxY + padY) || onHandle(n)
  }

  const deleteSelection = () => {
    const p = propsRef.current
    if (!p.onReplace || !p.selected.length) return
    p.onReplace(p.selected, [])
    setSelected([])
  }

  /** The selected handwriting (pen ink, not highlighter or shapes). */
  const selectedInk = () => {
    const p = propsRef.current
    const set = new Set(p.selected)
    return p.annotations.filter((a) => set.has(a.id) && a.type === 'stroke' && (a.data as StrokeData).tool !== 'highlighter')
  }

  /**
   * "Convert to text": the selected handwriting is drawn black on white into
   * a small PNG, read by the server, and replaced by a text note in its place
   * (same colour), as one undo step that brings the ink back.
   */
  const convertSelectionToText = async () => {
    const p = propsRef.current
    const ink = selectedInk()
    const { w, h } = sizeRef.current
    if (!p.onReplace || !ink.length || !w || !h || toText === 'busy') return
    const b = selectionBounds(ink, ink.map((a) => a.id))
    if (!b) return
    const PAD = 16
    const bw = (b.maxX - b.minX) * w + PAD * 2
    const bh = (b.maxY - b.minY) * h + PAD * 2
    const k = Math.min(2, 1024 / Math.max(bw, bh))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bw * k))
    canvas.height = Math.max(1, Math.round(bh * k))
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = '#FFFFFF'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.setTransform(k, 0, 0, k, (PAD - b.minX * w) * k, (PAD - b.minY * h) * k)
    ctx.fillStyle = '#000000'
    for (const a of ink) {
      const d = a.data as StrokeData
      const path = strokePath(d.points, { tool: 'pen', width: Math.max(1.5, d.width), ink: d.ink, pen: d.pen }, { w, h })
      if (path) ctx.fill(new Path2D(path))
    }
    setToText('busy')
    try {
      const res = await fetch('/api/workspace/handwriting', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: canvas.toDataURL('image/png'), language: lang }),
      })
      const json = await res.json().catch(() => null)
      const text = typeof json?.text === 'string' ? json.text.trim() : ''
      if (!res.ok || !text) throw new Error('no text')
      const lines = Math.max(1, text.split('\n').length)
      const fontSize = Math.round(Math.min(40, Math.max(12, (((b.maxY - b.minY) * h) / lines) * 0.6)))
      const color = (ink[0].data as StrokeData).color
      const cur = propsRef.current
      if (!cur.onReplace) return
      const ids = cur.onReplace(
        ink.map((a) => a.id),
        [{ type: 'text', data: { x: b.minX, y: b.minY, body: text, color, fontSize, width: Math.min(1 - b.minX, Math.max(0.15, b.maxX - b.minX + 0.02)) } }]
      )
      setSelected(ids)
      setToText('idle')
    } catch {
      setToText('failed')
    }
  }

  /** Gives the selection another colour, as one undo step. */
  const recolorSelection = (c: string) => {
    const p = propsRef.current
    setPaletteOpen(false)
    if (!p.onMove || !p.selected.length) return
    const set = new Set(p.selected)
    const updates: Array<{ id: string; data: MovableData }> = []
    for (const a of p.selectable) {
      if (!set.has(a.id)) continue
      const data = recolorAnnotationData(a, c)
      if (data) updates.push({ id: a.id, data })
    }
    if (updates.length) p.onMove(updates)
  }

  // Copy: kept on this device, pasted on any page (see inkClipboard).
  const [copiedFlash, setCopiedFlash] = useState(false)
  const copySelection = () => {
    const p = propsRef.current
    if (!p.selected.length) return
    const set = new Set(p.selected)
    const rows = p.selectable.filter((a) => set.has(a.id) && ['stroke', 'shape', 'text', 'image'].includes(a.type))
    const { w, h } = sizeRef.current
    if (!rows.length || !(w > 0) || !(h > 0)) return
    copyToClip({ items: rows.map((a) => ({ type: a.type, data: a.data }) as ReplaceAdd), ratio: h / w, sourceIds: rows.map((a) => a.id) })
    setCopiedFlash(true)
    window.setTimeout(() => setCopiedFlash(false), 1200)
  }
  const pasteClip = () => {
    const p = propsRef.current
    const c = getClip()
    dismissedClip = c
    const { w, h } = sizeRef.current
    if (!c || !p.onReplace || !(w > 0) || !(h > 0)) return
    const here = new Set(p.selectable.map((a) => a.id))
    const add = placeClip(c, h / w, c.sourceIds.some((id) => here.has(id))) as ReplaceAdd[]
    setSelected(p.onReplace([], add)) // pasted and selected, ready to move
  }
  const clipNow = useClip()
  // The paste pill goes once used or dismissed, until something new is copied.
  const [, forceClip] = useState(0)
  const clip = clipNow && clipNow !== dismissedClip ? clipNow : null
  const hideClip = () => {
    dismissedClip = clipNow
    forceClip((n) => n + 1)
  }

  const duplicateSelection = () => {
    const p = propsRef.current
    if (!p.onReplace || !p.selected.length) return
    const set = new Set(p.selected)
    const rows = p.selectable.filter((a) => set.has(a.id) && ['stroke', 'shape', 'text', 'image'].includes(a.type))
    const b = boundsOfSelection()
    if (!b) return
    // The copy lands a little down and to the right, or the other way near the edge.
    const lim = moveLimits(b)
    const OFF = 0.05
    const dx = lim.maxDx >= OFF ? OFF : Math.max(-OFF, lim.minDx)
    const dy = lim.maxDy >= OFF ? OFF : Math.max(-OFF, lim.minDy)
    const add = rows.map((a) => ({ type: a.type, data: moveAnnotationData(a, dx, dy) }) as ReplaceAdd)
    setSelected(p.onReplace([], add))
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
      if (draw.snap) return // became a shape: it stays as it is until the lift
      armHold(draw, e.clientX, e.clientY)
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

    const mv = moveRef.current
    if (mv && e.pointerId === mv.pointerId) {
      measure()
      const n = toNorm(e.clientX, e.clientY)
      if (!n) return
      const sc = mv.scale
      if (sc) {
        // How far along the corner's diagonal the finger is, as a ratio.
        const { w, h } = sizeRef.current
        const dX = (mv.start.x - sc.ox) * w
        const dY = (mv.start.y - sc.oy) * h
        const len2 = dX * dX + dY * dY
        if (len2 < 1) return
        const t = (((n.x - sc.ox) * w) * dX + ((n.y - sc.oy) * h) * dY) / len2
        sc.s = Math.min(sc.max, Math.max(sc.min, t))
        setMoveTransform(0, 0, { s: sc.s, oxPx: sc.ox * w, oyPx: sc.oy * h, centres: sc.centres })
        return
      }
      mv.dx = Math.min(mv.limits.maxDx, Math.max(mv.limits.minDx, n.x - mv.start.x))
      mv.dy = Math.min(mv.limits.maxDy, Math.max(mv.limits.minDy, n.y - mv.start.y))
      setMoveTransform(mv.dx * sizeRef.current.w, mv.dy * sizeRef.current.h)
      return
    }

    const lasso = lassoRef.current
    if (lasso && e.pointerId === lasso.pointerId) {
      measure()
      const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : []
      for (const ev of events.length ? events : [e]) {
        const n = toNorm(ev.clientX, ev.clientY)
        if (!n) continue
        const last = lasso.points[lasso.points.length - 1]
        if (last && Math.hypot((n.x - last.x) * sizeRef.current.w, (n.y - last.y) * sizeRef.current.h) < 2) continue
        lasso.points.push(n)
      }
      setLassoPath(lasso.points)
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
    } else if (lassoRef.current && e.pointerId === lassoRef.current.pointerId) {
      endLasso(e.type === 'pointerup' || lassoRef.current.pointerType === 'pen')
    } else if (moveRef.current && e.pointerId === moveRef.current.pointerId) {
      endMove(e.type === 'pointerup' || moveRef.current.pointerType === 'pen')
    } else if (panRef.current && e.pointerId === panRef.current.pointerId) {
      endPan(e.type === 'pointerup')
    }
    if (!busy()) detachWindow()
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
      const penDown =
        drawRef.current?.pointerType === 'pen' ||
        eraseRef.current?.pointerType === 'pen' ||
        lassoRef.current?.pointerType === 'pen' ||
        moveRef.current?.pointerType === 'pen'
      if (getPencilState().pencilOnly) {
        if (big || penDown || panRef.current || (nearPen && !lassoActive)) {
          palmIdsRef.current.add(e.pointerId)
          return
        }
        // Lasso: a finger on the selection drags it (as in GoodNotes); a
        // finger anywhere else still scrolls the page.
        measure()
        const at = toNorm(e.clientX, e.clientY)
        const dragSelection = !!at && onSelection(at) && !drawRef.current && !eraseRef.current && !lassoRef.current && !moveRef.current
        if (!dragSelection) {
          const el = findScrollParent(svgRef.current)
          if (!el) return
          panRef.current = { kind: 'pan', pointerId: e.pointerId, el, lastX: e.clientX, lastY: e.clientY, samples: [{ t: now, x: e.clientX, y: e.clientY }] }
          attachWindow()
          return
        }
        // else: falls through to the lasso code below, like the Pencil.
      }
      // Finger draws (no Pencil used yet): a second finger is not writing.
      if (drawRef.current || eraseRef.current || lassoRef.current || moveRef.current) {
        if (drawRef.current?.pointerType === 'touch') endDraw(false)
        if (lassoRef.current?.pointerType === 'touch') endLasso(false)
        if (moveRef.current?.pointerType === 'touch') endMove(false)
        return
      }
    }

    if (drawRef.current || eraseRef.current || lassoRef.current || moveRef.current) return // one gesture at a time
    if (e.pointerType === 'touch') inkInput.fingerInkAt = performance.now() // a finger is writing, not turning the page

    measure()
    const n = toNorm(e.clientX, e.clientY)
    if (!n) return
    const p = propsRef.current

    if (p.tool === 'lasso') {
      const b = boundsOfSelection()
      setLoop(null) // a kept loop (see `loop`) goes with the next touch
      if (b && onHandle(n)) {
        // The corner handle: scale the selection from its top-left corner.
        const { min, max } = scaleLimits(b, sizeRef.current.w, sizeRef.current.h)
        moveRef.current = {
          kind: 'move',
          pointerId: e.pointerId,
          pointerType: type,
          start: handleAt(b) ?? n,
          dx: 0,
          dy: 0,
          limits: moveLimits(b),
          scale: { ox: b.minX, oy: b.minY, s: 1, min, max, centres: boxCentres() },
        }
        if (selectionBarRef.current) selectionBarRef.current.style.visibility = 'hidden'
      } else if (b && onSelection(n)) {
        // Inside the selection: drag it.
        moveRef.current = { kind: 'move', pointerId: e.pointerId, pointerType: type, start: n, dx: 0, dy: 0, limits: moveLimits(b) }
        if (selectionBarRef.current) selectionBarRef.current.style.visibility = 'hidden'
      } else {
        // Anywhere else: draw a new loop.
        lassoRef.current = { kind: 'lasso', pointerId: e.pointerId, pointerType: type, points: [n] }
        if (p.selected.length) setSelected([])
      }
      if (type === 'pen') document.addEventListener('touchmove', blockEvent, { passive: false })
      attachWindow()
      return
    }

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
      armHold(g, e.clientX, e.clientY)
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
    if (lassoRef.current?.pointerType === 'touch') endLasso(false)
    if (moveRef.current?.pointerType === 'touch') endMove(false)
    if (!busy()) detachWindow()
  }
  useEffect(() => onCancelTouchGestures(() => cancelTouchRef.current()), [])

  // Tool change or unmount mid-gesture.
  useEffect(() => {
    return () => {
      if (drawRef.current) endDraw(false)
      if (eraseRef.current) endErase()
      if (lassoRef.current) endLasso(false)
      if (moveRef.current) endMove(false)
      setSelected([])
      setLoop(null)
      panRef.current = null
      stopMomentum()
      detachWindow()
      document.removeEventListener('touchmove', blockEvent)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool])

  // Delete / Backspace removes the lasso selection (keyboard on iPad or desktop).
  useEffect(() => {
    if (!lassoActive || !liveSelected.length) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      e.preventDefault()
      deleteSelection()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lassoActive, liveSelected])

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

  // A loop that selected nothing: what it can still do, or a short "nothing
  // here" that clears itself (instead of the loop just vanishing).
  const loopOffer = lassoActive && loop && !liveSelected.length && onReplace ? { cut: !!loopCut, snap: !loopCut && loopOnPdf } : null
  const loopEmpty = !!loopOffer && !loopOffer.cut && !loopOffer.snap
  useEffect(() => {
    if (!loopEmpty) return
    const t = window.setTimeout(() => setLoop(null), 2500)
    return () => window.clearTimeout(t)
  }, [loopEmpty, loop])
  const loopBox = (() => {
    if (!loopOffer || !loop || !size.w) return null
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (const q of loop) {
      x0 = Math.min(x0, q.x * size.w)
      y0 = Math.min(y0, q.y * size.h)
      x1 = Math.max(x1, q.x * size.w)
      y1 = Math.max(y1, q.y * size.h)
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
  })()

  const selBox =
    lassoActive && selectedBounds && size.w > 0
      ? {
          x: selectedBounds.minX * size.w - SEL_PAD,
          y: selectedBounds.minY * size.h - SEL_PAD,
          w: (selectedBounds.maxX - selectedBounds.minX) * size.w + SEL_PAD * 2,
          h: (selectedBounds.maxY - selectedBounds.minY) * size.h + SEL_PAD * 2,
        }
      : null
  const barBtn =
    'flex h-9 w-9 items-center justify-center rounded-lg text-ink/70 dark:text-white/70 hover:bg-ink/5 dark:hover:bg-white/10 transition-colors'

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
          cursor: eraserActive ? 'none' : isDrawingTool || lassoActive ? 'crosshair' : undefined,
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
        {/* Shape previews; with the pen, for a stroke held into a shape. */}
        {(tool === 'line' || tool === 'pen') && <line ref={linePreviewRef} strokeLinecap="round" {...previewCommon} />}
        {(tool === 'rect' || tool === 'pen') && <rect ref={rectPreviewRef} {...previewCommon} />}
        {(tool === 'ellipse' || tool === 'pen') && <ellipse ref={ellipsePreviewRef} {...previewCommon} />}
        {lassoActive && (
          <path
            ref={lassoPathRef}
            data-lasso-loop
            fill="rgba(124,131,255,0.08)"
            stroke="#7C83FF"
            strokeWidth={1.5}
            strokeDasharray="6 4"
            strokeLinejoin="round"
            style={{ display: 'none', pointerEvents: 'none' }}
          />
        )}
        {loopOffer && loop && size.w > 0 && (
          <path
            data-lasso-kept
            d={'M' + loop.map((q) => `${(q.x * size.w).toFixed(1)},${(q.y * size.h).toFixed(1)}`).join(' L') + ' Z'}
            fill="rgba(124,131,255,0.08)"
            stroke="#7C83FF"
            strokeWidth={1.5}
            strokeDasharray="6 4"
            strokeLinejoin="round"
            style={{ pointerEvents: 'none', opacity: loopEmpty ? 0.5 : 1 }}
          />
        )}
        {selBox && (
          <g ref={selectionBoxRef} style={{ pointerEvents: 'none' }}>
          <rect
            data-lasso-selection
            x={selBox.x}
            y={selBox.y}
            width={selBox.w}
            height={selBox.h}
            rx={6}
            fill="rgba(124,131,255,0.06)"
            stroke="#7C83FF"
            strokeWidth={1.25}
            strokeDasharray="5 4"
          />
          {onMove && (
            // Resize handle (bottom-right corner).
            <circle data-lasso-resize cx={selBox.x + selBox.w} cy={selBox.y + selBox.h} r={8} fill="#7C83FF" stroke="#fff" strokeWidth={2} />
          )}
          </g>
        )}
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
      {selBox && onReplace && (
        <div
          ref={selectionBarRef}
          className="absolute z-30 flex items-center gap-0.5 rounded-xl border border-black/[0.09] dark:border-white/10 bg-white dark:bg-[#171821] p-0.5 shadow-lift"
          style={{ left: Math.max(0, selBox.x), top: selBox.y >= 48 ? selBox.y - 46 : selBox.y + selBox.h + 6, pointerEvents: 'auto' }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {loopCut && (
            <button type="button" onClick={cutLoop} data-lasso-cut aria-label={ui.annotate.lassoCut} title={ui.annotate.lassoCut} className={barBtn}>
              <Scissors size={16} />
            </button>
          )}
          <button
            type="button"
            onClick={() => setPaletteOpen((o) => !o)}
            aria-label={ui.annotate.lassoColor}
            title={ui.annotate.lassoColor}
            aria-expanded={paletteOpen}
            className={barBtn}
          >
            <Palette size={16} />
          </button>
          {paletteOpen &&
            ((q: readonly string[]) => (q.some((c) => c.toLowerCase() === color.toLowerCase()) ? q : [...q, color]))(pageIsDark ? PEN_COLORS_ON_DARK : PEN_COLORS).map((c) => (
              <button key={c} type="button" onClick={() => recolorSelection(c)} aria-label={`${ui.annotate.lassoColor} ${c}`} data-lasso-color={c} className="flex h-9 w-7 items-center justify-center">
                <span className="h-5 w-5 rounded-full ring-1 ring-black/15 dark:ring-white/20" style={{ background: c }} />
              </button>
            ))}
          {selectedInk().length > 0 && (
            <button
              type="button"
              onClick={convertSelectionToText}
              disabled={toText === 'busy'}
              aria-label={toText === 'busy' ? ui.annotate.lassoToTextBusy : ui.annotate.lassoToText}
              title={ui.annotate.lassoToText}
              className={barBtn}
            >
              {toText === 'busy' ? <Loader2 size={16} className="animate-spin" /> : <Type size={16} />}
            </button>
          )}
          {toText === 'failed' && (
            <span role="status" className="px-2 text-xs text-red-600 dark:text-red-400">
              {ui.annotate.lassoToTextFailed}
            </span>
          )}
          {flashcard && selectedBounds && (
            <button
              type="button"
              onClick={() => {
                const pad = 0.01
                const x = Math.max(0, selectedBounds.minX - pad)
                const y = Math.max(0, selectedBounds.minY - pad)
                flashcard.onPick({ x, y, w: Math.min(1, selectedBounds.maxX + pad) - x, h: Math.min(1, selectedBounds.maxY + pad) - y })
                setSelected([])
                setLoop(null)
              }}
              data-lasso-flashcard
              className="mx-0.5 flex h-8 items-center gap-1 rounded-lg bg-[#7C83FF] px-2.5 text-xs font-semibold text-white hover:bg-[#6B72F0] transition-colors"
            >
              <GraduationCap size={16} />
              {flashcard.label}
            </button>
          )}
          <button type="button" onClick={copySelection} aria-label={ui.annotate.lassoCopy} title={ui.annotate.lassoCopy} data-lasso-copy className={barBtn}>
            {copiedFlash ? <span className="px-1 text-xs font-medium text-[#7C83FF]">{ui.annotate.lassoCopied}</span> : <ClipboardCopy size={16} />}
          </button>
          <button type="button" onClick={duplicateSelection} aria-label={ui.annotate.lassoDuplicate} title={ui.annotate.lassoDuplicate} className={barBtn}>
            <Copy size={16} />
          </button>
          <button type="button" onClick={deleteSelection} aria-label={ui.annotate.lassoDelete} title={ui.annotate.lassoDelete} className={barBtn}>
            <Trash2 size={16} />
          </button>
        </div>
      )}
      {lassoActive && onReplace && clip && !selBox && !loopOffer && (
        // Something copied: paste it here (another page, notebook or PDF too).
        <div className="absolute left-1/2 top-3 z-30 -translate-x-1/2" data-lasso-paste-pill style={{ pointerEvents: 'auto' }} onPointerDown={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={pasteClip}
            data-lasso-paste
            className="flex items-center gap-1.5 rounded-xl border border-black/[0.09] dark:border-white/10 bg-white dark:bg-[#171821] px-3 py-2 text-sm text-ink/80 dark:text-white/80 shadow-lift hover:bg-ink/5 dark:hover:bg-white/10"
          >
            <ClipboardPaste size={16} />
            {ui.annotate.lassoPaste}
          </button>
          <button
            type="button"
            onClick={hideClip}
            aria-label={ui.annotate.lassoPasteHide}
            title={ui.annotate.lassoPasteHide}
            data-lasso-paste-hide
            className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full border border-black/[0.09] dark:border-white/10 bg-white dark:bg-[#171821] text-ink/60 dark:text-white/60 shadow-soft"
          >
            <X size={12} />
          </button>
        </div>
      )}
      {loopOffer && loopBox && (
        <div
          data-lasso-offer
          className="absolute z-30 flex items-center gap-1 rounded-xl border border-black/[0.09] dark:border-white/10 bg-white dark:bg-[#171821] p-0.5 shadow-lift"
          style={{ left: Math.max(0, loopBox.x), top: loopBox.y >= 48 ? loopBox.y - 46 : loopBox.y + loopBox.h + 6, pointerEvents: 'auto' }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {loopOffer.cut && (
            <button type="button" onClick={cutLoop} data-lasso-cut className={`${barBtn} w-auto gap-1.5 px-2.5 text-sm`}>
              <Scissors size={16} />
              {ui.annotate.lassoCut}
            </button>
          )}
          {loopOffer.snap && (
            <button type="button" onClick={snapLoop} disabled={snapState === 'busy'} data-lasso-snap className={`${barBtn} w-auto gap-1.5 px-2.5 text-sm`}>
              {snapState === 'busy' ? <Loader2 size={16} className="animate-spin" /> : <Crop size={16} />}
              {snapState === 'busy' ? ui.annotate.lassoSnapBusy : ui.annotate.lassoSnap}
            </button>
          )}
          {snapState === 'failed' && (
            <span role="status" className="px-2 text-xs text-red-600 dark:text-red-400">
              {ui.annotate.lassoSnapFailed}
            </span>
          )}
          {loopEmpty && (
            <span role="status" data-lasso-empty className="px-2.5 py-2 text-sm text-ink/70 dark:text-white/70">
              {ui.annotate.lassoEmpty}
            </span>
          )}
        </div>
      )}
    </>
  )
}

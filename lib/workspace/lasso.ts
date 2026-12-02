// Lasso selection for the ink layer: which strokes and shapes a drawn loop
// encloses, the box around them, and their data moved by an offset.
// Coordinates are normalized page units (0..1), as stored.

import type { ImageAnnotationData, ShapeAnnotationData, StrokeData, TextAnnotationData, WorkspaceAnnotation } from './types'

export type Point = { x: number; y: number }
export type Bounds = { minX: number; minY: number; maxX: number; maxY: number }

/** Even-odd ray casting. */
export function pointInPolygon(p: Point, poly: Point[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]
    const b = poly[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

function shapePoints(d: ShapeAnnotationData): Point[] {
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

function inkPoints(a: WorkspaceAnnotation): Point[] {
  if (a.type === 'stroke') return ((a.data as StrokeData).points || []).map((p) => ({ x: p[0], y: p[1] }))
  if (a.type === 'shape') return shapePoints(a.data as ShapeAnnotationData)
  return []
}

/** Polygon area (normalized units), to tell a loop from a tap. */
export function polygonArea(poly: Point[]): number {
  let s = 0
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) s += (poly[j].x + poly[i].x) * (poly[j].y - poly[i].y)
  return Math.abs(s / 2)
}

// Share of a stroke's points that must fall inside the loop. A third: a loop
// drawn quickly around handwriting often cuts through the tops and tails of
// the letters (field test on iPad, Dec 2026), and those strokes must still
// come along; a neighbouring line the loop only grazes is left alone.
const SELECT_SHARE = 1 / 3

/** A 3x3 grid of points over a box, for boxes (text notes, images). */
function boxPoints(b: Bounds): Point[] {
  const pts: Point[] = []
  for (let i = 0; i <= 2; i++) for (let j = 0; j <= 2; j++) pts.push({ x: b.minX + ((b.maxX - b.minX) * i) / 2, y: b.minY + ((b.maxY - b.minY) * j) / 2 })
  return pts
}

/** Where boxes (text notes, images) sit on the page, measured on screen. */
export type BoxBounds = Map<string, Bounds>

function pointsOf(a: WorkspaceAnnotation, boxes?: BoxBounds): Point[] {
  const b = boxes?.get(a.id)
  if (b) return boxPoints(b)
  return inkPoints(a)
}

/**
 * Ids of the strokes, shapes, text notes and images the loop encloses (see
 * SELECT_SHARE). Text notes and images are taken from `boxes` (their size is
 * only known on screen); one missing from it is skipped.
 */
export function lassoSelect(annotations: WorkspaceAnnotation[], loop: Point[], boxes?: BoxBounds): string[] {
  if (loop.length < 3) return []
  const out: string[] = []
  for (const a of annotations) {
    const pts = pointsOf(a, boxes)
    if (!pts.length) continue
    let inside = 0
    for (const p of pts) if (pointInPolygon(p, loop)) inside++
    if (inside >= pts.length * SELECT_SHARE) out.push(a.id)
  }
  return out
}

export function selectionBounds(annotations: WorkspaceAnnotation[], ids: string[], boxes?: BoxBounds): Bounds | null {
  const set = new Set(ids)
  let b: Bounds | null = null
  for (const a of annotations) {
    if (!set.has(a.id)) continue
    for (const p of pointsOf(a, boxes)) {
      if (!b) b = { minX: p.x, minY: p.y, maxX: p.x, maxY: p.y }
      else {
        if (p.x < b.minX) b.minX = p.x
        if (p.x > b.maxX) b.maxX = p.x
        if (p.y < b.minY) b.minY = p.y
        if (p.y > b.maxY) b.maxY = p.y
      }
    }
  }
  return b
}

const r5 = (n: number) => Math.round(n * 1e5) / 1e5

export type MovableData = StrokeData | ShapeAnnotationData | TextAnnotationData | ImageAnnotationData

/** The annotation's data moved by (dx, dy); everything else unchanged. */
export function moveAnnotationData(a: WorkspaceAnnotation, dx: number, dy: number): MovableData {
  if (a.type === 'text' || a.type === 'image') {
    const d = a.data as TextAnnotationData | ImageAnnotationData
    return { ...d, x: r5(d.x + dx), y: r5(d.y + dy) }
  }
  if (a.type === 'shape') {
    const d = a.data as ShapeAnnotationData
    return { ...d, x1: r5(d.x1 + dx), y1: r5(d.y1 + dy), x2: r5(d.x2 + dx), y2: r5(d.y2 + dy) }
  }
  const d = a.data as StrokeData
  return {
    ...d,
    points: d.points.map((p): [number, number, number?] => (p.length > 2 && p[2] !== undefined ? [r5(p[0] + dx), r5(p[1] + dy), p[2]] : [r5(p[0] + dx), r5(p[1] + dy)])),
  }
}

/** How far a selection may move and stay on the page. */
export function moveLimits(b: Bounds) {
  return { minDx: -b.minX, maxDx: 1 - b.maxX, minDy: -b.minY, maxDy: 1 - b.maxY }
}

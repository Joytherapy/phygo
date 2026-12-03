// "Draw and hold" (as in GoodNotes): a pen stroke held still at its end
// becomes a clean shape when it looks like one. Works in on-screen pixels so
// a tolerance means the same on a small and a large page.

export type PxPoint = { x: number; y: number }
export type SnappedShape =
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number }
  | { kind: 'rect' | 'ellipse'; x1: number; y1: number; x2: number; y2: number }

const MIN_LENGTH_PX = 30 // shorter strokes (a dot, a tick) are left alone
const MIN_LINE_PX = 40 // a held "1" or "l" is a letter, not a line
const MIN_CLOSED_SIDE_PX = 24 // smaller loops are handwriting (o, 0, a)

function pathLength(pts: PxPoint[]) {
  let s = 0
  for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
  return s
}

function distToSegment(p: PxPoint, a: PxPoint, b: PxPoint) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

/** The shape a held stroke looks like, or null to keep it as written. */
export function recognizeShape(pts: PxPoint[]): SnappedShape | null {
  if (pts.length < 4) return null
  const length = pathLength(pts)
  if (length < MIN_LENGTH_PX) return null
  const first = pts[0]
  const last = pts[pts.length - 1]
  const chord = Math.hypot(last.x - first.x, last.y - first.y)

  // A line: no point strays far from the segment between the two ends, and
  // the pen did not double back (the path is about as long as the segment).
  if (chord >= MIN_LINE_PX && length < chord * 1.15) {
    const tol = Math.max(6, chord * 0.06)
    if (pts.every((p) => distToSegment(p, first, last) <= tol)) return { kind: 'line', x1: first.x, y1: first.y, x2: last.x, y2: last.y }
  }

  // A closed shape: the ends meet (roughly), and it encloses something.
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of pts) {
    if (p.x < minX) minX = p.x
    if (p.y < minY) minY = p.y
    if (p.x > maxX) maxX = p.x
    if (p.y > maxY) maxY = p.y
  }
  const w = maxX - minX
  const h = maxY - minY
  // A letter (an "o", a "0") held at its end is not a shape: closed
  // shapes need some size on both sides.
  if (Math.min(w, h) < MIN_CLOSED_SIDE_PX) return null
  const diag = Math.hypot(w, h)
  if (chord > Math.max(24, diag * 0.25)) return null // left open: not a shape
  if (length < (w + h) * 1.4) return null // too little path to go round it

  // How well an ellipse fits: radial distance from the fitted ellipse, as a
  // share of its size. How well a rectangle fits: distance to the nearest
  // edge of the box, as a share of the box's smaller side.
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  const rx = w / 2
  const ry = h / 2
  let eErr = 0
  let rErr = 0
  for (const p of pts) {
    const nx = (p.x - cx) / rx
    const ny = (p.y - cy) / ry
    eErr += Math.abs(Math.hypot(nx, ny) - 1)
    rErr += Math.min(p.x - minX, maxX - p.x, p.y - minY, maxY - p.y) / Math.min(w, h)
  }
  eErr /= pts.length
  rErr /= pts.length
  const box = { x1: minX, y1: minY, x2: maxX, y2: maxY }
  if (rErr < 0.06 && rErr < eErr * 0.6) return { kind: 'rect', ...box }
  if (eErr < 0.12) return { kind: 'ellipse', ...box }
  return null
}

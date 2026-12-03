// "Cut this part" for the lasso: a copy of an image showing only the part a
// lasso loop went round (the rectangle around the loop, inside the image),
// placed exactly over that part. No pixels are touched: the copy is the same
// stored photo with a tighter `crop`, as the image crop handles do
// (see ImageAnnotationLayer for the geometry).

import type { ImageAnnotationData } from './types'

type Pt = { x: number; y: number }
const NO_CROP = { l: 0, t: 0, r: 0, b: 0 }
const MIN_PIECE_PX = 12

function visibleAspect(d: ImageAnnotationData, crop: typeof NO_CROP) {
  const fw = 1 - crop.l - crop.r
  const fh = 1 - crop.t - crop.b
  if (!(d.naturalWidth > 0) || !(d.naturalHeight > 0) || fw <= 0) return 1
  return (d.naturalHeight * fh) / (d.naturalWidth * fw)
}

const r6 = (n: number) => Math.round(n * 1e6) / 1e6

/**
 * The cut-out copy for `loop` (normalized page points) on a page of W x H
 * px, or null when the loop takes the whole image (nothing to cut), misses
 * it, or leaves a piece smaller than MIN_PIECE_PX.
 */
export function cutImageData(d: ImageAnnotationData, loop: Pt[], W: number, H: number): ImageAnnotationData | null {
  if (loop.length < 3 || !(W > 0) || !(H > 0)) return null
  const crop = d.crop ?? NO_CROP
  const rot = d.rotation ?? 0
  const w = d.width * W
  const h = w * visibleAspect(d, crop)
  const cx = d.x * W + w / 2
  const cy = d.y * H + h / 2
  const a = (rot * Math.PI) / 180
  const cos = Math.cos(a)
  const sin = Math.sin(a)

  // The loop in the image's own axes (origin at its centre, unrotated).
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const p of loop) {
    const dx = p.x * W - cx
    const dy = p.y * H - cy
    const lx = dx * cos + dy * sin
    const ly = -dx * sin + dy * cos
    if (lx < x0) x0 = lx
    if (lx > x1) x1 = lx
    if (ly < y0) y0 = ly
    if (ly > y1) y1 = ly
  }
  // Inside the image only.
  x0 = Math.max(x0, -w / 2)
  y0 = Math.max(y0, -h / 2)
  x1 = Math.min(x1, w / 2)
  y1 = Math.min(y1, h / 2)
  if (x1 - x0 < MIN_PIECE_PX || y1 - y0 < MIN_PIECE_PX) return null
  const EPS = 1
  if (x0 <= -w / 2 + EPS && y0 <= -h / 2 + EPS && x1 >= w / 2 - EPS && y1 >= h / 2 - EPS) return null // the whole image

  // Fractions of the visible photo, then of the original photo.
  const u0 = (x0 + w / 2) / w
  const u1 = (x1 + w / 2) / w
  const v0 = (y0 + h / 2) / h
  const v1 = (y1 + h / 2) / h
  const fw = 1 - crop.l - crop.r
  const fh = 1 - crop.t - crop.b
  const next = {
    l: r6(crop.l + u0 * fw),
    r: r6(crop.r + (1 - u1) * fw),
    t: r6(crop.t + v0 * fh),
    b: r6(crop.b + (1 - v1) * fh),
  }

  // The piece's centre back on the page.
  const lcx = (x0 + x1) / 2
  const lcy = (y0 + y1) / 2
  const pcx = cx + lcx * cos - lcy * sin
  const pcy = cy + lcx * sin + lcy * cos
  const pw = x1 - x0
  const ph = y1 - y0
  return { ...d, x: r6((pcx - pw / 2) / W), y: r6((pcy - ph / 2) / H), width: r6(pw / W), crop: next }
}

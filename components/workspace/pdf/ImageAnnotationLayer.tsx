'use client'

// Renders inserted/photographed images on a page (PHYGO Workspace — see
// InsertImageButton.tsx for how they get created) and, with the Select tool,
// lets the user handle them like GoodNotes does:
//   - tap an image to select it (a finger drag on an unselected image still
//     scrolls the page);
//   - drag the selected image to move it;
//   - drag a corner handle to resize it (the opposite corner stays put, the
//     proportions are kept);
//   - drag the round handle above it to rotate it (snaps to 0/90/180/270°),
//     or use the "rotate 90°" button;
//   - "Crop": drag the four side handles to cut the photo; the part cut away
//     is shown faded while cropping and can be brought back at any time;
//   - delete.
// This layer sits UNDER the ink canvas, so with the pen/highlighter the
// Pencil writes on top of the image; ink and image are both anchored to the
// page (normalized 0..1 page coordinates).
//
// Stored per image (ImageAnnotationData): x/y/width of the unrotated box in
// page fractions, optional `rotation` (degrees, clockwise, around the box
// centre) and `crop` (fraction of the original photo cut from each side).
// `height` is derived from the photo's natural aspect ratio, the crop and
// the page's own pixel aspect ratio, so the photo always keeps its true
// proportions whatever the page shape or zoom.
//
// Image bytes live in the private `workspace-files` Storage bucket, never
// as a public URL — a signed URL is fetched on demand per storageKey via
// GET /api/workspace/files/signed-url and cached locally for this mount.

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Crop as CropIcon, RotateCw, Trash2, Check } from 'lucide-react'
import type { AnnotationTool, ImageAnnotationData, WorkspaceAnnotation } from '@/lib/workspace/types'
import { useWorkspaceUi } from '@/lib/i18n/workspaceStrings'

const MIN_BOX_PX = 24
const MIN_CROP_FRACTION = 0.05
const TAP_SLOP_PX = 8
const ACCENT = '#7C83FF'

type Crop = { l: number; t: number; r: number; b: number }
type Geo = { x: number; y: number; width: number; rotation: number; crop: Crop }
/** The same box in page pixels: centre, size, rotation (deg). */
type PxBox = { cx: number; cy: number; w: number; h: number; rot: number }

const NO_CROP: Crop = { l: 0, t: 0, r: 0, b: 0 }

function geoOf(d: ImageAnnotationData): Geo {
  return { x: d.x, y: d.y, width: d.width, rotation: d.rotation ?? 0, crop: d.crop ?? NO_CROP }
}

/** Height / width of the visible (cropped) photo. */
function visibleAspect(d: ImageAnnotationData, crop: Crop) {
  const fw = 1 - crop.l - crop.r
  const fh = 1 - crop.t - crop.b
  if (!(d.naturalWidth > 0) || !(d.naturalHeight > 0) || fw <= 0) return 1
  return (d.naturalHeight * fh) / (d.naturalWidth * fw)
}

function toPx(g: Geo, d: ImageAnnotationData, W: number, H: number): PxBox {
  const w = g.width * W
  const h = w * visibleAspect(d, g.crop)
  return { cx: g.x * W + w / 2, cy: g.y * H + h / 2, w, h, rot: g.rotation }
}

function fromPx(b: PxBox, crop: Crop, W: number, H: number): Geo {
  return { x: (b.cx - b.w / 2) / W, y: (b.cy - b.h / 2) / H, width: b.w / W, rotation: b.rot, crop }
}

const rad = (deg: number) => (deg * Math.PI) / 180
/** Page-pixel vector -> the box's own (unrotated) axes. */
function toLocal(dx: number, dy: number, rot: number) {
  const c = Math.cos(rad(-rot))
  const s = Math.sin(rad(-rot))
  return { x: dx * c - dy * s, y: dx * s + dy * c }
}
/** Box-local vector -> page pixels. */
function toPage(lx: number, ly: number, rot: number) {
  const c = Math.cos(rad(rot))
  const s = Math.sin(rad(rot))
  return { x: lx * c - ly * s, y: lx * s + ly * c }
}

type Gesture =
  | { kind: 'tap'; id: string; pointerId: number; x0: number; y0: number }
  | { kind: 'move'; id: string; pointerId: number; x0: number; y0: number; box: PxBox }
  | { kind: 'resize'; id: string; pointerId: number; sx: number; sy: number; box: PxBox }
  | { kind: 'rotate'; id: string; pointerId: number; box: PxBox }
  | { kind: 'crop'; id: string; pointerId: number; side: 'l' | 't' | 'r' | 'b'; x0: number; y0: number; box: PxBox; crop: Crop }

export default function ImageAnnotationLayer({
  annotations,
  tool,
  onUpdate,
  onDelete,
}: {
  annotations: WorkspaceAnnotation[] // this page's 'image' annotations only
  tool: AnnotationTool
  onUpdate: (id: string, data: Partial<ImageAnnotationData>) => void
  onDelete: (id: string) => void
}) {
  const ui = useWorkspaceUi()
  const layerRef = useRef<HTMLDivElement>(null)
  const [pageBox, setPageBox] = useState<{ width: number; height: number } | null>(null)
  const [urls, setUrls] = useState<Record<string, string>>({})
  const fetchedKeys = useRef<Set<string>>(new Set())
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [cropping, setCropping] = useState(false)
  const [preview, setPreview] = useState<{ id: string; geo: Geo } | null>(null)
  const gestureRef = useRef<Gesture | null>(null)
  const previewRef = useRef<{ id: string; geo: Geo } | null>(null)

  const interactive = tool === 'select'

  // Layer size in CSS pixels (unscaled by any pinch-zoom transform), for the
  // aspect-ratio maths above.
  useEffect(() => {
    const el = layerRef.current
    if (!el) return
    const update = () => {
      const w = el.clientWidth
      const h = el.clientHeight
      if (w > 0 && h > 0) setPageBox({ width: w, height: h })
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const missing = annotations
      .map((a) => (a.data as ImageAnnotationData).storageKey)
      .filter((key): key is string => Boolean(key) && !fetchedKeys.current.has(key))
    if (missing.length === 0) return
    for (const key of missing) fetchedKeys.current.add(key)
    ;(async () => {
      for (const key of missing) {
        try {
          const res = await fetch(`/api/workspace/files/signed-url?key=${encodeURIComponent(key)}`)
          const json = await res.json()
          if (res.ok && json.url) setUrls((prev) => ({ ...prev, [key]: json.url }))
        } catch {
          // best-effort — a failed sign just leaves that one image blank, not fatal
        }
      }
    })()
  }, [annotations])

  // Leaving the Select tool, or the image going away, drops the selection.
  useEffect(() => {
    if (!interactive) {
      setSelectedId(null)
      setCropping(false)
    }
  }, [interactive])
  useEffect(() => {
    if (selectedId && !annotations.some((a) => a.id === selectedId)) {
      setSelectedId(null)
      setCropping(false)
    }
  }, [annotations, selectedId])

  // A tap anywhere else deselects.
  useEffect(() => {
    if (!selectedId) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element | null
      if (t && t.closest(`[data-image-id="${selectedId}"]`)) return
      setSelectedId(null)
      setCropping(false)
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [selectedId])

  /** Pointer position in the layer's unscaled CSS pixels (handles pinch-zoom). */
  const local = (clientX: number, clientY: number) => {
    const el = layerRef.current
    if (!el) return { x: 0, y: 0 }
    const r = el.getBoundingClientRect()
    const sx = el.clientWidth > 0 ? r.width / el.clientWidth : 1
    const sy = el.clientHeight > 0 ? r.height / el.clientHeight : 1
    return { x: (clientX - r.left) / sx, y: (clientY - r.top) / sy }
  }

  const dims = () => ({ W: layerRef.current?.clientWidth || 1, H: layerRef.current?.clientHeight || 1 })

  const setLive = (id: string, geo: Geo) => {
    previewRef.current = { id, geo }
    setPreview({ id, geo })
  }

  const onMove = (e: PointerEvent) => {
    const g = gestureRef.current
    if (!g || e.pointerId !== g.pointerId) return
    const a = annotations.find((x) => x.id === g.id)
    if (!a) return
    const d = a.data as ImageAnnotationData
    const { W, H } = dims()
    const p = local(e.clientX, e.clientY)

    if (g.kind === 'tap') return
    if (g.kind === 'move') {
      const b = { ...g.box, cx: g.box.cx + p.x - g.x0, cy: g.box.cy + p.y - g.y0 }
      setLive(g.id, fromPx(b, geoOf(d).crop, W, H))
      return
    }
    if (g.kind === 'rotate') {
      let deg = (Math.atan2(p.y - g.box.cy, p.x - g.box.cx) * 180) / Math.PI - 90
      deg = ((deg % 360) + 360) % 360
      const snap = Math.round(deg / 90) * 90
      if (Math.abs(deg - snap) < 5) deg = snap % 360
      setLive(g.id, fromPx({ ...g.box, rot: deg }, geoOf(d).crop, W, H))
      return
    }
    if (g.kind === 'resize') {
      const { box, sx, sy } = g
      // Opposite corner stays fixed; scale along the diagonal.
      const opp = { x: (-sx * box.w) / 2, y: (-sy * box.h) / 2 }
      const diag = { x: sx * box.w, y: sy * box.h }
      const pl = toLocal(p.x - box.cx, p.y - box.cy, box.rot)
      const len2 = diag.x * diag.x + diag.y * diag.y || 1
      let s = ((pl.x - opp.x) * diag.x + (pl.y - opp.y) * diag.y) / len2
      s = Math.max(s, MIN_BOX_PX / Math.max(1, Math.min(box.w, box.h)))
      const w = box.w * s
      const h = box.h * s
      const cLocal = { x: opp.x + (sx * w) / 2, y: opp.y + (sy * h) / 2 }
      const c = toPage(cLocal.x, cLocal.y, box.rot)
      setLive(g.id, fromPx({ cx: box.cx + c.x, cy: box.cy + c.y, w, h, rot: box.rot }, geoOf(d).crop, W, H))
      return
    }
    if (g.kind === 'crop') {
      const { box, crop, side } = g
      const fw = 1 - crop.l - crop.r
      const fh = 1 - crop.t - crop.b
      const kx = box.w / fw // page px per unit of the original photo's width
      const ky = box.h / fh
      const dl = toLocal(p.x - g.x0, p.y - g.y0, box.rot)
      const next = { ...crop }
      let shift = 0 // px the moving edge went inwards
      if (side === 'l') {
        next.l = Math.min(Math.max(crop.l + dl.x / kx, 0), 1 - crop.r - MIN_CROP_FRACTION)
        shift = (next.l - crop.l) * kx
      } else if (side === 'r') {
        next.r = Math.min(Math.max(crop.r - dl.x / kx, 0), 1 - crop.l - MIN_CROP_FRACTION)
        shift = (next.r - crop.r) * kx
      } else if (side === 't') {
        next.t = Math.min(Math.max(crop.t + dl.y / ky, 0), 1 - crop.b - MIN_CROP_FRACTION)
        shift = (next.t - crop.t) * ky
      } else {
        next.b = Math.min(Math.max(crop.b - dl.y / ky, 0), 1 - crop.t - MIN_CROP_FRACTION)
        shift = (next.b - crop.b) * ky
      }
      const horizontal = side === 'l' || side === 'r'
      const w = horizontal ? box.w - shift : box.w
      const h = horizontal ? box.h : box.h - shift
      const sign = side === 'l' || side === 't' ? 1 : -1
      const cl = horizontal ? { x: (sign * shift) / 2, y: 0 } : { x: 0, y: (sign * shift) / 2 }
      const c = toPage(cl.x, cl.y, box.rot)
      setLive(g.id, fromPx({ cx: box.cx + c.x, cy: box.cy + c.y, w, h, rot: box.rot }, next, W, H))
    }
  }

  const onUp = (e: PointerEvent) => {
    const g = gestureRef.current
    if (!g || e.pointerId !== g.pointerId) return
    gestureRef.current = null
    window.removeEventListener('pointermove', stable.move)
    window.removeEventListener('pointerup', stable.up)
    window.removeEventListener('pointercancel', stable.up)
    if (g.kind === 'tap') {
      const p = local(e.clientX, e.clientY)
      if (e.type === 'pointerup' && Math.hypot(p.x - g.x0, p.y - g.y0) < TAP_SLOP_PX) {
        setSelectedId(g.id)
        setCropping(false)
      }
      return
    }
    const live = previewRef.current
    previewRef.current = null
    setPreview(null)
    if (!live || live.id !== g.id) return
    const { x, y, width, rotation, crop } = live.geo
    onUpdate(g.id, { x, y, width, rotation, crop })
  }

  const latest = useRef({ move: onMove, up: onUp })
  latest.current = { move: onMove, up: onUp }
  const stable = useRef({
    move: (e: PointerEvent) => latest.current.move(e),
    up: (e: PointerEvent) => latest.current.up(e),
  }).current

  useEffect(
    () => () => {
      window.removeEventListener('pointermove', stable.move)
      window.removeEventListener('pointerup', stable.up)
      window.removeEventListener('pointercancel', stable.up)
    },
    [stable]
  )

  const begin = (e: ReactPointerEvent, g: Gesture) => {
    if (gestureRef.current) return
    e.stopPropagation()
    if (g.kind !== 'tap') e.preventDefault()
    gestureRef.current = g
    window.addEventListener('pointermove', stable.move)
    window.addEventListener('pointerup', stable.up)
    window.addEventListener('pointercancel', stable.up)
  }

  const commit = (a: WorkspaceAnnotation, patch: Partial<Geo>) => {
    const d = a.data as ImageAnnotationData
    const geo = { ...geoOf(d), ...patch }
    onUpdate(a.id, { x: geo.x, y: geo.y, width: geo.width, rotation: geo.rotation, crop: geo.crop })
  }

  const W = pageBox?.width || 1
  const H = pageBox?.height || 1

  return (
    <div ref={layerRef} className="absolute inset-0" style={{ pointerEvents: 'none' }}>
      {annotations.map((a) => {
        const d = a.data as ImageAnnotationData
        const geo = preview && preview.id === a.id ? preview.geo : geoOf(d)
        const box = toPx(geo, d, W, H)
        const { crop } = geo
        const fw = 1 - crop.l - crop.r
        const fh = 1 - crop.t - crop.b
        const url = urls[d.storageKey]
        const selected = interactive && selectedId === a.id
        const isCropping = selected && cropping
        const imgStyle = {
          position: 'absolute' as const,
          left: `${(-crop.l / fw) * 100}%`,
          top: `${(-crop.t / fh) * 100}%`,
          width: `${100 / fw}%`,
          height: `${100 / fh}%`,
          maxWidth: 'none',
        }

        // Toolbar sits above the rotated box's bounding box (below it when
        // there's no room at the top of the page), never rotated itself.
        const c = Math.abs(Math.cos(rad(box.rot)))
        const s = Math.abs(Math.sin(rad(box.rot)))
        const halfH = (box.w * s + box.h * c) / 2
        const barAbove = box.cy - halfH > 52
        const barTop = barAbove ? box.cy - halfH - 48 : box.cy + halfH + 56

        const corner = (sx: number, sy: number) => (
          <div
            key={`c${sx}${sy}`}
            data-image-id={a.id}
            onPointerDown={(e) => begin(e, { kind: 'resize', id: a.id, pointerId: e.pointerId, sx, sy, box })}
            className="absolute h-6 w-6 rounded-full border-2 border-white shadow"
            style={{
              left: sx < 0 ? -12 : undefined,
              right: sx > 0 ? -12 : undefined,
              top: sy < 0 ? -12 : undefined,
              bottom: sy > 0 ? -12 : undefined,
              background: ACCENT,
              touchAction: 'none',
              cursor: sx === sy ? 'nwse-resize' : 'nesw-resize',
            }}
          />
        )
        const cropHandle = (side: 'l' | 't' | 'r' | 'b') => {
          const horizontal = side === 'l' || side === 'r'
          return (
            <div
              key={`k${side}`}
              data-image-id={a.id}
              onPointerDown={(e) => {
                const p = local(e.clientX, e.clientY)
                begin(e, { kind: 'crop', id: a.id, pointerId: e.pointerId, side, x0: p.x, y0: p.y, box, crop })
              }}
              className="absolute flex items-center justify-center"
              style={{
                ...(horizontal
                  ? { top: '50%', marginTop: -24, height: 48, width: 28, [side === 'l' ? 'left' : 'right']: -14 }
                  : { left: '50%', marginLeft: -24, width: 48, height: 28, [side === 't' ? 'top' : 'bottom']: -14 }),
                touchAction: 'none',
                cursor: horizontal ? 'ew-resize' : 'ns-resize',
              }}
            >
              <div className="rounded-full bg-white shadow" style={horizontal ? { width: 6, height: 32 } : { width: 32, height: 6 }} />
            </div>
          )
        }

        return (
          <div key={a.id}>
            <div
              data-image-id={a.id}
              className="absolute"
              style={{
                left: box.cx - box.w / 2,
                top: box.cy - box.h / 2,
                width: box.w,
                height: box.h,
                transform: box.rot ? `rotate(${box.rot}deg)` : undefined,
                transformOrigin: '50% 50%',
                pointerEvents: interactive ? 'auto' : 'none',
                touchAction: selected ? 'none' : undefined,
                cursor: selected ? 'move' : interactive ? 'pointer' : undefined,
                outline: selected ? `2px solid ${ACCENT}` : undefined,
                outlineOffset: 2,
              }}
              onPointerDown={(e) => {
                if (!interactive) return
                if (selected) {
                  const p = local(e.clientX, e.clientY)
                  begin(e, { kind: 'move', id: a.id, pointerId: e.pointerId, x0: p.x, y0: p.y, box })
                } else {
                  const p = local(e.clientX, e.clientY)
                  begin(e, { kind: 'tap', id: a.id, pointerId: e.pointerId, x0: p.x, y0: p.y })
                }
              }}
            >
              {/* While cropping, the parts cut away are shown faded. */}
              {isCropping && url && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={url} alt="" draggable={false} className="select-none" style={{ ...imgStyle, opacity: 0.3, pointerEvents: 'none' }} />
              )}
              <div className="absolute inset-0 overflow-hidden rounded-md">
                {url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={url} alt="" draggable={false} className="select-none" style={{ ...imgStyle, pointerEvents: 'none', WebkitUserSelect: 'none' }} />
                ) : (
                  <div className="h-full w-full animate-pulse bg-ink/5 dark:bg-white/10" />
                )}
              </div>

              {selected && !isCropping && (
                <>
                  {corner(-1, -1)}
                  {corner(1, -1)}
                  {corner(-1, 1)}
                  {corner(1, 1)}
                  {/* rotate handle, under the image (the toolbar is above) */}
                  <div
                    data-image-id={a.id}
                    className="absolute left-1/2 flex flex-col items-center"
                    style={{ top: '100%', marginTop: 4, marginLeft: -14, width: 28 }}
                  >
                    <div className="h-3 w-0.5" style={{ background: ACCENT }} />
                    <div
                      data-image-id={a.id}
                      onPointerDown={(e) => begin(e, { kind: 'rotate', id: a.id, pointerId: e.pointerId, box })}
                      className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white text-white shadow"
                      style={{ background: ACCENT, touchAction: 'none', cursor: 'grab' }}
                    >
                      <RotateCw size={14} />
                    </div>
                  </div>
                </>
              )}
              {isCropping && (['l', 't', 'r', 'b'] as const).map(cropHandle)}
            </div>

            {selected && (
              <div
                data-image-id={a.id}
                className="absolute z-10 flex items-center gap-1 rounded-xl bg-white dark:bg-[#171821] px-1.5 py-1 shadow-soft border border-black/[0.08] dark:border-white/10"
                style={{ left: box.cx, top: barTop, transform: 'translateX(-50%)', pointerEvents: 'auto' }}
              >
                <button
                  type="button"
                  data-image-id={a.id}
                  onClick={() => setCropping((v) => !v)}
                  className={`flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium ${
                    isCropping ? 'bg-[#7C83FF] text-white' : 'text-ink/75 dark:text-white/75 hover:bg-ink/5 dark:hover:bg-white/10'
                  }`}
                >
                  {isCropping ? <Check size={15} /> : <CropIcon size={15} />}
                  {isCropping ? ui.annotate.imageCropDone : ui.annotate.imageCrop}
                </button>
                {!isCropping && (
                  <>
                    <button
                      type="button"
                      data-image-id={a.id}
                      onClick={() => commit(a, { rotation: (((geo.rotation + 90) % 360) + 360) % 360 })}
                      aria-label={ui.annotate.imageRotate}
                      title={ui.annotate.imageRotate}
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-ink/75 dark:text-white/75 hover:bg-ink/5 dark:hover:bg-white/10"
                    >
                      <RotateCw size={16} />
                    </button>
                    <button
                      type="button"
                      data-image-id={a.id}
                      onClick={() => onDelete(a.id)}
                      aria-label={ui.annotate.imageDelete}
                      title={ui.annotate.imageDelete}
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-red-500 hover:bg-red-500/10"
                    >
                      <Trash2 size={16} />
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

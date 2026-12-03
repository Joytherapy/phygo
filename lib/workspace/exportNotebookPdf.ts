'use client'

// "Esporta PDF" for a notebook (GoodNotes-style): every page drawn as it is
// on screen (paper, ruling, photo page, images, ink, shapes, text notes)
// into a PDF the student can print, send or upload. Done on the device, page
// by page, so nothing new is stored on the server.

import { getStroke } from 'perfect-freehand'
import { isRepeat, outlineToPath, strokeOptions } from './inkPath'
import { signedUrlFor } from './signedUrl'
import {
  notebookPageRatio,
  type ImageAnnotationData,
  type NotebookPageContent,
  type ShapeAnnotationData,
  type StrokeData,
  type TextAnnotationData,
  type WorkspaceAnnotation,
  type WorkspaceNotebookPage,
} from './types'

const W = 1240 // px per page width (A4 at 150 dpi)
const REF_W = 900 // ink widths and font sizes are on-screen px of a page about this wide
const HIGHLIGHT_OPACITY = 0.6
const PDF_W_PT = 595.28 // A4 width in points

function isDark(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '')
  if (!m) return false
  const n = parseInt(m[1], 16)
  return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 < 110
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = url
  })
}

async function imageFor(key: string | undefined) {
  if (!key) return null
  const url = await signedUrlFor(key).catch(() => null)
  return url ? loadImage(url) : null
}

export type CornellLabels = { cue: string; notes: string; summary: string }

function drawRuling(ctx: CanvasRenderingContext2D, template: string, paper: string, H: number, labels?: CornellLabels) {
  const dark = isDark(paper)
  const line = dark ? 'rgba(255,255,255,0.10)' : 'rgba(30,58,138,0.085)'
  const dot = dark ? 'rgba(255,255,255,0.22)' : 'rgba(30,41,59,0.22)'
  ctx.save()
  if (template === 'ruled' || template === 'cornell') {
    const s = W * 0.036
    ctx.fillStyle = line
    for (let y = s - 1; y < H; y += s) ctx.fillRect(0, y, W, 1.5)
  }
  if (template === 'cornell') {
    ctx.fillStyle = dark ? 'rgba(165,170,255,0.45)' : 'rgba(124,131,255,0.55)'
    ctx.fillRect(W * 0.28 - 1.5, 0, 3, H)
    ctx.fillRect(0, H * 0.8 - 1.5, W, 3)
    if (labels) {
      // The zones' names, small and faint, as on screen (CornellZoneLabels).
      ctx.fillStyle = dark ? 'rgba(165,170,255,0.6)' : 'rgba(99,102,241,0.55)'
      ctx.font = `600 ${Math.round(W * 0.014)}px system-ui, -apple-system, sans-serif`
      ctx.textBaseline = 'top'
      const pad = W * 0.012
      ctx.fillText(labels.cue.toUpperCase(), pad, pad, W * 0.28 - 2 * pad)
      ctx.fillText(labels.notes.toUpperCase(), W * 0.28 + pad, pad)
      ctx.fillText(labels.summary.toUpperCase(), pad, H * 0.8 + pad)
    }
  }
  if (template === 'grid') {
    const s = W * 0.03
    ctx.fillStyle = line
    for (let y = s - 1; y < H; y += s) ctx.fillRect(0, y, W, 1.5)
    for (let x = s - 1; x < W; x += s) ctx.fillRect(x, 0, 1.5, H)
  }
  if (template === 'dotted') {
    const s = W * 0.03
    ctx.fillStyle = dot
    for (let y = s / 2; y < H; y += s)
      for (let x = s / 2; x < W; x += s) {
        ctx.beginPath()
        ctx.arc(x, y, 1.6, 0, Math.PI * 2)
        ctx.fill()
      }
  }
  ctx.restore()
}

function drawImageAnnotation(ctx: CanvasRenderingContext2D, d: ImageAnnotationData, img: HTMLImageElement, H: number) {
  const c = d.crop ?? { l: 0, t: 0, r: 0, b: 0 }
  const nw = img.naturalWidth || d.naturalWidth || 1
  const nh = img.naturalHeight || d.naturalHeight || 1
  const iw = d.width * W
  const ih = (iw * nh * (1 - c.t - c.b)) / (nw * (1 - c.l - c.r))
  const x = d.x * W
  const y = d.y * H
  ctx.save()
  if (d.rotation) {
    ctx.translate(x + iw / 2, y + ih / 2)
    ctx.rotate((d.rotation * Math.PI) / 180)
    ctx.translate(-(x + iw / 2), -(y + ih / 2))
  }
  ctx.drawImage(img, c.l * nw, c.t * nh, (1 - c.l - c.r) * nw, (1 - c.t - c.b) * nh, x, y, iw, ih)
  ctx.restore()
}

function drawStroke(ctx: CanvasRenderingContext2D, d: StrokeData, H: number, k: number) {
  if (!d.points?.length) return
  const pressured = d.ink === 'v2' && d.tool !== 'highlighter'
  const input: number[][] = []
  d.points.forEach((p, i) => {
    if (pressured && isRepeat(d.points, i)) return
    input.push([p[0] * W, p[1] * H, p[2] ?? 0.5])
  })
  const path = outlineToPath(getStroke(input, strokeOptions(d.width * k, pressured, true, d.tool === 'highlighter' ? 'fountain' : d.pen ?? 'fountain')))
  if (!path) return
  ctx.save()
  ctx.fillStyle = d.color
  if (d.tool === 'highlighter') {
    ctx.globalAlpha = HIGHLIGHT_OPACITY
    ctx.globalCompositeOperation = 'multiply'
  }
  ctx.fill(new Path2D(path))
  ctx.restore()
}

function drawShape(ctx: CanvasRenderingContext2D, d: ShapeAnnotationData, H: number, k: number) {
  const x1 = d.x1 * W
  const y1 = d.y1 * H
  const x2 = d.x2 * W
  const y2 = d.y2 * H
  ctx.save()
  ctx.strokeStyle = d.color
  ctx.lineWidth = Math.max(1, d.width * k)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  if (d.kind === 'rect') ctx.rect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1))
  else if (d.kind === 'ellipse') ctx.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2, 0, 0, Math.PI * 2)
  else {
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    if (d.kind === 'arrow') {
      const a = Math.atan2(y2 - y1, x2 - x1)
      const L = Math.max(10, ctx.lineWidth * 4)
      ctx.moveTo(x2, y2)
      ctx.lineTo(x2 - L * Math.cos(a - 0.45), y2 - L * Math.sin(a - 0.45))
      ctx.moveTo(x2, y2)
      ctx.lineTo(x2 - L * Math.cos(a + 0.45), y2 - L * Math.sin(a + 0.45))
    }
  }
  ctx.stroke()
  ctx.restore()
}

function drawText(ctx: CanvasRenderingContext2D, d: TextAnnotationData, H: number, k: number) {
  if (!d.body?.trim()) return
  const size = (d.fontSize ?? 14) * k
  const boxW = (d.width ?? 0.26) * W
  const padX = 8 * k
  const padY = 6 * k
  const lineH = size * 1.35
  ctx.save()
  ctx.font = `${size}px -apple-system, "Helvetica Neue", Arial, sans-serif`
  const lines: string[] = []
  for (const para of d.body.split('\n')) {
    let cur = ''
    for (const word of para.split(/(\s+)/)) {
      const next = cur + word
      if (cur && ctx.measureText(next).width > boxW - padX * 2) {
        lines.push(cur.trimEnd())
        cur = word.trimStart()
      } else cur = next
    }
    lines.push(cur)
  }
  const x = d.x * W
  const y = d.y * H
  const boxH = d.height !== undefined ? d.height * H : lines.length * lineH + padY * 2
  if (d.backgroundColor) {
    ctx.fillStyle = d.backgroundColor
    ctx.fillRect(x, y, boxW, boxH)
  }
  ctx.fillStyle = d.color
  ctx.textBaseline = 'top'
  lines.forEach((l, i) => ctx.fillText(l, x + padX, y + padY + i * lineH + (lineH - size) / 2))
  ctx.restore()
}

/** One page as a JPEG data URL, plus its height/width. */
export async function renderNotebookPage(page: WorkspaceNotebookPage, annotations: WorkspaceAnnotation[], labels?: CornellLabels): Promise<{ jpeg: string; ratio: number }> {
  const content = (page.content || {}) as NotebookPageContent
  const H = Math.round(W / notebookPageRatio(content))
  const k = W / REF_W
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  const paper = content.paperColor || '#FFFFFF'
  ctx.fillStyle = paper
  ctx.fillRect(0, 0, W, H)
  if (content.background) {
    const bg = await imageFor(content.background.storageKey)
    if (bg) ctx.drawImage(bg, 0, 0, W, H)
  } else drawRuling(ctx, page.template, paper, H, labels)

  const live = annotations.filter((a) => !a.deleted_at)
  // Images under the ink, notes on top, as on screen.
  for (const a of live.filter((a) => a.type === 'image')) {
    const d = a.data as ImageAnnotationData
    const img = await imageFor(d.storageKey)
    if (img) drawImageAnnotation(ctx, d, img, H)
  }
  for (const a of live) {
    if (a.type === 'stroke') drawStroke(ctx, a.data as StrokeData, H, k)
    else if (a.type === 'shape') drawShape(ctx, a.data as ShapeAnnotationData, H, k)
  }
  for (const a of live.filter((a) => a.type === 'text')) drawText(ctx, a.data as TextAnnotationData, H, k)
  return { jpeg: canvas.toDataURL('image/jpeg', 0.9), ratio: H / W }
}

/** The whole notebook as a PDF file (one PDF page per notebook page, A4 wide). */
export async function exportNotebookPdf(
  pages: WorkspaceNotebookPage[],
  annotationsOf: (pageId: string) => Promise<WorkspaceAnnotation[]>,
  onProgress?: (done: number, total: number) => void,
  labels?: CornellLabels
): Promise<Blob> {
  const { jsPDF } = await import('jspdf')
  let doc: InstanceType<typeof jsPDF> | null = null
  for (let i = 0; i < pages.length; i++) {
    const { jpeg, ratio } = await renderNotebookPage(pages[i], await annotationsOf(pages[i].id), labels)
    const size: [number, number] = [PDF_W_PT, PDF_W_PT * ratio]
    const orientation = size[1] >= size[0] ? 'portrait' : 'landscape'
    if (!doc) doc = new jsPDF({ unit: 'pt', format: size, orientation, compress: true })
    else doc.addPage(size, orientation)
    doc.addImage(jpeg, 'JPEG', 0, 0, size[0], size[1], undefined, 'FAST')
    onProgress?.(i + 1, pages.length)
  }
  return doc!.output('blob')
}

/** A short id for a page's ink (strokes and shapes): changes when the ink does. */
export function inkHash(annotations: WorkspaceAnnotation[]): string {
  const ink = annotations.filter((a) => !a.deleted_at && (a.type === 'stroke' || a.type === 'shape')).sort((a, b) => (a.id < b.id ? -1 : 1))
  let h = 5381
  const feed = (s: string) => {
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
  }
  for (const a of ink) {
    feed(a.id)
    if (a.type === 'stroke') {
      const p = (a.data as StrokeData).points || []
      feed(`${p.length}:${p[0]?.[0]},${p[0]?.[1]}:${p[p.length - 1]?.[0]},${p[p.length - 1]?.[1]}`)
    } else {
      const d = a.data as ShapeAnnotationData
      feed(`${d.kind}:${d.x1},${d.y1},${d.x2},${d.y2}`)
    }
  }
  return `v1-${ink.length}-${(h >>> 0).toString(36)}`
}

/** The page's handwriting alone, dark on white, for reading it as text
 *  (search). Null when the page has no ink. Highlighter marks are left out. */
export function renderInkPng(page: WorkspaceNotebookPage, annotations: WorkspaceAnnotation[]): string | null {
  const ink = annotations.filter((a) => !a.deleted_at && ((a.type === 'stroke' && (a.data as StrokeData).tool !== 'highlighter') || a.type === 'shape'))
  if (!ink.length) return null
  const content = (page.content || {}) as NotebookPageContent
  const H = Math.round(W / notebookPageRatio(content))
  const k = W / REF_W
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#FFFFFF'
  ctx.fillRect(0, 0, W, H)
  for (const a of ink) {
    if (a.type === 'stroke') drawStroke(ctx, { ...(a.data as StrokeData), color: '#111111' }, H, k)
    else drawShape(ctx, { ...(a.data as ShapeAnnotationData), color: '#111111' }, H, k)
  }
  // Read at most ~1024 px wide (enough for handwriting, small to send).
  const scale = Math.min(1, 1024 / W)
  const out = document.createElement('canvas')
  out.width = Math.round(W * scale)
  out.height = Math.round(H * scale)
  out.getContext('2d')!.drawImage(canvas, 0, 0, out.width, out.height)
  return out.toDataURL('image/png')
}

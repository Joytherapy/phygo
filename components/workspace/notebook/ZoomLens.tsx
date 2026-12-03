'use client'

// Zoom window (as in GoodNotes): a strip at the bottom of the screen shows a
// small box of the page, enlarged. Writing big in the strip writes small in
// the box, so small handwriting stays neat. When the writing reaches the
// right end of the strip the box moves on along the line, and at the end of
// the line it goes to the start of the next one. The box on the page can be
// dragged by its handle; arrows move it by hand.

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, CornerDownLeft, GripVertical, X } from 'lucide-react'
import AnnotationCanvas from '@/components/workspace/pdf/AnnotationCanvas'
import { useWorkspaceUi } from '@/lib/i18n/workspaceStrings'
import type { AnnotationTool, StrokeData } from '@/lib/workspace/types'

export type LensBox = { x: number; y: number; w: number; lineStart: number }

type CanvasProps = React.ComponentProps<typeof AnnotationCanvas>

const STEP = 0.6 // of the box width, moving on
const EDGE = 0.78 // writing beyond this part of the strip moves it on

/** Box height (0..1 of the page) for a strip of this shape. */
export const lensBoxHeight = (box: LensBox, paperW: number, paperH: number, stripW: number, stripH: number) =>
  stripW > 0 ? (box.w * paperW * (stripH / stripW)) / paperH : 0.08

export function nextBox(box: LensBox, h: number, dir: 1 | -1 | 'line'): LensBox {
  if (dir === 'line') return { ...box, x: box.lineStart, y: Math.min(1 - h, box.y + h) }
  const x = box.x + dir * box.w * STEP
  if (x + box.w > 1.001) return { ...box, x: box.lineStart, y: Math.min(1 - h, box.y + h) }
  return { ...box, x: Math.max(0, x) }
}

/** The box drawn on the page (inside the paper), with a handle to drag it. */
export function LensFrame({ box, h, onMove }: { box: LensBox; h: number; onMove: (b: LensBox) => void }) {
  const ui = useWorkspaceUi().annotate
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<{ px: number; py: number; x: number; y: number; W: number; H: number } | null>(null)
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [box.x, box.y])
  return (
    <div
      ref={ref}
      data-lens-frame
      className="pointer-events-none absolute z-20 rounded-sm border-2 border-[#7C83FF] bg-[#7C83FF]/[0.04]"
      style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${h * 100}%` }}
    >
      <button
        type="button"
        aria-label={ui.lensMove}
        title={ui.lensMove}
        data-lens-handle
        className="pointer-events-auto absolute -right-3 -bottom-3 flex h-7 w-7 cursor-move touch-none items-center justify-center rounded-full bg-[#7C83FF] text-white shadow-lift"
        onPointerDown={(e) => {
          e.stopPropagation()
          const paper = ref.current?.parentElement?.getBoundingClientRect()
          if (!paper) return
          ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
          drag.current = { px: e.clientX, py: e.clientY, x: box.x, y: box.y, W: paper.width, H: paper.height }
        }}
        onPointerMove={(e) => {
          const d = drag.current
          if (!d) return
          const x = Math.min(1 - box.w, Math.max(0, d.x + (e.clientX - d.px) / d.W))
          const y = Math.min(1 - h, Math.max(0, d.y + (e.clientY - d.py) / d.H))
          onMove({ ...box, x, y, lineStart: x })
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      >
        <GripVertical size={14} />
      </button>
    </div>
  )
}

export default function ZoomLens({
  box,
  onBox,
  paperWidth,
  paperHeight,
  paperStyle,
  photoUrl,
  canvas,
  onClose,
}: {
  box: LensBox
  onBox: (b: LensBox, h: number) => void
  paperWidth: number
  paperHeight: number
  /** The paper's look (colour, template). */
  paperStyle: React.CSSProperties
  photoUrl?: string | null
  /** The page's ink canvas props (same annotations and handlers as the page). */
  canvas: CanvasProps
  onClose: () => void
}) {
  const ui = useWorkspaceUi().annotate
  const stripRef = useRef<HTMLDivElement>(null)
  const [strip, setStrip] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = stripRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setStrip({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    setStrip({ w: el.clientWidth, h: el.clientHeight })
    return () => ro.disconnect()
  }, [])
  const h = lensBoxHeight(box, paperWidth, paperHeight, strip.w, strip.h)
  // Report the box height so the page can draw the frame.
  useEffect(() => onBox(box, h), [h]) // eslint-disable-line react-hooks/exhaustive-deps
  const s = strip.w > 0 ? strip.w / (box.w * paperWidth) : 1

  const tool: AnnotationTool = canvas.tool === 'highlighter' || canvas.tool === 'eraser' ? canvas.tool : 'pen'
  const onCreateStroke = (data: StrokeData) => {
    canvas.onCreateStroke(data)
    if (data.tool !== 'pen') return
    const right = Math.max(...data.points.map((p) => p[0]))
    if (right > box.x + box.w * EDGE) onBox(nextBox(box, h, 1), h)
  }

  const btn = 'flex h-9 w-9 items-center justify-center rounded-lg text-ink/70 dark:text-white/70 hover:bg-ink/5 dark:hover:bg-white/10'
  return (
    <div data-zoom-lens className="flex h-[38%] min-h-[180px] shrink-0 flex-col border-t-2 border-[#7C83FF]/50 bg-[#EEF0F6] dark:bg-[#0A0B10]">
      <div className="flex items-center gap-1 px-2 py-1">
        <span className="mr-auto pl-1 text-[11px] font-medium text-ink/50 dark:text-white/50">{ui.lensHint}</span>
        <button type="button" onClick={() => onBox(nextBox(box, h, -1), h)} aria-label={ui.lensBack} title={ui.lensBack} data-lens-back className={btn}>
          <ArrowLeft size={16} />
        </button>
        <button type="button" onClick={() => onBox(nextBox(box, h, 1), h)} aria-label={ui.lensForward} title={ui.lensForward} data-lens-forward className={btn}>
          <ArrowRight size={16} />
        </button>
        <button type="button" onClick={() => onBox(nextBox(box, h, 'line'), h)} aria-label={ui.lensNewLine} title={ui.lensNewLine} data-lens-newline className={btn}>
          <CornerDownLeft size={16} />
        </button>
        <button type="button" onClick={onClose} aria-label={ui.lensClose} title={ui.lensClose} data-lens-close className={btn}>
          <X size={16} />
        </button>
      </div>
      <div ref={stripRef} data-lens-strip className="relative mx-2 mb-2 min-h-0 flex-1 overflow-hidden rounded-lg shadow-inner" style={{ touchAction: 'none' }}>
        {strip.w > 0 && (
          <div
            className="absolute left-0 top-0"
            style={{
              width: paperWidth,
              height: paperHeight,
              transformOrigin: '0 0',
              transform: `scale(${s}) translate(${-box.x * paperWidth}px, ${-box.y * paperHeight}px)`,
              ...paperStyle,
            }}
          >
            {photoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photoUrl} alt="" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full select-none" />
            )}
            <AnnotationCanvas {...canvas} tool={tool} onCreateStroke={onCreateStroke} boxes={[]} flashcard={undefined} />
          </div>
        )}
      </div>
    </div>
  )
}

'use client'

// The PDF's page thumbnails: ONE continuous list of every page (a 600-page
// book included), scrolled like any list. Only the pages near what is on
// screen are drawn (a few dozen small canvases at most, never hundreds);
// the others keep their place as empty slots of the same size, so the
// scrollbar and the list's length are right from the start. Opens with the
// current page in view and follows it as pages change. Lives inside the
// viewer's <Document>, so the PDF is parsed once.

import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Page } from 'react-pdf'

const THUMB_W = 100
const LABEL_H = 18
const GAP = 8
const PAD = 8
const OVERSCAN = 6 // pages drawn above and below the visible ones

const Thumb = memo(function Thumb({ page, current, height, onGo }: { page: number; current: boolean; height: number; onGo: (p: number) => void }) {
  return (
    <button
      type="button"
      onClick={() => onGo(page)}
      data-pdf-thumb={page}
      aria-current={current ? 'page' : undefined}
      className="block w-full text-center"
      style={{ height: height + LABEL_H }}
    >
      <span
        className={`flex items-center justify-center overflow-hidden rounded-lg border bg-white transition-colors ${current ? 'border-[#7C83FF] ring-2 ring-[#7C83FF]/30' : 'border-black/10 dark:border-white/10'}`}
        style={{ height }}
      >
        <Page pageNumber={page} width={THUMB_W} renderTextLayer={false} renderAnnotationLayer={false} loading={null} />
      </span>
      <span className={`block text-[10px] leading-[18px] tabular-nums ${current ? 'font-semibold text-[#7C83FF]' : 'text-ink/50 dark:text-white/40'}`}>{page}</span>
    </button>
  )
})

export default function PdfThumbnailRail({ numPages, current, aspect, onGo }: { numPages: number; current: number; aspect: number; onGo: (p: number) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const thumbH = Math.round(THUMB_W * Math.min(Math.max(aspect, 0.3), 3))
  const row = thumbH + LABEL_H + GAP
  const [view, setView] = useState({ top: 0, height: 800 })

  // Start with the current page in view; keep it in view as it changes.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const y = PAD + (current - 1) * row
    if (y < el.scrollTop || y + row > el.scrollTop + el.clientHeight) el.scrollTop = Math.max(0, y - el.clientHeight / 2 + row / 2)
    setView({ top: el.scrollTop, height: el.clientHeight })
  }, [current, row])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    let raf = 0
    const onScroll = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => setView({ top: el.scrollTop, height: el.clientHeight }))
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    const ro = new ResizeObserver(onScroll)
    ro.observe(el)
    return () => {
      el.removeEventListener('scroll', onScroll)
      ro.disconnect()
      cancelAnimationFrame(raf)
    }
  }, [])

  const first = Math.max(1, Math.floor((view.top - PAD) / row) + 1 - OVERSCAN)
  const last = Math.min(numPages, Math.ceil((view.top + view.height - PAD) / row) + OVERSCAN)
  const shown: number[] = []
  for (let p = first; p <= last; p++) shown.push(p)

  return (
    <div ref={ref} data-pdf-thumbs className="hidden sm:block w-32 shrink-0 border-r border-black/[0.09] dark:border-white/10 h-full overflow-y-auto overscroll-contain">
      <div className="relative" style={{ height: PAD * 2 + numPages * row - GAP }}>
        {shown.map((p) => (
          <div key={p} className="absolute left-2 right-2" style={{ top: PAD + (p - 1) * row }}>
            <Thumb page={p} current={p === current} height={thumbH} onGo={onGo} />
          </div>
        ))}
      </div>
    </div>
  )
}

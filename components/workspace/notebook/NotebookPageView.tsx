'use client'

// Blank-paper notebook page editor — "write on a blank sheet, pick the
// format and the color, like GoodNotes" (PHYGO Workspace, notebooks pass).
// Reuses the exact same annotation stack built for PDF pages
// (AnnotationCanvas, AnnotationToolbar, TextAnnotationLayer) unmodified:
// the only thing that's different from PdfViewer is what sits underneath
// that stack — a plain colored "paper" div sized to the chosen format and
// textured with a CSS ruled/grid/dotted pattern instead of a rendered PDF
// page. Annotations are still their own rows in workspace_annotations
// (target_type='notebook_page', target_id=this page's id), never baked
// into the page itself.

import ZoomLens, { LensFrame, type LensBox } from './ZoomLens'
import FlashcardReview from './FlashcardReview'
import { isDue, type CardArea, type Flashcard } from '@/lib/workspace/flashcards'

const CARD_TIP_KEY = 'phygo.workspace.tip.flashcards'
import LectureAudio from './LectureAudio'
import type { LectureRecording } from '@/lib/workspace/lectureRecording'
import { CornellZoneLabels, TemplateHint } from './CornellParts'
import { useEffect, useMemo, useRef, useState } from 'react'
import { endPinch, penIsBusy, startPinch } from '@/lib/workspace/inkGestures'
import { useMultiFingerTap } from '@/lib/workspace/useMultiFingerTap'
import {
  ChevronLeft,
  LayoutGrid,
  ChevronRight,
  Copy,
  Trash2,
  Settings2,
  Maximize,
  Minimize,
  Loader2,
  Bookmark,
  BookmarkCheck,
  Download,
  GraduationCap,
  X,
  ZoomIn,
} from 'lucide-react'
import {
  NOTEBOOK_PAGE_COLORS,
  notebookPageRatio,
  PEN_COLORS,
  PEN_COLORS_ON_DARK,
  TEXT_COLORS,
  HIGHLIGHT_COLORS,
  isDarkColor,
  type AnnotationTool,
  type ImageAnnotationData,
  type NotebookPageBackground,
  type NotebookPageContent,
  type NotebookPageFormat,
  type NotebookPageTemplate,
  type ShapeAnnotationData,
  type StrokeData,
  type TextAnnotationData,
  type WorkspaceAnnotation,
  type WorkspaceNotebookPage,
} from '@/lib/workspace/types'
import { useWorkspaceUi } from '@/lib/i18n/workspaceStrings'
import AnnotationCanvas from '../pdf/AnnotationCanvas'
import AnnotationToolbar from '../pdf/AnnotationToolbar'
import TextAnnotationLayer, { DEFAULT_FONT_SIZE } from '../pdf/TextAnnotationLayer'
import ImageAnnotationLayer from '../pdf/ImageAnnotationLayer'
import NoteSelectionPopup from './NoteSelectionPopup'
import PageThumbnails from './PageThumbnails'
import NewPageMenu, { type NewPageOptions } from './NewPageMenu'
import { useSignedUrl } from '@/lib/workspace/signedUrl'
import { usePageSwipe } from '@/lib/workspace/usePageSwipe'
import { usePencilMode } from '@/lib/workspace/pencilMode'

export type NotebookCreatableAnnotation =
  | { type: 'stroke'; data: StrokeData }
  | { type: 'shape'; data: ShapeAnnotationData }
  | { type: 'text'; data: TextAnnotationData }
  | { type: 'image'; data: ImageAnnotationData }

// Raised from 760 to 1000 (see FULLSCREEN READING MODE on WorkspaceShell) —
// the notebook editor now gets the entire viewport instead of a max-w-6xl
// column, so the old cap was leaving real screen space unused; the page
// area scrolls vertically as needed on shorter screens, same as before.
const MAX_PAPER_WIDTH = 1000
const MIN_ZOOM = 0.5 // pinch out to see the whole page small
const MAX_ZOOM = 4
const FORMATS: NotebookPageFormat[] = ['a4', 'letter', 'square']
const TEMPLATES: NotebookPageTemplate[] = ['blank', 'ruled', 'grid', 'dotted', 'cornell']

/**
 * The paper's ruling (ruled, grid, dotted), as a CSS background. Faint
 * hairlines as in GoodNotes (field test, Dec 2026: the grid was too
 * strong). The spacing is a share of the paper's width, so the lines fall
 * at the same place under the ink on every screen size and zoom.
 */
export function templateBackground(template: NotebookPageTemplate, paperColor: string, paperWidth: number): { backgroundImage?: string; backgroundSize?: string; backgroundRepeat?: string } {
  const dark = isDarkColor(paperColor)
  const line = dark ? 'rgba(255,255,255,0.10)' : 'rgba(30,58,138,0.085)'
  const dot = dark ? 'rgba(255,255,255,0.22)' : 'rgba(30,41,59,0.22)'
  const px = (n: number) => `${Math.max(2, n).toFixed(2)}px`
  if (template === 'ruled') {
    const s = paperWidth * 0.036 // ~7.5 mm on A4
    return { backgroundImage: `linear-gradient(to bottom, transparent calc(100% - 1px), ${line} calc(100% - 1px))`, backgroundSize: `100% ${px(s)}` }
  }
  if (template === 'cornell') {
    // Cornell notes: a cue column on the left (questions, key words), the
    // notes on the right, a summary at the bottom; ruled throughout.
    const s = paperWidth * 0.036
    const rule = dark ? 'rgba(165,170,255,0.45)' : 'rgba(124,131,255,0.55)'
    return {
      backgroundImage: [
        `linear-gradient(to right, transparent calc(28% - 1px), ${rule} calc(28% - 1px), ${rule} calc(28% + 1px), transparent calc(28% + 1px))`,
        `linear-gradient(to bottom, transparent calc(80% - 1px), ${rule} calc(80% - 1px), ${rule} calc(80% + 1px), transparent calc(80% + 1px))`,
        `linear-gradient(to bottom, transparent calc(100% - 1px), ${line} calc(100% - 1px))`,
      ].join(', '),
      backgroundSize: `100% 100%, 100% 100%, 100% ${px(s)}`,
      backgroundRepeat: 'no-repeat, no-repeat, repeat',
    }
  }
  if (template === 'grid') {
    const s = paperWidth * 0.03 // ~6 mm on A4
    return {
      backgroundImage: `linear-gradient(to bottom, transparent calc(100% - 1px), ${line} calc(100% - 1px)), linear-gradient(to right, transparent calc(100% - 1px), ${line} calc(100% - 1px))`,
      backgroundSize: `${px(s)} ${px(s)}`,
    }
  }
  if (template === 'dotted') {
    const s = paperWidth * 0.03
    return { backgroundImage: `radial-gradient(circle, ${dot} 0.9px, transparent 1.3px)`, backgroundSize: `${px(s)} ${px(s)}` }
  }
  return {}
}

export default function NotebookPageView({
  page,
  pageIndex,
  pageCount,
  annotations,
  onCreateAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onReplaceAnnotations,
  onMoveAnnotations,
  onChangePageSettings,
  savingStatus,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onPrevPage,
  onNextPage,
  onAddPage,
  onDuplicatePage,
  onDeletePage,
  onExportPdf,
  notebookId,
  pages,
  onGoToPage,
  onReorderPages,
  onRecordingsChange,
  onFlashcardsChange,
  annotationsOf,
}: {
  page: WorkspaceNotebookPage
  pageIndex: number
  pageCount: number
  annotations: WorkspaceAnnotation[]
  onCreateAnnotation: (annotation: NotebookCreatableAnnotation) => void
  onUpdateAnnotation: (id: string, data: Partial<TextAnnotationData> | Partial<ImageAnnotationData>) => void
  onDeleteAnnotation: (id: string) => void
  /** One undoable gesture: remove some annotations, add others; returns the new ids. */
  onReplaceAnnotations: (removeIds: string[], add: NotebookCreatableAnnotation[]) => string[]
  /** One undoable lasso move. */
  onMoveAnnotations: (updates: Array<{ id: string; data: WorkspaceAnnotation['data'] }>) => void
  onChangePageSettings: (patch: { template?: NotebookPageTemplate; format?: NotebookPageFormat; paperColor?: string; bookmarked?: boolean }) => void
  savingStatus: 'idle' | 'saving' | 'saved'
  canUndo: boolean
  canRedo: boolean
  onUndo: () => void
  onRedo: () => void
  onPrevPage: () => void
  onNextPage: () => void
  onAddPage: (opts: NewPageOptions, background?: NotebookPageBackground) => Promise<boolean>
  onDuplicatePage: () => void
  onDeletePage: () => void
  /** Whole notebook as a PDF; resolves when the file is ready. */
  onExportPdf?: (onProgress: (done: number, total: number) => void) => Promise<void>
  notebookId: string
  /** Every page of the notebook, in order (for the thumbnails panel). */
  pages: WorkspaceNotebookPage[]
  onGoToPage: (pageId: string) => void
  onReorderPages: (order: string[]) => void
  /** A page's lecture recordings changed (added or deleted). */
  onRecordingsChange?: (pageId: string, update: (list: LectureRecording[]) => LectureRecording[]) => void
  /** A page's flashcards changed (made with the lasso, reviewed, deleted). */
  onFlashcardsChange?: (pageId: string, update: (list: Flashcard[]) => Flashcard[]) => void
  /** Any page's annotations (for drawing the flashcards in review). */
  annotationsOf?: (pageId: string) => Promise<WorkspaceAnnotation[]>
}) {
  const ui = useWorkspaceUi()
  const [exporting, setExporting] = useState<{ done: number; total: number } | null>(null)
  const content = (page.content || {}) as NotebookPageContent
  const photoBg = content.background // a page from a photo: the photo is the page
  const photoUrl = useSignedUrl(photoBg?.storageKey)
  const format: NotebookPageFormat = content.format || 'a4'
  const paperColor = content.paperColor || '#FFFFFF'
  const paperIsDark = isDarkColor(paperColor)

  const [fullscreen, setFullscreen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [thumbsOpen, setThumbsOpen] = useState(false)
  // Flashcard being made: its question area (on this page), waiting for the answer.
  const [cardQ, setCardQ] = useState<{ pageId: string; area: CardArea } | null>(null)
  const [cardNote, setCardNote] = useState<string | null>(null)
  const [reviewOpen, setReviewOpen] = useState(false)
  // Zoom window: the box of the page it writes into, and its height.
  const [lens, setLens] = useState<{ box: LensBox; h: number } | null>(null)
  const cards = onFlashcardsChange && annotationsOf
  // Flashcards waiting for review in this notebook (made with the lasso).
  const dueCards = useMemo(() => {
    const now = Date.now()
    let n = 0
    for (const p of pages) for (const c of (p.content as { flashcards?: Flashcard[] } | null)?.flashcards || []) if (isDue(c, now)) n++
    return n
  }, [pages])
  // First time in a notebook: a short tip under the Flashcard button.
  const [cardTip, setCardTip] = useState(false)
  // "Try it": the lasso is on and a pill says what to circle first.
  const [cardCoach, setCardCoach] = useState(false)
  useEffect(() => {
    if (!cards) return
    try { if (!window.localStorage.getItem(CARD_TIP_KEY)) setCardTip(true) } catch {}
  }, [cards])
  // The tip never blocks the page: touches go through it, and a touch
  // anywhere else puts it away (seen).
  const cardTipRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!cardTip) return
    const away = (e: PointerEvent) => {
      if (cardTipRef.current?.contains(e.target as Node)) return
      if ((e.target as HTMLElement | null)?.closest?.('[data-flashcards-review]')) return
      closeCardTip()
    }
    document.addEventListener('pointerdown', away, true)
    return () => document.removeEventListener('pointerdown', away, true)
  })
  const closeCardTip = () => {
    setCardTip(false)
    try { window.localStorage.setItem(CARD_TIP_KEY, '1') } catch {}
  }
  const pickCardArea = async (area: CardArea) => {
    if (!onFlashcardsChange) return
    setCardCoach(false)
    if (!cardQ || cardQ.pageId !== page.id) {
      setCardQ({ pageId: page.id, area })
      setCardNote(null)
      return
    }
    const card = { id: crypto.randomUUID(), q: cardQ.area, a: area }
    setCardQ(null)
    const res = await fetch(`/api/workspace/notebooks/${notebookId}/pages/${page.id}/flashcards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(card),
    }).catch(() => null)
    if (!res?.ok) return setCardNote(ui.cards.createFailed)
    onFlashcardsChange(page.id, (list) => [...list.filter((c) => c.id !== card.id), card])
    setCardNote(ui.cards.created)
    setTimeout(() => setCardNote((n) => (n === ui.cards.created ? null : n)), 2500)
  }
  const containerRef = useRef<HTMLDivElement>(null)
  const settingsRef = useRef<HTMLDivElement>(null)
  const paperWrapRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const zoomBoxRef = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(1)
  const zoomRef = useRef(1)
  const [containerWidth, setContainerWidth] = useState(0)

  const [tool, setTool] = useState<AnnotationTool>('pen') // a notebook opens ready to write, like GoodNotes
  // Ink defaults follow the current paper's darkness — a dark default ink
  // on dark paper is the same invisible-stroke bug PEN_COLORS' white-page
  // fix addressed, just mirrored. Re-picked only when the paper's darkness
  // actually flips (see effect below), never fighting a color the person
  // already chose themselves.
  const [inkColor, setInkColor] = useState<string>(paperIsDark ? PEN_COLORS_ON_DARK[0] : PEN_COLORS[0])
  const [textColor, setTextColor] = useState<string>(TEXT_COLORS[0])
  // `null` = no background (the default — see TextAnnotationData.backgroundColor).
  const [textBackground, setTextBackground] = useState<string | null>(null)
  const [textFontSize, setTextFontSize] = useState<number>(DEFAULT_FONT_SIZE)
  const [markerColor, setMarkerColor] = useState<string>(HIGHLIGHT_COLORS[0])
  const [inkWidth, setInkWidth] = useState(3.5)
  const [markerWidth, setMarkerWidth] = useState(16)
  const [eraserSize, setEraserSize] = useState(26)
  const lastPaperIsDark = useRef(paperIsDark)

  useEffect(() => {
    if (lastPaperIsDark.current === paperIsDark) return
    lastPaperIsDark.current = paperIsDark
    setInkColor(paperIsDark ? PEN_COLORS_ON_DARK[0] : PEN_COLORS[0])
  }, [paperIsDark])

  useEffect(() => {
    const update = () => setContainerWidth(containerRef.current?.clientWidth || 0)
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])

  useEffect(() => {
    if (!settingsOpen) return
    const onClick = (e: MouseEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) setSettingsOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [settingsOpen])

  // iPad Safari: a pinch or double-tap outside the paper zoomed the whole
  // page, leaving the toolbar shifted/cut off. Safari-only gesture events
  // are cancelled while a notebook is open (touch-action on the root below
  // covers double-tap zoom).
  useEffect(() => {
    const prevent = (e: Event) => e.preventDefault()
    document.addEventListener('gesturestart', prevent)
    document.addEventListener('gesturechange', prevent)
    return () => {
      document.removeEventListener('gesturestart', prevent)
      document.removeEventListener('gesturechange', prevent)
    }
  }, [])

  useEffect(() => {
    const handler = () => setFullscreen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', handler)
    return () => document.removeEventListener('fullscreenchange', handler)
  }, [])

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen()
    else containerRef.current?.requestFullscreen()
  }

  // Memoized per type so an unrelated re-render (e.g. the "Saving…/Saved"
  // indicator ticking right after every stroke) doesn't hand the canvas a
  // fresh array and force it to re-smooth every stroke on the page while
  // the next one is being written.
  const inkAnnotations = useMemo(() => annotations.filter((a) => a.type === 'stroke' || a.type === 'shape'), [annotations])
  const textAnnotations = useMemo(() => annotations.filter((a) => a.type === 'text'), [annotations])
  const imageAnnotations = useMemo(() => annotations.filter((a) => a.type === 'image'), [annotations])
  const boxAnnotations = useMemo(() => [...textAnnotations, ...imageAnnotations], [textAnnotations, imageAnnotations])

  // The scroll area around the paper has 16px padding on each side (px-4).
  // The paper used to take the FULL container width on top of that padding,
  // so it overflowed sideways by 32px: a palm could pan it left/right while
  // writing (the page "jumped") and the left edge was clipped.
  const paperWidth = Math.min(Math.max((containerWidth || 632) - 32, 200), MAX_PAPER_WIDTH)
  const paperHeight = paperWidth / notebookPageRatio(content)

  // Two-finger pinch zooms the paper (GoodNotes-style), around the point
  // between the fingers; moving both fingers pans at the same time. While
  // the fingers move, the paper is scaled with a CSS transform straight on
  // the DOM (no React re-render per frame); the zoom is committed to state
  // when they lift. Never starts while the Pencil is writing or hovering,
  // so a palm plus a finger can't zoom the page under the pen.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    let pinch: { d0: number; z0: number; px: number; py: number } | null = null
    const isFinger = (t: Touch) => (t as Touch & { touchType?: string }).touchType !== 'stylus'
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
    const mid = (t: TouchList) => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 })
    const apply = (z: number, m: { x: number; y: number }, px: number, py: number) => {
      const box = zoomBoxRef.current
      const paper = paperWrapRef.current
      if (!box || !paper) return
      box.style.width = `${paperWidth * z}px`
      box.style.height = `${paperHeight * z}px`
      paper.style.transform = `scale(${z})`
      zoomRef.current = z
      const r = box.getBoundingClientRect()
      el.scrollLeft += r.left + px * z - m.x
      el.scrollTop += r.top + py * z - m.y
    }
    const onStart = (e: TouchEvent) => {
      if (pinch || e.touches.length !== 2) return
      if (!isFinger(e.touches[0]) || !isFinger(e.touches[1]) || penIsBusy()) return
      const box = zoomBoxRef.current
      if (!box) return
      e.preventDefault()
      const m = mid(e.touches)
      const r = box.getBoundingClientRect()
      const z = zoomRef.current
      pinch = { d0: Math.max(dist(e.touches), 1), z0: z, px: (m.x - r.left) / z, py: (m.y - r.top) / z }
      startPinch()
    }
    const onMove = (e: TouchEvent) => {
      if (!pinch) return
      e.preventDefault()
      if (e.touches.length < 2) return
      const z = Math.min(Math.max((pinch.z0 * dist(e.touches)) / pinch.d0, MIN_ZOOM), MAX_ZOOM)
      apply(z, mid(e.touches), pinch.px, pinch.py)
    }
    const onEnd = (e: TouchEvent) => {
      if (!pinch || e.touches.length >= 2) return
      pinch = null
      endPinch()
      let z = zoomRef.current
      if (Math.abs(z - 1) < 0.05) {
        z = 1
        const box = zoomBoxRef.current
        const paper = paperWrapRef.current
        if (box && paper) {
          box.style.width = `${paperWidth}px`
          box.style.height = `${paperHeight}px`
          paper.style.transform = ''
        }
        zoomRef.current = 1
      }
      setZoom(z)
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
      if (pinch) endPinch()
    }
  }, [paperWidth, paperHeight])

  // Swipe sideways to turn the page (as in GoodNotes), when a finger isn't
  // writing: with the Select tool, or when only the Pencil writes.
  const { pencilOnly } = usePencilMode()
  usePageSwipe({
    scrollRef,
    contentRef: zoomBoxRef,
    enabled: tool === 'select' || (pencilOnly && tool !== 'text'),
    canPrev: pageIndex > 0,
    canNext: pageIndex < pageCount - 1,
    onPrev: onPrevPage,
    onNext: onNextPage,
  })

  // Two-finger tap = undo, three-finger tap = redo (GoodNotes gestures).
  useMultiFingerTap(scrollRef, (n) => {
    if (n === 2 && canUndo) onUndo()
    else if (n === 3 && canRedo) onRedo()
  })

  // Same "currently-active drawing color/width" convention as PdfViewer —
  // AnnotationCanvas only ever draws with pen/highlighter/shape tools, so
  // the Text tool's color (textColor) is handed to TextAnnotationLayer
  // directly below rather than folded in here.
  const activeColor = tool === 'highlighter' ? markerColor : inkColor
  const activeWidth = tool === 'highlighter' ? markerWidth : inkWidth

  const formatLabel = (f: NotebookPageFormat) =>
    f === 'a4' ? ui.notebook.formatA4 : f === 'letter' ? ui.notebook.formatLetter : ui.notebook.formatSquare
  const templateLabel = (t: NotebookPageTemplate) =>
    t === 'blank' ? ui.notebook.templateBlank : t === 'ruled' ? ui.notebook.templateRuled : t === 'grid' ? ui.notebook.templateGrid : t === 'cornell' ? ui.notebook.templateCornell : ui.notebook.templateDotted

  return (
    <div
      ref={containerRef}
      className={`h-full w-full flex flex-col bg-white dark:bg-[#0c0d12] overflow-hidden ${
        fullscreen ? 'fixed inset-0 z-[70]' : ''
      }`}
      style={{ touchAction: 'pan-x pan-y' }}
    >
      <div className="flex items-center justify-between gap-2 border-b border-black/[0.09] dark:border-white/10 px-3 py-2 flex-wrap shrink-0">
        <div className="flex items-center gap-1.5 text-sm text-ink/70 dark:text-white/70">
          <button
            onClick={() => setThumbsOpen((v) => !v)}
            aria-label={ui.notebook.pages}
            aria-pressed={thumbsOpen}
            title={ui.notebook.pages}
            className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
              thumbsOpen ? 'bg-[#7C83FF]/10 text-[#7C83FF]' : 'hover:bg-ink/5 dark:hover:bg-white/10'
            }`}
          >
            <LayoutGrid size={15} />
          </button>
          <button
            onClick={onPrevPage}
            disabled={pageIndex <= 0}
            aria-label="Previous page"
            className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-ink/5 dark:hover:bg-white/10 disabled:opacity-30 transition-colors"
          >
            <ChevronLeft size={15} />
          </button>
          <span className="tabular-nums text-xs font-medium min-w-[64px] text-center">
            {pageIndex + 1} {ui.reader.of} {pageCount}
          </span>
          <button
            onClick={onNextPage}
            disabled={pageIndex >= pageCount - 1}
            aria-label="Next page"
            className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-ink/5 dark:hover:bg-white/10 disabled:opacity-30 transition-colors"
          >
            <ChevronRight size={15} />
          </button>
          <button
            onClick={() => onChangePageSettings({ bookmarked: !content.bookmarked })}
            aria-label={ui.reader.bookmarkPage}
            aria-pressed={!!content.bookmarked}
            title={content.bookmarked ? ui.reader.bookmarked : ui.reader.bookmarkPage}
            data-page-bookmark
            className="flex h-8 w-8 items-center justify-center rounded-lg text-ink/60 dark:text-white/50 hover:bg-ink/5 dark:hover:bg-white/10 transition-colors"
          >
            {content.bookmarked ? <BookmarkCheck size={15} className="text-[#7C83FF]" /> : <Bookmark size={15} />}
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={() => setLens((l) => (l ? null : { box: { x: 0.06, y: 0.08, w: 0.42, lineStart: 0.06 }, h: 0.08 }))}
            aria-label={ui.annotate.lens}
            title={ui.annotate.lens}
            aria-pressed={!!lens}
            data-zoom-lens-toggle
            className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${lens ? 'bg-[#7C83FF]/10 text-[#7C83FF]' : 'text-ink/60 dark:text-white/50 hover:bg-ink/5 dark:hover:bg-white/10'}`}
          >
            <ZoomIn size={15} />
          </button>
          {cards && (
            <div className="relative">
              <button
                onClick={() => { closeCardTip(); setReviewOpen(true) }}
                aria-label={ui.cards.button}
                title={ui.cards.title}
                data-flashcards-review
                className="flex h-8 items-center justify-center gap-1 rounded-lg bg-[#7C83FF]/10 px-2 text-[12px] font-semibold text-[#7C83FF] hover:bg-[#7C83FF]/20 transition-colors"
              >
                <GraduationCap size={15} />
                <span>{ui.cards.button}</span>
                {dueCards > 0 && (
                  <span data-flashcards-due className="ml-0.5 min-w-[18px] rounded-full bg-[#7C83FF] px-1 text-center text-[10px] leading-[18px] text-white tabular-nums">{dueCards}</span>
                )}
              </button>
              {cardTip && (
                <div ref={cardTipRef} data-flashcards-tip role="dialog" aria-label={ui.cards.tipTitle} className="pointer-events-none absolute right-0 top-10 z-50 w-[min(300px,calc(100vw-24px))] rounded-2xl border border-[#7C83FF]/30 bg-white dark:bg-[#171821] p-3 text-left text-[13px] leading-snug text-ink dark:text-white shadow-lift">
                  <div className="absolute -top-1.5 right-6 h-3 w-3 rotate-45 border-l border-t border-[#7C83FF]/30 bg-white dark:bg-[#171821]" />
                  <p className="mb-1.5 font-semibold text-[#7C83FF]">{ui.cards.tipTitle}</p>
                  <ol className="mb-2.5 list-decimal space-y-1 pl-4 text-ink/80 dark:text-white/80">
                    <li>{ui.cards.tipStep1}</li>
                    <li>{ui.cards.tipStep2}</li>
                    <li>{ui.cards.tipStep3}</li>
                  </ol>
                  <div className="pointer-events-auto flex justify-end gap-2">
                    <button type="button" onClick={closeCardTip} data-flashcards-tip-ok className="rounded-full px-3 py-1.5 text-xs font-medium text-ink/60 dark:text-white/60 hover:bg-ink/5 dark:hover:bg-white/10">
                      {ui.cards.tipOk}
                    </button>
                    <button type="button" onClick={() => { closeCardTip(); setTool('lasso'); setCardCoach(true) }} data-flashcards-tip-try className="rounded-full bg-[#7C83FF] px-3 py-1.5 text-xs font-semibold text-white">
                      {ui.cards.tipTry}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
          {onRecordingsChange && (
            <LectureAudio notebookId={notebookId} page={page} pages={pages} annotations={annotations} onRecordingsChange={onRecordingsChange} />
          )}
          <NewPageMenu
            current={{ template: page.template, format, paperColor }}
            onAdd={onAddPage}
            templateStyle={(t, c) => templateBackground(t, c, 120)}
          />
          {onExportPdf && (
            <button
              onClick={async () => {
                if (exporting) return
                setExporting({ done: 0, total: pageCount })
                try {
                  await onExportPdf((done, total) => setExporting({ done, total }))
                } finally {
                  setExporting(null)
                }
              }}
              aria-label={ui.reader.exportPdf}
              title={ui.reader.exportPdf}
              data-export-pdf
              className="flex h-8 items-center justify-center gap-1 rounded-lg px-1.5 text-ink/60 dark:text-white/50 hover:bg-ink/5 dark:hover:bg-white/10 transition-colors"
            >
              {exporting ? (
                <>
                  <Loader2 size={15} className="animate-spin" />
                  <span className="text-[11px] tabular-nums">
                    {exporting.done}/{exporting.total}
                  </span>
                </>
              ) : (
                <Download size={15} />
              )}
            </button>
          )}
          <button
            onClick={onDuplicatePage}
            aria-label={ui.notebook.duplicatePage}
            title={ui.notebook.duplicatePage}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-ink/60 dark:text-white/50 hover:bg-ink/5 dark:hover:bg-white/10 transition-colors"
          >
            <Copy size={15} />
          </button>

          {confirmingDelete ? (
            <div className="flex items-center gap-1 rounded-lg bg-red-500/10 px-1.5 py-1">
              <span className="text-[11px] text-red-500 font-medium px-1">{ui.notebook.deletePageConfirm}</span>
              <button
                onClick={() => {
                  setConfirmingDelete(false)
                  onDeletePage()
                }}
                className="rounded-md px-2 py-1 text-[11px] font-semibold text-white bg-red-500 hover:bg-red-600 transition-colors"
              >
                {ui.item.delete}
              </button>
              <button
                onClick={() => setConfirmingDelete(false)}
                className="rounded-md px-1.5 py-1 text-[11px] text-ink/60 dark:text-white/50 hover:bg-ink/5 dark:hover:bg-white/10"
              >
                {ui.dialog.cancel}
              </button>
            </div>
          ) : (
            <button
              onClick={() => setConfirmingDelete(true)}
              disabled={pageCount <= 1}
              aria-label={ui.notebook.deletePage}
              title={ui.notebook.deletePage}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-ink/60 dark:text-white/50 hover:bg-red-500/10 hover:text-red-500 disabled:opacity-30 transition-colors"
            >
              <Trash2 size={15} />
            </button>
          )}

          <div className="relative" ref={settingsRef}>
            <button
              onClick={() => setSettingsOpen((v) => !v)}
              disabled={!!photoBg} // a photo page has no format, paper or ruling to pick
              aria-label={ui.notebook.pageSettings}
              title={ui.notebook.pageSettings}
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors disabled:opacity-30 ${
                settingsOpen ? 'bg-[#7C83FF]/10 text-[#7C83FF]' : 'text-ink/60 dark:text-white/50 hover:bg-ink/5 dark:hover:bg-white/10'
              }`}
            >
              <Settings2 size={15} />
            </button>
            {settingsOpen && (
              <div className="absolute right-0 top-full z-40 mt-1 w-64 rounded-xl border border-black/[0.09] dark:border-white/10 bg-white dark:bg-[#171821] shadow-lift p-3 space-y-3">
                <div>
                  <p className="text-[11px] font-medium text-ink/60 dark:text-white/50 mb-1.5">{ui.notebook.format}</p>
                  <div className="flex items-center gap-1.5">
                    {FORMATS.map((f) => (
                      <button
                        key={f}
                        onClick={() => onChangePageSettings({ format: f })}
                        className={`flex-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                          format === f ? 'border-[#7C83FF] bg-[#7C83FF]/10 text-[#7C83FF]' : 'border-black/10 dark:border-white/10 text-ink/60 dark:text-white/60'
                        }`}
                      >
                        {formatLabel(f)}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-ink/60 dark:text-white/50 mb-1.5">{ui.notebook.paperColor}</p>
                  <div className="flex items-center gap-1.5">
                    {NOTEBOOK_PAGE_COLORS.map((c) => (
                      <button
                        key={c}
                        onClick={() => onChangePageSettings({ paperColor: c })}
                        aria-label={c}
                        className={`h-6 w-6 rounded-full border transition-transform ${
                          paperColor === c ? 'scale-110 border-[#7C83FF]' : 'border-black/10 dark:border-white/20'
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-ink/60 dark:text-white/50 mb-1.5">{ui.notebook.template}</p>
                  <div className="flex items-center gap-1.5">
                    {TEMPLATES.map((t) => (
                      <button
                        key={t}
                        onClick={() => onChangePageSettings({ template: t })}
                        title={templateLabel(t)}
                        className={`flex-1 h-7 rounded-lg border transition-colors ${
                          page.template === t ? 'border-[#7C83FF] ring-2 ring-[#7C83FF]/20' : 'border-black/10 dark:border-white/10'
                        }`}
                        style={{ backgroundColor: paperColor, ...templateBackground(t, paperColor, 300) }}
                      />
                    ))}
                  </div>
                  <TemplateHint template={page.template} />
                </div>
              </div>
            )}
          </div>

          <button
            onClick={toggleFullscreen}
            aria-label="Fullscreen"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-ink/60 dark:text-white/50 hover:bg-ink/5 dark:hover:bg-white/10 transition-colors"
          >
            {fullscreen ? <Minimize size={15} /> : <Maximize size={15} />}
          </button>

          <span className="ml-1 text-[11px] text-ink/30 dark:text-white/30 w-14 text-right flex items-center justify-end gap-1">
            {savingStatus === 'saving' && <Loader2 size={11} className="animate-spin" />}
            {savingStatus === 'saving' ? ui.save.saving : savingStatus === 'saved' ? ui.save.saved : ''}
          </span>
        </div>
      </div>

      <div className="shrink-0">
        <AnnotationToolbar
          tool={tool}
          onToolChange={setTool}
          inkColor={inkColor}
          onInkColorChange={setInkColor}
          textColor={textColor}
          onTextColorChange={setTextColor}
          textBackground={textBackground}
          onTextBackgroundChange={setTextBackground}
          markerColor={markerColor}
          onMarkerColorChange={setMarkerColor}
          textFontSize={textFontSize}
          onTextFontSizeChange={setTextFontSize}
          width={inkWidth}
          onWidthChange={setInkWidth}
          markerWidth={markerWidth}
          onMarkerWidthChange={setMarkerWidth}
          eraserSize={eraserSize}
          onEraserSizeChange={setEraserSize}
          onInsertImage={(data) => {
            onCreateAnnotation({ type: 'image', data })
            setTool('select') // tap the new image to move, resize, rotate or crop it
          }}
          inkPalette={paperIsDark ? PEN_COLORS_ON_DARK : PEN_COLORS}
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={onUndo}
          onRedo={onRedo}
          showLasso
        />
      </div>

      {/* Fills whatever height is left below the toolbars — see the same
          change (and its rationale) in PdfViewer.tsx. */}
      <div className="relative flex flex-1 min-h-0">
      {thumbsOpen && (
        <PageThumbnails
          notebookId={notebookId}
          pages={pages}
          currentPageId={page.id}
          currentAnnotations={annotations}
          onSelect={onGoToPage}
          onReorder={onReorderPages}
          onClose={() => setThumbsOpen(false)}
        />
      )}
      <div ref={scrollRef} className="flex-1 min-w-0 min-h-0 overflow-auto overscroll-contain py-6 px-4">
        <div ref={zoomBoxRef} className="relative mx-auto" style={{ width: paperWidth * zoom, height: paperHeight * zoom }}>
        <div
          ref={paperWrapRef}
          className="relative shrink-0 shadow-soft"
          style={{
            width: paperWidth,
            height: paperHeight,
            // Only while zoomed: a transform would make the paper the
            // containing block of anything position:fixed inside it.
            transform: zoom !== 1 ? `scale(${zoom})` : undefined,
            transformOrigin: '0 0',
            backgroundColor: paperColor,
            ...(photoBg ? {} : templateBackground(page.template, paperColor, paperWidth)),
            userSelect: 'none',
            WebkitUserSelect: 'none',
            WebkitTouchCallout: 'none',
          }}
        >
          {photoBg && photoUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={photoUrl}
              alt=""
              draggable={false}
              data-page-photo
              className="pointer-events-none absolute inset-0 h-full w-full select-none"
              style={{ WebkitTouchCallout: 'none' }}
            />
          )}
          {!photoBg && page.template === 'cornell' && <CornellZoneLabels paperWidth={paperWidth} dark={paperIsDark} />}
          {/* Under the ink: the Pencil writes on top of an image. */}
          <ImageAnnotationLayer
            annotations={imageAnnotations}
            tool={tool}
            onUpdate={onUpdateAnnotation}
            onDelete={onDeleteAnnotation}
          />
          <AnnotationCanvas
            annotations={inkAnnotations}
            tool={tool}
            color={activeColor}
            width={activeWidth}
            onCreateStroke={(data) => onCreateAnnotation({ type: 'stroke', data })}
            onCreateShape={(data) => onCreateAnnotation({ type: 'shape', data })}
            onDelete={onDeleteAnnotation}
            onReplace={onReplaceAnnotations}
            onMove={onMoveAnnotations}
            boxes={boxAnnotations}
            pageIsDark={paperIsDark}
            eraserSize={eraserSize}
            flashcard={cards ? { label: cardQ && cardQ.pageId === page.id ? ui.cards.makeAnswer : ui.cards.makeQuestion, onPick: pickCardArea } : undefined}
          />
          {lens && <LensFrame box={lens.box} h={lens.h} onMove={(box) => setLens((l) => (l ? { ...l, box } : l))} />}
          <TextAnnotationLayer
            annotations={textAnnotations}
            tool={tool}
            color={textColor}
            backgroundColor={textBackground}
            fontSize={textFontSize}
            onSelectNote={(size) => size !== null && setTextFontSize(size)}
            onCreate={(data) => onCreateAnnotation({ type: 'text', data })}
            onUpdate={onUpdateAnnotation}
            onDelete={onDeleteAnnotation}
          />

          {/* Selecting text INSIDE one of this page's own written notes
              surfaces the same "Esplora con PHYGO" reference lookup the PDF
              reader already has over its text — see NoteSelectionPopup.tsx
              for why this needs its own (textarea-selection-based)
              detection instead of reusing TextSelectionPopup. */}
        </div>
        </div>
        {/* Outside the (possibly scaled) paper: it is position:fixed. */}
        <NoteSelectionPopup containerRef={paperWrapRef} enabled={tool === 'select'} />
      </div>
      </div>
      {lens && (
        <ZoomLens
          box={lens.box}
          onBox={(box, h) => setLens({ box, h })}
          paperWidth={paperWidth}
          paperHeight={paperHeight}
          paperStyle={{ backgroundColor: paperColor, ...(photoBg ? {} : templateBackground(page.template, paperColor, paperWidth)) }}
          photoUrl={photoBg ? photoUrl : null}
          onClose={() => setLens(null)}
          canvas={{
            annotations: inkAnnotations,
            tool,
            color: activeColor,
            width: activeWidth,
            onCreateStroke: (data) => onCreateAnnotation({ type: 'stroke', data }),
            onCreateShape: (data) => onCreateAnnotation({ type: 'shape', data }),
            onDelete: onDeleteAnnotation,
            onReplace: onReplaceAnnotations,
            onMove: onMoveAnnotations,
            pageIsDark: paperIsDark,
            eraserSize,
          }}
        />
      )}
      {(cardNote || (cardQ && cardQ.pageId === page.id) || (cardCoach && tool === 'lasso')) && (
        <div data-flashcard-pill className="fixed left-1/2 top-[148px] z-50 flex max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-2 rounded-full border border-[#7C83FF]/40 bg-white dark:bg-[#171821] px-3.5 py-2 text-[13px] font-medium text-ink dark:text-white shadow-lift">
          <GraduationCap size={14} className="shrink-0 text-[#7C83FF]" />
          <span>{cardNote ?? (cardQ && cardQ.pageId === page.id ? ui.cards.pickAnswer : ui.cards.coachQuestion)}</span>
          {!cardNote && (
            <button type="button" onClick={() => { setCardQ(null); setCardCoach(false) }} aria-label={ui.cards.cancel} data-flashcard-cancel className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-ink/5 dark:hover:bg-white/10">
              <X size={12} />
            </button>
          )}
        </div>
      )}
      {reviewOpen && onFlashcardsChange && annotationsOf && (
        <FlashcardReview
          notebookId={notebookId}
          pages={pages}
          annotationsOf={annotationsOf}
          onClose={() => setReviewOpen(false)}
          onFlashcardsChange={onFlashcardsChange}
          onGoToPage={onGoToPage}
        />
      )}
    </div>
  )
}

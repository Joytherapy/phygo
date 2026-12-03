'use client'

import { useMultiFingerTap } from '@/lib/workspace/useMultiFingerTap'
import { usePinchZoom } from '@/lib/workspace/usePinchZoom'
import { usePageSwipe } from '@/lib/workspace/usePageSwipe'
import { usePencilMode } from '@/lib/workspace/pencilMode'
import PdfThumbnailRail from './PdfThumbnailRail'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Document, Page, pdfjs } from 'react-pdf'
import 'react-pdf/dist/Page/TextLayer.css'
import {
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  StretchHorizontal,
  Maximize,
  Minimize,
  PanelLeft,
  Bookmark,
  BookmarkCheck,
  Sparkles,
  Loader2,
} from 'lucide-react'
import {
  HIGHLIGHT_COLORS,
  PEN_COLORS,
  TEXT_COLORS,
  type AnnotationTool,
  type HighlightData,
  type ImageAnnotationData,
  type KnowledgeCardAnnotationData,
  type ShapeAnnotationData,
  type StrokeData,
  type TextAnnotationData,
  type WorkspaceAnnotation,
} from '@/lib/workspace/types'
import { useWorkspaceUi } from '@/lib/i18n/workspaceStrings'
import { useAsk } from '@/contexts/AskContext'
import { useStudyPanelDocumentBridge, type StudyPanelMatch } from '@/contexts/StudyPanelContext'
import AnnotationCanvas from './AnnotationCanvas'
import AnnotationToolbar from './AnnotationToolbar'
import TextAnnotationLayer, { DEFAULT_FONT_SIZE, DEFAULT_BOX_WIDTH } from './TextAnnotationLayer'
import ImageAnnotationLayer from './ImageAnnotationLayer'
import KnowledgeCardAnnotationLayer from './KnowledgeCardAnnotationLayer'
import TextSelectionPopup from './TextSelectionPopup'

// pdfjs ships its own worker; react-pdf re-exports the exact pdfjs build it
// bundles, so pointing the worker at the matching version on cdnjs keeps
// them in lockstep without adding a separate pdfjs-dist dependency (and the
// version mismatches that come with pinning one by hand).
pdfjs.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjs.version}/pdf.worker.min.mjs`

// Zoom is relative to "fit width" (1): pinch with two fingers, or the
// toolbar's - / + buttons.
const MIN_ZOOM = 0.5
const MAX_ZOOM = 4
const ZOOM_STEP = 1.2
// iPad Safari draws nothing on a canvas over ~16.7 million pixels; pdf.js
// draws at the screen's pixel ratio, so a deeply zoomed page lowers it.
const MAX_CANVAS_PIXELS = 16_000_000

export type CreatableAnnotation =
  | { type: 'highlight'; data: HighlightData }
  | { type: 'stroke'; data: StrokeData }
  | { type: 'shape'; data: ShapeAnnotationData }
  | { type: 'text'; data: TextAnnotationData }
  | { type: 'image'; data: ImageAnnotationData }
  | { type: 'knowledge_card'; data: KnowledgeCardAnnotationData }

export default function PdfViewer({
  fileUrl,
  initialPage,
  annotations,
  bookmarkedPages,
  onPageChange,
  onCreateAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onReplaceAnnotations,
  onMoveAnnotations,
  onToggleBookmark,
  savingStatus,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
}: {
  fileUrl: string
  initialPage: number
  annotations: WorkspaceAnnotation[]
  bookmarkedPages: Set<number>
  onPageChange: (page: number, numPages: number) => void
  onCreateAnnotation: (pageNumber: number, annotation: CreatableAnnotation) => void
  onUpdateAnnotation: (id: string, data: Partial<TextAnnotationData> | Partial<ImageAnnotationData> | Partial<KnowledgeCardAnnotationData>) => void
  onDeleteAnnotation: (id: string) => void
  /** One gesture that removes and adds annotations (eraser pass, lasso delete or duplicate), undone as one step. */
  onReplaceAnnotations: (pageNumber: number, removeIds: string[], add: CreatableAnnotation[]) => string[]
  /** A lasso move, undone as one step. */
  onMoveAnnotations: (updates: Array<{ id: string; data: WorkspaceAnnotation['data'] }>) => void
  onToggleBookmark: (pageNumber: number) => void
  savingStatus: 'idle' | 'saving' | 'saved'
  canUndo: boolean
  canRedo: boolean
  onUndo: () => void
  onRedo: () => void
}) {
  const ui = useWorkspaceUi()
  // Ask PHYGO is now a site-wide floating panel (GlobalAskLauncher, mounted
  // in app/dashboard/layout.tsx) rather than something only PdfViewer knew
  // how to open — this toolbar button just toggles the same shared state,
  // no askOpen/onToggleAsk props needed from the parent page anymore.
  const { open: askOpen, toggle: toggleAsk } = useAsk()
  const [numPages, setNumPages] = useState<number | null>(null)
  // Only feeds the "Retry" button's reset below — react-pdf's own internal
  // status is what actually decides whether the `error` prop's fallback UI
  // shows, this doesn't gate that render itself.
  const [, setLoadError] = useState(false)
  const [pageNumber, setPageNumber] = useState(Math.max(1, initialPage || 1))
  const [zoom, setZoom] = useState(1)
  const fitWidth = zoom === 1
  const [pageAspect, setPageAspect] = useState(1.3) // height / width of the open page
  const [showThumbnails, setShowThumbnails] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)

  const [tool, setTool] = useState<AnnotationTool>('select')
  const [inkColor, setInkColor] = useState<string>(PEN_COLORS[0])
  const [textColor, setTextColor] = useState<string>(TEXT_COLORS[0])
  // `null` = no background (the default — see TextAnnotationData.backgroundColor).
  const [textBackground, setTextBackground] = useState<string | null>(null)
  const [markerColor, setMarkerColor] = useState<string>(HIGHLIGHT_COLORS[0])
  // Font size a NEWLY created text note is written at — see AnnotationToolbar's
  // TEXT_SIZES row (Text tool → "Aa" buttons). Starts at the pre-existing
  // hardcoded default so nothing changes until the student actually touches it.
  const [textFontSize, setTextFontSize] = useState<number>(DEFAULT_FONT_SIZE)
  const [inkWidth, setInkWidth] = useState(3.5)
  const [markerWidth, setMarkerWidth] = useState(16)
  const [eraserSize, setEraserSize] = useState(26)

  const containerRef = useRef<HTMLDivElement>(null)
  // Two-finger tap = undo, three-finger tap = redo (GoodNotes gestures).
  const pageScrollRef = useRef<HTMLDivElement>(null)
  useMultiFingerTap(pageScrollRef, (n) => {
    if (n === 2 && canUndo) onUndo()
    else if (n === 3 && canRedo) onRedo()
  })
  const pageWrapRef = useRef<HTMLDivElement>(null)
  const zoomBoxRef = useRef<HTMLDivElement>(null)
  // The width "fit width" fills: the page's own scroll area, less its
  // padding (it used to be the whole reader's width, so with the
  // thumbnails open the page was wider than the room it had and its right
  // side was cut off).
  const [fitW, setFitW] = useState(800)
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null)
  useEffect(() => {
    if (pageScrollRef.current !== scrollEl) setScrollEl(pageScrollRef.current)
  })
  useEffect(() => {
    if (!scrollEl) return
    const update = () => setFitW(Math.max(200, Math.min(scrollEl.clientWidth - 32, 1300)))
    update()
    const ro = new ResizeObserver(update)
    ro.observe(scrollEl)
    return () => ro.disconnect()
  }, [scrollEl])
  // Swipe sideways to turn the page, when a finger isn't writing: with the
  // Select tool, or when only the Pencil writes (a finger then scrolls).
  const { pencilOnly } = usePencilMode()
  usePageSwipe({
    scrollRef: pageScrollRef,
    contentRef: zoomBoxRef,
    enabled: tool === 'select' || (pencilOnly && tool !== 'text'),
    canPrev: pageNumber > 1,
    canNext: !!numPages && pageNumber < numPages,
    onPrev: () => goToPage(pageNumber - 1),
    onNext: () => goToPage(pageNumber + 1),
  })
  const settleZoom = usePinchZoom({ scrollRef: pageScrollRef, boxRef: zoomBoxRef, contentRef: pageWrapRef, zoom, min: MIN_ZOOM, max: MAX_ZOOM, onCommit: setZoom })

  const goToPage = useCallback(
    (next: number) => {
      if (!numPages) return
      const clamped = Math.min(Math.max(1, next), numPages)
      setPageNumber(clamped)
      onPageChange(clamped, numPages)
    },
    [numPages, onPageChange]
  )

  useEffect(() => {
    const handler = () => setFullscreen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', handler)
    return () => document.removeEventListener('fullscreenchange', handler)
  }, [])

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen()
    else containerRef.current?.requestFullscreen()
  }

  const pageHighlights = useMemo(
    () => annotations.filter((a) => a.page_number === pageNumber && a.type === 'highlight'),
    [annotations, pageNumber]
  )
  const pageInk = useMemo(
    () => annotations.filter((a) => a.page_number === pageNumber && (a.type === 'stroke' || a.type === 'shape')),
    [annotations, pageNumber]
  )
  const pageText = useMemo(
    () => annotations.filter((a) => a.page_number === pageNumber && a.type === 'text'),
    [annotations, pageNumber]
  )
  const pageImages = useMemo(
    () => annotations.filter((a) => a.page_number === pageNumber && a.type === 'image'),
    [annotations, pageNumber]
  )
  // Text notes and images the lasso can pick up with the ink.
  const pageBoxes = useMemo(() => [...pageText, ...pageImages], [pageText, pageImages])
  const pageKnowledgeCards = useMemo(
    () => annotations.filter((a) => a.page_number === pageNumber && a.type === 'knowledge_card'),
    [annotations, pageNumber]
  )

  // PHYGO Smart Study Panel — "Add to Document" bridge. PdfViewer already
  // owns the current page number and the onCreateAnnotation callback, so it
  // registers the handler directly rather than threading pageNumber back up
  // through the document page (see contexts/StudyPanelContext.tsx).
  useStudyPanelDocumentBridge(
    useCallback(
      (match: StudyPanelMatch) => {
        onCreateAnnotation(pageNumber, {
          type: 'knowledge_card',
          data: {
            x: 0.08,
            y: 0.08,
            width: 0.3,
            knowledgeType: match.knowledgeType,
            knowledgeId: match.knowledgeId,
            title: match.title,
            category: match.category,
            sectionLabel: match.sectionLabel,
            href: match.href,
          },
        })
      },
      [onCreateAnnotation, pageNumber]
    )
  )

  // Native text selection is only useful with the Select tool now (so a
  // student can still copy text); every drawing tool, including the
  // Highlighter (a freehand marker as of this pass — see AnnotationCanvas),
  // owns the pointer itself and shouldn't fight the browser's own selection
  // gesture.
  const selectionEnabled = tool === 'select'

  // The currently-active drawing color/width — the ink and marker settings
  // are remembered independently so switching tools doesn't lose either
  // one, but only the active tool's pair is ever handed to the canvas.
  const activeColor = tool === 'highlighter' ? markerColor : inkColor
  const activeWidth = tool === 'highlighter' ? markerWidth : inkWidth

  // Cap raised from 900 to 1300 (see FULLSCREEN READING MODE on
  // WorkspaceShell) — the reader now gets the entire viewport width instead
  // of a max-w-6xl column shared with a sidebar, so the old cap was leaving
  // real screen space unused on a laptop or an iPad in landscape.
  const renderWidth = Math.round(fitW * zoom)
  const canvasPixelRatio = Math.min(
    typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1,
    Math.sqrt(MAX_CANVAS_PIXELS / (renderWidth * renderWidth * pageAspect))
  )

  return (
      <div
        ref={containerRef}
        className={`h-full w-full flex flex-col bg-white dark:bg-[#0c0d12] overflow-hidden ${
          fullscreen ? 'fixed inset-0 z-[70]' : ''
        }`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-black/[0.09] dark:border-white/10 px-3 py-2 flex-wrap shrink-0">
          <div className="flex items-center gap-1">
            <button
              onClick={() => setShowThumbnails((v) => !v)}
              aria-label={ui.reader.thumbnails}
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                showThumbnails ? 'bg-[#7C83FF]/10 text-[#7C83FF]' : 'text-ink/60 dark:text-white/50 hover:bg-ink/5 dark:hover:bg-white/10'
              }`}
            >
              <PanelLeft size={15} />
            </button>
            <button
              onClick={() => onToggleBookmark(pageNumber)}
              aria-label={ui.reader.bookmarkPage}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-ink/60 dark:text-white/50 hover:bg-ink/5 dark:hover:bg-white/10 transition-colors"
            >
              {bookmarkedPages.has(pageNumber) ? <BookmarkCheck size={15} className="text-[#7C83FF]" /> : <Bookmark size={15} />}
            </button>
          </div>

          <div className="flex items-center gap-1.5 text-sm text-ink/70 dark:text-white/70">
            <button
              onClick={() => goToPage(pageNumber - 1)}
              disabled={pageNumber <= 1}
              aria-label="Previous page"
              className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-ink/5 dark:hover:bg-white/10 disabled:opacity-30 transition-colors"
            >
              <ChevronLeft size={15} />
            </button>
            <span className="tabular-nums text-xs font-medium min-w-[64px] text-center">
              {pageNumber} {ui.reader.of} {numPages ?? '…'}
            </span>
            <button
              onClick={() => goToPage(pageNumber + 1)}
              disabled={!numPages || pageNumber >= numPages}
              aria-label="Next page"
              className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-ink/5 dark:hover:bg-white/10 disabled:opacity-30 transition-colors"
            >
              <ChevronRight size={15} />
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              onClick={() => setZoom((z) => Math.max(MIN_ZOOM, Math.round((z / ZOOM_STEP) * 100) / 100))}
              aria-label={ui.reader.zoomOut}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-ink/60 dark:text-white/50 hover:bg-ink/5 dark:hover:bg-white/10 transition-colors"
            >
              <ZoomOut size={15} />
            </button>
            <button
              onClick={() => setZoom((z) => Math.min(MAX_ZOOM, Math.round(z * ZOOM_STEP * 100) / 100))}
              aria-label={ui.reader.zoomIn}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-ink/60 dark:text-white/50 hover:bg-ink/5 dark:hover:bg-white/10 transition-colors"
            >
              <ZoomIn size={15} />
            </button>
            <button
              onClick={() => setZoom(1)}
              aria-label={ui.reader.fitWidth}
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                fitWidth ? 'bg-[#7C83FF]/10 text-[#7C83FF]' : 'text-ink/60 dark:text-white/50 hover:bg-ink/5 dark:hover:bg-white/10'
              }`}
            >
              <StretchHorizontal size={15} />
            </button>
            <button
              onClick={toggleFullscreen}
              aria-label="Fullscreen"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-ink/60 dark:text-white/50 hover:bg-ink/5 dark:hover:bg-white/10 transition-colors"
            >
              {fullscreen ? <Minimize size={15} /> : <Maximize size={15} />}
            </button>
            <button
              onClick={toggleAsk}
              aria-label={ui.ask.button}
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                askOpen ? 'bg-[#7C83FF]/10 text-[#7C83FF]' : 'text-ink/60 dark:text-white/50 hover:bg-ink/5 dark:hover:bg-white/10'
              }`}
            >
              <Sparkles size={15} />
            </button>

            <span className="ml-2 text-[11px] text-ink/30 dark:text-white/30 w-14 text-right">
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
              onCreateAnnotation(pageNumber, { type: 'image', data })
              setTool('select') // tap the new image to move, resize, rotate or crop it
            }}
            showLasso
            canUndo={canUndo}
            canRedo={canRedo}
            onUndo={onUndo}
            onRedo={onRedo}
          />
        </div>

        {/* Single shared <Document> instance for both the thumbnail rail and
            the main page — react-pdf supports many <Page> children under one
            <Document>, and this is exactly that case. Two separate <Document>
            instances would parse/fetch the same PDF twice (see PHYGO Workspace
            performance guidance, §36).
            `className` makes Document's own wrapper the flex-growing row
            that fills whatever height is left below the toolbars above —
            replacing the old fixed `max-h-[75vh]` guess on the scrollable
            areas below, which was tuned for the old Navbar+sidebar layout
            and left extra empty space now that the reader can use the whole
            viewport (see the FULLSCREEN READING MODE note on WorkspaceShell). */}
        <Document
          file={fileUrl}
          onLoadSuccess={({ numPages: n }) => {
            setNumPages(n)
            onPageChange(pageNumber, n)
          }}
          // Previously missing entirely — a failed load (expired/invalid
          // signed URL, network error, an upload that never fully finished)
          // had no visible fallback, just a document that silently never
          // rendered. A heavy PDF is more likely to hit a real network
          // hiccup mid-load simply because it takes longer, so this matters
          // more for exactly the files this was reported against.
          onLoadError={() => setLoadError(true)}
          className="flex-1 min-h-0 flex flex-col"
          loading={
            <div className="flex items-center justify-center py-24 text-ink/55 dark:text-white/40">
              <Loader2 size={18} className="animate-spin" />
            </div>
          }
          error={
            <div className="flex flex-col items-center justify-center gap-3 py-24 text-center">
              <p className="text-sm text-ink/60 dark:text-white/50 max-w-xs">{ui.reader.loadError}</p>
              <button
                onClick={() => {
                  setLoadError(false)
                  window.location.reload()
                }}
                className="rounded-full px-4 py-2 text-xs font-semibold text-white shadow-soft transition-transform hover:scale-[1.02]"
                style={{ background: 'linear-gradient(90deg, #7C83FF 0%, #A78BFA 100%)' }}
              >
                {ui.reader.retry}
              </button>
            </div>
          }
        >
          <div className="flex flex-1 min-h-0">
            {showThumbnails && numPages && <PdfThumbnailRail numPages={numPages} current={pageNumber} aspect={pageAspect} onGo={goToPage} />}

            {/* No justify-center: a centred flex item wider than its scroll
                area overflows on BOTH sides and its left part can't be
                scrolled to (a zoomed page was cut off). mx-auto on the
                page's box centres it while it fits, and only then. */}
            <div ref={pageScrollRef} className="flex-1 min-h-0 overflow-auto flex py-6 px-4">
              {/* self-start: the scroll container above is a flex row (`flex
                  justify-center`), and a flex item with no explicit height
                  defaults to align-items:stretch on the cross axis — it gets
                  capped to the CONTAINER's visible height rather than sizing
                  to its own content. For a page shorter than the viewport
                  this was invisible (stretch ≈ content height anyway), but
                  for a tall page (e.g. this 733-page Calibre-converted book,
                  1193px rendered vs. ~474-538px of visible scroll height) it
                  silently shrank this wrapper to 474px while the actual
                  <Page> content inside kept rendering at its full 1193px and
                  simply overflowed the shrunken box (still visible, since
                  nothing here clips overflow). AnnotationCanvas's SVG overlay
                  is sized to 100% of *this* div, so it only covered the top
                  ~40% of the page — annotations silently did nothing below
                  that line. self-start makes this div size to its own
                  content instead of being stretched, so its height always
                  matches the real rendered page and the overlay covers all
                  of it. */}
              <div ref={zoomBoxRef} className="mx-auto shrink-0 self-start">
              <div ref={pageWrapRef} className="relative inline-block self-start align-top" style={{ userSelect: selectionEnabled ? 'auto' : 'none' }}>
                {/* z-0 here (position:relative + an explicit, non-auto
                    z-index) matters more than it looks: pdf.js/react-pdf
                    give the page's own text-selection layer an explicit
                    `z-index: 2` (for its internal canvas/textLayer/
                    annotationLayer stacking). `.react-pdf__Page` itself is
                    only `position: relative` with z-index:auto, which does
                    NOT establish a stacking context — so without this
                    wrapper, that inner z-index:2 "leaks" out and is compared
                    directly against our overlays below (AnnotationCanvas,
                    TextAnnotationLayer, etc.), which all sit at the default
                    z-index:auto. z-index:2 beats z-index:auto regardless of
                    DOM order, so pdf.js's own text layer was silently
                    sitting on top of and swallowing every click/drag meant
                    for the pen, text notes, images and knowledge cards —
                    this is why writing on a page did nothing even after the
                    page-height fix above. Wrapping <Page> in its own
                    stacking context (z-0) contains that z-index:2 inside it,
                    so it can no longer outrank the overlay siblings that
                    come after it in the DOM. */}
                <div className="relative z-0">
                  <Page
                    pageNumber={pageNumber}
                    width={renderWidth}
                    devicePixelRatio={canvasPixelRatio}
                    onLoadSuccess={(pg) => {
                      const v = pg.getViewport({ scale: 1 })
                      if (v.width > 0) setPageAspect(v.height / v.width)
                    }}
                    onRenderSuccess={settleZoom}
                    renderTextLayer
                    renderAnnotationLayer={false}
                    loading={
                      <div className="flex items-center justify-center py-24 text-ink/55 dark:text-white/40">
                        <Loader2 size={18} className="animate-spin" />
                      </div>
                    }
                  />
                </div>

                {/* Persisted highlights overlay, absolutely positioned from
                    normalized 0..1 rects so they stay correct across zoom. */}
                {pageHighlights.map((a) => {
                  const data = a.data as HighlightData
                  return data.rects.map((r, i) => (
                    <div
                      key={`${a.id}-${i}`}
                      onDoubleClick={() => onDeleteAnnotation(a.id)}
                      title="Double-click to remove"
                      className="absolute pointer-events-auto cursor-pointer mix-blend-multiply dark:mix-blend-screen"
                      style={{
                        left: `${r.x * 100}%`,
                        top: `${r.y * 100}%`,
                        width: `${r.w * 100}%`,
                        height: `${r.h * 100}%`,
                        backgroundColor: data.color,
                        opacity: 0.45,
                      }}
                    />
                  ))
                })}

                {/* Inserted/photographed images — see InsertImageButton.tsx
                    (in the toolbar above) for how they get created. Under
                    the ink canvas so the Pencil writes on top of a photo;
                    with the Select tool the canvas lets pointer events
                    through, so the image is still reachable to move,
                    resize, rotate, crop or delete. */}
                <ImageAnnotationLayer
                  annotations={pageImages}
                  tool={tool}
                  onUpdate={onUpdateAnnotation}
                  onDelete={onDeleteAnnotation}
                />

                {/* Pen strokes, highlighter marker strokes, lines,
                    rectangles, circles — its own overlay so it can own
                    pointer events independently of the highlight layer
                    above and the text layer below. */}
                <AnnotationCanvas
                  annotations={pageInk}
                  tool={tool}
                  color={activeColor}
                  width={activeWidth}
                  onCreateStroke={(data) => onCreateAnnotation(pageNumber, { type: 'stroke', data })}
                  onCreateShape={(data) => onCreateAnnotation(pageNumber, { type: 'shape', data })}
                  onDelete={onDeleteAnnotation}
                  onReplace={(removeIds, add) => onReplaceAnnotations(pageNumber, removeIds, add)}
                  onMove={onMoveAnnotations}
                  boxes={pageBoxes}
                  eraserSize={eraserSize}
                />

                {/* Click-to-place text notes — its own overlay above the ink
                    canvas so it only grabs pointer events while the Text
                    tool (or Select, for editing/moving existing notes) is
                    active. */}
                <TextAnnotationLayer
                  annotations={pageText}
                  tool={tool}
                  color={textColor}
                  backgroundColor={textBackground}
                  fontSize={textFontSize}
            onSelectNote={(size) => size !== null && setTextFontSize(size)}
                  onCreate={(data) => onCreateAnnotation(pageNumber, { type: 'text', data })}
                  onUpdate={onUpdateAnnotation}
                  onDelete={onDeleteAnnotation}
                />

                {/* PHYGO Knowledge Cards pinned via the Smart Study Panel's
                    "Add to Document" — topmost of all content layers, always
                    reachable with the Select tool. */}
                <KnowledgeCardAnnotationLayer
                  annotations={pageKnowledgeCards}
                  tool={tool}
                  onUpdate={onUpdateAnnotation}
                  onDelete={onDeleteAnnotation}
                />

                {/* SELECT TEXT action row — Copy / Highlight / Add to Notes /
                    "Explore with PHYGO" (see TextSelectionPopup.tsx). Watches
                    for a text selection inside this page; never auto-opens
                    or auto-creates anything itself. */}
                <TextSelectionPopup
                  containerRef={pageWrapRef}
                  enabled={selectionEnabled}
                  highlightColor={markerColor}
                  onHighlight={(rects, text) =>
                    onCreateAnnotation(pageNumber, { type: 'highlight', data: { color: markerColor, rects, text } })
                  }
                  onAddToNotes={(x, y, text) =>
                    onCreateAnnotation(pageNumber, {
                      type: 'text',
                      data: { x, y, body: text, color: textColor, fontSize: textFontSize, width: DEFAULT_BOX_WIDTH, backgroundColor: textBackground },
                    })
                  }
                />
              </div>
              </div>
            </div>
          </div>
        </Document>
      </div>
  )
}

'use client'

// Contextual, responsive annotation toolbar (PHYGO Workspace UX/UI overhaul
// §2/§3/§33): a short row of "essential" tools that are always visible
// (Select, Pen, Highlighter, Eraser, Text), a "More" overflow for secondary
// shape tools (Line, Rectangle, Ellipse), Undo/Redo, and a contextual
// color+thickness row that only appears for the tool that's actually active
// — never a wall of buttons for every tool at once.

import { useEffect, useRef, useState } from 'react'
import { MousePointer2, Pencil, Highlighter, Eraser, Type, Minus, Square, Circle, MoreHorizontal, Undo2, Redo2, Ban, Hand, PenLine, Spline, Lasso, Star } from 'lucide-react'
import { HIGHLIGHT_COLORS, HIGHLIGHT_PALETTE, PEN_COLORS, PEN_PALETTE, TEXT_COLORS, TEXT_BACKGROUND_COLORS, type AnnotationTool, type ImageAnnotationData } from '@/lib/workspace/types'
import { useWorkspaceUi } from '@/lib/i18n/workspaceStrings'
import InsertImageButton from './InsertImageButton'
import MoreColors from './MoreColors'

/** The quick swatches, plus the current colour when it came from "More
 *  colours" (so the colour in use always shows, selected). */
function withCurrent(quick: readonly string[], current: string): readonly string[] {
  return quick.some((c) => c.toLowerCase() === current.toLowerCase()) ? quick : [...quick, current]
}
import { setPencilOnly, usePencilMode } from '@/lib/workspace/pencilMode'
import { setEraserMode, useEraserMode } from '@/lib/workspace/eraserMode'
import { sameFavorite, togglePenFavorite, usePenFavorites, type PenFavorite } from '@/lib/workspace/penFavorites'
import { FONT_SIZES, MAX_FONT_SIZE, MIN_FONT_SIZE, stepFontSize } from './TextAnnotationLayer'

const WIDTHS = [2, 3.5, 5.5]
// Deliberately thicker than the pen widths above — a highlighter is a broad
// marker, not a fine line.
const MARKER_WIDTHS = [10, 16, 24]
// Eraser diameter in on-screen pixels (see AnnotationCanvas's `eraserSize`
// prop) — deliberately much larger than any ink width since it needs to
// comfortably straddle a stroke to erase it, not just graze it.
const ERASER_SIZES = [14, 26, 44]
// Text-note font sizes — deliberately goes down to a genuinely tiny 9px (not
// just a slightly-smaller "small"), since the ask that added this was
// specifically "let me write even very small" for dense annotations that
// need to fit in a tight margin. 14 (the pre-existing hardcoded default)
// stays one of the presets so nothing changes for anyone who never touches
// this control.
const MORE_TOOLS: AnnotationTool[] = ['line', 'rect', 'ellipse']

export default function AnnotationToolbar({
  tool,
  onToolChange,
  inkColor,
  onInkColorChange,
  textColor,
  onTextColorChange,
  textBackground,
  onTextBackgroundChange,
  markerColor,
  onMarkerColorChange,
  textFontSize,
  onTextFontSizeChange,
  width,
  onWidthChange,
  markerWidth,
  onMarkerWidthChange,
  eraserSize,
  onEraserSizeChange,
  onInsertImage,
  inkPalette = PEN_COLORS,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  showLasso = false,
}: {
  tool: AnnotationTool
  onToolChange: (t: AnnotationTool) => void
  inkColor: string
  onInkColorChange: (c: string) => void
  textColor: string
  onTextColorChange: (c: string) => void
  /** Optional text-box background — `null` means no background (the
   *  default: a transparent box, per user request); a swatch from
   *  TEXT_BACKGROUND_COLORS is something the user opts into, never
   *  pre-set. */
  textBackground: string | null
  onTextBackgroundChange: (c: string | null) => void
  markerColor: string
  onMarkerColorChange: (c: string) => void
  /** Font size (px) for new text notes, and for the selected note while one
   *  is selected (TextAnnotationLayer) — Word-style menu plus A-/A+ steps. */
  textFontSize: number
  onTextFontSizeChange: (s: number) => void
  width: number
  onWidthChange: (w: number) => void
  markerWidth: number
  onMarkerWidthChange: (w: number) => void
  /** On-screen diameter (px) of the eraser's circular hit area — see
   *  AnnotationCanvas's REAL ERASER note. */
  eraserSize: number
  onEraserSizeChange: (s: number) => void
  /** Uploads a photo (gallery or camera) and hands back ready-to-persist
   *  annotation data — see InsertImageButton.tsx. Insertion is a one-shot
   *  action, not a persistent tool like Pen/Text, so it isn't part of the
   *  `tool` state machine. */
  onInsertImage: (data: ImageAnnotationData) => void
  /** Pen/shape swatches — defaults to PEN_COLORS (tuned for white PDF pages).
   *  The notebook editor passes PEN_COLORS_ON_DARK when the current page's
   *  paper is dark, so the default ink is never invisible-on-invisible. */
  inkPalette?: readonly string[]
  canUndo: boolean
  canRedo: boolean
  onUndo: () => void
  onRedo: () => void
  /** Offer the lasso (select and move ink). Notebooks only for now. */
  showLasso?: boolean
}) {
  const ui = useWorkspaceUi()
  const [moreOpen, setMoreOpen] = useState(false)
  const { pencilOnly, pencilSeen } = usePencilMode()
  const moreRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!moreOpen) return
    const onClick = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) setMoreOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [moreOpen])

  const btn = (active: boolean) =>
    `flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
      active ? 'bg-[#7C83FF]/10 text-[#7C83FF]' : 'text-ink/60 dark:text-white/50 hover:bg-ink/5 dark:hover:bg-white/10'
    }`

  const isInkTool = tool === 'pen' || tool === 'line' || tool === 'rect' || tool === 'ellipse'
  const isHighlighter = tool === 'highlighter'
  const isEraser = tool === 'eraser'
  const eraserMode = useEraserMode()
  const isText = tool === 'text'
  const moreActive = MORE_TOOLS.includes(tool)

  // Favourite pens: the current pen (or highlighter) can be saved; a saved
  // one sets tool, colour and thickness in one tap.
  const favorites = usePenFavorites()
  const current: PenFavorite | null =
    tool === 'pen' ? { tool: 'pen', color: inkColor, width } : isHighlighter ? { tool: 'highlighter', color: markerColor, width: markerWidth } : null
  const currentSaved = !!current && favorites.some((f) => sameFavorite(f, current))
  const pickFavorite = (f: PenFavorite) => {
    onToolChange(f.tool)
    if (f.tool === 'pen') {
      onInkColorChange(f.color)
      onWidthChange(f.width)
    } else {
      onMarkerColorChange(f.color)
      onMarkerWidthChange(f.width)
    }
  }

  const moreLabel = tool === 'line' ? ui.annotate.line : tool === 'rect' ? ui.annotate.rectangle : tool === 'ellipse' ? ui.annotate.ellipse : null

  return (
    <div className="flex items-center gap-1 border-b border-black/[0.09] dark:border-white/10 px-3 py-2 flex-wrap">
      {/* Essential tools — always visible, desktop and mobile alike (§33) */}
      <button onClick={() => onToolChange('select')} aria-label={ui.annotate.select} title={ui.annotate.select} className={btn(tool === 'select')}>
        <MousePointer2 size={15} />
      </button>
      <button onClick={() => onToolChange('pen')} aria-label={ui.annotate.pen} title={ui.annotate.pen} className={btn(tool === 'pen')}>
        <Pencil size={15} />
      </button>
      <button onClick={() => onToolChange('highlighter')} aria-label={ui.annotate.highlighter} title={ui.annotate.highlighter} className={btn(isHighlighter)}>
        <Highlighter size={15} />
      </button>
      <button onClick={() => onToolChange('eraser')} aria-label={ui.annotate.eraser} title={ui.annotate.eraser} className={btn(tool === 'eraser')}>
        <Eraser size={15} />
      </button>
      {showLasso && (
        <button onClick={() => onToolChange('lasso')} aria-label={ui.annotate.lasso} title={ui.annotate.lasso} className={btn(tool === 'lasso')}>
          <Lasso size={15} />
        </button>
      )}
      <button onClick={() => onToolChange('text')} aria-label={ui.annotate.text} title={ui.annotate.text} className={btn(isText)}>
        <Type size={15} />
      </button>
      <InsertImageButton onInsert={onInsertImage} />

      {/* Secondary shape tools, tucked under "More" so the primary row stays
          short and legible on mobile (§33). */}
      <div className="relative" ref={moreRef}>
        <button onClick={() => setMoreOpen((v) => !v)} aria-label={ui.annotate.shape} title={ui.annotate.shape} className={btn(moreActive || moreOpen)}>
          <MoreHorizontal size={15} />
        </button>
        {moreOpen && (
          <div className="absolute left-0 top-full z-40 mt-1 flex items-center gap-1 rounded-xl border border-black/[0.09] dark:border-white/10 bg-white dark:bg-[#171821] shadow-lift p-1">
            <button
              onClick={() => {
                onToolChange('line')
                setMoreOpen(false)
              }}
              aria-label={ui.annotate.line}
              title={ui.annotate.line}
              className={btn(tool === 'line')}
            >
              <Minus size={15} />
            </button>
            <button
              onClick={() => {
                onToolChange('rect')
                setMoreOpen(false)
              }}
              aria-label={ui.annotate.rectangle}
              title={ui.annotate.rectangle}
              className={btn(tool === 'rect')}
            >
              <Square size={15} />
            </button>
            <button
              onClick={() => {
                onToolChange('ellipse')
                setMoreOpen(false)
              }}
              aria-label={ui.annotate.ellipse}
              title={ui.annotate.ellipse}
              className={btn(tool === 'ellipse')}
            >
              <Circle size={15} />
            </button>
          </div>
        )}
      </div>

      <div className="mx-1 h-5 w-px bg-black/[0.08] dark:bg-white/10" />

      <button onClick={onUndo} disabled={!canUndo} aria-label={ui.annotate.undo} title={ui.annotate.undo} className={`${btn(false)} disabled:opacity-30`}>
        <Undo2 size={15} />
      </button>
      <button onClick={onRedo} disabled={!canRedo} aria-label={ui.annotate.redo} title={ui.annotate.redo} className={`${btn(false)} disabled:opacity-30`}>
        <Redo2 size={15} />
      </button>

      {/* Apple Pencil: shown once a stylus has been used on this device.
          See lib/workspace/pencilMode.ts. */}
      {pencilSeen && (
        <button
          onClick={() => setPencilOnly(!pencilOnly)}
          aria-pressed={pencilOnly}
          aria-label={pencilOnly ? ui.annotate.pencilOnlyOn : ui.annotate.pencilOnlyOff}
          title={pencilOnly ? ui.annotate.pencilOnlyOn : ui.annotate.pencilOnlyOff}
          className={btn(pencilOnly)}
        >
          {pencilOnly ? <PenLine size={15} /> : <Hand size={15} />}
        </button>
      )}

      {moreActive && <span className="ml-1 hidden sm:inline text-[11px] text-ink/30 dark:text-white/30">{moreLabel}</span>}

      {(favorites.length > 0 || current) && (
        <>
          <div className="mx-1 h-5 w-px bg-black/[0.08] dark:bg-white/10" />
          <div className="flex items-center gap-0.5" data-pen-favorites>
            {favorites.map((f) => {
              const on = !!current && sameFavorite(f, current)
              return (
                <button
                  key={`${f.tool}${f.color}${f.width}`}
                  onClick={() => pickFavorite(f)}
                  aria-label={`${ui.annotate.favoritePen}: ${f.tool === 'pen' ? ui.annotate.pen : ui.annotate.highlighter} ${f.color} ${f.width}`}
                  aria-pressed={on}
                  data-favorite={`${f.tool}:${f.color}:${f.width}`}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${on ? 'bg-[#7C83FF]/10 ring-1 ring-[#7C83FF]/50' : 'hover:bg-ink/5 dark:hover:bg-white/10'}`}
                >
                  {f.tool === 'pen' ? (
                    <span className="rounded-full" style={{ width: Math.min(16, Math.max(6, f.width * 2.4)), height: Math.min(16, Math.max(6, f.width * 2.4)), backgroundColor: f.color }} />
                  ) : (
                    <span className="rounded-sm" style={{ width: 16, height: Math.min(12, Math.max(5, f.width * 0.45)), backgroundColor: f.color, opacity: 0.75 }} />
                  )}
                </button>
              )
            })}
            {current && (
              <button
                onClick={() => togglePenFavorite(current)}
                aria-label={currentSaved ? ui.annotate.favoriteRemove : ui.annotate.favoriteAdd}
                title={currentSaved ? ui.annotate.favoriteRemove : ui.annotate.favoriteAdd}
                aria-pressed={currentSaved}
                className={btn(false)}
              >
                <Star size={14} className={currentSaved ? 'fill-[#F0B44C] text-[#F0B44C]' : ''} />
              </button>
            )}
          </div>
        </>
      )}

      {/* Contextual settings — only for the tool that's actually active,
          never all at once (§3). */}
      {isInkTool && (
        <>
          <div className="mx-1 h-5 w-px bg-black/[0.08] dark:bg-white/10" />
          <div className="flex items-center gap-1">
            {withCurrent(inkPalette, inkColor).map((c) => (
              <button
                key={c}
                onClick={() => onInkColorChange(c)}
                aria-label={c}
                className={`h-5 w-5 rounded-full border transition-transform ${inkColor === c ? 'scale-110 border-ink dark:border-white' : 'border-black/10 dark:border-white/20'}`}
                style={{ backgroundColor: c }}
              />
            ))}
            <MoreColors value={inkColor} colors={PEN_PALETTE} onChange={onInkColorChange} />
          </div>
          <div className="mx-1 h-5 w-px bg-black/[0.08] dark:bg-white/10" />
          <div className="flex items-center gap-1">
            {WIDTHS.map((w) => (
              <button
                key={w}
                onClick={() => onWidthChange(w)}
                aria-label={`${ui.annotate.thickness} ${w}`}
                title={`${ui.annotate.thickness} ${w}`}
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                  width === w ? 'bg-[#7C83FF]/10' : 'hover:bg-ink/5 dark:hover:bg-white/10'
                }`}
              >
                <span
                  className="rounded-full"
                  style={{ width: Math.max(4, w * 2), height: Math.max(4, w * 2), backgroundColor: width === w ? '#7C83FF' : 'currentColor', opacity: width === w ? 1 : 0.4 }}
                />
              </button>
            ))}
          </div>
        </>
      )}

      {isHighlighter && (
        <>
          <div className="mx-1 h-5 w-px bg-black/[0.08] dark:bg-white/10" />
          <div className="flex items-center gap-1">
            {withCurrent(HIGHLIGHT_COLORS, markerColor).map((c) => (
              <button
                key={c}
                onClick={() => onMarkerColorChange(c)}
                aria-label={c}
                className={`h-5 w-5 rounded-full border transition-transform ${markerColor === c ? 'scale-110 border-ink dark:border-white' : 'border-black/10 dark:border-white/20'}`}
                style={{ backgroundColor: c }}
              />
            ))}
            <MoreColors value={markerColor} colors={HIGHLIGHT_PALETTE} onChange={onMarkerColorChange} />
          </div>
          <div className="mx-1 h-5 w-px bg-black/[0.08] dark:bg-white/10" />
          <div className="flex items-center gap-1">
            {MARKER_WIDTHS.map((w) => (
              <button
                key={w}
                onClick={() => onMarkerWidthChange(w)}
                aria-label={`${ui.annotate.thickness} ${w}`}
                title={`${ui.annotate.thickness} ${w}`}
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                  markerWidth === w ? 'bg-[#7C83FF]/10' : 'hover:bg-ink/5 dark:hover:bg-white/10'
                }`}
              >
                <span
                  className="rounded-sm"
                  style={{ width: Math.max(6, w * 0.7), height: Math.max(6, w * 0.5), backgroundColor: markerWidth === w ? '#7C83FF' : 'currentColor', opacity: markerWidth === w ? 1 : 0.4 }}
                />
              </button>
            ))}
          </div>
        </>
      )}

      {isEraser && (
        <>
          <div className="mx-1 h-5 w-px bg-black/[0.08] dark:bg-white/10" />
          {/* Precise (cuts where it passes) vs whole stroke (GoodNotes "erase entire stroke"). */}
          <div className="flex items-center gap-0.5 rounded-lg bg-ink/5 dark:bg-white/10 p-0.5">
            {(['precise', 'stroke'] as const).map((m) => (
              <button
                key={m}
                onClick={() => setEraserMode(m)}
                aria-label={m === 'precise' ? ui.annotate.eraserPrecise : ui.annotate.eraserWholeStroke}
                title={m === 'precise' ? ui.annotate.eraserPrecise : ui.annotate.eraserWholeStroke}
                aria-pressed={eraserMode === m}
                className={`flex h-7 w-8 items-center justify-center rounded-md transition-colors ${
                  eraserMode === m ? 'bg-white dark:bg-[#171821] text-[#7C83FF] shadow-sm' : 'text-ink/50 dark:text-white/50'
                }`}
              >
                {m === 'precise' ? <Eraser size={15} /> : <Spline size={15} />}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            {ERASER_SIZES.map((s) => (
              <button
                key={s}
                onClick={() => onEraserSizeChange(s)}
                aria-label={`${ui.annotate.eraserSize} ${s}`}
                title={`${ui.annotate.eraserSize} ${s}`}
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                  eraserSize === s ? 'bg-[#7C83FF]/10' : 'hover:bg-ink/5 dark:hover:bg-white/10'
                }`}
              >
                <span
                  className="rounded-full border-2"
                  style={{
                    width: Math.min(22, Math.max(6, s * 0.55)),
                    height: Math.min(22, Math.max(6, s * 0.55)),
                    borderColor: eraserSize === s ? '#7C83FF' : 'currentColor',
                    opacity: eraserSize === s ? 1 : 0.4,
                  }}
                />
              </button>
            ))}
          </div>
        </>
      )}

      {isText && (
        <>
          <div className="mx-1 h-5 w-px bg-black/[0.08] dark:bg-white/10" />
          <div className="flex items-center gap-1">
            {TEXT_COLORS.map((c) => (
              <button
                key={c}
                onClick={() => onTextColorChange(c)}
                aria-label={c}
                className={`h-5 w-5 rounded-full border transition-transform ${textColor === c ? 'scale-110 border-ink dark:border-white' : 'border-black/10 dark:border-white/20'}`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
          {/* Background is opt-in, never pre-set — "None" (transparent) is
              first and selected by default, matching a fresh text box. */}
          <div className="mx-1 h-5 w-px bg-black/[0.08] dark:bg-white/10" />
          <div className="flex items-center gap-1">
            <button
              onClick={() => onTextBackgroundChange(null)}
              aria-label={ui.annotate.noBackground}
              title={ui.annotate.noBackground}
              className={`flex h-5 w-5 items-center justify-center rounded-full border bg-[repeating-conic-gradient(#00000014_0%_25%,transparent_0%_50%)] bg-[length:6px_6px] transition-transform ${
                textBackground === null ? 'scale-110 border-ink dark:border-white' : 'border-black/10 dark:border-white/20'
              }`}
            >
              <Ban size={11} className="text-ink/55 dark:text-white/40" />
            </button>
            {TEXT_BACKGROUND_COLORS.map((c) => (
              <button
                key={c}
                onClick={() => onTextBackgroundChange(c)}
                aria-label={c}
                className={`h-5 w-5 rounded-full border transition-transform ${textBackground === c ? 'scale-110 border-ink dark:border-white' : 'border-black/10 dark:border-white/20'}`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
          {/* Font size, Word-style: A- / size menu / A+. Applies to new notes
              and to the selected note (TextAnnotationLayer). */}
          <div className="mx-1 h-5 w-px bg-black/[0.08] dark:bg-white/10" />
          <div className="flex items-center gap-1" data-testid="text-size-controls">
            <button
              type="button"
              onClick={() => onTextFontSizeChange(stepFontSize(textFontSize, -1))}
              disabled={textFontSize <= MIN_FONT_SIZE}
              aria-label={ui.annotate.textSmaller}
              title={ui.annotate.textSmaller}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-xs font-semibold text-ink/60 transition-colors hover:bg-ink/5 disabled:opacity-30 dark:text-white/55 dark:hover:bg-white/10"
            >
              A−
            </button>
            <select
              value={textFontSize}
              onChange={(e) => onTextFontSizeChange(Number(e.target.value))}
              aria-label={ui.annotate.textSize}
              title={ui.annotate.textSize}
              className="h-8 rounded-lg border border-black/[0.08] bg-white px-2 text-xs font-semibold tabular-nums text-ink outline-none focus:border-[#8B95FF] dark:border-white/10 dark:bg-white/[0.06] dark:text-white"
            >
              {(FONT_SIZES.includes(textFontSize) ? FONT_SIZES : [...FONT_SIZES, textFontSize].sort((a, b) => a - b)).map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => onTextFontSizeChange(stepFontSize(textFontSize, 1))}
              disabled={textFontSize >= MAX_FONT_SIZE}
              aria-label={ui.annotate.textBigger}
              title={ui.annotate.textBigger}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-sm font-semibold text-ink/60 transition-colors hover:bg-ink/5 disabled:opacity-30 dark:text-white/55 dark:hover:bg-white/10"
            >
              A+
            </button>
          </div>
        </>
      )}
    </div>
  )
}

// Puts the Ask panel's study card on the open notebook page as a text box
// (a normal one: the student can move, resize, edit or lasso it). The box
// is sized to show all the text: the text is measured at the box's width in
// the same font as the note (TextAnnotationLayer: px-2 py-1.5, line-height
// 1.35), against the page's current size on screen.
import type { TextAnnotationData } from './types'

export const STUDY_CARD_FONT_SIZE = 13
export const STUDY_CARD_BACKGROUND = '#DBEAFE'
const X = 0.05
const Y = 0.04
const WIDTH = 0.9

export function studyCardNote(text: string, paper: { width: number; height: number } | null, measure?: (text: string, widthPx: number, fontSize: number) => number): TextAnnotationData {
  const data: TextAnnotationData = { x: X, y: Y, width: WIDTH, body: text, color: '#1E293B', fontSize: STUDY_CARD_FONT_SIZE, backgroundColor: STUDY_CARD_BACKGROUND }
  if (paper && paper.width > 0 && paper.height > 0) {
    const inner = paper.width * WIDTH - 16
    const textPx = measure ? measure(text, inner, STUDY_CARD_FONT_SIZE) : estimateHeight(text, inner, STUDY_CARD_FONT_SIZE)
    data.height = Math.min(1 - Y - 0.01, (textPx + 12 + 8) / paper.height)
  }
  return data
}

/** Rough height without a DOM: ~0.52 em per character, 1.35 line height. */
export function estimateHeight(text: string, widthPx: number, fontSize: number): number {
  const perLine = Math.max(10, Math.floor(widthPx / (fontSize * 0.52)))
  const lines = text.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / perLine)), 0)
  return lines * fontSize * 1.35
}

/** Height of the text in the browser, wrapped like the note's textarea. */
export function measureInDom(text: string, widthPx: number, fontSize: number): number {
  const el = document.createElement('div')
  el.style.cssText = `position:absolute;visibility:hidden;left:-9999px;top:0;width:${widthPx}px;font-size:${fontSize}px;line-height:1.35;white-space:pre-wrap;overflow-wrap:break-word;font-family:inherit`
  el.textContent = text
  document.body.appendChild(el)
  const h = el.getBoundingClientRect().height
  el.remove()
  return h
}

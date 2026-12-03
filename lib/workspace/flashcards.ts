// Flashcards made from a notebook page (GoodNotes-style study sets, done the
// handwriting way): the question and the answer are two areas of the page,
// circled with the lasso. Kept on the page (content.flashcards). A Cornell
// page is a card by itself: key words and questions on the left, notes on
// the right. Review is Leitner-style: "I knew it" moves a card up a box and
// further away in time, "Again" sends it back to box 1.

export type CardArea = { x: number; y: number; w: number; h: number } // 0..1 of the page
export type Flashcard = {
  id: string
  q: CardArea
  a: CardArea
  /** Leitner box 1..5 (absent = new). */
  box?: number
  /** When it is due again (epoch ms; absent = now). */
  due?: number
}

export const LEITNER_DAYS = [1, 3, 7, 16, 35] // days to wait after "I knew it" lands a card in box 1..5
export const CORNELL_Q: CardArea = { x: 0, y: 0, w: 0.28, h: 0.8 }
export const CORNELL_A: CardArea = { x: 0.28, y: 0, w: 0.72, h: 0.8 }
export const cornellCardId = (pageId: string) => `cornell-${pageId}`

const ID = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|cornell-[0-9a-f-]{36})$/i

export function cleanArea(v: unknown): CardArea | null {
  if (!v || typeof v !== 'object') return null
  const a = v as Record<string, unknown>
  const ok = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= -0.05 && n <= 1.05
  if (![a.x, a.y, a.w, a.h].every(ok) || (a.w as number) <= 0.005 || (a.h as number) <= 0.005) return null
  return { x: a.x as number, y: a.y as number, w: a.w as number, h: a.h as number }
}

export function cleanCardId(v: unknown): string | null {
  return typeof v === 'string' && ID.test(v) ? v : null
}

/** After a review: "knew" = up a box, else back to box 1, due now. */
export function reviewed(card: Pick<Flashcard, 'box'>, knew: boolean, now = Date.now()): { box: number; due: number } {
  const box = knew ? Math.min(5, (card.box ?? 0) + 1) : 1
  return { box, due: knew ? now + LEITNER_DAYS[box - 1] * 86_400_000 : now }
}

export const isDue = (c: Pick<Flashcard, 'due'>, now = Date.now()) => (c.due ?? 0) <= now

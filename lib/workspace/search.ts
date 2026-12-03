// Text search helpers for the Workspace search (app/api/workspace/search).

export const SNIPPET = 90

/** Lower case, accents removed: "Peroné" and "perone" compare equal. */
export const foldText = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/** A short piece of `text` around the first match of `q` (already folded). */
export function snippetAround(text: string, q: string): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  const at = foldText(flat).indexOf(q)
  if (at < 0 || flat.length <= SNIPPET) return flat.slice(0, SNIPPET)
  const start = Math.max(0, at - Math.floor((SNIPPET - q.length) / 2))
  const end = Math.min(flat.length, start + SNIPPET)
  return (start > 0 ? '…' : '') + flat.slice(start, end) + (end < flat.length ? '…' : '')
}

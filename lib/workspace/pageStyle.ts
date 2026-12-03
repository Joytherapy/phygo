// The Cornell layout (cue column, notes, summary at the bottom) is stored as
// a ruled page with `content.layout = 'cornell'`: the database only allows
// blank/ruled/grid/dotted in `template`, and an older app then still shows a
// ruled page. The API maps it both ways, so the app only sees 'cornell'.

import type { NotebookPageTemplate } from './types'

export const PAGE_TEMPLATES: NotebookPageTemplate[] = ['blank', 'ruled', 'grid', 'dotted', 'cornell']

type Row = { template?: string; content?: unknown } & Record<string, unknown>

/** A page row as the app sees it. */
export function pageOut<T extends Row>(row: T): T {
  const c = row?.content as Record<string, unknown> | null | undefined
  return c?.layout === 'cornell' ? { ...row, template: 'cornell' } : row
}

/** What to store for `template`: the column value and the content's layout. */
export function templateIn(template: NotebookPageTemplate, content: Record<string, unknown>): { template: string; content: Record<string, unknown> } {
  const { layout: _old, ...rest } = content
  return template === 'cornell' ? { template: 'ruled', content: { ...rest, layout: 'cornell' } } : { template, content: rest }
}

'use client'

// The Cornell ("Studio") page explained where students meet it: the zones'
// names printed faintly on the page itself, and one plain sentence under the
// template pickers when it is chosen.

import { GraduationCap } from 'lucide-react'
import { useWorkspaceUi } from '@/lib/i18n/workspaceStrings'
import type { NotebookPageTemplate } from '@/lib/workspace/types'

/** The three zones' names, on the paper (under the ink, not touchable). */
export function CornellZoneLabels({ paperWidth, dark }: { paperWidth: number; dark: boolean }) {
  const ui = useWorkspaceUi()
  const style = {
    fontSize: Math.max(8, paperWidth * 0.014),
    color: dark ? 'rgba(165,170,255,0.6)' : 'rgba(99,102,241,0.55)',
    padding: paperWidth * 0.012,
  }
  const cls = 'absolute font-semibold uppercase tracking-wide leading-tight'
  return (
    <div aria-hidden data-cornell-labels className="pointer-events-none absolute inset-0 select-none">
      <span className={cls} style={{ ...style, left: 0, top: 0, width: '28%' }}>{ui.notebook.cornellCue}</span>
      <span className={cls} style={{ ...style, left: '28%', top: 0 }}>{ui.notebook.cornellNotes}</span>
      <span className={cls} style={{ ...style, left: 0, top: '80%' }}>{ui.notebook.cornellSummary}</span>
    </div>
  )
}

/** What the chosen Cornell template is for (nothing for the other templates). */
export function TemplateHint({ template }: { template: NotebookPageTemplate }) {
  const ui = useWorkspaceUi()
  if (template !== 'cornell') return null
  return (
    <p data-cornell-hint className="mt-2 flex gap-1.5 rounded-lg bg-[#7C83FF]/10 px-2.5 py-2 text-[11px] leading-snug text-ink/70 dark:text-white/70">
      <GraduationCap size={14} className="mt-px shrink-0 text-[#7C83FF]" />
      <span>{ui.notebook.cornellHint}</span>
    </p>
  )
}

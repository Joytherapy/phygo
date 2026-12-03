'use client'

// "More colours" for the pen and the highlighter (as in GoodNotes): a
// rainbow button next to the quick swatches opens the full palette, plus a
// free colour picker (the system one: on iPad, the iPadOS colour wheel).

import { useEffect, useRef, useState } from 'react'
import { useWorkspaceUi } from '@/lib/i18n/workspaceStrings'

const POP_W = 8 * 32 + 16 // 8 swatches a row

export default function MoreColors({ value, colors, onChange }: { value: string; colors: readonly string[]; onChange: (c: string) => void }) {
  const ui = useWorkspaceUi()
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const btnRef = useRef<HTMLButtonElement>(null)
  const popRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!pos) return
    const close = (e: PointerEvent) => {
      const t = e.target as Node
      if (popRef.current?.contains(t) || btnRef.current?.contains(t)) return
      setPos(null)
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setPos(null)
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [pos])

  const toggle = () => {
    if (pos) return setPos(null)
    const r = btnRef.current?.getBoundingClientRect()
    if (!r) return
    setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - POP_W - 8)), top: r.bottom + 6 })
  }
  const pick = (c: string) => {
    onChange(c)
    setPos(null)
  }
  const lower = value.toLowerCase()

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        aria-label={ui.annotate.moreColors}
        title={ui.annotate.moreColors}
        aria-expanded={!!pos}
        data-more-colors
        className="flex h-8 w-7 items-center justify-center"
      >
        <span
          className="h-5 w-5 rounded-full border border-black/10 dark:border-white/20"
          style={{ background: 'conic-gradient(#EF4444, #F97316, #EAB308, #22C55E, #14B8A6, #3B82F6, #A855F7, #EC4899, #EF4444)' }}
        />
      </button>
      {pos && (
        <div
          ref={popRef}
          role="dialog"
          aria-label={ui.annotate.moreColors}
          data-color-palette
          className="fixed z-50 rounded-xl border border-black/[0.09] dark:border-white/10 bg-white dark:bg-[#171821] p-2 shadow-lift"
          style={{ left: pos.left, top: pos.top, width: POP_W }}
        >
          <div className="grid grid-cols-8">
            {colors.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => pick(c)}
                aria-label={c}
                aria-pressed={c.toLowerCase() === lower}
                data-palette-color={c}
                className="flex h-8 w-8 items-center justify-center"
              >
                <span
                  className={`h-6 w-6 rounded-full border ${c.toLowerCase() === lower ? 'ring-2 ring-[#7C83FF] ring-offset-1 ring-offset-white dark:ring-offset-[#171821] border-transparent' : 'border-black/10 dark:border-white/20'}`}
                  style={{ backgroundColor: c }}
                />
              </button>
            ))}
          </div>
          <label className="mt-2 flex h-9 cursor-pointer items-center gap-2 rounded-lg px-2 text-sm text-ink/70 dark:text-white/70 hover:bg-ink/5 dark:hover:bg-white/10">
            <input
              type="color"
              value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'}
              onChange={(e) => onChange(e.target.value.toUpperCase())}
              data-custom-color
              className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
            />
            {ui.annotate.customColor}
          </label>
        </div>
      )}
    </>
  )
}

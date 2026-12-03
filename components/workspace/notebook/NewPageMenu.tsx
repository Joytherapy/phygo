'use client'

// "New page" (as in GoodNotes): the + in the notebook header opens a small
// panel to pick the page's format, template and paper colour (starting from
// the current page's), then add it, or make a page from a photo, taken now
// or picked from the library: the photo IS the new page (its shape, edge to
// edge, no paper around it), as in GoodNotes.

import { useEffect, useRef, useState } from 'react'
import { Camera, Loader2, Plus, Upload } from 'lucide-react'
import { useWorkspaceUi } from '@/lib/i18n/workspaceStrings'
import { NOTEBOOK_PAGE_COLORS, type NotebookPageBackground, type NotebookPageFormat, type NotebookPageTemplate } from '@/lib/workspace/types'
import { TemplateHint } from './CornellParts'
import { downscaleImage, uploadWorkspaceImage } from '@/lib/workspace/uploadImage'

export type NewPageOptions = { template: NotebookPageTemplate; format: NotebookPageFormat; paperColor: string }

const FORMATS: NotebookPageFormat[] = ['a4', 'letter', 'square']
const TEMPLATES: NotebookPageTemplate[] = ['blank', 'ruled', 'grid', 'dotted', 'cornell']
const MAX_FILE_BYTES = 25 * 1024 * 1024

export default function NewPageMenu({
  current,
  onAdd,
  templateStyle,
}: {
  current: NewPageOptions
  /** Adds the page (a photo page, when `background` is given); false on failure. */
  onAdd: (opts: NewPageOptions, background?: NotebookPageBackground) => Promise<boolean>
  /** The template's look on a small swatch (see templateBackground). */
  templateStyle: (t: NotebookPageTemplate, paperColor: string) => React.CSSProperties
}) {
  const ui = useWorkspaceUi()
  const [open, setOpen] = useState(false)
  const [opts, setOpts] = useState<NewPageOptions>(current)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const cameraRef = useRef<HTMLInputElement>(null)
  const libraryRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  const toggle = () => {
    if (!open) {
      setOpts(current) // start from the page on screen, as GoodNotes does
      setError(null)
    }
    setOpen((v) => !v)
  }

  const add = async (background?: NotebookPageBackground) => {
    setBusy(true)
    const ok = await onAdd(background ? { ...opts, template: 'blank' } : opts, background).catch(() => false)
    setBusy(false)
    if (ok) setOpen(false)
    else setError(ui.notebook.addPageFailed)
  }

  const fromFile = async (file: File) => {
    setError(null)
    if (!file.type.startsWith('image/')) return setError(ui.annotate.imageOnly)
    if (file.size > MAX_FILE_BYTES) return setError(ui.annotate.fileTooLarge.replace('{max}', String(MAX_FILE_BYTES / 1024 / 1024)))
    setBusy(true)
    const photo = await downscaleImage(file)
    const up = await uploadWorkspaceImage(photo.blob, photo.ext)
    if ('error' in up) {
      setBusy(false)
      return setError(up.error === 'session' ? ui.annotate.sessionExpired : up.error.message || ui.notebook.addPageFailed)
    }
    await add({ storageKey: up.storageKey, naturalWidth: photo.width, naturalHeight: photo.height })
  }

  const formatLabel = (f: NotebookPageFormat) => (f === 'a4' ? ui.notebook.formatA4 : f === 'letter' ? ui.notebook.formatLetter : ui.notebook.formatSquare)
  const templateLabel = (t: NotebookPageTemplate) =>
    t === 'blank' ? ui.notebook.templateBlank : t === 'ruled' ? ui.notebook.templateRuled : t === 'grid' ? ui.notebook.templateGrid : t === 'cornell' ? ui.notebook.templateCornell : ui.notebook.templateDotted
  const chip = (on: boolean) =>
    `rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${on ? 'border-[#7C83FF] bg-[#7C83FF]/10 text-[#7C83FF]' : 'border-black/10 dark:border-white/10 text-ink/60 dark:text-white/60'}`
  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (f) fromFile(f)
  }

  return (
    <div className="relative" ref={boxRef}>
      <button
        onClick={toggle}
        aria-label={ui.notebook.newPage}
        title={ui.notebook.newPage}
        aria-expanded={open}
        className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
          open ? 'bg-[#7C83FF]/10 text-[#7C83FF]' : 'text-ink/60 dark:text-white/50 hover:bg-ink/5 dark:hover:bg-white/10'
        }`}
      >
        <Plus size={15} />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={ui.notebook.newPage}
          data-new-page-menu
          className="absolute right-0 top-full z-40 mt-1 w-72 space-y-3 rounded-xl border border-black/[0.09] dark:border-white/10 bg-white dark:bg-[#171821] p-3 shadow-lift"
        >
          <p className="text-sm font-semibold">{ui.notebook.newPage}</p>
          <div>
            <p className="mb-1.5 text-[11px] font-medium text-ink/60 dark:text-white/50">{ui.notebook.format}</p>
            <div className="grid grid-cols-3 gap-1.5">
              {FORMATS.map((f) => (
                <button key={f} type="button" onClick={() => setOpts((o) => ({ ...o, format: f }))} aria-pressed={opts.format === f} data-new-page-format={f} className={chip(opts.format === f)}>
                  {formatLabel(f)}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-1.5 text-[11px] font-medium text-ink/60 dark:text-white/50">{ui.notebook.template}</p>
            <div className="grid grid-cols-5 gap-1.5">
              {TEMPLATES.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setOpts((o) => ({ ...o, template: t }))}
                  aria-pressed={opts.template === t}
                  data-new-page-template={t}
                  className="flex flex-col items-center gap-1"
                >
                  <span
                    className={`block h-14 w-full rounded-md border ${opts.template === t ? 'border-[#7C83FF] ring-2 ring-[#7C83FF]/25' : 'border-black/10 dark:border-white/10'}`}
                    style={{ backgroundColor: opts.paperColor, ...templateStyle(t, opts.paperColor) }}
                  />
                  <span className="text-[10px] text-ink/60 dark:text-white/60">{templateLabel(t)}</span>
                </button>
              ))}
            </div>
            <TemplateHint template={opts.template} />
          </div>
          <div>
            <p className="mb-1.5 text-[11px] font-medium text-ink/60 dark:text-white/50">{ui.notebook.paperColor}</p>
            <div className="flex items-center gap-1.5">
              {NOTEBOOK_PAGE_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setOpts((o) => ({ ...o, paperColor: c }))}
                  aria-label={c}
                  aria-pressed={opts.paperColor === c}
                  className={`h-6 w-6 rounded-full border ${opts.paperColor === c ? 'ring-2 ring-[#7C83FF] ring-offset-1 ring-offset-white dark:ring-offset-[#171821] border-transparent' : 'border-black/15 dark:border-white/20'}`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={() => add()}
            disabled={busy}
            data-new-page-add
            className="flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-[#7C83FF] text-sm font-semibold text-white hover:bg-[#6B72F0] disabled:opacity-60"
          >
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
            {busy ? ui.notebook.addingPage : ui.notebook.addPage}
          </button>
          <div className="border-t border-black/[0.07] dark:border-white/10 pt-3">
            <p className="text-[11px] font-medium text-ink/60 dark:text-white/50">{ui.notebook.pageFromPhoto}</p>
            <p className="mb-2 text-[11px] text-ink/50 dark:text-white/40">{ui.notebook.pageFromPhotoHint}</p>
            <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={onPick} data-new-page-camera />
            <input ref={libraryRef} type="file" accept="image/*" className="hidden" onChange={onPick} data-new-page-library />
            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" disabled={busy} onClick={() => cameraRef.current?.click()} className="flex h-9 items-center justify-center gap-1.5 rounded-lg border border-black/10 dark:border-white/10 text-xs font-medium hover:bg-ink/5 dark:hover:bg-white/10 disabled:opacity-60">
                <Camera size={14} /> {ui.annotate.takePhoto}
              </button>
              <button type="button" disabled={busy} onClick={() => libraryRef.current?.click()} className="flex h-9 items-center justify-center gap-1.5 rounded-lg border border-black/10 dark:border-white/10 text-xs font-medium hover:bg-ink/5 dark:hover:bg-white/10 disabled:opacity-60">
                <Upload size={14} /> {ui.annotate.uploadPhoto}
              </button>
            </div>
          </div>
          {error && (
            <p role="status" className="text-xs text-red-600 dark:text-red-400">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

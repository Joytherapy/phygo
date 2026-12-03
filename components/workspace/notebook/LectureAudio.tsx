'use client'

// Lecture audio, as in GoodNotes: record the lesson while writing, then play
// it back. The seek bar carries a mark for every moment something was written
// on the page on screen during that recording: tap one to hear what was being
// said when you wrote it.
//
// Recording: MediaRecorder (Opus in WebM, or AAC in MP4 on iPad), speech
// quality (32 kbit/s, about 15 MB an hour), at most 3 hours. The screen is kept
// awake while recording. When it stops, the audio is uploaded to the user's
// own folder and listed on the page where the recording started.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Mic, Pause, Play, Square, Trash2, X } from 'lucide-react'
import { useWorkspaceUi } from '@/lib/i18n/workspaceStrings'
import { uploadWorkspaceImage } from '@/lib/workspace/uploadImage'
import { signedUrlFor } from '@/lib/workspace/signedUrl'
import { audioTimeAt, formatClock, MAX_RECORDING_MS, type LectureRecording } from '@/lib/workspace/lectureRecording'
import type { WorkspaceAnnotation, WorkspaceNotebookPage } from '@/lib/workspace/types'

type Rec = LectureRecording & { pageId: string }
type Phase = 'idle' | 'recording' | 'paused' | 'saving' | 'failed'

function pickMime(): string {
  if (typeof MediaRecorder === 'undefined') return ''
  for (const m of ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus']) {
    try {
      if (MediaRecorder.isTypeSupported(m)) return m
    } catch {}
  }
  return ''
}

export default function LectureAudio({
  notebookId,
  page,
  pages,
  annotations,
  onRecordingsChange,
}: {
  notebookId: string
  page: WorkspaceNotebookPage
  pages: WorkspaceNotebookPage[]
  /** The page on screen's annotations (their created_at become marks). */
  annotations: WorkspaceAnnotation[]
  onRecordingsChange: (pageId: string, update: (list: LectureRecording[]) => LectureRecording[]) => void
}) {
  const ui = useWorkspaceUi().audio
  const [open, setOpen] = useState(false)
  const [phase, setPhase] = useState<Phase>('idle')
  const [elapsed, setElapsed] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [playing, setPlaying] = useState<Rec | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  const all: Rec[] = useMemo(() => {
    const out: Rec[] = []
    const seen = new Set<string>()
    for (const p of pages) {
      const list = (p.content as { recordings?: LectureRecording[] })?.recordings
      if (!Array.isArray(list)) continue
      for (const r of list) if (!seen.has(r.id)) (seen.add(r.id), out.push({ ...r, pageId: p.id }))
    }
    return out.sort((a, b) => b.startedAt - a.startedAt)
  }, [pages])

  // ---- recording ----
  const rec = useRef<{
    mr: MediaRecorder
    stream: MediaStream
    chunks: Blob[]
    mime: string
    segments: [number, number][]
    pageId: string
    id: string
    lock: { release: () => Promise<void> } | null
  } | null>(null)
  const pending = useRef<{ blob: Blob; meta: Omit<Rec, 'storageKey'> } | null>(null)

  const duration = () => (rec.current?.segments || []).reduce((t, [a, b]) => t + (b - a), 0)

  const save = useCallback(
    async (blob: Blob, meta: Omit<Rec, 'storageKey'>) => {
      setPhase('saving')
      pending.current = { blob, meta }
      const ext = meta.mime.includes('mp4') ? 'm4a' : meta.mime.includes('ogg') ? 'ogg' : 'webm'
      const up = await uploadWorkspaceImage(blob, ext).catch(() => ({ error: { message: '' } }) as const)
      if ('error' in up) {
        setPhase('failed')
        setError(up.error === 'session' ? ui.sessionExpired : ui.saveFailed)
        return
      }
      const { pageId, ...body } = meta
      const res = await fetch(`/api/workspace/notebooks/${notebookId}/pages/${pageId}/recordings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, storageKey: up.storageKey }),
      }).catch(() => null)
      if (!res?.ok) {
        setPhase('failed')
        setError(ui.saveFailed)
        return
      }
      const { recording } = await res.json()
      pending.current = null
      onRecordingsChange(pageId, (list) => [...list.filter((r) => r.id !== recording.id), recording])
      setPhase('idle')
      setError(null)
    },
    [notebookId, onRecordingsChange, ui]
  )

  const stop = useCallback(() => {
    const r = rec.current
    if (!r || r.mr.state === 'inactive') return
    if (r.mr.state === 'recording') r.segments[r.segments.length - 1][1] = Date.now()
    r.mr.stop()
  }, [])

  const start = async () => {
    setError(null)
    const mime = pickMime()
    if (!mime || !navigator.mediaDevices?.getUserMedia) return setError(ui.notSupported)
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    } catch {
      return setError(ui.micDenied)
    }
    const mr = new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 32000 })
    const now = Date.now()
    const r = { mr, stream, chunks: [] as Blob[], mime: mr.mimeType || mime, segments: [[now, now]] as [number, number][], pageId: page.id, id: crypto.randomUUID(), lock: null as { release: () => Promise<void> } | null }
    rec.current = r
    mr.ondataavailable = (e) => e.data.size && r.chunks.push(e.data)
    mr.onstop = () => {
      r.stream.getTracks().forEach((t) => t.stop())
      r.lock?.release().catch(() => {})
      rec.current = null
      const blob = new Blob(r.chunks, { type: r.mime.split(';')[0] })
      const durationMs = r.segments.reduce((t, [a, b]) => t + (b - a), 0)
      if (!blob.size || durationMs < 1000) return setPhase('idle')
      save(blob, { id: r.id, mime: r.mime, startedAt: r.segments[0][0], durationMs, segments: r.segments, pageId: r.pageId })
    }
    // The iPad ends the microphone when the app goes away: keep what was recorded.
    stream.getAudioTracks().forEach((t) => (t.onended = () => stop()))
    mr.start(10_000)
    try {
      r.lock = await (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen') ?? null
    } catch {}
    setElapsed(0)
    setPhase('recording')
    setOpen(false)
  }

  const togglePause = () => {
    const r = rec.current
    if (!r) return
    if (r.mr.state === 'recording') {
      r.segments[r.segments.length - 1][1] = Date.now()
      r.mr.pause()
      setPhase('paused')
    } else if (r.mr.state === 'paused') {
      const now = Date.now()
      r.segments.push([now, now])
      r.mr.resume()
      setPhase('recording')
    }
  }

  useEffect(() => {
    if (phase !== 'recording') return
    const tick = setInterval(() => {
      const r = rec.current
      if (!r) return
      r.segments[r.segments.length - 1][1] = Date.now()
      const d = duration()
      setElapsed(d)
      if (d >= MAX_RECORDING_MS) stop()
    }, 250)
    return () => clearInterval(tick)
  }, [phase, stop])

  // Leaving the notebook while recording: keep what was recorded.
  useEffect(() => () => stop(), [stop])
  useEffect(() => {
    if (phase !== 'recording' && phase !== 'paused' && phase !== 'saving') return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [phase])

  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  const remove = async (r: Rec) => {
    const res = await fetch(`/api/workspace/notebooks/${notebookId}/pages/${r.pageId}/recordings?id=${r.id}`, { method: 'DELETE' }).catch(() => null)
    if (!res?.ok) return setError(ui.deleteFailed)
    onRecordingsChange(r.pageId, (list) => list.filter((x) => x.id !== r.id))
    if (playing?.id === r.id) setPlaying(null)
    setConfirmDelete(null)
  }

  const busy = phase === 'recording' || phase === 'paused'
  const when = (ms: number) => new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

  return (
    <>
      <div className="relative" ref={boxRef}>
        <button
          onClick={() => !busy && setOpen((v) => !v)}
          aria-label={ui.title}
          title={ui.title}
          aria-expanded={open}
          data-lecture-audio
          className={`relative flex h-8 items-center justify-center gap-1 rounded-lg px-1.5 transition-colors ${
            busy ? 'text-red-500' : open ? 'bg-[#7C83FF]/10 text-[#7C83FF]' : 'text-ink/60 dark:text-white/50 hover:bg-ink/5 dark:hover:bg-white/10'
          }`}
        >
          <Mic size={15} />
          {busy && <span className="text-[11px] font-semibold tabular-nums">{formatClock(elapsed)}</span>}
          {!busy && all.length > 0 && <span className="text-[10px] font-semibold tabular-nums">{all.length}</span>}
        </button>
        {open && (
          <div role="dialog" aria-label={ui.title} data-lecture-audio-menu className="absolute right-0 top-full z-40 mt-1 w-80 space-y-3 rounded-xl border border-black/[0.09] dark:border-white/10 bg-white dark:bg-[#171821] p-3 shadow-lift">
            <p className="text-sm font-semibold">{ui.title}</p>
            <p className="text-[11px] leading-snug text-ink/60 dark:text-white/60">{ui.hint}</p>
            <button
              type="button"
              onClick={start}
              disabled={phase === 'saving'}
              data-record-start
              className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-red-500 text-sm font-semibold text-white hover:bg-red-600 disabled:opacity-60"
            >
              <span className="h-2.5 w-2.5 rounded-full bg-white" /> {ui.record}
            </button>
            {all.length > 0 && (
              <div className="border-t border-black/[0.07] dark:border-white/10 pt-2">
                <p className="mb-1 text-[11px] font-medium text-ink/60 dark:text-white/50">{ui.recordings}</p>
                <ul className="max-h-60 space-y-0.5 overflow-auto">
                  {all.map((r) => (
                    <li key={r.id} data-recording={r.id} className="flex items-center gap-2 rounded-lg px-1 py-1 hover:bg-ink/5 dark:hover:bg-white/5">
                      <button type="button" onClick={() => (setPlaying(r), setOpen(false))} aria-label={ui.play} data-recording-play className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#7C83FF]/10 text-[#7C83FF]">
                        <Play size={14} />
                      </button>
                      <div className="min-w-0 flex-1 text-xs">
                        <p className="truncate font-medium">{when(r.startedAt)}</p>
                        <p className="text-ink/50 dark:text-white/50 tabular-nums">
                          {formatClock(r.durationMs)} · {ui.pageN.replace('{n}', String(pages.findIndex((p) => p.id === r.pageId) + 1))}
                        </p>
                      </div>
                      {confirmDelete === r.id ? (
                        <button type="button" onClick={() => remove(r)} data-recording-delete-confirm className="rounded-lg bg-red-500 px-2 py-1 text-[11px] font-semibold text-white">
                          {ui.confirmDelete}
                        </button>
                      ) : (
                        <button type="button" onClick={() => setConfirmDelete(r.id)} aria-label={ui.delete} data-recording-delete className="flex h-8 w-8 items-center justify-center rounded-lg text-ink/40 dark:text-white/40 hover:text-red-500">
                          <Trash2 size={14} />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {error && <p role="status" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
          </div>
        )}
      </div>

      {(busy || phase === 'saving' || phase === 'failed' || (error && !open)) && (
        <div data-recording-bar className="fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full border border-black/10 dark:border-white/10 bg-white/95 dark:bg-[#171821]/95 px-3 py-2 shadow-lift backdrop-blur">
          {busy && (
            <>
              <span className={`h-2.5 w-2.5 rounded-full bg-red-500 ${phase === 'recording' ? 'animate-pulse' : 'opacity-40'}`} />
              <span className="text-sm font-semibold tabular-nums" data-recording-time>{formatClock(elapsed)}</span>
              <span className="text-xs text-ink/50 dark:text-white/50">{phase === 'paused' ? ui.paused : ui.recording}</span>
              <button type="button" onClick={togglePause} aria-label={phase === 'paused' ? ui.resume : ui.pause} data-record-pause className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-ink/5 dark:hover:bg-white/10">
                {phase === 'paused' ? <Mic size={15} /> : <Pause size={15} />}
              </button>
              <button type="button" onClick={stop} aria-label={ui.stop} data-record-stop className="flex h-8 items-center gap-1.5 rounded-full bg-red-500 px-3 text-xs font-semibold text-white">
                <Square size={11} fill="currentColor" /> {ui.stop}
              </button>
            </>
          )}
          {phase === 'saving' && (
            <span className="flex items-center gap-2 text-xs"><Loader2 size={14} className="animate-spin" /> {ui.saving}</span>
          )}
          {phase !== 'saving' && !busy && error && (
            <>
              <span role="status" className="text-xs text-red-600 dark:text-red-400">{error}</span>
              {phase === 'failed' && pending.current && (
                <button type="button" onClick={() => pending.current && save(pending.current.blob, pending.current.meta)} data-record-retry className="rounded-full bg-[#7C83FF] px-3 py-1 text-xs font-semibold text-white">
                  {ui.retry}
                </button>
              )}
              {phase !== 'failed' && (
                <button type="button" onClick={() => setError(null)} aria-label={ui.close} className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-ink/5 dark:hover:bg-white/10">
                  <X size={13} />
                </button>
              )}
            </>
          )}
        </div>
      )}

      {playing && !busy && phase !== 'saving' && (
        <Player key={playing.id} rec={playing} pageId={page.id} annotations={annotations} onClose={() => setPlaying(null)} />
      )}
    </>
  )
}

function Player({ rec, pageId, annotations, onClose }: { rec: Rec; pageId: string; annotations: WorkspaceAnnotation[]; onClose: () => void }) {
  const ui = useWorkspaceUi().audio
  const audio = useRef<HTMLAudioElement>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [on, setOn] = useState(false)
  const [t, setT] = useState(0)
  const [rate, setRate] = useState(1)
  const total = rec.durationMs

  useEffect(() => {
    let live = true
    signedUrlFor(rec.storageKey).then((u) => live && (u ? setUrl(u) : setFailed(true)), () => live && setFailed(true))
    return () => {
      live = false
    }
  }, [rec.storageKey])

  // What was written on this page during the recording, as moments in the audio.
  const marks = useMemo(() => {
    const out: number[] = []
    for (const a of annotations) {
      if (a.deleted_at || a.type === 'highlight' || !a.created_at) continue
      const at = audioTimeAt(rec, Date.parse(a.created_at))
      if (at === null) continue
      if (out.some((m) => Math.abs(m - at) < total / 80)) continue
      out.push(at)
    }
    return out.sort((x, y) => x - y)
  }, [annotations, rec, total])

  const seek = (ms: number) => {
    const el = audio.current
    const to = Math.max(0, Math.min(total, ms))
    setT(to)
    if (el) el.currentTime = to / 1000
  }
  const toggle = () => {
    const el = audio.current
    if (!el) return
    if (el.paused) el.play().catch(() => setFailed(true))
    else el.pause()
  }
  const speeds = [1, 1.5, 2]

  return (
    <div data-recording-player className="fixed bottom-5 left-1/2 z-50 w-[min(560px,calc(100vw-32px))] -translate-x-1/2 rounded-2xl border border-black/10 dark:border-white/10 bg-white/95 dark:bg-[#171821]/95 px-3 py-2 shadow-lift backdrop-blur">
      {url && (
        <audio
          ref={audio}
          src={url}
          preload="metadata"
          onPlay={() => setOn(true)}
          onPause={() => setOn(false)}
          onEnded={() => setOn(false)}
          onTimeUpdate={(e) => setT(e.currentTarget.currentTime * 1000)}
          onLoadedMetadata={(e) => (e.currentTarget.playbackRate = rate)}
          onError={() => setFailed(true)}
        />
      )}
      <div className="flex items-center gap-2">
        <button type="button" onClick={toggle} disabled={!url} aria-label={on ? ui.pause : ui.play} data-player-toggle className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#7C83FF] text-white disabled:opacity-50">
          {!url && !failed ? <Loader2 size={15} className="animate-spin" /> : on ? <Pause size={15} /> : <Play size={15} />}
        </button>
        <span className="w-12 text-right text-[11px] tabular-nums text-ink/60 dark:text-white/60" data-player-time>{formatClock(t)}</span>
        <div className="relative h-8 flex-1">
          <input
            type="range"
            min={0}
            max={total}
            step={250}
            value={Math.min(t, total)}
            onChange={(e) => seek(Number(e.target.value))}
            aria-label={ui.position}
            data-player-seek
            className="absolute inset-x-0 top-1/2 w-full -translate-y-1/2 accent-[#7C83FF]"
          />
          {marks.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => seek(m - 2000)}
              title={ui.jumpToWriting}
              aria-label={`${ui.jumpToWriting} ${formatClock(m)}`}
              data-player-mark={Math.round(m)}
              className="absolute top-0 h-2.5 w-2.5 -translate-x-1/2 rounded-full bg-amber-400 ring-2 ring-white dark:ring-[#171821]"
              style={{ left: `${(m / total) * 100}%` }}
            />
          ))}
        </div>
        <span className="w-12 text-[11px] tabular-nums text-ink/60 dark:text-white/60">{formatClock(total)}</span>
        <button
          type="button"
          onClick={() => {
            const next = speeds[(speeds.indexOf(rate) + 1) % speeds.length]
            setRate(next)
            if (audio.current) audio.current.playbackRate = next
          }}
          aria-label={ui.speed}
          data-player-speed
          className="h-7 rounded-full border border-black/10 dark:border-white/10 px-2 text-[11px] font-semibold tabular-nums"
        >
          {rate}×
        </button>
        <button type="button" onClick={onClose} aria-label={ui.close} data-player-close className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-ink/5 dark:hover:bg-white/10">
          <X size={14} />
        </button>
      </div>
      <p className="mt-0.5 text-[10px] text-ink/50 dark:text-white/40">
        {failed ? ui.playFailed : marks.length ? ui.marksHint : rec.pageId === pageId ? ui.noMarks : ui.noMarksOtherPage}
      </p>
    </div>
  )
}

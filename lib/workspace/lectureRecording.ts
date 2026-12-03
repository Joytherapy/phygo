// A lecture recording kept on a notebook page (content.recordings), and the
// mapping between the audio's time and the wall clock, so ink written while
// recording can be found in the audio (strokes carry created_at).

export type LectureRecording = {
  id: string
  storageKey: string
  mime: string
  /** Wall-clock ms when recording started. */
  startedAt: number
  durationMs: number
  /** Wall-clock [start, end] ms of each stretch actually recorded (pauses excluded). */
  segments: [number, number][]
}

export const MAX_RECORDING_MS = 3 * 60 * 60 * 1000

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** A recording from a request body, checked; null when anything is off. */
export function cleanRecording(b: unknown, userId: string): LectureRecording | null {
  if (!b || typeof b !== 'object') return null
  const r = b as Record<string, unknown>
  const num = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0
  if (typeof r.id !== 'string' || !UUID.test(r.id)) return null
  if (typeof r.storageKey !== 'string' || !r.storageKey.startsWith(`${userId}/`) || r.storageKey.includes('..') || r.storageKey.length > 200) return null
  if (typeof r.mime !== 'string' || !/^audio\/[\w.+-]+(;[\w=., -]*)?$/.test(r.mime) || r.mime.length > 80) return null
  if (!num(r.startedAt) || !num(r.durationMs) || (r.durationMs as number) > MAX_RECORDING_MS + 60_000) return null
  if (!Array.isArray(r.segments) || r.segments.length > 500) return null
  const segments: [number, number][] = []
  for (const s of r.segments) {
    if (!Array.isArray(s) || s.length !== 2 || !num(s[0]) || !num(s[1]) || s[1] < s[0]) return null
    segments.push([s[0], s[1]])
  }
  return { id: r.id, storageKey: r.storageKey, mime: r.mime, startedAt: r.startedAt as number, durationMs: r.durationMs as number, segments }
}

/** The audio time (ms) at a wall-clock moment, or null when not recording then. */
export function audioTimeAt(rec: LectureRecording, wallMs: number): number | null {
  let t = 0
  for (const [a, b] of rec.segments) {
    if (wallMs >= a && wallMs <= b) return t + (wallMs - a)
    t += b - a
  }
  return null
}

/** The wall-clock moment (ms) at an audio time. */
export function wallTimeAt(rec: LectureRecording, audioMs: number): number {
  let t = 0
  for (const [a, b] of rec.segments) {
    if (audioMs <= t + (b - a)) return a + (audioMs - t)
    t += b - a
  }
  const last = rec.segments[rec.segments.length - 1]
  return last ? last[1] : rec.startedAt
}

export function formatClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

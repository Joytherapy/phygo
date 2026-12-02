// Local-first save queue for Workspace annotations (pen strokes, shapes,
// text boxes, highlights).
//
// Why: every stroke used to be a single POST fired the moment the pen
// lifted. If the iPad was offline, the connection dropped, or Safari
// suspended/closed the tab before the request finished, that stroke was
// gone. Here every change is first written to IndexedDB on the device, then
// sent to /api/workspace/annotations in order, and only removed from the
// device once the server confirmed it. A reload, a crash or a day offline
// therefore loses nothing: the queue picks up where it stopped.
//
// Each annotation id has at most ONE pending entry, merged as changes come
// in, so a burst of edits costs one request and a stroke drawn then erased
// while offline is never sent at all:
//   create + update -> create with the new data
//   create + delete -> nothing
//   update + update -> the later update
//   update + delete -> delete
// Ids are UUIDs made on the device, and POST with an id is idempotent on the
// server, so re-sending a create after an unclear failure never duplicates.

export type AnnotationCreateBody = {
  id: string
  target_type: 'document' | 'notebook_page'
  target_id: string
  page_number?: number | null
  type: string
  data: Record<string, unknown>
}

export type QueueEntry =
  | { id: string; seq: number; kind: 'create'; body: AnnotationCreateBody; attempts: number }
  | { id: string; seq: number; kind: 'update'; data: Record<string, unknown>; attempts: number }
  | { id: string; seq: number; kind: 'delete'; attempts: number }

export type QueueChange =
  | { kind: 'create'; body: AnnotationCreateBody }
  | { kind: 'update'; id: string; data: Record<string, unknown> }
  | { kind: 'delete'; id: string }

export interface QueueStore {
  all(): Promise<QueueEntry[]>
  put(entry: QueueEntry): Promise<void>
  remove(id: string): Promise<void>
}

type FetchLike = (url: string, init: RequestInit) => Promise<{ ok: boolean; status: number }>

export type SaveQueueOptions = {
  store: QueueStore
  fetch?: FetchLike
  /** Called when the server refuses a change for good (4xx other than 404/408/429). */
  onRejected?: (entry: QueueEntry, status: number) => void
  /** Called whenever the number of unsent changes moves. */
  onPendingChange?: (pending: number) => void
  /** Delay before retrying after a network/server failure; grows with each failed attempt. */
  retryDelayMs?: (attempts: number) => number
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

const API = '/api/workspace/annotations'

export function mergeChange(existing: QueueEntry | undefined, change: QueueChange, seq: number): QueueEntry | null {
  if (change.kind === 'create') {
    return { id: change.body.id, seq, kind: 'create', body: change.body, attempts: 0 }
  }
  if (change.kind === 'update') {
    if (existing?.kind === 'create') {
      return { ...existing, body: { ...existing.body, data: change.data } }
    }
    if (existing?.kind === 'delete') return existing
    return { id: change.id, seq: existing?.seq ?? seq, kind: 'update', data: change.data, attempts: 0 }
  }
  // delete
  if (existing?.kind === 'create') return null // never reached the server: drop it
  return { id: change.id, seq: existing?.seq ?? seq, kind: 'delete', attempts: 0 }
}

function request(entry: QueueEntry): { url: string; init: RequestInit } {
  const headers = { 'Content-Type': 'application/json' }
  // keepalive lets a request finish even while Safari is putting the page away.
  if (entry.kind === 'create') return { url: API, init: { method: 'POST', headers, body: JSON.stringify(entry.body), keepalive: true } }
  if (entry.kind === 'update') return { url: `${API}/${entry.id}`, init: { method: 'PATCH', headers, body: JSON.stringify({ data: entry.data }), keepalive: true } }
  return { url: `${API}/${entry.id}`, init: { method: 'DELETE', keepalive: true } }
}

type Outcome = 'done' | 'retry' | 'rejected'

function classify(entry: QueueEntry, status: number): Outcome {
  if (status >= 200 && status < 300) return 'done'
  // Already gone on the server: nothing left to update or delete.
  if (status === 404 && entry.kind !== 'create') return 'done'
  if (status === 408 || status === 429 || status >= 500) return 'retry'
  // 401: the session expired. Keep the change on the device until the user signs in again.
  if (status === 401) return 'retry'
  return 'rejected'
}

export function createSaveQueue(opts: SaveQueueOptions) {
  const store = opts.store
  const doFetch: FetchLike = opts.fetch ?? ((url, init) => fetch(url, init))
  const retryDelay = opts.retryDelayMs ?? ((n) => Math.min(30_000, 1000 * 2 ** Math.max(0, n - 1)))
  const setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms))
  const clearTimer = opts.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>))

  let entries = new Map<string, QueueEntry>()
  let seq = 0
  let loaded: Promise<void> | null = null
  let flushing: Promise<void> | null = null
  let again = false
  let timer: unknown = null

  const report = () => opts.onPendingChange?.(entries.size)

  function load() {
    if (!loaded) {
      loaded = store.all().then((list) => {
        for (const e of list) {
          entries.set(e.id, e)
          seq = Math.max(seq, e.seq)
        }
        report()
      })
    }
    return loaded
  }

  async function enqueue(change: QueueChange) {
    await load()
    const id = change.kind === 'create' ? change.body.id : change.id
    const next = mergeChange(entries.get(id), change, ++seq)
    if (next) {
      entries.set(id, next)
      await store.put(next)
    } else {
      entries.delete(id)
      await store.remove(id)
    }
    report()
    void flush()
  }

  function schedule(ms: number) {
    if (timer !== null) clearTimer(timer)
    timer = setTimer(() => {
      timer = null
      void flush()
    }, ms)
  }

  async function runOnce(): Promise<void> {
    await load()
    const ordered = Array.from(entries.values()).sort((a, b) => a.seq - b.seq)
    for (const entry of ordered) {
      // The entry may have been merged or dropped while an earlier request was in flight.
      if (entries.get(entry.id) !== entry) continue
      const { url, init } = request(entry)
      let status: number
      try {
        status = (await doFetch(url, init)).status
      } catch {
        status = 0 // offline or connection dropped
      }
      const outcome = status === 0 ? 'retry' : classify(entry, status)
      const current = entries.get(entry.id)
      if (outcome === 'retry') {
        if (current === entry) {
          const bumped = { ...entry, attempts: entry.attempts + 1 }
          entries.set(entry.id, bumped)
          await store.put(bumped)
        } else if (!current && entry.kind === 'create') {
          // Erased while an unclear create was in flight: it may have landed, so delete to be sure.
          const del: QueueEntry = { id: entry.id, seq: ++seq, kind: 'delete', attempts: 0 }
          entries.set(entry.id, del)
          await store.put(del)
          report()
        }
        schedule(retryDelay(entry.attempts + 1))
        return // keep order: later changes wait for this one
      }
      if (outcome === 'rejected') opts.onRejected?.(entry, status)
      if (current === entry) {
        entries.delete(entry.id)
        await store.remove(entry.id)
      } else if (current && entry.kind === 'create' && current.kind === 'create') {
        // Edited while its create was in flight: the row now exists, so send the edit as an update.
        const asUpdate: QueueEntry = { id: current.id, seq: current.seq, kind: 'update', data: current.body.data, attempts: 0 }
        entries.set(current.id, asUpdate)
        await store.put(asUpdate)
      } else if (!current && entry.kind === 'create' && outcome === 'done') {
        // Deleted while its create was in flight: the row exists now, so delete it.
        const del: QueueEntry = { id: entry.id, seq: ++seq, kind: 'delete', attempts: 0 }
        entries.set(entry.id, del)
        await store.put(del)
      }
      report()
    }
  }

  function flush(): Promise<void> {
    if (flushing) {
      again = true
      return flushing
    }
    flushing = (async () => {
      try {
        do {
          again = false
          await runOnce()
        } while (again)
      } finally {
        flushing = null
      }
    })()
    return flushing
  }

  return {
    enqueue,
    flush,
    /** Unsent changes, oldest first (e.g. to show strokes not yet on the server after a reload). */
    pending: async () => {
      await load()
      return Array.from(entries.values()).sort((a, b) => a.seq - b.seq)
    },
  }
}

export type SaveQueue = ReturnType<typeof createSaveQueue>

// ── IndexedDB store ─────────────────────────────────────────────────────────

const DB_NAME = 'phygo-workspace'
const STORE = 'annotation-queue'

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function tx<T>(db: IDBDatabase, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode)
    const r = run(t.objectStore(STORE))
    t.oncomplete = () => resolve(r ? r.result : undefined)
    t.onerror = () => reject(t.error)
    t.onabort = () => reject(t.error)
  })
}

/** Store kept on the device. Scoped per signed-in user so two accounts on one iPad never mix. */
export function indexedDbStore(userId: string): QueueStore {
  let db: Promise<IDBDatabase> | null = null
  const get = () => (db ??= openDb())
  const key = (id: string) => `${userId}:${id}`
  return {
    async all() {
      const rows = ((await tx(await get(), 'readonly', (s) => s.getAll())) ?? []) as Array<QueueEntry & { owner: string }>
      return rows.filter((r) => r.owner === userId).map(({ owner: _o, ...e }) => ({ ...e, id: e.id.slice(userId.length + 1) }) as QueueEntry)
    },
    async put(entry) {
      await tx(await get(), 'readwrite', (s) => {
        s.put({ ...entry, id: key(entry.id), owner: userId })
      })
    },
    async remove(id) {
      await tx(await get(), 'readwrite', (s) => {
        s.delete(key(id))
      })
    },
  }
}

export function memoryStore(): QueueStore {
  const m = new Map<string, QueueEntry>()
  return {
    all: async () => Array.from(m.values()),
    put: async (e) => {
      m.set(e.id, e)
    },
    remove: async (id) => {
      m.delete(id)
    },
  }
}

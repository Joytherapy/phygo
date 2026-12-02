// Undo / redo for a page's annotations, as one list of steps.
//
// Each step records what one gesture did: rows it added, rows it removed and
// rows whose data it changed (a lasso move). One step can mix them: an eraser
// pass removes strokes and adds the pieces left over, and undoing it puts the
// whole strokes back in one go.
//
// A removed row stays soft-deleted on the server and its id stays taken, so
// bringing a row back (undo of a removal, redo of an addition) creates it
// again under a new id. Every other step still waiting in either list is
// rewritten to the new id, so a later undo or redo finds the row.

import type { WorkspaceAnnotation } from './types'

type Data = WorkspaceAnnotation['data']

export type DataChange = { id: string; before: Data; after: Data }

export type HistoryStep = {
  added: WorkspaceAnnotation[]
  removed: WorkspaceAnnotation[]
  changed: DataChange[]
}

/** What applying a step does to the page and the save queue. */
export type StepEffect = {
  /** Ids to take off the page and delete on the server. */
  remove: string[]
  /** Rows to put on the page and create on the server (fresh ids). */
  create: WorkspaceAnnotation[]
  /** Rows whose data to replace on the page and update on the server. */
  update: Array<{ id: string; data: Data }>
  /** The step to push on the other list (undo -> redo or redo -> undo). */
  step: HistoryStep
  /** Old id -> new id for rows created again. */
  idMap: Map<string, string>
}

export const emptyStep = (): HistoryStep => ({ added: [], removed: [], changed: [] })

export function isEmptyStep(s: HistoryStep) {
  return s.added.length === 0 && s.removed.length === 0 && s.changed.length === 0
}

function recreate(rows: WorkspaceAnnotation[], newId: () => string, idMap: Map<string, string>, now: string) {
  return rows.map((r) => {
    const id = newId()
    idMap.set(r.id, id)
    return { ...r, id, created_at: now, updated_at: now, deleted_at: null }
  })
}

/**
 * Undo a step: take off what it added, bring back what it removed, put the
 * old data back on what it changed.
 */
export function undoStep(step: HistoryStep, newId: () => string, now = new Date().toISOString()): StepEffect {
  const idMap = new Map<string, string>()
  const restored = recreate(step.removed, newId, idMap, now)
  return {
    remove: step.added.map((r) => r.id),
    create: restored,
    update: step.changed.map((c) => ({ id: c.id, data: c.before })),
    step: { added: step.added, removed: restored, changed: step.changed },
    idMap,
  }
}

/** Redo a step that was undone. */
export function redoStep(step: HistoryStep, newId: () => string, now = new Date().toISOString()): StepEffect {
  const idMap = new Map<string, string>()
  const readded = recreate(step.added, newId, idMap, now)
  return {
    remove: step.removed.map((r) => r.id),
    create: readded,
    update: step.changed.map((c) => ({ id: c.id, data: c.after })),
    step: { added: readded, removed: step.removed, changed: step.changed },
    idMap,
  }
}

/** Rewrites ids in a step after rows were created again under new ids. */
export function remapStep(step: HistoryStep, idMap: Map<string, string>): HistoryStep {
  if (idMap.size === 0) return step
  const id = (x: string) => idMap.get(x) ?? x
  return {
    added: step.added.map((r) => (idMap.has(r.id) ? { ...r, id: id(r.id) } : r)),
    removed: step.removed.map((r) => (idMap.has(r.id) ? { ...r, id: id(r.id) } : r)),
    changed: step.changed.map((c) => (idMap.has(c.id) ? { ...c, id: id(c.id) } : c)),
  }
}

/** Applies a step's effect to the rows on the page. */
export function applyEffect(rows: WorkspaceAnnotation[], effect: Pick<StepEffect, 'remove' | 'create' | 'update'>): WorkspaceAnnotation[] {
  const gone = new Set(effect.remove)
  const data = new Map(effect.update.map((u) => [u.id, u.data]))
  const out = rows.filter((r) => !gone.has(r.id)).map((r) => (data.has(r.id) ? { ...r, data: data.get(r.id)! } : r))
  return [...out, ...effect.create]
}

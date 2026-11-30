'use client'

// "Pencil only" input mode for the workspace annotation layers (iPad +
// Apple Pencil, GoodNotes-style):
//   - OFF (default): a finger, a mouse and a stylus all draw.
//   - ON: only a stylus (and a mouse) draws; a finger scrolls the page and a
//     resting palm is ignored, which is what makes handwriting on an iPad
//     usable at all.
// It switches ON automatically the first time a stylus touches a canvas and
// is remembered on this device. The toolbar shows a toggle once a stylus has
// been seen, so drawing with a finger can be turned back on.
//
// A tiny external store (useSyncExternalStore) so AnnotationCanvas and
// AnnotationToolbar share it without threading props through PdfViewer and
// NotebookPageView.

import { useSyncExternalStore } from 'react'

const ONLY_KEY = 'phygo.workspace.pencilOnly'
const SEEN_KEY = 'phygo.workspace.pencilSeen'

type PencilState = { pencilOnly: boolean; pencilSeen: boolean }

let state: PencilState | null = null
const listeners = new Set<() => void>()
const SERVER_STATE: PencilState = { pencilOnly: false, pencilSeen: false }

function read(): PencilState {
  if (state) return state
  let pencilOnly = false
  let pencilSeen = false
  try {
    pencilOnly = window.localStorage.getItem(ONLY_KEY) === '1'
    pencilSeen = window.localStorage.getItem(SEEN_KEY) === '1'
  } catch {
    // storage blocked (private mode etc.) — defaults are fine
  }
  state = { pencilOnly, pencilSeen }
  return state
}

function write(next: PencilState) {
  state = next
  try {
    window.localStorage.setItem(ONLY_KEY, next.pencilOnly ? '1' : '0')
    window.localStorage.setItem(SEEN_KEY, next.pencilSeen ? '1' : '0')
  } catch {
    // ignore
  }
  listeners.forEach((l) => l())
}

/** Current value, readable from event handlers without a re-render. */
export function getPencilState(): PencilState {
  return typeof window === 'undefined' ? SERVER_STATE : read()
}

/** Called when a stylus touches a canvas. Turns pencil-only on the first time. */
export function notePencilUsed() {
  const s = read()
  if (s.pencilSeen) return
  write({ pencilOnly: true, pencilSeen: true })
}

export function setPencilOnly(pencilOnly: boolean) {
  const s = read()
  if (s.pencilOnly === pencilOnly) return
  write({ ...s, pencilOnly })
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function usePencilMode(): PencilState {
  return useSyncExternalStore(subscribe, getPencilState, () => SERVER_STATE)
}

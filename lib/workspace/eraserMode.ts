'use client'

// Eraser mode for the workspace ink layer, remembered on this device:
//   - 'precise': erases only the part of a stroke the eraser passes over;
//   - 'stroke':  touching a stroke anywhere erases the whole stroke
//                (GoodNotes' "erase entire stroke").
// Shared by AnnotationToolbar (the toggle) and AnnotationCanvas.

import { useSyncExternalStore } from 'react'

export type EraserMode = 'precise' | 'stroke'

const KEY = 'phygo.workspace.eraserMode'
let mode: EraserMode | null = null
const listeners = new Set<() => void>()

function read(): EraserMode {
  if (mode) return mode
  try {
    mode = window.localStorage.getItem(KEY) === 'stroke' ? 'stroke' : 'precise'
  } catch {
    mode = 'precise'
  }
  return mode
}

export function getEraserMode(): EraserMode {
  return typeof window === 'undefined' ? 'precise' : read()
}

export function setEraserMode(next: EraserMode) {
  mode = next
  try {
    window.localStorage.setItem(KEY, next)
  } catch {
    // ignore
  }
  listeners.forEach((l) => l())
}

export function useEraserMode(): EraserMode {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    getEraserMode,
    () => 'precise'
  )
}

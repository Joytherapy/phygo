'use client'

// The pen's nib, remembered on this device (GoodNotes: fountain pen, ball
// pen, brush pen). Shared by AnnotationToolbar (the picker) and
// AnnotationCanvas (new strokes carry it: StrokeData.pen).
//   - 'fountain': follows the Pencil's pressure (the original pen);
//   - 'ball':     nearly even line, like a ballpoint;
//   - 'brush':    strong pressure, tapered ends, for headings and diagrams.

import { useSyncExternalStore } from 'react'
import type { PenType } from './inkPath'

const KEY = 'phygo.workspace.penType'
let current: PenType | null = null
const listeners = new Set<() => void>()

function read(): PenType {
  if (current) return current
  try {
    const v = window.localStorage.getItem(KEY)
    current = v === 'ball' || v === 'brush' ? v : 'fountain'
  } catch {
    current = 'fountain'
  }
  return current
}

export function getPenType(): PenType {
  return typeof window === 'undefined' ? 'fountain' : read()
}

export function setPenType(next: PenType) {
  current = next
  try {
    window.localStorage.setItem(KEY, next)
  } catch {
    // ignore
  }
  listeners.forEach((l) => l())
}

export function usePenType(): PenType {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    getPenType,
    () => 'fountain'
  )
}

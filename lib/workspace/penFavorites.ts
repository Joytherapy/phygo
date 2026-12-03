'use client'

// Favourite pens (as in GoodNotes): a few saved pen or highlighter settings
// (colour and thickness) shown in the toolbar, picked with one tap.
// Remembered on this device; shared by every notebook and PDF.

import { useSyncExternalStore } from 'react'

export type PenFavorite = { tool: 'pen' | 'highlighter'; color: string; width: number }

const KEY = 'phygo.workspace.penFavorites'
export const MAX_FAVORITES = 6
const EMPTY: PenFavorite[] = []
let favorites: PenFavorite[] | null = null
const listeners = new Set<() => void>()

const valid = (f: unknown): f is PenFavorite =>
  !!f &&
  typeof f === 'object' &&
  ((f as PenFavorite).tool === 'pen' || (f as PenFavorite).tool === 'highlighter') &&
  typeof (f as PenFavorite).color === 'string' &&
  /^#[0-9a-fA-F]{3,8}$/.test((f as PenFavorite).color) &&
  typeof (f as PenFavorite).width === 'number' &&
  (f as PenFavorite).width > 0 &&
  (f as PenFavorite).width < 100

function read(): PenFavorite[] {
  if (favorites) return favorites
  try {
    const parsed = JSON.parse(window.localStorage.getItem(KEY) || '[]')
    favorites = Array.isArray(parsed) ? parsed.filter(valid).slice(0, MAX_FAVORITES) : []
  } catch {
    favorites = []
  }
  return favorites
}

function write(next: PenFavorite[]) {
  favorites = next
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // private mode or storage full: kept for this visit only
  }
  listeners.forEach((l) => l())
}

export const sameFavorite = (a: PenFavorite, b: PenFavorite) => a.tool === b.tool && a.color.toLowerCase() === b.color.toLowerCase() && a.width === b.width

export function getPenFavorites(): PenFavorite[] {
  return typeof window === 'undefined' ? EMPTY : read()
}

/** Saves `f`, or removes it when already saved. The newest goes last; the oldest drops off past MAX_FAVORITES. */
export function togglePenFavorite(f: PenFavorite) {
  const cur = read()
  if (cur.some((x) => sameFavorite(x, f))) write(cur.filter((x) => !sameFavorite(x, f)))
  else write([...cur, { tool: f.tool, color: f.color, width: f.width }].slice(-MAX_FAVORITES))
}

export function usePenFavorites(): PenFavorite[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    getPenFavorites,
    () => EMPTY
  )
}

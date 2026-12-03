'use client'

// Copy and paste with the lasso (GoodNotes-style): what the lasso selected
// (ink, shapes, text notes, images) is kept here and can be pasted on any
// page, of this notebook or another one, or a PDF. Kept on this device
// (localStorage), so it survives opening another notebook or a reload.
//
// Positions are fractions of the page (0..1). A page of another shape (A4
// vs a photo page) would stretch the copy, so y is rescaled to keep its
// proportions; then the copy is kept inside the page.

import { useSyncExternalStore } from 'react'
import type { ImageAnnotationData, ShapeAnnotationData, StrokeData, TextAnnotationData } from './types'

export type ClipItem =
  | { type: 'stroke'; data: StrokeData }
  | { type: 'shape'; data: ShapeAnnotationData }
  | { type: 'text'; data: TextAnnotationData }
  | { type: 'image'; data: ImageAnnotationData }

export type Clip = {
  items: ClipItem[]
  /** Height / width of the page it was copied from. */
  ratio: number
  /** Ids of the copied annotations: pasting where they still are offsets the copy. */
  sourceIds: string[]
}

const KEY = 'phygo.workspace.clipboard'
let clip: Clip | null | undefined
const listeners = new Set<() => void>()

function read(): Clip | null {
  if (clip !== undefined) return clip
  clip = null
  try {
    const raw = window.localStorage.getItem(KEY)
    if (raw) {
      const c = JSON.parse(raw)
      if (Array.isArray(c?.items) && c.items.length && c.ratio > 0) clip = c
    }
  } catch {
    // storage blocked or broken: nothing to paste
  }
  return clip ?? null
}

export function getClip(): Clip | null {
  return typeof window === 'undefined' ? null : read()
}

export function copyToClip(next: Clip) {
  clip = next
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // too big or blocked: still pastes in this tab
  }
  listeners.forEach((l) => l())
}

function subscribe(l: () => void) {
  listeners.add(l)
  const onStorage = (e: StorageEvent) => {
    if (e.key !== KEY) return
    clip = undefined // another tab copied
    l()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(l)
    window.removeEventListener('storage', onStorage)
  }
}

export function useClip(): Clip | null {
  return useSyncExternalStore(subscribe, getClip, () => null)
}

const r5 = (n: number) => Math.round(n * 1e5) / 1e5

/** Y values of `item` multiplied by `s` (same page width, other height). */
function scaleY(item: ClipItem, s: number): ClipItem {
  if (s === 1) return item
  if (item.type === 'stroke') return { ...item, data: { ...item.data, points: item.data.points.map((p) => (p.length > 2 ? [p[0], r5(p[1] * s), p[2]] : [p[0], r5(p[1] * s)])) } }
  if (item.type === 'shape') return { ...item, data: { ...item.data, y1: r5(item.data.y1 * s), y2: r5(item.data.y2 * s) } }
  if (item.type === 'text') return { ...item, data: { ...item.data, y: r5(item.data.y * s), ...(item.data.height !== undefined ? { height: r5(item.data.height * s) } : {}) } }
  return { ...item, data: { ...item.data, y: r5(item.data.y * s) } }
}

function shift(item: ClipItem, dx: number, dy: number): ClipItem {
  if (!dx && !dy) return item
  if (item.type === 'stroke') return { ...item, data: { ...item.data, points: item.data.points.map((p) => (p.length > 2 ? [r5(p[0] + dx), r5(p[1] + dy), p[2]] : [r5(p[0] + dx), r5(p[1] + dy)])) } }
  if (item.type === 'shape') return { ...item, data: { ...item.data, x1: r5(item.data.x1 + dx), y1: r5(item.data.y1 + dy), x2: r5(item.data.x2 + dx), y2: r5(item.data.y2 + dy) } }
  return { ...item, data: { ...item.data, x: r5(item.data.x + dx), y: r5(item.data.y + dy) } } as ClipItem
}

/** Rough extent of the items (images and notes by their top-left and width). */
function extent(items: ClipItem[]) {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const add = (x: number, y: number) => {
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  for (const it of items) {
    if (it.type === 'stroke') it.data.points.forEach((p) => add(p[0], p[1]))
    else if (it.type === 'shape') {
      add(it.data.x1, it.data.y1)
      add(it.data.x2, it.data.y2)
    } else {
      add(it.data.x, it.data.y)
      add(it.data.x + (it.type === 'image' ? it.data.width : it.data.width ?? 0.26), it.data.y)
    }
  }
  return { minX, minY, maxX, maxY }
}

/**
 * The clip's items placed on a page of height/width `ratio`: at the same
 * place they were copied from, a little down and right when the originals
 * are still on this page, and always inside the page.
 */
export function placeClip(c: Clip, ratio: number, originalsHere: boolean): ClipItem[] {
  let items = c.items.map((it) => scaleY(it, ratio > 0 ? c.ratio / ratio : 1))
  const OFF = 0.05
  const e0 = extent(items)
  let dx = originalsHere ? OFF : 0
  let dy = originalsHere ? OFF : 0
  // Keep it on the page (if it fits).
  if (e0.maxX + dx > 1) dx = Math.max(-e0.minX, 1 - e0.maxX)
  if (e0.maxY + dy > 1) dy = Math.max(-e0.minY, 1 - e0.maxY)
  if (e0.minX + dx < 0) dx = -e0.minX
  if (e0.minY + dy < 0) dy = -e0.minY
  items = items.map((it) => shift(it, dx, dy))
  return items
}

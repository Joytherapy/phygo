'use client'

import { useEffect, useState } from 'react'

/**
 * Height of the part of the screen the user can actually see. On iPad (and
 * phones) the on-screen keyboard shrinks the visual viewport but not the
 * layout viewport, so a `fixed inset-0` dialog centred on the full height
 * ends up under the keyboard. Size the overlay with this instead.
 * Returns the visible height and its offset from the layout viewport's top,
 * or null until known (and on browsers without visualViewport).
 */
export function useVisualViewportHeight(enabled = true): { height: number; top: number } | null {
  const [box, setBox] = useState<{ height: number; top: number } | null>(null)
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null
    if (!enabled || !vv) return
    const update = () => setBox((prev) => (prev && prev.height === vv.height && prev.top === vv.offsetTop ? prev : { height: vv.height, top: vv.offsetTop }))
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [enabled])
  return box
}

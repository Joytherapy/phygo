'use client'

// Shared state between the ink layer (AnnotationCanvas) and the page that
// hosts it, so a two-finger pinch on the page and the Pencil never fight:
//   - the canvas reports when the Pencil is down / was last seen, and the
//     page refuses to start a pinch then (a palm plus a finger is not a zoom);
//   - when a pinch starts, the page asks every canvas to drop what a finger
//     was doing (a scroll, or a finger stroke when fingers draw).

type Listener = () => void

export const inkInput = {
  penDown: false,
  lastPenAt: 0,
  pinching: false,
  /** When a finger last started drawing, erasing or a lasso gesture (not a
   *  scroll): a page swipe that coincides with it is not a page turn. */
  fingerInkAt: 0,
}

const cancelListeners = new Set<Listener>()

export function onCancelTouchGestures(listener: Listener) {
  cancelListeners.add(listener)
  return () => {
    cancelListeners.delete(listener)
  }
}

export function startPinch() {
  inkInput.pinching = true
  cancelListeners.forEach((l) => l())
}

export function endPinch() {
  inkInput.pinching = false
}

/** True when the Pencil is writing or was near the screen in the last half second. */
export function penIsBusy(now = performance.now()) {
  return inkInput.penDown || now - inkInput.lastPenAt < 500
}

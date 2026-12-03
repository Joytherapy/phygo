// Ink outlines shared by the page (AnnotationCanvas) and the PDF export:
// perfect-freehand options and its outline as an SVG path.

export type PenType = 'fountain' | 'ball' | 'brush'

export function strokeOptions(width: number, pressured: boolean, last: boolean, pen: PenType = 'fountain') {
  if (pen === 'ball') {
    // Ballpoint: a hint of pressure, even line.
    return { size: width * 1.15, thinning: pressured ? 0.15 : 0, smoothing: 0.6, streamline: 0.35, simulatePressure: false, last }
  }
  if (pen === 'brush') {
    // Brush: strong pressure and tapered ends (mouse or finger: even and thick).
    return {
      size: width * 2.4,
      thinning: 0.8,
      smoothing: 0.7,
      streamline: 0.4,
      simulatePressure: false,
      start: { taper: width * 6, cap: true },
      end: { taper: width * 8, cap: true },
      last,
    }
  }
  return pressured
    ? { size: width * 1.7, thinning: 0.55, smoothing: 0.6, streamline: 0.3, simulatePressure: false, last }
    : { size: width, thinning: 0, smoothing: 0.6, streamline: 0.3, simulatePressure: false, last }
}

const avg = (a: number, b: number) => (a + b) / 2

// perfect-freehand outline -> SVG path (quadratic midpoint form, as in the
// library's README).
export function outlineToPath(points: number[][]): string {
  const len = points.length
  if (len < 4) return ''
  let a = points[0]
  let b = points[1]
  const c = points[2]
  let d = `M${a[0].toFixed(2)},${a[1].toFixed(2)} Q${b[0].toFixed(2)},${b[1].toFixed(2)} ${avg(b[0], c[0]).toFixed(2)},${avg(b[1], c[1]).toFixed(2)} T`
  for (let i = 2, max = len - 1; i < max; i++) {
    a = points[i]
    b = points[i + 1]
    d += `${avg(a[0], b[0]).toFixed(2)},${avg(a[1], b[1]).toFixed(2)} `
  }
  return d + 'Z'
}

/** True when points[i] repeats one of the 32 samples before it. */
export function isRepeat(points: Array<[number, number, number?]>, i: number): boolean {
  const [x, y] = points[i]
  for (let j = i - 1, k = 0; j >= 0 && k < 32; j--, k++) {
    if (points[j][0] === x && points[j][1] === y) return true
  }
  return false
}


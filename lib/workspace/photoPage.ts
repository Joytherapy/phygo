// "Page from a photo": where a photo goes on a new notebook page so that it
// fills it (whole photo visible, centred, a small margin), for a page of the
// given format.

import { NOTEBOOK_PAGE_FORMATS, type ImageAnnotationData, type NotebookPageFormat } from './types'

const MARGIN = 0.04 // of the page width, on every side

export function photoPagePlacement(format: NotebookPageFormat, naturalWidth: number, naturalHeight: number): Pick<ImageAnnotationData, 'x' | 'y' | 'width'> {
  const ratio = NOTEBOOK_PAGE_FORMATS[format]?.ratio ?? NOTEBOOK_PAGE_FORMATS.a4.ratio // width / height
  const H = 1 / ratio // page height, in page widths
  const aspect = naturalWidth > 0 && naturalHeight > 0 ? naturalHeight / naturalWidth : 1
  const w = Math.min(1 - 2 * MARGIN, (H - 2 * MARGIN) / aspect)
  const h = w * aspect
  const r = (n: number) => Math.round(n * 1e5) / 1e5
  return { x: r((1 - w) / 2), y: r((H - h) / 2 / H), width: r(w) }
}

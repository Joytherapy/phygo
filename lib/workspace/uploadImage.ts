// Uploads an image to the private `workspace-files` bucket, under
// `<owner_id>/<uuid>.<ext>` (the key shape the rest of the Workspace uses),
// straight from the browser. Shared by "insert a photo", "copy as image"
// from the lasso and "page from a photo".

import { getSupabaseBrowserClient } from '@/lib/supabaseBrowserClient'

export type UploadedImage = { storageKey: string }
export type UploadImageError = 'session' | { message: string }

export async function uploadWorkspaceImage(blob: Blob, ext: string): Promise<UploadedImage | { error: UploadImageError }> {
  const supabase = getSupabaseBrowserClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'session' }
  const safeExt = (ext || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg'
  const storageKey = `${user.id}/${crypto.randomUUID()}.${safeExt}`
  const { error } = await supabase.storage
    .from('workspace-files')
    .upload(storageKey, blob, { contentType: blob.type || 'image/jpeg', upsert: false })
  if (error) return { error: { message: error.message || '' } }
  return { storageKey }
}

/** The pixel size of an image file (1 x 1 when it can't be read). */
export function readImageDimensions(file: Blob): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve({ width: img.naturalWidth || 1, height: img.naturalHeight || 1 })
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      resolve({ width: 1, height: 1 })
    }
    img.src = url
  })
}

/**
 * A photo made at most `maxSide` px on its long side (a JPEG), for photos
 * that become a whole page: a phone photo is 4000+ px and several MB, more
 * than a page needs. Smaller images are returned as they are. The browser
 * applies the photo's EXIF orientation when drawing it.
 */
export async function downscaleImage(file: File, maxSide = 2800): Promise<{ blob: Blob; ext: string; width: number; height: number }> {
  const { width, height } = await readImageDimensions(file)
  const k = maxSide / Math.max(width, height)
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase()
  if (k >= 1 || width <= 1) return { blob: file, ext, width, height }
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const c = document.createElement('canvas')
    c.width = Math.round(width * k)
    c.height = Math.round(height * k)
    const g = c.getContext('2d')
    if (!g) return { blob: file, ext, width, height }
    g.drawImage(img, 0, 0, c.width, c.height)
    const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', 0.9))
    return blob ? { blob, ext: 'jpg', width: c.width, height: c.height } : { blob: file, ext, width, height }
  } catch {
    return { blob: file, ext, width, height }
  } finally {
    URL.revokeObjectURL(url)
  }
}

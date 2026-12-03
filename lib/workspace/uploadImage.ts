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

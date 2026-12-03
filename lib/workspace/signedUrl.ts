'use client'

// A signed URL for a private `workspace-files` object (GET
// /api/workspace/files/signed-url), shared across the page: each key is
// signed once and reused until shortly before the 30-minute link expires.

import { useEffect, useState } from 'react'

const TTL_MS = 25 * 60 * 1000
const cache = new Map<string, { at: number; url: Promise<string | null> }>()

export function signedUrlFor(key: string): Promise<string | null> {
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.url
  const url = fetch(`/api/workspace/files/signed-url?key=${encodeURIComponent(key)}`)
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => (j && typeof j.url === 'string' ? j.url : null))
    .catch(() => null)
  url.then((u) => {
    if (!u) cache.delete(key) // a failure is retried next time, not cached
  })
  cache.set(key, { at: Date.now(), url })
  return url
}

export function useSignedUrl(key: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    setUrl(null)
    if (!key) return
    let live = true
    signedUrlFor(key).then((u) => live && setUrl(u))
    return () => {
      live = false
    }
  }, [key])
  return url
}

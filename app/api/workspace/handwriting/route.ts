import { NextResponse } from 'next/server'
import { requireWorkspaceUser } from '@/lib/workspace/authServer'
import { consumeHourly, HOURLY_LIMITS, limitResponse } from '@/lib/rateLimit'
import { isPngDataUrl, readHandwriting } from '@/lib/workspace/handwritingOcr'

// POST /api/workspace/handwriting  { image: 'data:image/png;base64,...', language?: 'it' | 'en' | 'es' | 'fr' }
//   -> { text }
//
// "Convert to text" for a lasso selection: the client draws the selected
// handwriting (ink only, black on white) into a small PNG and this reads it
// back as text. Any signed-in Workspace user (students too), with an hourly
// cap. Nothing is stored: the image goes to OpenAI and the text comes back.

export async function POST(req: Request) {
  const { user, unauthorized } = await requireWorkspaceUser()
  if (unauthorized) return unauthorized

  let body: { image?: unknown; language?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'invalid body' }, { status: 400 })
  }
  const image = body.image
  if (!isPngDataUrl(image)) {
    return NextResponse.json({ error: 'image must be a PNG data URL under 1.5 MB' }, { status: 400 })
  }

  const limited = limitResponse(await consumeHourly(`ai:handwriting:${user.id}`, HOURLY_LIMITS.handwriting))
  if (limited) return limited

  try {
    const text = await readHandwriting(image, body.language)
    return NextResponse.json({ text })
  } catch (error) {
    console.error('handwriting error:', error)
    return NextResponse.json({ error: 'could not read the handwriting' }, { status: 502 })
  }
}

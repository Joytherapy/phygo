import { NextResponse } from 'next/server'
import OpenAI from 'openai'
import { requireWorkspaceUser } from '@/lib/workspace/authServer'
import { consumeHourly, HOURLY_LIMITS, limitResponse } from '@/lib/rateLimit'
import { lazy } from '@/lib/lazy'

// POST /api/workspace/handwriting  { image: 'data:image/png;base64,...', language?: 'it' | 'en' | 'es' | 'fr' }
//   -> { text }
//
// "Convert to text" for a lasso selection: the client draws the selected
// handwriting (ink only, black on white) into a small PNG and this reads it
// back as text. Any signed-in Workspace user (students too), with an hourly
// cap. Nothing is stored: the image goes to OpenAI and the text comes back.

const openai = lazy(() => new OpenAI({ apiKey: process.env.OPENAI_API_KEY }))

const MAX_IMAGE_BYTES = 1_500_000 // a 1024 px PNG of handwriting is far smaller
const LANGUAGES: Record<string, string> = { it: 'Italian', en: 'English', es: 'Spanish', fr: 'French' }

export async function POST(req: Request) {
  const { user, unauthorized } = await requireWorkspaceUser()
  if (unauthorized) return unauthorized

  let body: { image?: unknown; language?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'invalid body' }, { status: 400 })
  }
  const image = typeof body.image === 'string' ? body.image : ''
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > MAX_IMAGE_BYTES) {
    return NextResponse.json({ error: 'image must be a PNG data URL under 1.5 MB' }, { status: 400 })
  }
  const language = LANGUAGES[typeof body.language === 'string' ? body.language : ''] ?? 'the language it is written in'

  const limited = limitResponse(await consumeHourly(`ai:handwriting:${user.id}`, HOURLY_LIMITS.handwriting))
  if (limited) return limited

  try {
    const response = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      response_format: { type: 'json_object' },
      max_tokens: 800,
      temperature: 0,
      messages: [
        {
          role: 'system',
          content: [
            'You transcribe handwriting from an image of notes written with a stylus.',
            `The notes are most likely in ${language}; keep the language they are written in.`,
            'Copy the words exactly as written, in reading order, keeping line breaks where the writer started a new line.',
            'Do not correct, translate, summarize or explain. Keep abbreviations, arrows (as →) and numbers as written.',
            'If a word is unreadable, write your best reading. If there is no writing at all, return an empty string.',
            'Answer as JSON: {"text": "..."}.',
          ].join(' '),
        },
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: image, detail: 'high' } },
            { type: 'text', text: 'Transcribe this handwriting.' },
          ],
        },
      ],
    })
    const raw = response.choices[0]?.message?.content ?? ''
    let text = ''
    try {
      const parsed = JSON.parse(raw)
      text = typeof parsed?.text === 'string' ? parsed.text : ''
    } catch {
      text = ''
    }
    return NextResponse.json({ text: text.trim().slice(0, 5000) })
  } catch (error) {
    console.error('handwriting error:', error)
    return NextResponse.json({ error: 'could not read the handwriting' }, { status: 502 })
  }
}

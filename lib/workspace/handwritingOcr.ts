// Reads handwriting from a PNG of ink (gpt-4o-mini vision). Used by the lasso
// "Convert to text" and by the notebook search index. Nothing is stored here.

import OpenAI from 'openai'
import { lazy } from '@/lib/lazy'

const openai = lazy(() => new OpenAI({ apiKey: process.env.OPENAI_API_KEY }))

export const MAX_IMAGE_BYTES = 1_500_000 // a 1024 px PNG of handwriting is far smaller
const LANGUAGES: Record<string, string> = { it: 'Italian', en: 'English', es: 'Spanish', fr: 'French' }

export const isPngDataUrl = (image: unknown): image is string =>
  typeof image === 'string' && image.length <= MAX_IMAGE_BYTES && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(image)

/** The handwriting in `image` as text ('' when there is none). Throws when OpenAI fails. */
export async function readHandwriting(image: string, lang: unknown): Promise<string> {
  const language = LANGUAGES[typeof lang === 'string' ? lang : ''] ?? 'the language it is written in'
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
  return text.trim().slice(0, 5000)
}

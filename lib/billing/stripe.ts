// Minimal Stripe client over fetch: the few REST calls billing needs, plus
// webhook signature verification. No SDK dependency.
//
// Environment (Vercel → Settings → Environment Variables):
//   STRIPE_SECRET_KEY              sk_live_... / sk_test_...
//   STRIPE_WEBHOOK_SECRET          whsec_... of the endpoint /api/billing/webhook
//   STRIPE_PRICE_STUDENT_MONTHLY   price_... 4,99 €/month
//   STRIPE_PRICE_STUDENT_YEARLY    price_... 39 €/year
//   STRIPE_PRICE_PRO_MONTHLY       price_... 29 €/month
//   STRIPE_PRICE_PRO_YEARLY        price_... 290 €/year
//   STRIPE_PRICE_PRO_FOUNDER       price_... 19 €/month (first 100 clinicians)
import crypto from 'crypto'
import type { PlanId } from '@/lib/plans'

export type PriceKey = 'student_monthly' | 'student_yearly' | 'pro_monthly' | 'pro_yearly' | 'pro_founder'

export const PRICE_KEYS: readonly PriceKey[] = ['student_monthly', 'student_yearly', 'pro_monthly', 'pro_yearly', 'pro_founder']

const PRICE_ENV: Record<PriceKey, string> = {
  student_monthly: 'STRIPE_PRICE_STUDENT_MONTHLY',
  student_yearly: 'STRIPE_PRICE_STUDENT_YEARLY',
  pro_monthly: 'STRIPE_PRICE_PRO_MONTHLY',
  pro_yearly: 'STRIPE_PRICE_PRO_YEARLY',
  pro_founder: 'STRIPE_PRICE_PRO_FOUNDER',
}

/** The plan each price grants while its subscription is active. */
export const PRICE_PLAN: Record<PriceKey, PlanId> = {
  student_monthly: 'student',
  student_yearly: 'student',
  pro_monthly: 'pro',
  pro_yearly: 'pro',
  pro_founder: 'pro',
}

/** How many founder subscriptions may exist at once. */
export const FOUNDER_SEATS = 100

/** Free trial for the clinician plan, no card required. */
export const PRO_TRIAL_DAYS = 14

export function billingConfigProblem(): string | null {
  if (!process.env.STRIPE_SECRET_KEY) return 'STRIPE_SECRET_KEY is not set'
  if (!process.env.STRIPE_WEBHOOK_SECRET) return 'STRIPE_WEBHOOK_SECRET is not set'
  const missing = PRICE_KEYS.filter((k) => !process.env[PRICE_ENV[k]]).map((k) => PRICE_ENV[k])
  return missing.length ? `missing ${missing.join(', ')}` : null
}

export function priceIdFor(key: PriceKey): string | undefined {
  return process.env[PRICE_ENV[key]] || undefined
}

export function priceKeyForId(priceId: string | null | undefined): PriceKey | null {
  if (!priceId) return null
  return PRICE_KEYS.find((k) => process.env[PRICE_ENV[k]] === priceId) ?? null
}

type Params = Record<string, string | number | boolean | undefined | null>

/** Calls the Stripe REST API. Throws with Stripe's message on any non-2xx answer. */
export async function stripe<T = any>(method: 'GET' | 'POST', path: string, params: Params = {}): Promise<T> {
  const body = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) body.append(k, String(v))
  const url = `https://api.stripe.com/v1/${path}${method === 'GET' && [...body].length ? `?${body}` : ''}`
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Stripe-Version': '2024-06-20',
    },
    body: method === 'POST' ? body : undefined,
    cache: 'no-store',
  })
  const json = await res.json().catch(() => null)
  if (!res.ok) throw new Error(json?.error?.message || `Stripe ${method} ${path} failed (${res.status})`)
  return json as T
}

/**
 * Verifies a Stripe-Signature header (v1 scheme) against the raw request body.
 * Rejects signatures older than `toleranceSeconds` to block replays.
 */
export function verifyStripeSignature(payload: string, header: string | null, secret: string, toleranceSeconds = 300): boolean {
  if (!header) return false
  const parts = header.split(',').map((p) => p.split('=') as [string, string])
  const timestamp = Number(parts.find(([k]) => k === 't')?.[1])
  const signatures = parts.filter(([k]) => k === 'v1').map(([, v]) => v)
  if (!timestamp || signatures.length === 0) return false
  if (Math.abs(Date.now() / 1000 - timestamp) > toleranceSeconds) return false
  const expected = crypto.createHmac('sha256', secret).update(`${timestamp}.${payload}`, 'utf8').digest('hex')
  const expectedBuf = Buffer.from(expected, 'hex')
  return signatures.some((sig) => {
    const sigBuf = Buffer.from(sig, 'hex')
    return sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf)
  })
}

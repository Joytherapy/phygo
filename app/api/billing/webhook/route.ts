import { NextRequest, NextResponse } from 'next/server'
import { verifyStripeSignature } from '@/lib/billing/stripe'
import { syncSubscription } from '@/lib/billing/sync'

export const dynamic = 'force-dynamic'

// POST /api/billing/webhook — Stripe endpoint. Events to enable in Stripe:
// checkout.session.completed, customer.subscription.created,
// customer.subscription.updated, customer.subscription.deleted.
// A non-2xx answer makes Stripe retry, so failures are reported as 500.
export async function POST(req: NextRequest) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET
  if (!secret) return NextResponse.json({ error: 'webhook not configured' }, { status: 503 })

  const payload = await req.text()
  if (!verifyStripeSignature(payload, req.headers.get('stripe-signature'), secret)) {
    return NextResponse.json({ error: 'invalid signature' }, { status: 400 })
  }

  let event: any
  try {
    event = JSON.parse(payload)
  } catch {
    return NextResponse.json({ error: 'invalid payload' }, { status: 400 })
  }

  const object = event?.data?.object
  let subscriptionId: string | null = null
  if (event.type === 'checkout.session.completed' && object?.mode === 'subscription') {
    subscriptionId = typeof object.subscription === 'string' ? object.subscription : object.subscription?.id ?? null
  } else if (typeof event.type === 'string' && event.type.startsWith('customer.subscription.')) {
    subscriptionId = object?.id ?? null
  }
  if (!subscriptionId) return NextResponse.json({ received: true, ignored: event.type })

  try {
    await syncSubscription(subscriptionId)
  } catch (e) {
    console.error('billing webhook sync failed:', event.type, (e as Error).message)
    return NextResponse.json({ error: 'sync failed' }, { status: 500 })
  }
  return NextResponse.json({ received: true })
}

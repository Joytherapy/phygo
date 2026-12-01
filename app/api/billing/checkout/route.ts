import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth/sessionServer'
import {
  billingConfigProblem,
  FOUNDER_SEATS,
  PRICE_KEYS,
  PRICE_PLAN,
  PRO_TRIAL_DAYS,
  priceIdFor,
  stripe,
  type PriceKey,
} from '@/lib/billing/stripe'
import { billingAdmin, SEAT_STATUSES } from '@/lib/billing/sync'

export const dynamic = 'force-dynamic'

// POST /api/billing/checkout { price: PriceKey } -> { url }
// Opens a Stripe Checkout session for a subscription. The plan itself is only
// switched on by the webhook, once Stripe confirms the subscription.
export async function POST(req: NextRequest) {
  const problem = billingConfigProblem()
  if (problem) {
    console.error('billing checkout unavailable:', problem)
    return NextResponse.json({ error: 'I pagamenti non sono ancora attivi.', code: 'billing_unavailable' }, { status: 503 })
  }

  const gate = await requireUser()
  if (!gate.ok) return gate.response
  const { user } = gate

  const body = await req.json().catch(() => null)
  const key = body?.price as PriceKey
  if (!PRICE_KEYS.includes(key)) return NextResponse.json({ error: 'invalid price' }, { status: 400 })

  const db = billingAdmin()
  const [{ data: profile }, { data: current }] = await Promise.all([
    db.from('profiles').select('plan').eq('id', user.id).maybeSingle(),
    db.from('billing_subscriptions').select('stripe_customer_id, status, trial_used').eq('user_id', user.id).maybeSingle(),
  ])

  if (profile?.plan === 'super_pro') {
    return NextResponse.json({ error: 'Questo account ha già accesso completo.' }, { status: 409 })
  }
  if (current && SEAT_STATUSES.includes(current.status)) {
    // Changing or cancelling an existing subscription happens in the customer portal.
    return NextResponse.json({ error: 'Hai già un abbonamento attivo: gestiscilo da "Gestisci abbonamento".', code: 'already_subscribed' }, { status: 409 })
  }

  if (key === 'pro_founder') {
    const { count, error } = await db
      .from('billing_subscriptions')
      .select('user_id', { count: 'exact', head: true })
      .eq('price_key', 'pro_founder')
      .in('status', SEAT_STATUSES)
    if (error) return NextResponse.json({ error: 'Servizio non disponibile, riprova.' }, { status: 503 })
    if ((count ?? 0) >= FOUNDER_SEATS) {
      return NextResponse.json({ error: 'I posti Founder sono esauriti.', code: 'founder_sold_out' }, { status: 409 })
    }
  }

  const origin = req.nextUrl.origin
  const isPro = PRICE_PLAN[key] === 'pro'
  const withTrial = isPro && !current?.trial_used

  try {
    const session = await stripe('POST', 'checkout/sessions', {
      mode: 'subscription',
      'line_items[0][price]': priceIdFor(key),
      'line_items[0][quantity]': 1,
      client_reference_id: user.id,
      'metadata[user_id]': user.id,
      'subscription_data[metadata][user_id]': user.id,
      'subscription_data[metadata][price_key]': key,
      ...(current?.stripe_customer_id ? { customer: current.stripe_customer_id } : { customer_email: user.email }),
      ...(withTrial
        ? {
            'subscription_data[trial_period_days]': PRO_TRIAL_DAYS,
            'subscription_data[trial_settings][end_behavior][missing_payment_method]': 'cancel',
            payment_method_collection: 'if_required',
          }
        : {}),
      allow_promotion_codes: true,
      billing_address_collection: 'required',
      'tax_id_collection[enabled]': true,
      locale: 'auto',
      success_url: `${origin}/dashboard/billing?checkout=success`,
      cancel_url: `${origin}/dashboard/billing?checkout=cancel`,
    })
    return NextResponse.json({ url: session.url })
  } catch (e) {
    console.error('billing checkout failed:', (e as Error).message)
    return NextResponse.json({ error: 'Non è stato possibile aprire il pagamento. Riprova.' }, { status: 502 })
  }
}

import { NextRequest, NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth/sessionServer'
import { billingConfigProblem, stripe } from '@/lib/billing/stripe'
import { billingAdmin } from '@/lib/billing/sync'

export const dynamic = 'force-dynamic'

// POST /api/billing/portal -> { url }
// Stripe customer portal: change plan, update the card, download invoices, cancel.
export async function POST(req: NextRequest) {
  if (billingConfigProblem()) {
    return NextResponse.json({ error: 'I pagamenti non sono ancora attivi.', code: 'billing_unavailable' }, { status: 503 })
  }
  const gate = await requireUser()
  if (!gate.ok) return gate.response

  const { data: current } = await billingAdmin()
    .from('billing_subscriptions')
    .select('stripe_customer_id')
    .eq('user_id', gate.user.id)
    .maybeSingle()
  if (!current?.stripe_customer_id) {
    return NextResponse.json({ error: 'Nessun abbonamento da gestire.' }, { status: 404 })
  }

  try {
    const session = await stripe('POST', 'billing_portal/sessions', {
      customer: current.stripe_customer_id,
      return_url: `${req.nextUrl.origin}/dashboard/billing`,
    })
    return NextResponse.json({ url: session.url })
  } catch (e) {
    console.error('billing portal failed:', (e as Error).message)
    return NextResponse.json({ error: 'Non è stato possibile aprire la gestione abbonamento.' }, { status: 502 })
  }
}

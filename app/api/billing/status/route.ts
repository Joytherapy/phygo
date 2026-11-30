import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/auth/sessionServer'
import { billingConfigProblem, FOUNDER_SEATS } from '@/lib/billing/stripe'
import { billingAdmin, SEAT_STATUSES } from '@/lib/billing/sync'
import { limitsFor, normalizePlan } from '@/lib/plans'

export const dynamic = 'force-dynamic'

// GET /api/billing/status -> current plan, its limits, subscription summary,
// whether payments are live and how many founder seats remain.
export async function GET() {
  const gate = await requireUser()
  if (!gate.ok) return gate.response
  const { user, supabase } = gate

  const { data: profile } = await supabase.from('profiles').select('plan').eq('id', user.id).maybeSingle()
  const plan = normalizePlan(profile?.plan)
  const enabled = !billingConfigProblem()

  let subscription = null
  let founderSeatsLeft: number | null = null
  if (enabled) {
    const db = billingAdmin()
    const [{ data: sub }, { count }] = await Promise.all([
      db.from('billing_subscriptions').select('price_key, status, current_period_end, cancel_at_period_end, trial_used').eq('user_id', user.id).maybeSingle(),
      db.from('billing_subscriptions').select('user_id', { count: 'exact', head: true }).eq('price_key', 'pro_founder').in('status', SEAT_STATUSES),
    ])
    subscription = sub ?? null
    founderSeatsLeft = Math.max(0, FOUNDER_SEATS - (count ?? 0))
  }

  return NextResponse.json({ plan, limits: limitsFor(plan), enabled, subscription, founderSeatsLeft })
}

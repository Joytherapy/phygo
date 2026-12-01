// Keeps public.billing_subscriptions and profiles.plan in step with Stripe.
//
// Every webhook event re-reads the subscription from Stripe instead of
// trusting the event body, so events that arrive late or out of order still
// leave the latest state. Writes use the service role: profiles.plan is
// protected against changes from anon/authenticated sessions by the trigger
// profiles_protect_privileged_columns.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { serviceRoleConfigProblem } from '@/lib/supabase/serverConfig'
import { PRICE_PLAN, priceKeyForId, stripe } from '@/lib/billing/stripe'

let admin: SupabaseClient | null = null

export function billingAdmin(): SupabaseClient {
  const problem = serviceRoleConfigProblem()
  if (problem) throw new Error(`billing unavailable: ${problem}`)
  admin ??= createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  return admin
}

/** Statuses during which the paid plan stays on. past_due keeps it while Stripe retries the card. */
const LIVE_STATUSES = new Set(['active', 'trialing', 'past_due'])

export const SEAT_STATUSES = ['active', 'trialing', 'past_due']

export async function syncSubscription(subscriptionId: string): Promise<void> {
  const sub = await stripe('GET', `subscriptions/${subscriptionId}`)
  const userId: string | undefined = sub.metadata?.user_id
  if (!userId) {
    console.error('billing: subscription without metadata.user_id', subscriptionId)
    return
  }
  const priceId: string | undefined = sub.items?.data?.[0]?.price?.id
  const priceKey = priceKeyForId(priceId)
  const live = LIVE_STATUSES.has(sub.status)
  const db = billingAdmin()

  // A user keeps one row: the subscription Stripe told us about last. A
  // canceled old subscription must not overwrite a newer live one.
  const { data: existing } = await db
    .from('billing_subscriptions')
    .select('stripe_subscription_id, status')
    .eq('user_id', userId)
    .maybeSingle()
  if (existing && existing.stripe_subscription_id !== sub.id && LIVE_STATUSES.has(existing.status) && !live) return

  const { error: upsertError } = await db.from('billing_subscriptions').upsert(
    {
      user_id: userId,
      stripe_customer_id: typeof sub.customer === 'string' ? sub.customer : sub.customer?.id,
      stripe_subscription_id: sub.id,
      price_key: priceKey,
      status: sub.status,
      current_period_end: sub.current_period_end ? new Date(sub.current_period_end * 1000).toISOString() : null,
      cancel_at_period_end: !!sub.cancel_at_period_end,
      trial_used: true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' },
  )
  if (upsertError) throw new Error(`billing upsert failed: ${upsertError.message}`)

  const { data: profile, error: profileError } = await db.from('profiles').select('plan').eq('id', userId).maybeSingle()
  if (profileError) throw new Error(`billing profile read failed: ${profileError.message}`)
  if (profile?.plan === 'super_pro') return // set by hand, never changed by billing

  const plan = live && priceKey ? PRICE_PLAN[priceKey] : 'free'
  if (profile?.plan === plan) return
  const { error: planError } = await db.from('profiles').update({ plan }).eq('id', userId)
  if (planError) throw new Error(`billing plan update failed: ${planError.message}`)
}

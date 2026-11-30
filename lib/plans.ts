// Single source of truth for what each plan (profiles.plan) may do.
//
// Plans:
// - free:      default for every account.
// - student:   paid study plan (4,99 €/month or 39 €/year). No real patients.
// - pro:       paid clinician plan (29 €/month, 290 €/year, or the 19 €
//              founder price). Founder is a Stripe price, not a separate plan.
// - super_pro: internal/admin accounts, set by hand. Never written by billing.
//
// Limits are enforced server-side: in the API routes (friendly errors) and,
// for rows the browser inserts directly (patients), by the database trigger in
// sql/2026-11-30_billing_and_plan_limits_PROPOSED.sql. Keep the numbers in the
// two places in sync.

export type PlanId = 'free' | 'student' | 'pro' | 'super_pro'

export const PLAN_IDS: readonly PlanId[] = ['free', 'student', 'pro', 'super_pro']

export type PlanLimits = {
  /** Ask PHYGO questions per rolling 24 hours. */
  askPerDay: number
  /** Notebooks not in the trash. null = unlimited. */
  notebooks: number | null
  /** Imported documents (PDF) not in the trash. null = unlimited. */
  documents: number | null
  /** Workspace storage, trash included (it is still stored). */
  storageBytes: number
  /** Patients this account may create. null = unlimited. 0 = none. */
  patients: number | null
  /** Access to the Pro Library. */
  proLibrary: boolean
}

const MB = 1024 * 1024
const GB = 1024 * MB

export const PLAN_LIMITS: Record<PlanId, PlanLimits> = {
  free: { askPerDay: 5, notebooks: 3, documents: 10, storageBytes: 500 * MB, patients: 2, proLibrary: false },
  student: { askPerDay: 30, notebooks: null, documents: null, storageBytes: 10 * GB, patients: 0, proLibrary: true },
  pro: { askPerDay: 100, notebooks: null, documents: null, storageBytes: 20 * GB, patients: null, proLibrary: true },
  super_pro: { askPerDay: 100000, notebooks: null, documents: null, storageBytes: 200 * GB, patients: null, proLibrary: true },
}

/** Any unknown or missing value counts as free. */
export function normalizePlan(value: unknown): PlanId {
  return PLAN_IDS.includes(value as PlanId) ? (value as PlanId) : 'free'
}

export function limitsFor(plan: unknown): PlanLimits {
  return PLAN_LIMITS[normalizePlan(plan)]
}

/** Human label used in error messages and the billing page. */
export const PLAN_LABELS: Record<PlanId, string> = {
  free: 'Free',
  student: 'Studente',
  pro: 'Fisio Pro',
  super_pro: 'Super Pro',
}

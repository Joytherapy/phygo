'use client'

import { Suspense, useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { Check, Loader2 } from 'lucide-react'
import Navbar from '@/components/Navbar'
import { PageBackdrop } from '@/components/ui/premium'
import { useLanguage } from '@/contexts/LanguageContext'
import type { PlanId, PlanLimits } from '@/lib/plans'

type Status = {
  plan: PlanId
  limits: PlanLimits
  enabled: boolean
  subscription: { price_key: string | null; status: string; current_period_end: string | null; cancel_at_period_end: boolean; trial_used: boolean } | null
  founderSeatsLeft: number | null
}
type Usage = { notebooks: number; documents: number; storageBytes: number }

const STRINGS = {
  it: {
    eyebrow: 'Abbonamento',
    title: 'Il tuo piano',
    current: 'Piano attuale',
    planNames: { free: 'Free', student: 'Studente', pro: 'Fisio Pro', super_pro: 'Super Pro' },
    usage: 'Utilizzo',
    notebooks: 'Quaderni',
    documents: 'Documenti',
    storage: 'Spazio',
    ask: 'Ask PHYGO al giorno',
    unlimited: 'illimitati',
    manage: 'Gestisci abbonamento',
    renews: 'Si rinnova il',
    ends: 'Termina il',
    trialEnds: 'Prova gratuita fino al',
    monthly: 'Mensile',
    yearly: 'Annuale',
    save: 'risparmi il 35%',
    perMonth: '/mese',
    perYear: '/anno',
    choose: 'Scegli',
    startTrial: 'Prova 14 giorni gratis',
    notLive: 'I pagamenti saranno attivi a breve.',
    success: 'Pagamento completato: il piano si attiva in pochi secondi.',
    cancelled: 'Pagamento annullato: nessun addebito.',
    founderTitle: 'Founder',
    founderText: 'Fisio Pro a 19 €/mese, prezzo bloccato. Posti rimasti:',
    studentDesc: 'Per chi studia Fisioterapia.',
    proDesc: 'Per il fisioterapista che segue pazienti.',
    studentFeatures: ['Quaderni e PDF illimitati, 10 GB', 'Pro Library, quiz e tutti i moduli', 'Ask PHYGO 30 domande al giorno'],
    proFeatures: ['Tutto di Studente, 20 GB', 'Pazienti illimitati e portale My Phygo', 'Ask PHYGO 100 domande al giorno'],
    error: 'Qualcosa non ha funzionato. Riprova.',
  },
  en: {
    eyebrow: 'Subscription',
    title: 'Your plan',
    current: 'Current plan',
    planNames: { free: 'Free', student: 'Student', pro: 'Physio Pro', super_pro: 'Super Pro' },
    usage: 'Usage',
    notebooks: 'Notebooks',
    documents: 'Documents',
    storage: 'Storage',
    ask: 'Ask PHYGO per day',
    unlimited: 'unlimited',
    manage: 'Manage subscription',
    renews: 'Renews on',
    ends: 'Ends on',
    trialEnds: 'Free trial until',
    monthly: 'Monthly',
    yearly: 'Yearly',
    save: 'save 35%',
    perMonth: '/month',
    perYear: '/year',
    choose: 'Choose',
    startTrial: 'Try 14 days free',
    notLive: 'Payments will be available soon.',
    success: 'Payment complete: your plan switches on in a few seconds.',
    cancelled: 'Payment cancelled: you were not charged.',
    founderTitle: 'Founder',
    founderText: 'Physio Pro at €19/month, price locked. Seats left:',
    studentDesc: 'For physiotherapy students.',
    proDesc: 'For physiotherapists who follow patients.',
    studentFeatures: ['Unlimited notebooks and PDFs, 10 GB', 'Pro Library, quizzes and every module', 'Ask PHYGO 30 questions a day'],
    proFeatures: ['Everything in Student, 20 GB', 'Unlimited patients and the My Phygo portal', 'Ask PHYGO 100 questions a day'],
    error: 'Something went wrong. Please try again.',
  },
}

function bytes(n: number) {
  return n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : `${Math.round(n / 1024 ** 2)} MB`
}

// useSearchParams needs a Suspense boundary in the App Router.
export default function BillingPage() {
  return (
    <Suspense fallback={null}>
      <BillingContent />
    </Suspense>
  )
}

function BillingContent() {
  const { lang } = useLanguage()
  const t = lang === 'it' ? STRINGS.it : STRINGS.en
  const params = useSearchParams()
  const [status, setStatus] = useState<Status | null>(null)
  const [usage, setUsage] = useState<Usage | null>(null)
  const [yearly, setYearly] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [s, u] = await Promise.all([
      fetch('/api/billing/status', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)),
      fetch('/api/workspace/quota', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)),
    ])
    setStatus(s)
    setUsage(u)
  }, [])

  useEffect(() => {
    load()
    // After checkout the webhook may land a moment later: look again shortly.
    if (params.get('checkout') === 'success') {
      const timer = setTimeout(load, 4000)
      return () => clearTimeout(timer)
    }
  }, [load, params])

  const go = async (endpoint: string, price?: string) => {
    setBusy(price ?? endpoint)
    setError(null)
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(price ? { price } : {}),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok || !json?.url) throw new Error(json?.error || t.error)
      window.location.href = json.url
    } catch (e) {
      setError((e as Error).message)
      setBusy(null)
    }
  }

  const sub = status?.subscription
  const live = !!sub && ['active', 'trialing', 'past_due'].includes(sub.status)
  const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(lang === 'it' ? 'it-IT' : 'en-GB') : '')
  const limits = status?.limits
  const card = 'rounded-2xl bg-white p-6 ring-1 ring-black/[0.06] dark:bg-[#111318] dark:ring-white/[0.08]'
  const button = 'mt-5 inline-flex w-full items-center justify-center gap-2 rounded-full bg-ink py-2.5 text-sm font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-ink'

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#f7f7f8] transition-colors dark:bg-[#050608]">
      <Navbar />
      <PageBackdrop />
      <div className="relative mx-auto max-w-3xl px-6 pb-24 pt-40">
        <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-[#7C83FF]">{t.eyebrow}</p>
        <h1 className="mt-2 font-display text-4xl font-bold tracking-tight text-ink dark:text-white">{t.title}</h1>

        {params.get('checkout') === 'success' && <p className="mt-6 rounded-xl bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">{t.success}</p>}
        {params.get('checkout') === 'cancel' && <p className="mt-6 rounded-xl bg-ink/5 px-4 py-3 text-sm text-ink/70 dark:bg-white/10 dark:text-white/70">{t.cancelled}</p>}
        {error && <p className="mt-6 rounded-xl bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">{error}</p>}

        {!status ? (
          <div className="mt-16 flex justify-center text-ink/50 dark:text-white/50"><Loader2 className="animate-spin" /></div>
        ) : (
          <>
            <section className={`${card} mt-8`}>
              <p className="text-sm text-ink/60 dark:text-white/55">{t.current}</p>
              <p className="mt-1 font-display text-2xl font-semibold text-ink dark:text-white">{t.planNames[status.plan]}</p>
              {live && sub && (
                <p className="mt-1 text-sm text-ink/60 dark:text-white/55">
                  {sub.status === 'trialing' ? t.trialEnds : sub.cancel_at_period_end ? t.ends : t.renews} {fmtDate(sub.current_period_end)}
                </p>
              )}
              {usage && limits && (
                <dl className="mt-5 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                  <div><dt className="text-ink/55 dark:text-white/50">{t.notebooks}</dt><dd className="font-semibold text-ink dark:text-white">{usage.notebooks} / {limits.notebooks ?? t.unlimited}</dd></div>
                  <div><dt className="text-ink/55 dark:text-white/50">{t.documents}</dt><dd className="font-semibold text-ink dark:text-white">{usage.documents} / {limits.documents ?? t.unlimited}</dd></div>
                  <div><dt className="text-ink/55 dark:text-white/50">{t.storage}</dt><dd className="font-semibold text-ink dark:text-white">{bytes(usage.storageBytes)} / {bytes(limits.storageBytes)}</dd></div>
                  <div><dt className="text-ink/55 dark:text-white/50">{t.ask}</dt><dd className="font-semibold text-ink dark:text-white">{limits.askPerDay >= 100000 ? t.unlimited : limits.askPerDay}</dd></div>
                </dl>
              )}
              {live && (
                <button type="button" className={button} disabled={!!busy} onClick={() => go('/api/billing/portal')}>
                  {busy === '/api/billing/portal' && <Loader2 size={15} className="animate-spin" />}
                  {t.manage}
                </button>
              )}
            </section>

            {!status.enabled && <p className="mt-8 text-sm text-ink/60 dark:text-white/55">{t.notLive}</p>}

            {status.enabled && !live && status.plan !== 'super_pro' && (
              <>
                <div className="mt-10 flex items-center gap-2 text-sm">
                  <button type="button" onClick={() => setYearly(false)} className={`rounded-full px-3 py-1.5 ${!yearly ? 'bg-ink text-white dark:bg-white dark:text-ink' : 'text-ink/60 dark:text-white/60'}`}>{t.monthly}</button>
                  <button type="button" onClick={() => setYearly(true)} className={`rounded-full px-3 py-1.5 ${yearly ? 'bg-ink text-white dark:bg-white dark:text-ink' : 'text-ink/60 dark:text-white/60'}`}>{t.yearly} · {t.save}</button>
                </div>
                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  <article className={card}>
                    <h2 className="font-display text-lg font-semibold text-ink dark:text-white">{t.planNames.student}</h2>
                    <p className="text-sm text-ink/60 dark:text-white/55">{t.studentDesc}</p>
                    <p className="mt-4 font-display text-3xl font-semibold text-ink dark:text-white">{yearly ? '39 €' : '4,99 €'}<span className="text-sm font-normal text-ink/55 dark:text-white/50">{yearly ? t.perYear : t.perMonth}</span></p>
                    <ul className="mt-4 space-y-2">{t.studentFeatures.map((f) => <li key={f} className="flex gap-2 text-sm text-ink/75 dark:text-white/70"><Check size={15} className="mt-0.5 shrink-0 text-emerald-500" />{f}</li>)}</ul>
                    <button type="button" className={button} disabled={!!busy} onClick={() => go('/api/billing/checkout', yearly ? 'student_yearly' : 'student_monthly')}>
                      {busy?.startsWith('student') && <Loader2 size={15} className="animate-spin" />}
                      {t.choose}
                    </button>
                  </article>
                  <article className={`${card} ring-2 ring-[#7C83FF]/60`}>
                    <h2 className="font-display text-lg font-semibold text-ink dark:text-white">{t.planNames.pro}</h2>
                    <p className="text-sm text-ink/60 dark:text-white/55">{t.proDesc}</p>
                    <p className="mt-4 font-display text-3xl font-semibold text-ink dark:text-white">{yearly ? '290 €' : '29 €'}<span className="text-sm font-normal text-ink/55 dark:text-white/50">{yearly ? t.perYear : t.perMonth}</span></p>
                    <ul className="mt-4 space-y-2">{t.proFeatures.map((f) => <li key={f} className="flex gap-2 text-sm text-ink/75 dark:text-white/70"><Check size={15} className="mt-0.5 shrink-0 text-emerald-500" />{f}</li>)}</ul>
                    <button type="button" className={button} disabled={!!busy} onClick={() => go('/api/billing/checkout', yearly ? 'pro_yearly' : 'pro_monthly')}>
                      {busy?.startsWith('pro_') && busy !== 'pro_founder' && <Loader2 size={15} className="animate-spin" />}
                      {sub?.trial_used ? t.choose : t.startTrial}
                    </button>
                  </article>
                </div>
                {(status.founderSeatsLeft ?? 0) > 0 && (
                  <section className={`${card} mt-4`}>
                    <h2 className="font-display text-lg font-semibold text-ink dark:text-white">{t.founderTitle}</h2>
                    <p className="text-sm text-ink/60 dark:text-white/55">{t.founderText} {status.founderSeatsLeft}</p>
                    <button type="button" className={button} disabled={!!busy} onClick={() => go('/api/billing/checkout', 'pro_founder')}>
                      {busy === 'pro_founder' && <Loader2 size={15} className="animate-spin" />}
                      {t.choose} · 19 €{t.perMonth}
                    </button>
                  </section>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}

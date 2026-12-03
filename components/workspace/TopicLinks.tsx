'use client'

// "Da studiare su PHYGO", at the top of the Ask PHYGO panel. The open
// notebook's name is its topic ("Protesi di spalla"), changeable with one tap
// ("Lezione 3" is not a topic). From GET /api/workspace/topic-links:
//   - the study card (lib/workspace/studyCard.ts): the macro topic (Spalla:
//     anatomy, innervation, biomechanics), the topic (the Protesi di spalla
//     sheet: goals, assessment, precautions, red flags, phases) and the
//     exercises, shown right here and inserted into the notebook page with one
//     tap (as a text box), whole or one section at a time;
//   - below, "Approfondisci su PHYGO": links to the pages with more (body map,
//     sheets, tests, exercises, physiology, organ pages), in a new tab.
// Excerpts and links chosen by words, no AI and no patient data: study
// material, said so under the card.

import { useEffect, useState } from 'react'
import { BookOpen, Check, ChevronDown, ChevronRight, ExternalLink, Loader2, Pencil, Plus, Search } from 'lucide-react'
import { useAsk } from '@/contexts/AskContext'
import { studyCardText, type StudyCard } from '@/lib/workspace/studyCard'
import { useWorkspaceUi } from '@/lib/i18n/workspaceStrings'
import { useLanguage, useUiStrings } from '@/contexts/LanguageContext'
import type { TopicItem, TopicResult, TopicSection } from '@/lib/workspace/topicLinks'

const PREVIEW = 3
type TopicResponse = TopicResult & { card?: StudyCard | null }
const cache = new Map<string, TopicResponse>()

export default function TopicLinks({ topic: sourceTopic }: { topic: string }) {
  const ui = useWorkspaceUi()
  const t = ui.topic
  const { lang } = useLanguage()
  const uiFull = useUiStrings() as any
  const zoneNames: Record<string, string> = uiFull?.bodyMap?.zoneNames ?? {}

  const [topic, setTopic] = useState(sourceTopic)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(sourceTopic)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [result, setResult] = useState<TopicResponse | null>(null)
  const { insertText } = useAsk()
  const [inserted, setInserted] = useState<string | null>(null)
  const [linksOpen, setLinksOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())

  // Another notebook opened: start again from its name.
  useEffect(() => {
    setTopic(sourceTopic)
    setDraft(sourceTopic)
    setEditing(false)
  }, [sourceTopic])

  useEffect(() => {
    const key = `${lang}|${topic.trim().toLowerCase()}`
    const hit = cache.get(key)
    if (hit) {
      setResult(hit)
      setStatus('ready')
      return
    }
    const ctrl = new AbortController()
    setStatus('loading')
    setExpanded(new Set())
    setInserted(null)
    fetch(`/api/workspace/topic-links?topic=${encodeURIComponent(topic)}&lang=${lang}`, { signal: ctrl.signal })
      .then(async (res) => {
        const json = await res.json().catch(() => null)
        if (!res.ok || !json || !Array.isArray(json.sections)) throw new Error(`topic-links ${res.status}`)
        cache.set(key, json)
        setResult(json)
        setStatus('ready')
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return
        setStatus('error')
      })
    return () => ctrl.abort()
  }, [topic, lang])

  const label = (section: TopicSection, item: TopicItem): string => {
    if (section.key === 'anatomy') return (item.zoneSlug && zoneNames[item.zoneSlug]) || item.title
    if (section.key === 'tests' && !item.title && item.orthoRegion) return t.orthoTests(t.orthoRegions[item.orthoRegion] ?? item.orthoRegion, item.count ?? 0)
    if (section.key === 'exercises') return t.exercises((item.exerciseRegion && zoneNames[item.exerciseRegion]) || item.exerciseRegion || '', item.count ?? 0)
    if (section.key === 'physiology' && !item.title && item.system) return (t.physiologySystems as Record<string, string>)[item.system] ?? item.system
    return item.title
  }
  const subtitle = (section: TopicSection, item: TopicItem): string | null => {
    if (section.key === 'conditions' && item.phases) return t.phases(item.phases)
    if ((section.key === 'systems' || (section.key === 'tests' && item.system)) && item.system) return t.systems[item.system] ?? null
    if (section.key === 'physiology' && item.title && item.system) return (t.physiologySystems as Record<string, string>)[item.system] ?? null
    return null
  }

  const submit = () => {
    const next = draft.trim()
    if (next) setTopic(next)
    setEditing(false)
  }

  const sections = result?.sections ?? []
  const card = result?.card ?? null
  const showLinks = !card || linksOpen
  const insert = (key: string, only?: 'macro' | 'topic' | 'exercises') => {
    if (!card || !insertText) return
    if (insertText(studyCardText(card, only, t.sourceLabel))) {
      setInserted(key)
      setTimeout(() => setInserted((k) => (k === key ? null : k)), 2500)
    }
  }

  return (
    <section aria-label={t.title} className="rounded-2xl border border-[#7C83FF]/20 bg-[#7C83FF]/[0.04] dark:bg-[#7C83FF]/[0.08]">
      <button
        type="button"
        onClick={() => setCollapsed((v) => !v)}
        aria-expanded={!collapsed}
        className="flex w-full items-center justify-between gap-2 px-3 pt-2.5 pb-1.5 text-left"
      >
        <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#5B63E8] dark:text-[#A5B4FF]">
          <BookOpen size={13} /> {t.title}
        </span>
        <ChevronDown size={14} className={`text-ink/40 dark:text-white/40 transition-transform ${collapsed ? '-rotate-90' : ''}`} />
      </button>

      {!collapsed && (
        <div className="px-3 pb-3 space-y-2.5">
          {editing ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                submit()
              }}
              className="flex items-center gap-1.5"
            >
              <input
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={t.placeholder}
                aria-label={t.label}
                maxLength={120}
                className="min-h-[40px] flex-1 rounded-xl border border-black/[0.08] dark:border-white/10 bg-white dark:bg-white/5 px-3 text-sm text-ink dark:text-white focus:outline-none focus:border-[#8B95FF]"
              />
              <button type="submit" aria-label={t.save} className="flex h-10 items-center gap-1 rounded-xl px-3 text-sm font-medium text-white" style={{ background: 'linear-gradient(90deg, #7C83FF 0%, #A78BFA 100%)' }}>
                <Search size={14} /> {t.save}
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => {
                setDraft(topic)
                setEditing(true)
              }}
              aria-label={t.edit}
              className="flex min-h-[36px] max-w-full items-center gap-1.5 rounded-full border border-black/[0.08] dark:border-white/10 bg-white dark:bg-white/5 px-3 text-sm text-ink dark:text-white"
            >
              <span className="text-ink/45 dark:text-white/45">{t.label}:</span>
              <span className="truncate font-medium">{topic}</span>
              <Pencil size={12} className="shrink-0 text-ink/40 dark:text-white/40" />
            </button>
          )}

          {status === 'loading' && (
            <p className="flex items-center gap-1.5 text-sm text-ink/55 dark:text-white/40">
              <Loader2 size={13} className="animate-spin" /> {t.loading}
            </p>
          )}
          {status === 'error' && <p className="text-sm text-red-500">{t.error}</p>}
          {status === 'ready' && sections.length === 0 && !card && <p className="text-sm text-ink/55 dark:text-white/45">{t.empty}</p>}

          {status === 'ready' && card && (
            <div data-study-card className="space-y-2.5">
              {insertText ? (
                <button
                  type="button"
                  onClick={() => insert('all')}
                  className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-white"
                  style={{ background: 'linear-gradient(90deg, #7C83FF 0%, #A78BFA 100%)' }}
                >
                  {inserted === 'all' ? <Check size={15} /> : <Plus size={15} />} {inserted === 'all' ? t.inserted : t.insert}
                </button>
              ) : (
                <p className="text-[11px] text-ink/45 dark:text-white/40">{t.insertHint}</p>
              )}
              {card.sections.map((cs) => (
                <article key={cs.key} data-card-section={cs.key} className="rounded-xl border border-black/[0.07] dark:border-white/10 bg-white dark:bg-white/[0.04] p-3">
                  <div className="mb-1.5 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      {cs.subtitle && <p className="text-[10px] font-semibold uppercase tracking-wide text-[#5B63E8] dark:text-[#A5B4FF]">{cs.subtitle}</p>}
                      <h3 className="text-sm font-semibold leading-snug text-ink dark:text-white">{cs.title}</h3>
                    </div>
                    {insertText && (
                      <button
                        type="button"
                        onClick={() => insert(cs.key, cs.key)}
                        aria-label={`${t.insertSection}: ${cs.title}`}
                        className="flex h-8 shrink-0 items-center gap-1 rounded-lg border border-black/[0.08] dark:border-white/10 px-2 text-xs font-medium text-ink/70 dark:text-white/70"
                      >
                        {inserted === cs.key ? <Check size={12} /> : <Plus size={12} />} {t.insertSection}
                      </button>
                    )}
                  </div>
                  <ul className="space-y-1">
                    {cs.items.map((it, i) => (
                      <li key={i} className="text-[13px] leading-snug text-ink/80 dark:text-white/75">
                        <span className="font-semibold text-ink dark:text-white">{it.label}:</span> {it.text}
                      </li>
                    ))}
                  </ul>
                  {cs.href && (
                    <a href={cs.href} target="_blank" rel="noopener noreferrer" className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-[#5B63E8] dark:text-[#A5B4FF]">
                      {t.openInPhygo} <ExternalLink size={11} />
                    </a>
                  )}
                </article>
              ))}
              {card.source && <p className="text-[11px] text-ink/45 dark:text-white/40">{t.sourceLabel}: {card.source}</p>}
              {sections.length > 0 && (
                <button
                  type="button"
                  onClick={() => setLinksOpen((v) => !v)}
                  aria-expanded={linksOpen}
                  className="flex w-full items-center justify-between gap-2 pt-1 text-left text-xs font-semibold uppercase tracking-wide text-ink/55 dark:text-white/45"
                >
                  {t.more} <ChevronDown size={13} className={`transition-transform ${linksOpen ? '' : '-rotate-90'}`} />
                </button>
              )}
            </div>
          )}

          {status === 'ready' &&
            showLinks &&
            sections.map((section) => {
              const open = expanded.has(section.key)
              const items = open ? section.items : section.items.slice(0, PREVIEW)
              const more = section.items.length - PREVIEW
              return (
                <div key={section.key} data-topic-section={section.key}>
                  <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-ink/50 dark:text-white/40">{t.sections[section.key]}</h3>
                  <div className="flex flex-col gap-1">
                    {items.map((item, i) => {
                      const sub = subtitle(section, item)
                      return (
                        <a
                          key={`${item.href}-${i}`}
                          href={item.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex min-h-[40px] items-center justify-between gap-2 rounded-xl border border-black/[0.07] dark:border-white/10 bg-white dark:bg-white/[0.04] px-3 py-1.5 text-sm text-ink/85 dark:text-white/85 hover:border-[#7C83FF]/40 hover:bg-[#7C83FF]/5 transition-colors"
                        >
                          <span className="min-w-0">
                            <span className="block truncate">{label(section, item)}</span>
                            {sub && <span className="block text-[11px] text-ink/45 dark:text-white/40">{sub}</span>}
                          </span>
                          <ChevronRight size={13} className="shrink-0 text-ink/25 dark:text-white/25" />
                        </a>
                      )
                    })}
                  </div>
                  {more > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpanded((prev) => {
                          const next = new Set(prev)
                          if (next.has(section.key)) next.delete(section.key)
                          else next.add(section.key)
                          return next
                        })
                      }
                      className="mt-1 text-xs font-medium text-[#5B63E8] dark:text-[#A5B4FF]"
                    >
                      {open ? '−' : `+${more}`}
                    </button>
                  )}
                </div>
              )
            })}

          {status === 'ready' && (sections.length > 0 || card) && <p className="text-[11px] text-ink/40 dark:text-white/35">{t.note}</p>}
        </div>
      )}
    </section>
  )
}

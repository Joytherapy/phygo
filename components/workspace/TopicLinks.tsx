'use client'

// "Da studiare su PHYGO", at the top of the Ask PHYGO panel. The open
// notebook's name is its topic ("Protesi di spalla"); this lists the PHYGO
// content that already covers it (body map, condition sheets with their rehab
// phases, clinical tests, exercises, physiology, organ pages), from
// GET /api/workspace/topic-links. The student can change the topic with one
// tap when the notebook's name is not a topic ("Lezione 3").
//
// Links only, chosen by words (lib/workspace/topicLinks.ts), no AI and no
// patient data: study material, said so under the list. Each opens in a new
// tab, so the notebook stays open underneath.

import { useEffect, useState } from 'react'
import { BookOpen, ChevronDown, ChevronRight, Loader2, Pencil, Search } from 'lucide-react'
import { useWorkspaceUi } from '@/lib/i18n/workspaceStrings'
import { useLanguage, useUiStrings } from '@/contexts/LanguageContext'
import type { TopicItem, TopicResult, TopicSection } from '@/lib/workspace/topicLinks'

const PREVIEW = 3
const cache = new Map<string, TopicResult>()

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
  const [result, setResult] = useState<TopicResult | null>(null)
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
          {status === 'ready' && sections.length === 0 && <p className="text-sm text-ink/55 dark:text-white/45">{t.empty}</p>}

          {status === 'ready' &&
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

          {status === 'ready' && sections.length > 0 && <p className="text-[11px] text-ink/40 dark:text-white/35">{t.note}</p>}
        </div>
      )}
    </section>
  )
}

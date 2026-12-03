'use client'

// Makes "Ask PHYGO" a site-wide feature instead of something that only
// existed inside the PDF reader toolbar. Before this, AskPhygoPanel was
// mounted locally by app/dashboard/workspace/document/[id]/page.tsx, with
// its own `askOpen` state and its own toggle button inside PdfViewer's own
// row — so it simply didn't exist anywhere else (not in a notebook, not on
// any other dashboard page). AskProvider wraps the whole dashboard (see
// app/dashboard/layout.tsx) so a single open/closed state — and a single
// panel, rendered once by GlobalAskLauncher.tsx — is reachable from any
// page via useAsk(), with no per-page plumbing required.
//
// `contextLabel` lets a page (optionally) tell the global panel what it's
// currently looking at, e.g. "Studying \"<document>\" in PHYGO Workspace.",
// the same context PdfViewer used to build by hand for its local panel —
// see useAskContextLabel below. A page that doesn't call it just leaves the
// question generic, which is still a completely fine way to use Ask
// (nothing in Workspace REQUIRES a document to be open).

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

type AskContextValue = {
  open: boolean
  toggle: () => void
  close: () => void
  contextLabel: string | null
  setContextLabel: (label: string | null) => void
  /** The open notebook's (or document's) topic, e.g. "Protesi di spalla":
   *  the panel turns it into links to PHYGO content (TopicLinks.tsx). */
  topic: string | null
  setTopic: (topic: string | null) => void
  /** Set by a page that can take text (the open notebook page): the Ask
   *  panel's study card is inserted with it. */
  insertText: ((text: string) => boolean) | null
  setInsertText: (fn: ((text: string) => boolean) | null) => void
}

const AskContext = createContext<AskContextValue | null>(null)

export function AskProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [contextLabel, setContextLabelState] = useState<string | null>(null)
  const [topic, setTopicState] = useState<string | null>(null)
  const [insertText, setInsertTextState] = useState<((text: string) => boolean) | null>(null)

  // Stable identity ([] deps) so useAskContextLabel's effect below never
  // re-fires just because this provider itself re-rendered.
  const setContextLabel = useCallback((label: string | null) => setContextLabelState(label), [])
  const setTopic = useCallback((t: string | null) => setTopicState(t), [])
  // Wrapped: a function given to useState's setter would be called as an updater.
  const setInsertText = useCallback((fn: ((text: string) => boolean) | null) => setInsertTextState(() => fn), [])
  const toggle = useCallback(() => setOpen((v) => !v), [])
  const close = useCallback(() => setOpen(false), [])

  const value = useMemo(
    () => ({ open, toggle, close, contextLabel, setContextLabel, topic, setTopic, insertText, setInsertText }),
    [open, toggle, close, contextLabel, setContextLabel, topic, setTopic, insertText, setInsertText]
  )

  return <AskContext.Provider value={value}>{children}</AskContext.Provider>
}

export function useAsk() {
  const ctx = useContext(AskContext)
  if (!ctx) throw new Error('useAsk must be used within AskProvider')
  return ctx
}

/** Call from any page to tell the global Ask panel what's currently open —
 *  clears itself automatically on unmount/navigation so a stale label never
 *  lingers once the user leaves that page. Pass null to explicitly clear. */
export function useAskContextLabel(label: string | null) {
  const { setContextLabel } = useAsk()
  useEffect(() => {
    setContextLabel(label)
    return () => setContextLabel(null)
  }, [label, setContextLabel])
}

/** Call from a notebook or document page with its title: the Ask panel
 *  shows "Da studiare su PHYGO" links for it. Cleared on unmount. */
export function useAskTopic(topic: string | null) {
  const { setTopic } = useAsk()
  useEffect(() => {
    setTopic(topic && topic.trim() ? topic.trim() : null)
    return () => setTopic(null)
  }, [topic, setTopic])
}

/** Call from a page that can take text: the Ask panel's "Inserisci nel
 *  foglio" calls `fn` (true = inserted). Pass null to turn it off. The
 *  latest `fn` is always used, without re-registering on every render. */
export function useAskInsertText(fn: ((text: string) => boolean) | null) {
  const { setInsertText } = useAsk()
  const latest = useRef(fn)
  latest.current = fn
  const enabled = fn !== null
  useEffect(() => {
    setInsertText(enabled ? (text: string) => latest.current?.(text) ?? false : null)
    return () => setInsertText(null)
  }, [enabled, setInsertText])
}

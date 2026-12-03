'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { motion } from 'framer-motion'
import { BookOpen, FileText, FolderOpen, Highlighter, Loader2, PenLine, StickyNote } from 'lucide-react'
import WorkspaceShell from '@/components/workspace/WorkspaceShell'
import WorkspaceHeader from '@/components/workspace/WorkspaceHeader'
import FolderCard from '@/components/workspace/FolderCard'
import DocumentCard from '@/components/workspace/DocumentCard'
import NotebookCard from '@/components/workspace/NotebookCard'
import EmptyState from '@/components/workspace/EmptyState'
import ErrorState from '@/components/workspace/ErrorState'
import { getSupabaseBrowserClient } from '@/lib/supabaseBrowserClient'
import { useWorkspaceUi } from '@/lib/i18n/workspaceStrings'
import { useDashboardUi } from '@/lib/i18n/dashboardStrings'
import { useWorkspaceMutation } from '@/lib/workspace/useWorkspaceMutation'
import type { WorkspaceDocument, WorkspaceFolder, WorkspaceNotebook } from '@/lib/workspace/types'
import { foldText } from '@/lib/workspace/search'

export default function WorkspaceHomePage() {
  const router = useRouter()
  const ui = useWorkspaceUi()
  const t = useDashboardUi()
  const supabase = getSupabaseBrowserClient()

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [folders, setFolders] = useState<WorkspaceFolder[]>([])
  const [documents, setDocuments] = useState<WorkspaceDocument[]>([])
  const [notebooks, setNotebooks] = useState<WorkspaceNotebook[]>([])
  const [recent, setRecent] = useState<WorkspaceDocument[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const searchQueryRef = useRef(searchQuery)
  searchQueryRef.current = searchQuery
  const [searchResults, setSearchResults] = useState<{
    folders: WorkspaceFolder[]
    documents: WorkspaceDocument[]
    notebooks: WorkspaceNotebook[]
    notes: NoteMatch[]
  } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)

    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) {
      router.push('/login')
      return
    }

    const [foldersRes, documentsRes, notebooksRes, recentRes] = await Promise.all([
      supabase
        .from('workspace_folders')
        .select('*')
        .eq('owner_id', user.id)
        .is('parent_id', null)
        .is('deleted_at', null)
        .order('name', { ascending: true }),
      supabase
        .from('workspace_documents')
        .select('*')
        .eq('owner_id', user.id)
        .is('folder_id', null)
        .is('deleted_at', null)
        .order('updated_at', { ascending: false }),
      supabase
        .from('workspace_notebooks')
        .select('*')
        .eq('owner_id', user.id)
        .is('folder_id', null)
        .is('deleted_at', null)
        .order('updated_at', { ascending: false }),
      supabase
        .from('workspace_documents')
        .select('*')
        .eq('owner_id', user.id)
        .is('deleted_at', null)
        .not('last_opened_at', 'is', null)
        .order('last_opened_at', { ascending: false })
        .limit(6),
    ])

    if (foldersRes.error || documentsRes.error || notebooksRes.error || recentRes.error) {
      // The raw database message goes to the console; the screen gets a clear, localized one.
      console.error('Workspace could not be loaded:', foldersRes.error || documentsRes.error || notebooksRes.error || recentRes.error)
      setError('load_failed')
      setLoading(false)
      return
    }

    setFolders(foldersRes.data || [])
    setDocuments(documentsRes.data || [])
    setNotebooks(notebooksRes.data || [])
    setRecent(recentRes.data || [])
    setLoading(false)
  }, [router, supabase])

  useEffect(() => {
    load()
  }, [load])

  const { mutate, actionError, dismissActionError } = useWorkspaceMutation(load)

  // Workspace-wide search (not folder-scoped) — filenames + folder names,
  // per the V1 search scope in the implementation brief §23.
  useEffect(() => {
    const q = searchQuery.trim()
    if (!q) {
      setSearchResults(null)
      return
    }
    const timeout = setTimeout(async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) return

      const [f, d, n, m] = await Promise.all([
        supabase
          .from('workspace_folders')
          .select('*')
          .eq('owner_id', user.id)
          .is('deleted_at', null)
          .ilike('name', `%${q}%`)
          .limit(20),
        supabase
          .from('workspace_documents')
          .select('*')
          .eq('owner_id', user.id)
          .is('deleted_at', null)
          .ilike('name', `%${q}%`)
          .limit(20),
        supabase
          .from('workspace_notebooks')
          .select('*')
          .eq('owner_id', user.id)
          .is('deleted_at', null)
          .ilike('name', `%${q}%`)
          .limit(20),
        // Inside: text notes and highlighted PDF passages.
        fetch(`/api/workspace/search?q=${encodeURIComponent(q)}`)
          .then((r) => (r.ok ? r.json() : { matches: [] }))
          .catch(() => ({ matches: [] })),
      ])
      if (searchQueryRef.current.trim() !== q) return // a newer search is on its way
      setSearchResults({ folders: f.data || [], documents: d.data || [], notebooks: n.data || [], notes: (m?.matches as NoteMatch[]) || [] })
    }, 300)
    return () => clearTimeout(timeout)
  }, [searchQuery, supabase])

  const toggleFolderStar = async (folder: WorkspaceFolder) => {
    setFolders((prev) => prev.map((f) => (f.id === folder.id ? { ...f, starred: !f.starred } : f)))
    await mutate(`/api/workspace/folders/${folder.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ starred: !folder.starred }),
    })
  }

  const renameFolder = async (folder: WorkspaceFolder, name: string) => {
    setFolders((prev) => prev.map((f) => (f.id === folder.id ? { ...f, name } : f)))
    await mutate(`/api/workspace/folders/${folder.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    })
  }

  const deleteFolder = async (folder: WorkspaceFolder) => {
    setFolders((prev) => prev.filter((f) => f.id !== folder.id))
    await mutate(`/api/workspace/folders/${folder.id}`, { method: 'DELETE' })
  }

  const changeFolderColor = async (folder: WorkspaceFolder, color: string | null) => {
    setFolders((prev) => prev.map((f) => (f.id === folder.id ? { ...f, color } : f)))
    await mutate(`/api/workspace/folders/${folder.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ color }),
    })
  }

  const toggleDocumentStar = async (doc: WorkspaceDocument) => {
    setDocuments((prev) => prev.map((d) => (d.id === doc.id ? { ...d, starred: !d.starred } : d)))
    await mutate(`/api/workspace/documents/${doc.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ starred: !doc.starred }),
    })
  }

  const renameDocument = async (doc: WorkspaceDocument, name: string) => {
    setDocuments((prev) => prev.map((d) => (d.id === doc.id ? { ...d, name } : d)))
    await mutate(`/api/workspace/documents/${doc.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    })
  }

  const deleteDocument = async (doc: WorkspaceDocument) => {
    setDocuments((prev) => prev.filter((d) => d.id !== doc.id))
    await mutate(`/api/workspace/documents/${doc.id}`, { method: 'DELETE' })
  }

  const downloadDocument = async (doc: WorkspaceDocument) => {
    const res = await fetch(`/api/workspace/documents/${doc.id}/signed-url`)
    const json = await res.json()
    if (json.url) window.open(json.url, '_blank')
  }

  const toggleNotebookStar = async (nb: WorkspaceNotebook) => {
    setNotebooks((prev) => prev.map((x) => (x.id === nb.id ? { ...x, starred: !x.starred } : x)))
    await mutate(`/api/workspace/notebooks/${nb.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ starred: !nb.starred }),
    })
  }

  const renameNotebook = async (nb: WorkspaceNotebook, name: string) => {
    setNotebooks((prev) => prev.map((x) => (x.id === nb.id ? { ...x, name } : x)))
    await mutate(`/api/workspace/notebooks/${nb.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    })
  }

  const deleteNotebook = async (nb: WorkspaceNotebook) => {
    setNotebooks((prev) => prev.filter((x) => x.id !== nb.id))
    await mutate(`/api/workspace/notebooks/${nb.id}`, { method: 'DELETE' })
  }

  if (loading) {
    return (
      <WorkspaceShell actionError={actionError} onDismissActionError={dismissActionError}>
        <div className="flex items-center justify-center py-24 text-ink/55 dark:text-white/40">
          <Loader2 size={18} className="animate-spin" />
        </div>
      </WorkspaceShell>
    )
  }

  if (error) {
    return (
      <WorkspaceShell actionError={actionError} onDismissActionError={dismissActionError}>
        <ErrorState message={t.workspace.loadError} onRetry={load} />
      </WorkspaceShell>
    )
  }

  const continueDoc = recent.find((d) => d.page_count && d.page_count > 0) || recent[0]

  return (
    <WorkspaceShell actionError={actionError} onDismissActionError={dismissActionError}>
      <WorkspaceHeader
        title={ui.home.title}
        subtitle={ui.home.subtitle}
        folderId={null}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onFolderCreated={(f) => setFolders((prev) => [...prev, f])}
        onDocumentImported={(d) => {
          setDocuments((prev) => [d, ...prev])
          router.push(`/dashboard/workspace/document/${d.id}`)
        }}
        onNotebookCreated={(nb) => {
          setNotebooks((prev) => [nb, ...prev])
          router.push(`/dashboard/workspace/notebook/${nb.id}`)
        }}
      />

      {searchResults ? (
        <section>
          <h2 className="text-sm font-semibold text-ink/60 dark:text-white/50 uppercase tracking-wide mb-3">
            {ui.search.resultsIn} Workspace
          </h2>
          {searchResults.folders.length === 0 && searchResults.documents.length === 0 && searchResults.notebooks.length === 0 && searchResults.notes.length === 0 ? (
            <p className="text-sm text-ink/55 dark:text-white/40">{ui.search.noResults}</p>
          ) : searchResults.folders.length + searchResults.documents.length + searchResults.notebooks.length === 0 ? null : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-4">
              {searchResults.folders.map((f) => (
                <FolderCard
                  key={f.id}
                  folder={f}
                  onOpen={() => router.push(`/dashboard/workspace/folder/${f.id}`)}
                  onRename={(name) => renameFolder(f, name)}
                  onToggleStar={() => toggleFolderStar(f)}
                  onDelete={() => deleteFolder(f)}
                  onColorChange={(color) => changeFolderColor(f, color)}
                />
              ))}
              {searchResults.notebooks.map((nb) => (
                <NotebookCard
                  key={nb.id}
                  notebook={nb}
                  onOpen={() => router.push(`/dashboard/workspace/notebook/${nb.id}`)}
                  onRename={(name) => renameNotebook(nb, name)}
                  onToggleStar={() => toggleNotebookStar(nb)}
                  onDelete={() => deleteNotebook(nb)}
                />
              ))}
              {searchResults.documents.map((d) => (
                <DocumentCard
                  key={d.id}
                  document={d}
                  onOpen={() => router.push(`/dashboard/workspace/document/${d.id}`)}
                  onRename={(name) => renameDocument(d, name)}
                  onToggleStar={() => toggleDocumentStar(d)}
                  onDelete={() => deleteDocument(d)}
                  onDownload={() => downloadDocument(d)}
                />
              ))}
            </div>
          )}
          {searchResults.notes.length > 0 && (
            <div className={searchResults.folders.length + searchResults.documents.length + searchResults.notebooks.length ? 'mt-8' : ''} data-search-notes>
              <h3 className="text-xs font-semibold text-ink/60 dark:text-white/50 uppercase tracking-wide mb-2">{ui.search.inNotes}</h3>
              <ul className="divide-y divide-black/[0.06] dark:divide-white/10 rounded-2xl border border-black/[0.08] dark:border-white/10 bg-white dark:bg-white/[0.03]">
                {searchResults.notes.map((m) => (
                  <li key={m.id}>
                    <Link
                      href={m.source === 'notebook' ? `/dashboard/workspace/notebook/${m.notebookId}?page=${m.pageId}` : `/dashboard/workspace/document/${m.documentId}?page=${m.page}`}
                      className="flex items-start gap-3 px-4 py-3 hover:bg-ink/[0.03] dark:hover:bg-white/[0.04]"
                    >
                      <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${m.kind === 'highlight' ? 'bg-[#FFE066]/40 text-ink/70' : 'bg-[#7C83FF]/10 text-[#7C83FF]'}`}>
                        {m.kind === 'highlight' ? <Highlighter size={14} /> : m.kind === 'ink' ? <PenLine size={14} /> : <StickyNote size={14} />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm text-ink dark:text-white">
                          <Highlight text={m.snippet} query={searchQuery.trim()} />
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-ink/55 dark:text-white/45">
                          {m.source === 'notebook' ? <BookOpen size={11} className="mr-1 inline" /> : <FileText size={11} className="mr-1 inline" />}
                          {m.name} · {ui.search.pageN.replace('{n}', String(m.page))}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="mt-4 text-xs text-ink/45 dark:text-white/35">{ui.search.notesHint}</p>
        </section>
      ) : (
        <div className="space-y-10">
          {continueDoc && (
            <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
              <h2 className="text-sm font-semibold text-ink/60 dark:text-white/50 uppercase tracking-wide mb-3">
                {ui.home.continueReading}
              </h2>
              <Link
                href={`/dashboard/workspace/document/${continueDoc.id}`}
                className="rounded-[28px] border border-[#7C83FF]/20 bg-gradient-to-br from-[#7C83FF]/[0.06] to-[#A78BFA]/[0.06] p-4 sm:p-6 flex items-center gap-4 sm:gap-5 hover:border-black/15 dark:hover:border-white/20 transition-colors"
              >
                <span className="flex h-12 w-12 sm:h-14 sm:w-14 shrink-0 items-center justify-center rounded-2xl bg-white dark:bg-white/10 text-[#7C83FF] shadow-soft">
                  <FileText size={22} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-base font-semibold text-ink dark:text-white truncate">{continueDoc.name}</p>
                  <p className="text-xs text-ink/60 dark:text-white/50 mt-1">
                    {continueDoc.page_count
                      ? `${ui.reader.page} ${continueDoc.last_page} ${ui.reader.of} ${continueDoc.page_count}`
                      : ui.item.lastOpened}
                  </p>
                </div>
                <span className="shrink-0 rounded-full px-4 py-2 text-xs font-semibold bg-ink text-white shadow-[0_10px_30px_-12px_rgba(15,23,42,0.55)] hover:bg-ink/90 dark:bg-white dark:text-ink dark:shadow-[0_10px_30px_-10px_rgba(255,255,255,0.25)] dark:hover:bg-white/90"  aria-hidden>
                  {ui.item.open}
                </span>
              </Link>
            </motion.section>
          )}

          {folders.length === 0 && documents.length === 0 && notebooks.length === 0 ? (
            <EmptyState icon={FolderOpen} title={ui.home.empty} />
          ) : (
            <>
              {/* FOLDERS-FIRST DESIGN (Student Experience audit PART 10):
                  folders used to be interleaved in the same grid as
                  notebooks/documents under one "Folders" heading — visually
                  a folder read as "just another file" with a slightly
                  different icon. Split into two clearly separate, clearly
                  labeled sections so a folder is immediately recognizable as
                  a CONTAINER, never confused with the files inside it. */}
              {folders.length > 0 && (
                <section>
                  <h2 className="text-sm font-semibold text-ink/60 dark:text-white/50 uppercase tracking-wide mb-3">
                    {ui.folder.folders}
                  </h2>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-4">
                    {folders.map((f) => (
                      <FolderCard
                        key={f.id}
                        folder={f}
                        onOpen={() => router.push(`/dashboard/workspace/folder/${f.id}`)}
                        onRename={(name) => renameFolder(f, name)}
                        onToggleStar={() => toggleFolderStar(f)}
                        onDelete={() => deleteFolder(f)}
                        onColorChange={(color) => changeFolderColor(f, color)}
                      />
                    ))}
                  </div>
                </section>
              )}

              {(notebooks.length > 0 || documents.length > 0) && (
                <section>
                  <h2 className="text-sm font-semibold text-ink/60 dark:text-white/50 uppercase tracking-wide mb-3">
                    {ui.folder.documents}
                  </h2>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-4">
                    {notebooks.map((nb) => (
                      <NotebookCard
                        key={nb.id}
                        notebook={nb}
                        onOpen={() => router.push(`/dashboard/workspace/notebook/${nb.id}`)}
                        onRename={(name) => renameNotebook(nb, name)}
                        onToggleStar={() => toggleNotebookStar(nb)}
                        onDelete={() => deleteNotebook(nb)}
                      />
                    ))}
                    {documents.map((d) => (
                      <DocumentCard
                        key={d.id}
                        document={d}
                        onOpen={() => router.push(`/dashboard/workspace/document/${d.id}`)}
                        onRename={(name) => renameDocument(d, name)}
                        onToggleStar={() => toggleDocumentStar(d)}
                        onDelete={() => deleteDocument(d)}
                        onDownload={() => downloadDocument(d)}
                      />
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}
    </WorkspaceShell>
  )
}

type NoteMatch =
  | { kind: 'note' | 'highlight' | 'ink'; id: string; snippet: string; source: 'notebook'; notebookId: string; name: string; pageId: string; page: number }
  | { kind: 'note' | 'highlight'; id: string; snippet: string; source: 'document'; documentId: string; name: string; page: number }

/** `text` with the parts matching `query` (case and accents ignored) in bold. */
function Highlight({ text, query }: { text: string; query: string }) {
  const q = foldText(query)
  if (!q) return <>{text}</>
  const folded = foldText(text)
  const parts: Array<{ s: string; hit: boolean }> = []
  let i = 0
  for (let at = folded.indexOf(q); at >= 0 && q.length > 0; at = folded.indexOf(q, i)) {
    if (at > i) parts.push({ s: text.slice(i, at), hit: false })
    parts.push({ s: text.slice(at, at + q.length), hit: true })
    i = at + q.length
  }
  if (i < text.length) parts.push({ s: text.slice(i), hit: false })
  return (
    <>
      {parts.map((p, k) =>
        p.hit ? (
          <mark key={k} className="rounded bg-[#FFE066]/60 px-0.5 text-inherit dark:bg-[#FFE066]/30">
            {p.s}
          </mark>
        ) : (
          <span key={k}>{p.s}</span>
        )
      )}
    </>
  )
}

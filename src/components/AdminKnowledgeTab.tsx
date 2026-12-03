'use client'

import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  AlertCircle,
  BookOpen,
  Calendar,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FileCheck2,
  Loader2,
  Newspaper,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import {
  adminDeleteKnowledgeArticle,
  adminSaveKnowledgeArticle,
  adminToggleKnowledgeArticleStatus,
  fetchAdminKnowledgeArticles,
  formatKnowledgeDate,
  KNOWLEDGE_PILLAR_LIST,
  KNOWLEDGE_PILLARS,
  slugifyKnowledgeTitle,
} from '../lib/knowledgeDesk'
import type {
  KnowledgeArticleRecord,
  KnowledgeArticleStatus,
  KnowledgePillar,
} from '../types/database'

interface SectionDraft {
  heading: string
  body: string
  stepsText: string
  callout: string
}

interface EditorDraft {
  id?: string
  title: string
  slug: string
  slugTouched: boolean
  pillar: KnowledgePillar
  subtopic_tag: string
  summary: string
  source_authority: string
  read_time_minutes: string
  status: KnowledgeArticleStatus
  published_date: string // YYYY-MM-DD
  sections: SectionDraft[]
  checklistText: string
}

function todayDateInput(): string {
  return new Date().toISOString().slice(0, 10)
}

function createEmptyDraft(pillar: KnowledgePillar = 'madini_licensing'): EditorDraft {
  const meta = KNOWLEDGE_PILLARS[pillar]
  return {
    title: '',
    slug: '',
    slugTouched: false,
    pillar,
    subtopic_tag: meta.defaultSubtopic,
    summary: '',
    source_authority: meta.defaultAuthority,
    read_time_minutes: pillar === 'sector_news' ? '4' : '6',
    status: 'published',
    published_date: todayDateInput(),
    sections: [
      {
        heading: pillar === 'sector_news' ? 'Key Sector Update' : '1. Overview & Statutory Context',
        body: '',
        stepsText: '',
        callout:
          'Advisory Notice: Statutory fees, royalty benchmarks, and circulars are governed by official Government Notices. Always confirm live schedules on portal.madini.go.tz.',
      },
    ],
    checklistText: '',
  }
}

function draftFromArticle(article: KnowledgeArticleRecord): EditorDraft {
  const dateSource = article.published_at || article.updated_at
  const parsedDate =
    dateSource && Number.isFinite(Date.parse(dateSource))
      ? new Date(dateSource).toISOString().slice(0, 10)
      : todayDateInput()

  return {
    id: article.id,
    title: article.title,
    slug: article.slug,
    slugTouched: true,
    pillar: article.pillar,
    subtopic_tag: article.subtopic_tag,
    summary: article.summary,
    source_authority: article.source_authority,
    read_time_minutes: String(article.read_time_minutes || 5),
    status: article.status,
    published_date: parsedDate,
    sections:
      article.content_sections.length > 0
        ? article.content_sections.map((s) => ({
            heading: s.heading,
            body: s.body,
            stepsText: (s.steps ?? []).join('\n'),
            callout: s.callout ?? '',
          }))
        : [
            {
              heading: 'Overview',
              body: '',
              stepsText: '',
              callout: '',
            },
          ],
    checklistText: article.checklist.join('\n'),
  }
}

export interface AdminKnowledgeTabProps {
  onFeedback: (fb: { type: 'success' | 'error'; message: string }) => void
}

/**
 * Admin Dashboard Four-Pillar Knowledge & News Desk Publisher.
 * Strictly isolated from background live market/FX ticks (`React.memo`).
 */
const AdminKnowledgeTab = memo(function AdminKnowledgeTab({
  onFeedback,
}: AdminKnowledgeTabProps) {
  const [articles, setArticles] = useState<KnowledgeArticleRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [pillarFilter, setPillarFilter] = useState<'all' | KnowledgePillar>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | KnowledgeArticleStatus>('all')
  const [search, setSearch] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [editor, setEditor] = useState<EditorDraft | null>(null)
  const [editorError, setEditorError] = useState<string | null>(null)

  const loadArticles = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const res = await fetchAdminKnowledgeArticles()
      if (res.error) {
        setLoadError(res.error)
      }
      setArticles(res.articles)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadArticles()
  }, [loadArticles])

  const countsByPillar = useMemo(() => {
    const counts: Record<KnowledgePillar, number> = {
      madini_licensing: 0,
      compliance_trade: 0,
      mining_education: 0,
      sector_news: 0,
    }
    for (const a of articles) {
      counts[a.pillar] += 1
    }
    return counts
  }, [articles])

  const filteredArticles = useMemo(() => {
    const q = search.trim().toLowerCase()
    return articles.filter((a) => {
      if (pillarFilter !== 'all' && a.pillar !== pillarFilter) return false
      if (statusFilter !== 'all' && a.status !== statusFilter) return false
      if (!q) return true
      return (
        a.title.toLowerCase().includes(q) ||
        a.slug.toLowerCase().includes(q) ||
        a.subtopic_tag.toLowerCase().includes(q) ||
        a.source_authority.toLowerCase().includes(q) ||
        a.summary.toLowerCase().includes(q)
      )
    })
  }, [articles, pillarFilter, statusFilter, search])

  const handleOpenNew = (defaultPillar: KnowledgePillar = 'madini_licensing') => {
    setEditorError(null)
    setEditor(createEmptyDraft(defaultPillar))
  }

  const handleOpenEdit = (article: KnowledgeArticleRecord) => {
    setEditorError(null)
    setEditor(draftFromArticle(article))
  }

  const handlePillarChangeInEditor = (nextPillar: KnowledgePillar) => {
    setEditor((prev) => {
      if (!prev) return prev
      const prevMeta = KNOWLEDGE_PILLARS[prev.pillar]
      const nextMeta = KNOWLEDGE_PILLARS[nextPillar]
      return {
        ...prev,
        pillar: nextPillar,
        subtopic_tag:
          !prev.id && prev.subtopic_tag === prevMeta.defaultSubtopic
            ? nextMeta.defaultSubtopic
            : prev.subtopic_tag,
        source_authority:
          !prev.id && prev.source_authority === prevMeta.defaultAuthority
            ? nextMeta.defaultAuthority
            : prev.source_authority,
      }
    })
  }

  const handleSaveEditor = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editor) return
    setEditorError(null)

    const parsedSections = editor.sections
      .map((s) => ({
        heading: s.heading.trim(),
        body: s.body.trim(),
        steps: s.stepsText
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean),
        callout: s.callout.trim() || undefined,
      }))
      .filter((s) => s.heading || s.body)

    const checklist = editor.checklistText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)

    const publishedIso = editor.published_date
      ? `${editor.published_date}T09:00:00.000Z`
      : null

    setSaving(true)
    try {
      const res = await adminSaveKnowledgeArticle({
        id: editor.id,
        slug: editor.slug,
        title: editor.title,
        pillar: editor.pillar,
        subtopic_tag: editor.subtopic_tag,
        summary: editor.summary,
        content_sections: parsedSections,
        checklist,
        source_authority: editor.source_authority,
        read_time_minutes: Number(editor.read_time_minutes) || 5,
        status: editor.status,
        published_at: publishedIso,
      })

      if (res.error || !res.article) {
        setEditorError(res.error || 'Could not save knowledge article.')
        return
      }

      onFeedback({
        type: 'success',
        message: editor.id
          ? `Updated "${res.article.title}" (${res.article.status === 'published' ? 'Published' : 'Draft'}).`
          : `Created "${res.article.title}" in ${KNOWLEDGE_PILLARS[res.article.pillar].label}.`,
      })
      setEditor(null)
      await loadArticles()
    } finally {
      setSaving(false)
    }
  }

  const handleToggleStatus = async (article: KnowledgeArticleRecord) => {
    const nextStatus: KnowledgeArticleStatus =
      article.status === 'published' ? 'draft' : 'published'
    setBusyId(article.id)
    try {
      const res = await adminToggleKnowledgeArticleStatus(
        article.id,
        nextStatus,
        article.published_at,
      )
      if (res.error) {
        onFeedback({ type: 'error', message: res.error })
        return
      }
      onFeedback({
        type: 'success',
        message: `"${article.title}" is now ${nextStatus === 'published' ? 'Published (Live on /knowledge)' : 'Draft (Hidden from public)'}.`,
      })
      await loadArticles()
    } finally {
      setBusyId(null)
    }
  }

  const handleDelete = async (article: KnowledgeArticleRecord) => {
    if (
      !window.confirm(
        `Permanently delete "${article.title}" from the Knowledge & News Desk?`,
      )
    ) {
      return
    }
    setBusyId(article.id)
    try {
      const res = await adminDeleteKnowledgeArticle(article.id)
      if (!res.ok) {
        onFeedback({
          type: 'error',
          message: res.error || 'Unable to delete article.',
        })
        return
      }
      onFeedback({
        type: 'success',
        message: `Deleted "${article.title}".`,
      })
      if (editor?.id === article.id) {
        setEditor(null)
      }
      await loadArticles()
    } finally {
      setBusyId(null)
    }
  }

  return (
    <section className="space-y-6 rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-5 text-[#1C1917] sm:p-7">
      {/* Header Row */}
      <div className="flex flex-col justify-between gap-4 border-b border-[#E6DFD3] pb-5 lg:flex-row lg:items-end">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#B85D19]">
            <BookOpen size={13} />
            <span>Four-Pillar Editorial Publisher</span>
          </p>
          <h2 className="mt-1 font-display text-2xl font-medium text-[#1C1917] sm:text-3xl">
            Knowledge &amp; News Desk ({articles.length})
          </h2>
          <p className="mt-1 text-xs text-[#57534E] sm:text-sm">
            Create, edit, publish, or unpublish evergreen statutory guides, education directories,
            and dated Sector News &amp; Notices directly on{' '}
            <Link to="/knowledge" className="font-semibold text-[#B85D19] underline">
              /knowledge
            </Link>
            .
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadArticles()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-2 text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19]"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => handleOpenNew('sector_news')}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#B85D19]/40 bg-[#FDF6EE] px-3.5 py-2 text-xs font-semibold text-[#9A470E] transition hover:bg-[#B85D19] hover:text-[#FAF8F5]"
          >
            <Newspaper size={14} />
            <span>New Sector Notice</span>
          </button>
          <button
            type="button"
            onClick={() =>
              handleOpenNew(
                pillarFilter !== 'all' ? pillarFilter : 'madini_licensing',
              )
            }
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#B85D19] px-4 py-2 text-xs font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12]"
          >
            <Plus size={14} />
            <span>New Knowledge Brief</span>
          </button>
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-[#E5B4B4] bg-[#FEE2E2] p-4 text-xs text-[#7F1D1D]"
        >
          <AlertCircle size={15} className="mt-0.5 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {/* Pillar-Aware Editor Form */}
      {editor && (
        <form
          onSubmit={handleSaveEditor}
          className="space-y-5 rounded-2xl border border-[#B85D19]/40 bg-[#F3EFE6] p-5 sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD4C4] pb-3.5">
            <div>
              <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#B85D19]">
                {editor.id ? 'Edit Published / Draft Entry' : 'Compose New Knowledge Entry'}
              </span>
              <h3 className="mt-0.5 font-display text-xl font-medium text-[#1C1917]">
                {KNOWLEDGE_PILLARS[editor.pillar].label}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditor(null)
                setEditorError(null)
              }}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#DDD4C4] bg-white px-3 py-1.5 text-xs font-semibold text-[#57534E] hover:text-[#1C1917]"
            >
              <X size={14} />
              <span>Close Editor</span>
            </button>
          </div>

          {editorError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[#E5B4B4] bg-[#FEE2E2] px-3.5 py-2.5 text-xs text-[#7F1D1D]"
            >
              <AlertCircle size={14} className="mt-0.5 shrink-0" />
              <span>{editorError}</span>
            </div>
          )}

          {/* Row 1: Pillar, Status, Date, Read Time */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                Pillar *
              </label>
              <select
                value={editor.pillar}
                onChange={(e) =>
                  handlePillarChangeInEditor(e.target.value as KnowledgePillar)
                }
                className="min-h-[42px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
              >
                {KNOWLEDGE_PILLAR_LIST.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                Visibility Status *
              </label>
              <select
                value={editor.status}
                onChange={(e) =>
                  setEditor((prev) =>
                    prev
                      ? {
                          ...prev,
                          status: e.target.value as KnowledgeArticleStatus,
                        }
                      : prev,
                  )
                }
                className="min-h-[42px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
              >
                <option value="published">Published (Live on /knowledge)</option>
                <option value="draft">Draft (Admin Only)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                {editor.pillar === 'sector_news'
                  ? 'Notice Publish Date *'
                  : 'Verified / Publish Date'}
              </label>
              <input
                type="date"
                value={editor.published_date}
                onChange={(e) =>
                  setEditor((prev) =>
                    prev ? { ...prev, published_date: e.target.value } : prev,
                  )
                }
                className="min-h-[42px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 font-mono text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                Read Time (Minutes)
              </label>
              <input
                type="number"
                min={1}
                max={60}
                value={editor.read_time_minutes}
                onChange={(e) =>
                  setEditor((prev) =>
                    prev ? { ...prev, read_time_minutes: e.target.value } : prev,
                  )
                }
                className="min-h-[42px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 font-mono text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none tabular-nums"
              />
            </div>
          </div>

          {/* Row 2: Title & URL Slug */}
          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <label className="mb-1 block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                Headline / Guide Title *
              </label>
              <input
                type="text"
                required
                maxLength={220}
                value={editor.title}
                onChange={(e) => {
                  const nextTitle = e.target.value
                  setEditor((prev) =>
                    prev
                      ? {
                          ...prev,
                          title: nextTitle,
                          slug: prev.slugTouched
                            ? prev.slug
                            : slugifyKnowledgeTitle(nextTitle),
                        }
                      : prev,
                  )
                }}
                placeholder="e.g. Updating Annual Rent & Renewal Filings on portal.madini.go.tz"
                className="min-h-[42px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-2 text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                URL Slug (/knowledge/[slug]) *
              </label>
              <input
                type="text"
                required
                maxLength={140}
                value={editor.slug}
                onChange={(e) =>
                  setEditor((prev) =>
                    prev
                      ? {
                          ...prev,
                          slug: slugifyKnowledgeTitle(e.target.value),
                          slugTouched: true,
                        }
                      : prev,
                  )
                }
                placeholder="url-friendly-slug"
                className="min-h-[42px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-2 font-mono text-xs text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
              />
            </div>
          </div>

          {/* Row 3: Subtopic Tag & Source Authority */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                Subtopic Tag *
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={editor.subtopic_tag}
                onChange={(e) =>
                  setEditor((prev) =>
                    prev ? { ...prev, subtopic_tag: e.target.value } : prev,
                  )
                }
                placeholder="e.g. Online Cadastre Guide, Commission Notice"
                className="min-h-[42px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-2 text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                Source / Issuing Authority *
              </label>
              <input
                type="text"
                required
                maxLength={160}
                value={editor.source_authority}
                onChange={(e) =>
                  setEditor((prev) =>
                    prev ? { ...prev, source_authority: e.target.value } : prev,
                  )
                }
                placeholder="e.g. Tume ya Madini (Tanzania Mining Commission)"
                className="min-h-[42px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-2 text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
              />
            </div>
          </div>

          {/* Row 4: Summary */}
          <div>
            <label className="mb-1 block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
              Executive Summary (Card &amp; Reader Lede) *
            </label>
            <textarea
              rows={2}
              required
              maxLength={600}
              value={editor.summary}
              onChange={(e) =>
                setEditor((prev) =>
                  prev ? { ...prev, summary: e.target.value } : prev,
                )
              }
              placeholder="Concise 1–2 sentence overview of what miners, investors, or learners will get from this brief..."
              className="w-full rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-2.5 text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
            />
          </div>

          {/* Row 5: Structured Content Sections */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#1C1917]">
                Structured Content Sections ({editor.sections.length})
              </span>
              <button
                type="button"
                onClick={() =>
                  setEditor((prev) =>
                    prev
                      ? {
                          ...prev,
                          sections: [
                            ...prev.sections,
                            {
                              heading: `${prev.sections.length + 1}. Section Heading`,
                              body: '',
                              stepsText: '',
                              callout: '',
                            },
                          ],
                        }
                      : prev,
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-[#B85D19]/40 bg-white px-3 py-1.5 text-xs font-semibold text-[#B85D19] hover:bg-[#FDF6EE]"
              >
                <Plus size={13} />
                <span>Add Section</span>
              </button>
            </div>

            {editor.sections.map((sec, idx) => (
              <div
                key={`sec-${idx}`}
                className="space-y-3 rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#B85D19]">
                    Section {idx + 1}
                  </span>
                  {editor.sections.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setEditor((prev) =>
                          prev
                            ? {
                                ...prev,
                                sections: prev.sections.filter((_, i) => i !== idx),
                              }
                            : prev,
                        )
                      }
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#7F1D1D] hover:underline"
                    >
                      <Trash2 size={12} />
                      <span>Remove</span>
                    </button>
                  )}
                </div>

                <input
                  type="text"
                  value={sec.heading}
                  onChange={(e) => {
                    const val = e.target.value
                    setEditor((prev) =>
                      prev
                        ? {
                            ...prev,
                            sections: prev.sections.map((s, i) =>
                              i === idx ? { ...s, heading: val } : s,
                            ),
                          }
                        : prev,
                    )
                  }}
                  placeholder="Section heading"
                  className="min-h-[40px] w-full rounded-lg border border-[#DDD4C4] bg-white px-3 py-2 text-sm font-semibold text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
                />

                <textarea
                  rows={3}
                  value={sec.body}
                  onChange={(e) => {
                    const val = e.target.value
                    setEditor((prev) =>
                      prev
                        ? {
                            ...prev,
                            sections: prev.sections.map((s, i) =>
                              i === idx ? { ...s, body: val } : s,
                            ),
                          }
                        : prev,
                    )
                  }}
                  placeholder="Main section prose..."
                  className="w-full rounded-lg border border-[#DDD4C4] bg-white px-3 py-2 text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
                />

                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-[#57534E]">
                      Numbered Steps / Bullet Lines (1 per line, optional)
                    </label>
                    <textarea
                      rows={3}
                      value={sec.stepsText}
                      onChange={(e) => {
                        const val = e.target.value
                        setEditor((prev) =>
                          prev
                            ? {
                                ...prev,
                                sections: prev.sections.map((s, i) =>
                                  i === idx ? { ...s, stepsText: val } : s,
                                ),
                              }
                            : prev,
                        )
                      }}
                      placeholder={'Step 1...\nStep 2...\nStep 3...'}
                      className="w-full rounded-lg border border-[#DDD4C4] bg-white px-3 py-2 text-xs text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-[#57534E]">
                      Advisory Callout Box (Optional)
                    </label>
                    <textarea
                      rows={3}
                      value={sec.callout}
                      onChange={(e) => {
                        const val = e.target.value
                        setEditor((prev) =>
                          prev
                            ? {
                                ...prev,
                                sections: prev.sections.map((s, i) =>
                                  i === idx ? { ...s, callout: val } : s,
                                ),
                              }
                            : prev,
                        )
                      }}
                      placeholder="Optional statutory disclaimer or deadline reminder..."
                      className="w-full rounded-lg border border-[#DDD4C4] bg-white px-3 py-2 text-xs text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Row 6: Key Checklist & Requirements */}
          <div>
            <label className="mb-1 block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
              Key Checklist &amp; Requirements (1 item per line)
            </label>
            <textarea
              rows={4}
              value={editor.checklistText}
              onChange={(e) =>
                setEditor((prev) =>
                  prev ? { ...prev, checklistText: e.target.value } : prev,
                )
              }
              placeholder={
                'Active portal.madini.go.tz account\nValid TRA Tax Clearance Certificate\nGePG payment receipt retained'
              }
              className="w-full rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-2.5 text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#DDD4C4] pt-4">
            <button
              type="button"
              onClick={() => {
                setEditor(null)
                setEditorError(null)
              }}
              className="min-h-[42px] rounded-xl border border-[#DDD4C4] bg-white px-4 py-2 text-xs font-semibold text-[#1C1917] hover:border-[#1C1917]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#B85D19] px-5 py-2 text-xs font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12] disabled:opacity-60"
            >
              {saving ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <CheckCircle2 size={14} />
              )}
              <span>
                {saving
                  ? 'Saving...'
                  : editor.id
                    ? 'Save Changes'
                    : editor.status === 'published'
                      ? 'Publish to Knowledge Desk'
                      : 'Save as Draft'}
              </span>
            </button>
          </div>
        </form>
      )}

      {/* Pillar & Status Filter Controls */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPillarFilter('all')}
            className={`min-h-[36px] rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              pillarFilter === 'all'
                ? 'border-[#1C1917] bg-[#1C1917] text-[#FAF8F5]'
                : 'border-[#DDD4C4] bg-white text-[#57534E] hover:border-[#B85D19] hover:text-[#1C1917]'
            }`}
          >
            All Pillars ({articles.length})
          </button>
          {KNOWLEDGE_PILLAR_LIST.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPillarFilter(p.id)}
              className={`min-h-[36px] rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                pillarFilter === p.id
                  ? 'border-[#B85D19] bg-[#B85D19] text-[#FAF8F5]'
                  : 'border-[#DDD4C4] bg-white text-[#57534E] hover:border-[#B85D19] hover:text-[#1C1917]'
              }`}
            >
              {p.shortLabel} ({countsByPillar[p.id]})
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'all' | KnowledgeArticleStatus)
            }
            aria-label="Filter knowledge articles by status"
            className="min-h-[38px] rounded-xl border border-[#DDD4C4] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
          >
            <option value="all">All Statuses</option>
            <option value="published">Published</option>
            <option value="draft">Draft</option>
          </select>

          <div className="relative min-w-[200px] flex-1 sm:flex-initial">
            <Search
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#57534E]"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, slug, authority..."
              className="min-h-[38px] w-full rounded-xl border border-[#DDD4C4] bg-white pl-9 pr-3 text-xs text-[#1C1917] placeholder-[#8C857B] focus:border-[#B85D19] focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Articles Table / Editorial Cards */}
      {loading ? (
        <div className="py-12 text-center text-sm text-[#57534E]">
          Loading Knowledge &amp; News Desk entries...
        </div>
      ) : filteredArticles.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#D6CEC0] bg-[#F3EFE6]/60 px-6 py-12 text-center">
          <BookOpen size={26} className="mx-auto text-[#B85D19]" />
          <p className="mt-2 font-display text-lg text-[#1C1917]">
            No knowledge entries match this filter
          </p>
          <p className="mt-1 text-xs text-[#57534E]">
            Create a new guide or sector notice above, or switch pillar/status filters.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredArticles.map((article) => {
            const meta = KNOWLEDGE_PILLARS[article.pillar]
            const isPublished = article.status === 'published'
            const dateLabel = formatKnowledgeDate(
              meta.isDatedNews
                ? article.published_at || article.updated_at
                : article.updated_at || article.published_at,
            )

            return (
              <article
                key={article.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-[#DDD4C4] bg-white p-4 transition hover:border-[#B85D19]/60 lg:flex-row lg:items-center"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${
                        isPublished
                          ? 'border-[#B7D7C4] bg-[#E7F3EC] text-[#14532D]'
                          : 'border-[#E6C57A] bg-[#FEF3C7] text-[#78350F]'
                      }`}
                    >
                      {isPublished ? 'Published' : 'Draft'}
                    </span>
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${meta.badgeClasses}`}
                    >
                      {meta.label}
                    </span>
                    <span className="font-mono text-[10.5px] text-[#57534E]">
                      {article.subtopic_tag}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono text-[10.5px] text-[#57534E] tabular-nums">
                      {meta.isDatedNews ? (
                        <Calendar size={11} className="text-[#B85D19]" />
                      ) : (
                        <FileCheck2 size={11} className="text-[#B85D19]" />
                      )}
                      {meta.isDatedNews ? `Published ${dateLabel}` : `Verified ${dateLabel}`}
                    </span>
                  </div>

                  <h3 className="font-display break-words text-lg font-medium text-[#1C1917]">
                    {article.title}
                  </h3>
                  <p className="line-clamp-2 text-xs leading-relaxed text-[#57534E]">
                    {article.summary}
                  </p>
                  <p className="font-mono text-[10.5px] text-[#57534E]">
                    /knowledge/{article.slug} · {article.source_authority} ·{' '}
                    {article.content_sections.length} section(s) ·{' '}
                    {article.checklist.length} checklist item(s)
                  </p>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {isPublished && (
                    <Link
                      to="/knowledge/$slug"
                      params={{ slug: article.slug }}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#DDD4C4] bg-[#FAF8F5] px-3 py-1.5 text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19]"
                    >
                      <span>View</span>
                      <ExternalLink size={12} />
                    </Link>
                  )}
                  <button
                    type="button"
                    disabled={busyId === article.id}
                    onClick={() => handleOpenEdit(article)}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#DDD4C4] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19] disabled:opacity-50"
                  >
                    <Edit3 size={12} />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyId === article.id}
                    onClick={() => void handleToggleStatus(article)}
                    className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                      isPublished
                        ? 'border-[#E6C57A] bg-[#FEF3C7] text-[#78350F] hover:bg-[#FDE68A]'
                        : 'border-[#B7D7C4] bg-[#E7F3EC] text-[#14532D] hover:bg-[#D1EADF]'
                    }`}
                  >
                    {isPublished ? <EyeOff size={12} /> : <Eye size={12} />}
                    <span>{isPublished ? 'Unpublish' : 'Publish'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyId === article.id}
                    onClick={() => void handleDelete(article)}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#E5B4B4] bg-[#FEE2E2] px-3 py-1.5 text-xs font-semibold text-[#7F1D1D] transition hover:bg-[#FCA5A5] disabled:opacity-50"
                  >
                    <Trash2 size={12} />
                    <span>Delete</span>
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
})

export default AdminKnowledgeTab

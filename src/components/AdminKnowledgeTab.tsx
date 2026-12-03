'use client'

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  AlertCircle,
  Bold,
  BookOpen,
  Calendar,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FileCheck2,
  Globe,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Loader2,
  Newspaper,
  Paperclip,
  Plus,
  Quote,
  RefreshCw,
  Search,
  Table2,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import KnowledgeRichBody from './KnowledgeRichBody'
import { LANGUAGES, useActiveLanguage, type LanguageCode } from '../i18n'
import {
  adminDeleteKnowledgeArticle,
  adminSaveKnowledgeArticle,
  adminToggleKnowledgeArticleStatus,
  deleteKnowledgeMediaObject,
  fetchAdminKnowledgeArticles,
  formatKnowledgeDate,
  formatKnowledgeFileSize,
  getKnowledgeFormatMeta,
  getLocalizedPillarMeta,
  KNOWLEDGE_PILLAR_ORDER,
  KNOWLEDGE_PILLARS,
  resolveLocalizedArticle,
  sectionsToMarkdown,
  slugifyKnowledgeTitle,
  uploadKnowledgeAttachment,
  uploadKnowledgeImage,
} from '../lib/knowledgeDesk'
import type {
  KnowledgeArticleRecord,
  KnowledgeArticleStatus,
  KnowledgeAttachmentRecord,
  KnowledgeLocaleTranslation,
  KnowledgePillar,
} from '../types/database'

interface LocaleFieldsDraft {
  title: string
  subtopic_tag: string
  summary: string
  body_content: string
  source_authority: string
  checklistText: string
}

interface EditorDraft {
  id?: string
  slug: string
  slugTouched: boolean
  pillar: KnowledgePillar
  read_time_minutes: string
  status: KnowledgeArticleStatus
  published_date: string // YYYY-MM-DD
  cover_image_url: string | null
  cover_storage_path: string | null
  attachments: KnowledgeAttachmentRecord[]
  locales: Record<LanguageCode, LocaleFieldsDraft>
}

function todayDateInput(): string {
  return new Date().toISOString().slice(0, 10)
}

function emptyLocaleFields(): LocaleFieldsDraft {
  return {
    title: '',
    subtopic_tag: '',
    summary: '',
    body_content: '',
    source_authority: '',
    checklistText: '',
  }
}

function createEmptyDraft(pillar: KnowledgePillar = 'madini_licensing'): EditorDraft {
  const meta = KNOWLEDGE_PILLARS[pillar]
  return {
    slug: '',
    slugTouched: false,
    pillar,
    read_time_minutes: pillar === 'sector_news' ? '3' : '5',
    status: 'published',
    published_date: todayDateInput(),
    cover_image_url: null,
    cover_storage_path: null,
    attachments: [],
    locales: {
      en: {
        title: '',
        subtopic_tag: meta.defaultSubtopic,
        summary: '',
        body_content: '',
        source_authority: meta.defaultAuthority,
        checklistText: '',
      },
      sw: emptyLocaleFields(),
      es: emptyLocaleFields(),
    },
  }
}

function draftFromArticle(article: KnowledgeArticleRecord): EditorDraft {
  const dateSource = article.published_at || article.updated_at
  const parsedDate =
    dateSource && Number.isFinite(Date.parse(dateSource))
      ? new Date(dateSource).toISOString().slice(0, 10)
      : todayDateInput()

  const enBody =
    article.body_content.trim() || sectionsToMarkdown(article.content_sections)

  const buildSecondaryLocale = (code: Exclude<LanguageCode, 'en'>): LocaleFieldsDraft => {
    const tr = article.translations?.[code]
    if (!tr) return emptyLocaleFields()
    return {
      title: tr.title ?? '',
      subtopic_tag: tr.subtopic_tag ?? '',
      summary: tr.summary ?? '',
      body_content:
        tr.body_content ??
        (tr.content_sections ? sectionsToMarkdown(tr.content_sections) : ''),
      source_authority: tr.source_authority ?? '',
      checklistText: (tr.checklist ?? []).join('\n'),
    }
  }

  return {
    id: article.id,
    slug: article.slug,
    slugTouched: true,
    pillar: article.pillar,
    read_time_minutes: String(article.read_time_minutes || 5),
    status: article.status,
    published_date: parsedDate,
    cover_image_url: article.cover_image_url ?? null,
    cover_storage_path: null,
    attachments: article.attachments ?? [],
    locales: {
      en: {
        title: article.title,
        subtopic_tag: article.subtopic_tag,
        summary: article.summary,
        body_content: enBody,
        source_authority: article.source_authority,
        checklistText: article.checklist.join('\n'),
      },
      sw: buildSecondaryLocale('sw'),
      es: buildSecondaryLocale('es'),
    },
  }
}

export interface AdminKnowledgeTabProps {
  onFeedback: (fb: { type: 'success' | 'error'; message: string }) => void
}

/**
 * Flexible Freeform Multi-Language Admin Publisher for the Four-Pillar Knowledge & News Desk.
 * Supports rich Markdown toolbar, cover & inline image uploads, downloadable supporting
 * documents in `knowledge-media`, optional metadata, and EN/SW/ES language tabs.
 * Strictly isolated from background live market/FX price ticks (`useActiveLanguage()` + `React.memo`).
 */
const AdminKnowledgeTab = memo(function AdminKnowledgeTab({
  onFeedback,
}: AdminKnowledgeTabProps) {
  const uiLang = useActiveLanguage()
  const ui = useCallback(
    (en: string, sw: string, es: string) =>
      uiLang === 'sw' ? sw : uiLang === 'es' ? es : en,
    [uiLang],
  )

  const [articles, setArticles] = useState<KnowledgeArticleRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [pillarFilter, setPillarFilter] = useState<'all' | KnowledgePillar>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | KnowledgeArticleStatus>('all')
  const [search, setSearch] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [editor, setEditor] = useState<EditorDraft | null>(null)
  const [editorLang, setEditorLang] = useState<LanguageCode>('en')
  const [editorMode, setEditorMode] = useState<'write' | 'preview'>('write')
  const [editorError, setEditorError] = useState<string | null>(null)
  const [uploadingCover, setUploadingCover] = useState(false)
  const [uploadingInline, setUploadingInline] = useState(false)
  const [uploadingAttachment, setUploadingAttachment] = useState(false)

  const bodyTextareaRef = useRef<HTMLTextAreaElement | null>(null)
  const coverInputRef = useRef<HTMLInputElement | null>(null)
  const inlineImgInputRef = useRef<HTMLInputElement | null>(null)
  const attachmentInputRef = useRef<HTMLInputElement | null>(null)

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

  const localizedPillars = useMemo(
    () => KNOWLEDGE_PILLAR_ORDER.map((id) => getLocalizedPillarMeta(id, uiLang)),
    [uiLang],
  )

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
      const resolved = resolveLocalizedArticle(a, uiLang)
      return (
        resolved.title.toLowerCase().includes(q) ||
        a.title.toLowerCase().includes(q) ||
        a.slug.toLowerCase().includes(q) ||
        resolved.subtopic_tag.toLowerCase().includes(q) ||
        resolved.source_authority.toLowerCase().includes(q) ||
        resolved.summary.toLowerCase().includes(q)
      )
    })
  }, [articles, pillarFilter, statusFilter, search, uiLang])

  const handleOpenNew = (defaultPillar: KnowledgePillar = 'madini_licensing') => {
    setEditorError(null)
    setEditorLang('en')
    setEditorMode('write')
    setEditor(createEmptyDraft(defaultPillar))
  }

  const handleOpenEdit = (article: KnowledgeArticleRecord) => {
    setEditorError(null)
    setEditorLang(uiLang)
    setEditorMode('write')
    setEditor(draftFromArticle(article))
  }

  const updateLocaleField = (
    locale: LanguageCode,
    field: keyof LocaleFieldsDraft,
    value: string,
  ) => {
    setEditor((prev) => {
      if (!prev) return prev
      const nextLocale = { ...prev.locales[locale], [field]: value }
      const nextSlug =
        locale === 'en' && field === 'title' && !prev.slugTouched
          ? slugifyKnowledgeTitle(value)
          : prev.slug
      return {
        ...prev,
        slug: nextSlug,
        locales: {
          ...prev.locales,
          [locale]: nextLocale,
        },
      }
    })
  }

  const insertAtCursor = (snippet: string, wrapSelected?: [string, string]) => {
    if (!editor) return
    const ta = bodyTextareaRef.current
    const current = editor.locales[editorLang].body_content
    if (!ta) {
      updateLocaleField(
        editorLang,
        'body_content',
        current ? `${current}\n\n${snippet}` : snippet,
      )
      return
    }
    const start = ta.selectionStart ?? current.length
    const end = ta.selectionEnd ?? current.length
    const selected = current.slice(start, end)
    let inserted = snippet
    if (wrapSelected) {
      inserted = `${wrapSelected[0]}${selected || snippet}${wrapSelected[1]}`
    }
    const next = current.slice(0, start) + inserted + current.slice(end)
    updateLocaleField(editorLang, 'body_content', next)
    window.requestAnimationFrame(() => {
      ta.focus()
      const caret = start + inserted.length
      ta.setSelectionRange(caret, caret)
    })
  }

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !editor) return
    setEditorError(null)
    setUploadingCover(true)
    try {
      const res = await uploadKnowledgeImage(file, 'cover')
      if (res.error || !res.url) {
        setEditorError(res.error || 'Could not upload cover image.')
        return
      }
      setEditor((prev) =>
        prev
          ? {
              ...prev,
              cover_image_url: res.url,
              cover_storage_path: res.storagePath ?? null,
            }
          : prev,
      )
    } finally {
      setUploadingCover(false)
    }
  }

  const handleInlineImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !editor) return
    setEditorError(null)
    setUploadingInline(true)
    try {
      const res = await uploadKnowledgeImage(file, 'inline')
      if (res.error || !res.url) {
        setEditorError(res.error || 'Could not upload inline image.')
        return
      }
      // Strict privacy: never inject local filename into Markdown alt text or captions
      insertAtCursor(`\n![](${res.url})\n`)
    } finally {
      setUploadingInline(false)
    }
  }

  const handleAttachmentUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (files.length === 0 || !editor) return
    setEditorError(null)
    setUploadingAttachment(true)
    try {
      const uploaded: KnowledgeAttachmentRecord[] = []
      for (const file of files) {
        const res = await uploadKnowledgeAttachment(file)
        if (res.error || !res.attachment) {
          setEditorError(
            res.error || 'Could not upload supporting document.',
          )
          break
        }
        uploaded.push(res.attachment)
      }
      if (uploaded.length > 0) {
        setEditor((prev) =>
          prev
            ? { ...prev, attachments: [...prev.attachments, ...uploaded] }
            : prev,
        )
      }
    } finally {
      setUploadingAttachment(false)
    }
  }

  const handleRemoveAttachment = async (att: KnowledgeAttachmentRecord) => {
    setEditor((prev) =>
      prev
        ? {
            ...prev,
            attachments: prev.attachments.filter((item) => item.id !== att.id),
          }
        : prev,
    )
    if (att.storage_path) {
      await deleteKnowledgeMediaObject(att.storage_path)
    }
  }

  const handleAttachmentLabelChange = (attId: string, nextLabel: string) => {
    setEditor((prev) => {
      if (!prev) return prev
      return {
        ...prev,
        attachments: prev.attachments.map((att) => {
          if (att.id !== attId) return att
          if (editorLang === 'en') {
            return {
              ...att,
              label: nextLabel,
              labels: { ...(att.labels ?? {}), en: nextLabel },
            }
          }
          return {
            ...att,
            labels: { ...(att.labels ?? {}), [editorLang]: nextLabel },
          }
        }),
      }
    })
  }

  const handleSaveEditor = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editor) return
    setEditorError(null)

    const en = editor.locales.en
    if (en.title.trim().length < 5) {
      setEditorLang('en')
      setEditorError(
        'Primary English headline is required (at least 5 characters). Switch to the English tab to complete it.',
      )
      return
    }
    if (!en.body_content.trim()) {
      setEditorLang('en')
      setEditorError(
        'Primary English article body is required. Switch to the English tab to write content.',
      )
      return
    }

    const translations: Partial<Record<string, KnowledgeLocaleTranslation>> = {}
    for (const code of ['sw', 'es'] as const) {
      const loc = editor.locales[code]
      const checklist = loc.checklistText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
      const tr: KnowledgeLocaleTranslation = {}
      if (loc.title.trim()) tr.title = loc.title.trim()
      if (loc.subtopic_tag.trim()) tr.subtopic_tag = loc.subtopic_tag.trim()
      if (loc.summary.trim()) tr.summary = loc.summary.trim()
      if (loc.body_content.trim()) tr.body_content = loc.body_content.trim()
      if (loc.source_authority.trim()) {
        tr.source_authority = loc.source_authority.trim()
      }
      if (checklist.length > 0) tr.checklist = checklist
      if (Object.keys(tr).length > 0) {
        translations[code] = tr
      }
    }

    const enChecklist = en.checklistText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)

    const publishedIso = editor.published_date
      ? `${editor.published_date}T09:00:00.000Z`
      : null

    setSaving(true)
    try {
      const res = await adminSaveKnowledgeArticle({
        id: editor.id,
        slug: editor.slug,
        title: en.title,
        pillar: editor.pillar,
        subtopic_tag: en.subtopic_tag,
        summary: en.summary,
        body_content: en.body_content,
        cover_image_url: editor.cover_image_url,
        attachments: editor.attachments,
        checklist: enChecklist,
        translations,
        source_authority: en.source_authority,
        read_time_minutes: Number(editor.read_time_minutes) || undefined,
        status: editor.status,
        published_at: publishedIso,
      })

      if (res.error || !res.article) {
        setEditorError(res.error || 'Could not save knowledge entry.')
        return
      }

      onFeedback({
        type: 'success',
        message: editor.id
          ? `Updated "${res.article.title}" (${res.article.status === 'published' ? 'Published' : 'Draft'}).`
          : `Published "${res.article.title}" in ${KNOWLEDGE_PILLARS[res.article.pillar].label}.`,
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

  const activeLocaleDraft = editor ? editor.locales[editorLang] : null

  return (
    <section className="space-y-6 rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-5 text-[#1C1917] sm:p-7">
      {/* Header Row */}
      <div className="flex flex-col justify-between gap-4 border-b border-[#E6DFD3] pb-5 lg:flex-row lg:items-end">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#B85D19]">
            <BookOpen size={13} />
            <span>
              {ui(
                'Four-Pillar Freeform & Multi-Language Publisher',
                'Mchapishaji Huru wa Lugha Nyingi (Nguzo 4)',
                'Editor Libre y Multilingüe de Cuatro Pilares',
              )}
            </span>
          </p>
          <h2 className="mt-1 font-display text-2xl font-medium text-[#1C1917] sm:text-3xl">
            {ui(
              'Knowledge & News Desk',
              'Dawati la Maarifa na Habari',
              'Mesa de Conocimiento y Noticias',
            )}{' '}
            ({articles.length})
          </h2>
          <p className="mt-1 text-xs text-[#57534E] sm:text-sm">
            {ui(
              'Write freely in Markdown with rich formatting, cover & inline images, downloadable PDFs/DOCX/XLSX, and English/Kiswahili translations published live to',
              'Andika kwa uhuru kwa mpangilio mzuri, picha za jalada na ndani ya makala, nyaraka za PDF/DOCX/XLSX na tafsiri za Kiingereza/Kiswahili moja kwa moja kwenye',
              'Redacte libremente en Markdown con imágenes, documentos descargables PDF/DOCX/XLSX y traducciones publicadas en vivo en',
            )}{' '}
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
            <span>{ui('Refresh', 'Onyesha Upya', 'Actualizar')}</span>
          </button>
          <button
            type="button"
            onClick={() => handleOpenNew('sector_news')}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#B85D19]/40 bg-[#FDF6EE] px-3.5 py-2 text-xs font-semibold text-[#9A470E] transition hover:bg-[#B85D19] hover:text-[#FAF8F5]"
          >
            <Newspaper size={14} />
            <span>
              {ui('New Sector Notice', 'Tangazo Jipya la Sekta', 'Nuevo Aviso')}
            </span>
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
            <span>
              {ui('New Knowledge Brief', 'Mwongozo Mpya', 'Nueva Guía')}
            </span>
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

      {/* Flexible Freeform Multi-Language Editor */}
      {editor && activeLocaleDraft && (
        <form
          onSubmit={handleSaveEditor}
          className="space-y-5 rounded-2xl border border-[#B85D19]/40 bg-[#F3EFE6] p-5 sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD4C4] pb-3.5">
            <div>
              <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#B85D19]">
                {editor.id
                  ? ui('Edit Entry', 'Hariri Taarifa', 'Editar Artículo')
                  : ui('Compose Freeform Entry', 'Andika Taarifa Mpya', 'Redactar Artículo')}
              </span>
              <h3 className="mt-0.5 font-display text-xl font-medium text-[#1C1917]">
                {getLocalizedPillarMeta(editor.pillar, uiLang).label}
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
              <span>{ui('Close Editor', 'Funga', 'Cerrar')}</span>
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

          {/* Core Routing & Publication Controls (Shared across languages) */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
            <div className="lg:col-span-2">
              <label className="mb-1 block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                Pillar *
              </label>
              <select
                value={editor.pillar}
                onChange={(e) => {
                  const nextPillar = e.target.value as KnowledgePillar
                  setEditor((prev) =>
                    prev ? { ...prev, pillar: nextPillar } : prev,
                  )
                }}
                className="min-h-[42px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
              >
                {localizedPillars.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                Status *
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
                <option value="published">Published</option>
                <option value="draft">Draft</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                {editor.pillar === 'sector_news' ? 'Publish Date *' : 'Verified Date'}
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
                URL Slug *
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
                placeholder="url-slug"
                className="min-h-[42px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 font-mono text-xs text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
              />
            </div>
          </div>

          {/* Language Switcher Tabs Inside Editor */}
          <div className="rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                  <Globe size={13} className="text-[#B85D19]" />
                  <span>Content Language:</span>
                </span>
                {LANGUAGES.map((l) => {
                  const active = editorLang === l.code
                  const loc = editor.locales[l.code]
                  const hasContent = Boolean(
                    loc.title.trim() || loc.body_content.trim() || loc.summary.trim(),
                  )
                  return (
                    <button
                      key={l.code}
                      type="button"
                      onClick={() => setEditorLang(l.code)}
                      className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-3 py-1 text-xs font-semibold transition ${
                        active
                          ? 'border-[#B85D19] bg-[#B85D19] text-[#FAF8F5]'
                          : 'border-[#DDD4C4] bg-white text-[#1C1917] hover:border-[#B85D19]'
                      }`}
                    >
                      <span>
                        {l.label}
                        {l.code === 'en' ? ' (Primary)' : ''}
                      </span>
                      {hasContent && (
                        <span
                          className={`h-2 w-2 rounded-full ${
                            active ? 'bg-[#FAF8F5]' : 'bg-[#14532D]'
                          }`}
                          title="Translation populated"
                        />
                      )}
                    </button>
                  )
                })}
              </div>
              <span className="text-[11px] text-[#57534E]">
                {editorLang === 'en'
                  ? 'Primary English version (automatic fallback when another language is blank).'
                  : `Editing ${LANGUAGES.find((l) => l.code === editorLang)?.label} translation (leave any field blank to fall back to English).`}
              </span>
            </div>
          </div>

          {/* Title + Optional Metadata (Localized per active editor language tab) */}
          <div className="space-y-3.5">
            <div>
              <label className="mb-1 block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                Headline / Title ({editorLang.toUpperCase()}){editorLang === 'en' ? ' *' : ' (Optional)'}
              </label>
              <input
                type="text"
                required={editorLang === 'en'}
                maxLength={220}
                value={activeLocaleDraft.title}
                onChange={(e) =>
                  updateLocaleField(editorLang, 'title', e.target.value)
                }
                placeholder={
                  editorLang === 'sw'
                    ? 'Kichwa cha habari au mwongozo kwa Kiswahili...'
                    : 'e.g. Tume ya Madini Circular: Updated PML Renewal Schedule'
                }
                className="min-h-[44px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-2 text-sm font-medium text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
              <div>
                <label className="mb-1 block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                  Subtopic Tag (Optional)
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={activeLocaleDraft.subtopic_tag}
                  onChange={(e) =>
                    updateLocaleField(editorLang, 'subtopic_tag', e.target.value)
                  }
                  placeholder="e.g. Commission Notice, Cadastre Guide"
                  className="min-h-[40px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                  Source / Authority (Optional)
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={activeLocaleDraft.source_authority}
                  onChange={(e) =>
                    updateLocaleField(
                      editorLang,
                      'source_authority',
                      e.target.value,
                    )
                  }
                  placeholder="e.g. Tume ya Madini · Ministry of Minerals"
                  className="min-h-[40px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                  Read Time (min, auto if blank)
                </label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={editor.read_time_minutes}
                  onChange={(e) =>
                    setEditor((prev) =>
                      prev
                        ? { ...prev, read_time_minutes: e.target.value }
                        : prev,
                    )
                  }
                  className="min-h-[40px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 font-mono text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                Short Summary / Card Lede ({editorLang.toUpperCase()}, Optional)
              </label>
              <textarea
                rows={2}
                maxLength={1000}
                value={activeLocaleDraft.summary}
                onChange={(e) =>
                  updateLocaleField(editorLang, 'summary', e.target.value)
                }
                placeholder="Optional 1–2 sentence preview displayed on Knowledge Desk cards..."
                className="w-full rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-2 text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
              />
            </div>
          </div>

          {/* Freeform Rich Editorial Body Editor with Formatting Toolbar + Inline Image Upload + Preview */}
          <div className="overflow-hidden rounded-xl border border-[#DDD4C4] bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6DFD3] bg-[#FAF8F5] px-3 py-2">
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  title="Heading 2"
                  onClick={() => insertAtCursor('\n## Section Heading\n')}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-transparent px-2 text-xs font-semibold text-[#1C1917] hover:border-[#DDD4C4] hover:bg-white"
                >
                  <Heading2 size={14} />
                  <span className="hidden sm:inline">H2</span>
                </button>
                <button
                  type="button"
                  title="Heading 3"
                  onClick={() => insertAtCursor('\n### Subheading\n')}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-transparent px-2 text-xs font-semibold text-[#1C1917] hover:border-[#DDD4C4] hover:bg-white"
                >
                  <Heading3 size={14} />
                  <span className="hidden sm:inline">H3</span>
                </button>
                <button
                  type="button"
                  title="Bold"
                  onClick={() => insertAtCursor('bold text', ['**', '**'])}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-[#1C1917] hover:border-[#DDD4C4] hover:bg-white"
                >
                  <Bold size={14} />
                </button>
                <button
                  type="button"
                  title="Italic"
                  onClick={() => insertAtCursor('italic text', ['*', '*'])}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-[#1C1917] hover:border-[#DDD4C4] hover:bg-white"
                >
                  <Italic size={14} />
                </button>
                <button
                  type="button"
                  title="Bullet List"
                  onClick={() => insertAtCursor('\n- First point\n- Second point\n')}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-[#1C1917] hover:border-[#DDD4C4] hover:bg-white"
                >
                  <List size={14} />
                </button>
                <button
                  type="button"
                  title="Numbered List"
                  onClick={() => insertAtCursor('\n1. Step one\n2. Step two\n')}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-[#1C1917] hover:border-[#DDD4C4] hover:bg-white"
                >
                  <ListOrdered size={14} />
                </button>
                <button
                  type="button"
                  title="Advisory Blockquote"
                  onClick={() =>
                    insertAtCursor(
                      '\n> **Advisory Notice:** Always confirm live fees and directives on [portal.madini.go.tz](https://portal.madini.go.tz).\n',
                    )
                  }
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-[#1C1917] hover:border-[#DDD4C4] hover:bg-white"
                >
                  <Quote size={14} />
                </button>
                <button
                  type="button"
                  title="Insert Link"
                  onClick={() =>
                    insertAtCursor('[portal.madini.go.tz](https://portal.madini.go.tz)')
                  }
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-[#1C1917] hover:border-[#DDD4C4] hover:bg-white"
                >
                  <Link2 size={14} />
                </button>
                <button
                  type="button"
                  title="Insert Table"
                  onClick={() =>
                    insertAtCursor(
                      '\n| Column 1 | Column 2 |\n| --- | --- |\n| Value A | Value B |\n',
                    )
                  }
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-[#1C1917] hover:border-[#DDD4C4] hover:bg-white"
                >
                  <Table2 size={14} />
                </button>
                <input
                  ref={inlineImgInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => void handleInlineImageUpload(e)}
                  className="sr-only"
                />
                <button
                  type="button"
                  disabled={uploadingInline}
                  onClick={() => inlineImgInputRef.current?.click()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#B85D19]/35 bg-[#FDF6EE] px-2.5 text-xs font-semibold text-[#9A470E] transition hover:bg-[#B85D19] hover:text-[#FAF8F5] disabled:opacity-50"
                >
                  {uploadingInline ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <ImagePlus size={13} />
                  )}
                  <span>
                    {uploadingInline
                      ? ui('Uploading...', 'Inapakia...', 'Subiendo...')
                      : ui('Insert Image', 'Weka Picha', 'Insertar Imagen')}
                  </span>
                </button>
              </div>

              <div className="inline-flex rounded-lg border border-[#DDD4C4] bg-white p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setEditorMode('write')}
                  className={`rounded-md px-2.5 py-1 font-semibold transition ${
                    editorMode === 'write'
                      ? 'bg-[#1C1917] text-[#FAF8F5]'
                      : 'text-[#57534E] hover:text-[#1C1917]'
                  }`}
                >
                  {ui('Write', 'Andika', 'Escribir')}
                </button>
                <button
                  type="button"
                  onClick={() => setEditorMode('preview')}
                  className={`rounded-md px-2.5 py-1 font-semibold transition ${
                    editorMode === 'preview'
                      ? 'bg-[#1C1917] text-[#FAF8F5]'
                      : 'text-[#57534E] hover:text-[#1C1917]'
                  }`}
                >
                  {ui('Preview', 'Hakiki', 'Vista Previa')}
                </button>
              </div>
            </div>

            {editorMode === 'write' ? (
              <textarea
                ref={bodyTextareaRef}
                rows={12}
                value={activeLocaleDraft.body_content}
                onChange={(e) =>
                  updateLocaleField(editorLang, 'body_content', e.target.value)
                }
                placeholder={
                  editorLang === 'sw'
                    ? 'Andika maudhui kamili kwa Kiswahili ukitumia ## Vichwa, orodha, majedwali, nukuu au picha...'
                    : 'Write freely using paragraphs, ## Headings, **bold**, bullet or numbered lists, tables, > blockquotes, links, or click "Insert Image" above...'
                }
                className="w-full resize-y border-0 bg-white px-4 py-3.5 font-sans text-sm leading-relaxed text-[#1C1917] focus:outline-none"
              />
            ) : (
              <div className="min-h-[260px] bg-[#FAF8F5] p-5">
                {activeLocaleDraft.body_content.trim() ? (
                  <KnowledgeRichBody
                    bodyContent={activeLocaleDraft.body_content}
                    articleTitle={activeLocaleDraft.title}
                    lang={editorLang}
                  />
                ) : (
                  <p className="text-sm italic text-[#57534E]">
                    Nothing written yet for {editorLang.toUpperCase()}. Switch to Write mode to compose content.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Media Row: Featured Cover Image + Supporting Documents (knowledge-media) */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Cover Image Card */}
            <div className="rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#1C1917]">
                  Featured Header Image (Optional · Max 5 MB)
                </span>
                <input
                  ref={coverInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => void handleCoverUpload(e)}
                  className="sr-only"
                />
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={uploadingCover}
                    onClick={() => coverInputRef.current?.click()}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#B85D19]/40 bg-white px-3 py-1 text-xs font-semibold text-[#B85D19] hover:bg-[#FDF6EE] disabled:opacity-50"
                  >
                    {uploadingCover ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <Upload size={13} />
                    )}
                    <span>
                      {editor.cover_image_url ? 'Replace Image' : 'Upload Header Image'}
                    </span>
                  </button>
                  {editor.cover_image_url && (
                    <button
                      type="button"
                      onClick={() => {
                        const path = editor.cover_storage_path
                        setEditor((prev) =>
                          prev
                            ? {
                                ...prev,
                                cover_image_url: null,
                                cover_storage_path: null,
                              }
                            : prev,
                        )
                        if (path) void deleteKnowledgeMediaObject(path)
                      }}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#E5B4B4] bg-[#FEE2E2] px-2.5 py-1 text-xs font-semibold text-[#7F1D1D]"
                    >
                      <Trash2 size={12} />
                      <span>Remove</span>
                    </button>
                  )}
                </div>
              </div>

              {editor.cover_image_url ? (
                <div className="mt-3 aspect-[16/9] overflow-hidden rounded-lg border border-[#DDD4C4] bg-[#F3EFE6]">
                  <img
                    src={editor.cover_image_url}
                    alt={activeLocaleDraft.title || 'Featured header visual'}
                    className="h-full w-full object-cover"
                  />
                </div>
              ) : (
                <p className="mt-2 text-xs text-[#57534E]">
                  JPEG, PNG, or WebP—EXIF/device metadata are automatically stripped and stored
                  under anonymous UUID paths. If left empty, the first inline or attached image
                  is promoted to the 16:9 front header automatically.
                </p>
              )}
            </div>

            {/* Supporting Documents & Attachments Card */}
            <div className="rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#1C1917]">
                  <Paperclip size={12} className="text-[#B85D19]" />
                  <span>
                    Supporting Documents ({editor.attachments.length} · Max 15 MB each)
                  </span>
                </span>
                <input
                  ref={attachmentInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.doc,.docx,.xls,.xlsx,image/jpeg,image/png,image/webp"
                  onChange={(e) => void handleAttachmentUpload(e)}
                  className="sr-only"
                />
                <button
                  type="button"
                  disabled={uploadingAttachment}
                  onClick={() => attachmentInputRef.current?.click()}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#B85D19]/40 bg-white px-3 py-1 text-xs font-semibold text-[#B85D19] hover:bg-[#FDF6EE] disabled:opacity-50"
                >
                  {uploadingAttachment ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <Upload size={13} />
                  )}
                  <span>
                    {uploadingAttachment ? 'Uploading...' : 'Attach PDF / DOCX / XLSX'}
                  </span>
                </button>
              </div>

              {editor.attachments.length === 0 ? (
                <p className="mt-2 text-xs text-[#57534E]">
                  Upload official forms, fee schedules, templates, or visuals (PDF, DOCX, XLSX,
                  JPG, PNG, WebP). Local filenames are never stored or shown—set clean editorial
                  titles per language tab.
                </p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {editor.attachments.map((att) => {
                    const currentLabel =
                      editorLang === 'en'
                        ? att.label
                        : (att.labels?.[editorLang] ?? '')
                    const formatMeta = getKnowledgeFormatMeta(
                      att.mime_type,
                      att.file_url,
                      att.file_name,
                      uiLang,
                    )
                    const sizeText = formatKnowledgeFileSize(att.file_size_bytes)
                    return (
                      <li
                        key={att.id}
                        className="flex items-center gap-2 rounded-lg border border-[#E6DFD3] bg-white p-2"
                      >
                        <span className="inline-flex shrink-0 rounded border border-[#B85D19]/30 bg-[#FDF6EE] px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase text-[#9A470E]">
                          {formatMeta.badge}
                        </span>
                        <div className="min-w-0 flex-1">
                          <input
                            type="text"
                            value={currentLabel}
                            onChange={(e) =>
                              handleAttachmentLabelChange(att.id, e.target.value)
                            }
                            placeholder={
                              editorLang === 'en'
                                ? 'Clean editorial document title...'
                                : `Translated title (${editorLang.toUpperCase()}, fallback: ${att.label || formatMeta.formatLabel})`
                            }
                            className="w-full rounded border border-[#E6DFD3] px-2 py-1 text-xs font-medium text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
                          />
                          <p className="mt-0.5 truncate font-mono text-[10px] text-[#57534E]">
                            {formatMeta.formatLabel}
                            {sizeText ? ` · ${sizeText}` : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleRemoveAttachment(att)}
                          aria-label={`Remove ${att.label || formatMeta.formatLabel}`}
                          className="shrink-0 rounded p-1.5 text-[#7F1D1D] hover:bg-[#FEE2E2]"
                        >
                          <Trash2 size={13} />
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          </div>

          {/* Optional Key Checklist */}
          <div>
            <label className="mb-1 block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
              Key Checklist &amp; Requirements ({editorLang.toUpperCase()}, Optional — 1 item per line)
            </label>
            <textarea
              rows={3}
              value={activeLocaleDraft.checklistText}
              onChange={(e) =>
                updateLocaleField(editorLang, 'checklistText', e.target.value)
              }
              placeholder="Leave empty for short circulars/notices, or list one requirement per line..."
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
              {ui('Cancel', 'Ghairi', 'Cancelar')}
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
                  ? ui('Saving...', 'Inahifadhi...', 'Guardando...')
                  : editor.id
                    ? ui('Save Changes', 'Hifadhi Mabadiliko', 'Guardar Cambios')
                    : editor.status === 'published'
                      ? ui('Publish to Knowledge Desk', 'Chapisha kwenye Maarifa', 'Publicar en Conocimiento')
                      : ui('Save as Draft', 'Hifadhi kama Rasimu', 'Guardar Borrador')}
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
            {ui('All Pillars', 'Nguzo Zote', 'Todos los Pilares')} ({articles.length})
          </button>
          {localizedPillars.map((p) => (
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
            <option value="all">
              {ui('All Statuses', 'Hali Zote', 'Todos los Estados')}
            </option>
            <option value="published">
              {ui('Published', 'Imechapishwa', 'Publicado')}
            </option>
            <option value="draft">{ui('Draft', 'Rasimu', 'Borrador')}</option>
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
              placeholder={ui(
                'Search title, slug, authority...',
                'Tafuta kichwa, slug, mamlaka...',
                'Buscar título, slug, autoridad...',
              )}
              className="min-h-[38px] w-full rounded-xl border border-[#DDD4C4] bg-white pl-9 pr-3 text-xs text-[#1C1917] placeholder-[#8C857B] focus:border-[#B85D19] focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Articles List */}
      {loading ? (
        <div className="py-12 text-center text-sm text-[#57534E]">
          {ui(
            'Loading Knowledge & News Desk entries...',
            'Inapakia taarifa za Dawati la Maarifa...',
            'Cargando entradas...',
          )}
        </div>
      ) : filteredArticles.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#D6CEC0] bg-[#F3EFE6]/60 px-6 py-12 text-center">
          <BookOpen size={26} className="mx-auto text-[#B85D19]" />
          <p className="mt-2 font-display text-lg text-[#1C1917]">
            {ui(
              'No knowledge entries match this filter',
              'Hakuna taarifa zinazolingana na kichujio hiki',
              'Ninguna entrada coincide con este filtro',
            )}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredArticles.map((article) => {
            const meta = getLocalizedPillarMeta(article.pillar, uiLang)
            const resolved = resolveLocalizedArticle(article, uiLang)
            const isPublished = article.status === 'published'
            const hasSw = Boolean(article.translations?.sw?.title || article.translations?.sw?.body_content)
            const dateLabel = formatKnowledgeDate(
              meta.isDatedNews
                ? article.published_at || article.updated_at
                : article.updated_at || article.published_at,
              uiLang,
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
                      {isPublished
                        ? ui('Published', 'Imechapishwa', 'Publicado')
                        : ui('Draft', 'Rasimu', 'Borrador')}
                    </span>
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${meta.badgeClasses}`}
                    >
                      {meta.label}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#DDD4C4] bg-[#FAF8F5] px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase text-[#57534E]">
                      <Globe size={10} className="text-[#B85D19]" />
                      <span>EN{hasSw ? ' + SW' : ''}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono text-[10.5px] text-[#57534E] tabular-nums">
                      {meta.isDatedNews ? (
                        <Calendar size={11} className="text-[#B85D19]" />
                      ) : (
                        <FileCheck2 size={11} className="text-[#B85D19]" />
                      )}
                      {dateLabel}
                    </span>
                  </div>

                  <h3 className="font-display break-words text-lg font-medium text-[#1C1917]">
                    {resolved.title}
                  </h3>
                  {resolved.summary && (
                    <p className="line-clamp-2 text-xs leading-relaxed text-[#57534E]">
                      {resolved.summary}
                    </p>
                  )}
                  <p className="font-mono text-[10.5px] text-[#57534E]">
                    /knowledge/{article.slug}
                    {resolved.source_authority ? ` · ${resolved.source_authority}` : ''}
                    {resolved.featured_image_url ? ' · Header Image' : ''}
                    {resolved.document_attachments.length > 0
                      ? ` · ${resolved.document_attachments.length} document(s)`
                      : ''}
                  </p>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {isPublished && (
                    <Link
                      to="/knowledge/$slug"
                      params={{ slug: article.slug }}
                      search={{ from: '/admin' }}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#DDD4C4] bg-[#FAF8F5] px-3 py-1.5 text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19]"
                    >
                      <span>{ui('View', 'Tazama', 'Ver')}</span>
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
                    <span>{ui('Edit', 'Hariri', 'Editar')}</span>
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
                    <span>
                      {isPublished
                        ? ui('Unpublish', 'Fanya Rasimu', 'Despublicar')
                        : ui('Publish', 'Chapisha', 'Publicar')}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={busyId === article.id}
                    onClick={() => void handleDelete(article)}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#E5B4B4] bg-[#FEE2E2] px-3 py-1.5 text-xs font-semibold text-[#7F1D1D] transition hover:bg-[#FCA5A5] disabled:opacity-50"
                  >
                    <Trash2 size={12} />
                    <span>{ui('Delete', 'Futa', 'Eliminar')}</span>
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

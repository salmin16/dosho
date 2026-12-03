'use client'

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  AlertCircle,
  Bold,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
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
  Languages,
  Link2,
  List,
  ListOrdered,
  Loader2,
  Newspaper,
  Paperclip,
  Plus,
  Quote,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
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
import {
  autoTranslateKnowledgeEntry,
  detectKnowledgeLanguage,
} from '../lib/knowledgeTranslate'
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
  /** Single-input primary content written once by the Admin in any language. */
  primary: LocaleFieldsDraft
  /** True once the Admin modifies any primary text field or attachment label. */
  primaryDirty: boolean
  /** Optional explicit override when Admin wants to force the written source language. */
  sourceLangOverride: LanguageCode | null
  /** Stored / previewed localized versions (EN / SW / ES) for the collapsed fine-tune drawer. */
  locales: Record<LanguageCode, LocaleFieldsDraft>
  /** Locales manually edited inside the collapsed "Edit Auto-Translations" drawer. */
  manualOverrides: Partial<Record<LanguageCode, boolean>>
  /** Per-attachment primary label written by the Admin in the primary language. */
  primaryAttachmentLabels: Record<string, string>
}

const ALL_LANGS: readonly LanguageCode[] = ['en', 'sw', 'es']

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

function hasLocaleContent(loc?: LocaleFieldsDraft | null): boolean {
  if (!loc) return false
  return Boolean(loc.title.trim() || loc.body_content.trim() || loc.summary.trim())
}

function parseChecklistLines(raw: string): string[] {
  return raw
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
}

function getLangDisplayName(code: LanguageCode): string {
  return LANGUAGES.find((l) => l.code === code)?.label ?? code.toUpperCase()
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
    primary: {
      title: '',
      subtopic_tag: meta.defaultSubtopic,
      summary: '',
      body_content: '',
      source_authority: meta.defaultAuthority,
      checklistText: '',
    },
    primaryDirty: true,
    sourceLangOverride: null,
    locales: {
      en: emptyLocaleFields(),
      sw: emptyLocaleFields(),
      es: emptyLocaleFields(),
    },
    manualOverrides: {},
    primaryAttachmentLabels: {},
  }
}

function draftFromArticle(
  article: KnowledgeArticleRecord,
  preferredLang: LanguageCode,
): EditorDraft {
  const dateSource = article.published_at || article.updated_at
  const parsedDate =
    dateSource && Number.isFinite(Date.parse(dateSource))
      ? new Date(dateSource).toISOString().slice(0, 10)
      : todayDateInput()

  const enBody =
    article.body_content.trim() || sectionsToMarkdown(article.content_sections)

  const enFields: LocaleFieldsDraft = {
    title: article.title,
    subtopic_tag: article.subtopic_tag,
    summary: article.summary,
    body_content: enBody,
    source_authority: article.source_authority,
    checklistText: article.checklist.join('\n'),
  }

  const buildSecondaryLocale = (
    code: Exclude<LanguageCode, 'en'>,
  ): LocaleFieldsDraft => {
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

  const locales: Record<LanguageCode, LocaleFieldsDraft> = {
    en: enFields,
    sw: buildSecondaryLocale('sw'),
    es: buildSecondaryLocale('es'),
  }

  // Open the single-input composer prefilled in the Admin's active dashboard language if available, else English.
  const initialLang: LanguageCode =
    preferredLang !== 'en' &&
    locales[preferredLang].title.trim() &&
    locales[preferredLang].body_content.trim()
      ? preferredLang
      : 'en'

  const primaryAttachmentLabels: Record<string, string> = {}
  for (const att of article.attachments ?? []) {
    primaryAttachmentLabels[att.id] =
      initialLang === 'en'
        ? att.label
        : att.labels?.[initialLang]?.trim() || att.label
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
    primary: { ...locales[initialLang] },
    primaryDirty: false,
    sourceLangOverride: null,
    locales,
    manualOverrides: {},
    primaryAttachmentLabels,
  }
}

export interface AdminKnowledgeTabProps {
  onFeedback: (fb: { type: 'success' | 'error'; message: string }) => void
}

/**
 * Single-Input Admin Publisher with Automatic Multi-Language Conversion (EN · SW · ES)
 * for the Four-Pillar Knowledge & News Desk.
 * Admin writes once in any language; on save/publish, MineConnect detects the written language
 * and converts headline, summary, Markdown body, checklist, and attachment labels across all
 * active platform languages while keeping an optional collapsed manual override panel.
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
  const [savingPhase, setSavingPhase] = useState<'idle' | 'translating' | 'saving'>('idle')
  const [translatingPreview, setTranslatingPreview] = useState(false)
  const [editor, setEditor] = useState<EditorDraft | null>(null)
  const [editorMode, setEditorMode] = useState<'write' | 'preview'>('write')
  const [editorError, setEditorError] = useState<string | null>(null)
  const [translationNotice, setTranslationNotice] = useState<string | null>(null)
  const [showManualTranslations, setShowManualTranslations] = useState(false)
  const [overrideLang, setOverrideLang] = useState<LanguageCode>('sw')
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

  const detectedSourceLang = useMemo<LanguageCode>(() => {
    if (!editor) return 'en'
    if (editor.sourceLangOverride) return editor.sourceLangOverride
    const sample = `${editor.primary.title}\n${editor.primary.summary}\n${editor.primary.body_content}`.trim()
    if (!sample) return uiLang
    return detectKnowledgeLanguage(sample)
  }, [editor, uiLang])

  const handleOpenNew = (defaultPillar: KnowledgePillar = 'madini_licensing') => {
    setEditorError(null)
    setTranslationNotice(null)
    setEditorMode('write')
    setShowManualTranslations(false)
    setOverrideLang(uiLang === 'sw' ? 'en' : 'sw')
    setEditor(createEmptyDraft(defaultPillar))
  }

  const handleOpenEdit = (article: KnowledgeArticleRecord) => {
    setEditorError(null)
    setTranslationNotice(null)
    setEditorMode('write')
    setShowManualTranslations(false)
    setOverrideLang(uiLang === 'sw' ? 'en' : 'sw')
    setEditor(draftFromArticle(article, uiLang))
  }

  const updatePrimaryField = (field: keyof LocaleFieldsDraft, value: string) => {
    setEditor((prev) => {
      if (!prev) return prev
      const nextPrimary = { ...prev.primary, [field]: value }
      const nextSlug =
        field === 'title' && !prev.slugTouched
          ? slugifyKnowledgeTitle(value)
          : prev.slug
      return {
        ...prev,
        slug: nextSlug,
        primary: nextPrimary,
        primaryDirty: true,
      }
    })
  }

  const updateOverrideLocaleField = (
    locale: LanguageCode,
    field: keyof LocaleFieldsDraft,
    value: string,
  ) => {
    setEditor((prev) => {
      if (!prev) return prev
      return {
        ...prev,
        locales: {
          ...prev.locales,
          [locale]: {
            ...prev.locales[locale],
            [field]: value,
          },
        },
        manualOverrides: {
          ...prev.manualOverrides,
          [locale]: true,
        },
      }
    })
  }

  const handleResetLocaleOverride = (locale: LanguageCode) => {
    setEditor((prev) => {
      if (!prev) return prev
      const nextOverrides = { ...prev.manualOverrides }
      delete nextOverrides[locale]
      return {
        ...prev,
        manualOverrides: nextOverrides,
      }
    })
  }

  const insertAtCursor = (snippet: string, wrapSelected?: [string, string]) => {
    if (!editor) return
    const ta = bodyTextareaRef.current
    const current = editor.primary.body_content
    if (!ta) {
      updatePrimaryField(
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
    updatePrimaryField('body_content', next)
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
        setEditor((prev) => {
          if (!prev) return prev
          const nextPrimaryLabels = { ...prev.primaryAttachmentLabels }
          for (const att of uploaded) {
            nextPrimaryLabels[att.id] = att.label
          }
          return {
            ...prev,
            attachments: [...prev.attachments, ...uploaded],
            primaryAttachmentLabels: nextPrimaryLabels,
            primaryDirty: true,
          }
        })
      }
    } finally {
      setUploadingAttachment(false)
    }
  }

  const handleRemoveAttachment = async (att: KnowledgeAttachmentRecord) => {
    setEditor((prev) => {
      if (!prev) return prev
      const nextPrimaryLabels = { ...prev.primaryAttachmentLabels }
      delete nextPrimaryLabels[att.id]
      return {
        ...prev,
        attachments: prev.attachments.filter((item) => item.id !== att.id),
        primaryAttachmentLabels: nextPrimaryLabels,
      }
    })
    if (att.storage_path) {
      await deleteKnowledgeMediaObject(att.storage_path)
    }
  }

  const handlePrimaryAttachmentLabelChange = (
    attId: string,
    nextLabel: string,
  ) => {
    setEditor((prev) => {
      if (!prev) return prev
      return {
        ...prev,
        primaryDirty: true,
        primaryAttachmentLabels: {
          ...prev.primaryAttachmentLabels,
          [attId]: nextLabel,
        },
        attachments: prev.attachments.map((att) =>
          att.id === attId ? { ...att, label: nextLabel } : att,
        ),
      }
    })
  }

  const handleOverrideAttachmentLabelChange = (
    attId: string,
    locale: LanguageCode,
    nextLabel: string,
  ) => {
    setEditor((prev) => {
      if (!prev) return prev
      return {
        ...prev,
        manualOverrides: {
          ...prev.manualOverrides,
          [locale]: true,
        },
        attachments: prev.attachments.map((att) => {
          if (att.id !== attId) return att
          return {
            ...att,
            ...(locale === 'en' ? { label: nextLabel } : {}),
            labels: {
              ...(att.labels ?? {}),
              [locale]: nextLabel,
            },
          }
        }),
      }
    })
  }

  /**
   * Generates or refreshes auto-translations inside the collapsed fine-tuning panel
   * so the Admin can preview or polish EN / SW / ES before saving.
   */
  const handleGenerateTranslationsPreview = async () => {
    if (!editor) return
    setEditorError(null)
    setTranslationNotice(null)

    if (editor.primary.title.trim().length < 5 || !editor.primary.body_content.trim()) {
      setEditorError(
        ui(
          'Enter a headline (at least 5 characters) and body content before generating translations.',
          'Weka kichwa cha habari (angalau herufi 5) na maudhui kabla ya kutengeneza tafsiri.',
          'Ingrese un título (mínimo 5 caracteres) y contenido antes de generar traducciones.',
        ),
      )
      return
    }

    const sourceLang = detectedSourceLang
    const targetLangs = ALL_LANGS.filter(
      (code) => code === sourceLang || !editor.manualOverrides[code],
    )

    setTranslatingPreview(true)
    try {
      const res = await autoTranslateKnowledgeEntry({
        title: editor.primary.title,
        subtopic_tag: editor.primary.subtopic_tag,
        summary: editor.primary.summary,
        body_content: editor.primary.body_content,
        source_authority: editor.primary.source_authority,
        checklist: parseChecklistLines(editor.primary.checklistText),
        attachments: editor.attachments.map((att) => ({
          id: att.id,
          label: (editor.primaryAttachmentLabels[att.id] ?? att.label).trim(),
        })),
        source_lang: sourceLang,
        target_langs: targetLangs,
      })

      setEditor((prev) => {
        if (!prev) return prev
        const nextLocales: Record<LanguageCode, LocaleFieldsDraft> = {
          ...prev.locales,
        }
        for (const code of ALL_LANGS) {
          if (code === sourceLang) {
            nextLocales[code] = { ...prev.primary }
          } else if (!prev.manualOverrides[code]) {
            const tr = res.translations[code]
            nextLocales[code] = {
              title: tr.title,
              subtopic_tag: tr.subtopic_tag,
              summary: tr.summary,
              body_content: tr.body_content,
              source_authority: tr.source_authority,
              checklistText: tr.checklist.join('\n'),
            }
          }
        }

        const nextAttachments = prev.attachments.map((att) => {
          const translatedLabels = res.attachmentLabels[att.id] ?? {}
          const mergedLabels: Partial<Record<string, string>> = {
            ...(att.labels ?? {}),
          }
          for (const code of ALL_LANGS) {
            if (code === sourceLang || !prev.manualOverrides[code]) {
              const candidate = translatedLabels[code]?.trim()
              if (candidate) mergedLabels[code] = candidate
            }
          }
          return {
            ...att,
            label:
              mergedLabels.en?.trim() ||
              att.label ||
              prev.primaryAttachmentLabels[att.id] ||
              '',
            labels: mergedLabels,
          }
        })

        return {
          ...prev,
          locales: nextLocales,
          attachments: nextAttachments,
        }
      })

      if (res.ok) {
        setTranslationNotice(
          ui(
            `Auto-translations generated from ${getLangDisplayName(res.sourceLang)} into EN · SW · ES. Review or customize below.`,
            `Tafsiri za kiotomatiki zimetengenezwa kutoka ${getLangDisplayName(res.sourceLang)} kwenda EN · SW · ES. Hakiki au hariri hapa chini.`,
            `Traducciones generadas desde ${getLangDisplayName(res.sourceLang)} a EN · SW · ES. Revise o ajuste abajo.`,
          ),
        )
      } else {
        setTranslationNotice(
          res.error ||
            ui(
              'Auto-translation service is temporarily unreachable. You can edit languages manually below or save now.',
              'Huduma ya tafsiri ya kiotomatiki haipatikani kwa sasa. Unaweza kuhariri lugha hapa chini au kuhifadhi sasa.',
              'El servicio de traducción automática no está disponible temporalmente. Puede editar manualmente abajo o guardar ahora.',
            ),
        )
      }
    } finally {
      setTranslatingPreview(false)
    }
  }

  const handleSaveEditor = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editor) return
    setEditorError(null)
    setTranslationNotice(null)

    if (editor.primary.title.trim().length < 5) {
      setEditorError(
        ui(
          'Headline / title is required (at least 5 characters).',
          'Kichwa cha habari kinahitajika (angalau herufi 5).',
          'El título es obligatorio (mínimo 5 caracteres).',
        ),
      )
      return
    }
    if (!editor.primary.body_content.trim()) {
      setEditorError(
        ui(
          'Article body content is required before publishing.',
          'Maudhui ya makala yanahitajika kabla ya kuchapisha.',
          'El contenido del artículo es obligatorio antes de publicar.',
        ),
      )
      return
    }

    const sourceLang = detectedSourceLang
    const primaryChecklist = parseChecklistLines(editor.primary.checklistText)

    // Determine which languages need automatic translation on save:
    // - Always translate any non-source language that has not been manually customized when primary content changed
    //   OR when that locale is still blank.
    const localesToAutoTranslate = ALL_LANGS.filter((code) => {
      if (code === sourceLang) return false
      if (editor.manualOverrides[code]) return false
      if (editor.primaryDirty) return true
      return !hasLocaleContent(editor.locales[code])
    })

    setSaving(true)
    setSavingPhase(localesToAutoTranslate.length > 0 ? 'translating' : 'saving')

    try {
      let resolvedLocales: Record<LanguageCode, LocaleFieldsDraft> = {
        en: { ...editor.locales.en },
        sw: { ...editor.locales.sw },
        es: { ...editor.locales.es },
      }
      resolvedLocales[sourceLang] = { ...editor.primary }

      let resolvedAttachments: KnowledgeAttachmentRecord[] =
        editor.attachments.map((att) => {
          const primaryLabel = (
            editor.primaryAttachmentLabels[att.id] ?? att.label
          ).trim()
          return {
            ...att,
            label:
              sourceLang === 'en'
                ? primaryLabel || att.label
                : att.labels?.en?.trim() || att.label || primaryLabel,
            labels: {
              ...(att.labels ?? {}),
              ...(primaryLabel ? { [sourceLang]: primaryLabel } : {}),
            },
          }
        })

      let autoTranslatedOk = true
      let didAutoTranslate = false

      if (localesToAutoTranslate.length > 0) {
        didAutoTranslate = true
        const trRes = await autoTranslateKnowledgeEntry({
          title: editor.primary.title,
          subtopic_tag: editor.primary.subtopic_tag,
          summary: editor.primary.summary,
          body_content: editor.primary.body_content,
          source_authority: editor.primary.source_authority,
          checklist: primaryChecklist,
          attachments: editor.attachments.map((att) => ({
            id: att.id,
            label: (editor.primaryAttachmentLabels[att.id] ?? att.label).trim(),
          })),
          source_lang: sourceLang,
          target_langs: [sourceLang, ...localesToAutoTranslate],
        })

        autoTranslatedOk = trRes.ok

        for (const code of localesToAutoTranslate) {
          const tr = trRes.translations[code]
          if (tr) {
            resolvedLocales[code] = {
              title: tr.title,
              subtopic_tag: tr.subtopic_tag,
              summary: tr.summary,
              body_content: tr.body_content,
              source_authority: tr.source_authority,
              checklistText: tr.checklist.join('\n'),
            }
          }
        }

        resolvedAttachments = resolvedAttachments.map((att) => {
          const attLabels = trRes.attachmentLabels[att.id] ?? {}
          const mergedLabels: Partial<Record<string, string>> = {
            ...(att.labels ?? {}),
          }
          for (const code of localesToAutoTranslate) {
            const candidate = attLabels[code]?.trim()
            if (candidate) mergedLabels[code] = candidate
          }
          return {
            ...att,
            label: mergedLabels.en?.trim() || att.label,
            labels: mergedLabels,
          }
        })
      }

      setSavingPhase('saving')

      // Primary English record stored in top-level columns (clean fallback if EN is still blank)
      const enLoc = hasLocaleContent(resolvedLocales.en)
        ? resolvedLocales.en
        : editor.primary

      const translations: Partial<Record<string, KnowledgeLocaleTranslation>> = {}
      for (const code of ['sw', 'es'] as const) {
        const loc = resolvedLocales[code]
        const checklist = parseChecklistLines(loc.checklistText)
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

      const enChecklist = parseChecklistLines(enLoc.checklistText)
      const publishedIso = editor.published_date
        ? `${editor.published_date}T09:00:00.000Z`
        : null

      const resolvedSlug =
        (editor.slugTouched && editor.slug.trim()) ||
        slugifyKnowledgeTitle(enLoc.title || editor.primary.title) ||
        slugifyKnowledgeTitle(editor.primary.title)

      const res = await adminSaveKnowledgeArticle({
        id: editor.id,
        slug: resolvedSlug,
        title: enLoc.title || editor.primary.title,
        pillar: editor.pillar,
        subtopic_tag: enLoc.subtopic_tag,
        summary: enLoc.summary,
        body_content: enLoc.body_content || editor.primary.body_content,
        cover_image_url: editor.cover_image_url,
        attachments: resolvedAttachments,
        checklist: enChecklist,
        translations,
        source_authority: enLoc.source_authority,
        read_time_minutes: Number(editor.read_time_minutes) || undefined,
        status: editor.status,
        published_at: publishedIso,
      })

      if (res.error || !res.article) {
        setEditorError(res.error || 'Could not save knowledge entry.')
        return
      }

      const displaySavedTitle = resolveLocalizedArticle(res.article, uiLang).title
      const translationSuffix = didAutoTranslate
        ? autoTranslatedOk
          ? ui(
              ' · Auto-translated to EN · SW · ES',
              ' · Imetafsiriwa kiotomatiki kwa EN · SW · ES',
              ' · Traducido automáticamente a EN · SW · ES',
            )
          : ui(
              ' · Saved (auto-translation will retry on next save)',
              ' · Imehifadhiwa (tafsiri ya kiotomatiki itajaribu tena utakapohifadhi)',
              ' · Guardado (la traducción automática se reintentará al guardar)',
            )
        : ''

      onFeedback({
        type: 'success',
        message: editor.id
          ? `${ui('Updated', 'Imesasishwa', 'Actualizado')} "${displaySavedTitle}" (${
              res.article.status === 'published'
                ? ui('Published', 'Imechapishwa', 'Publicado')
                : ui('Draft', 'Rasimu', 'Borrador')
            })${translationSuffix}.`
          : `${ui('Published', 'Imechapishwa', 'Publicado')} "${displaySavedTitle}" — ${
              getLocalizedPillarMeta(res.article.pillar, uiLang).label
            }${translationSuffix}.`,
      })
      setEditor(null)
      await loadArticles()
    } finally {
      setSaving(false)
      setSavingPhase('idle')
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
      const localizedTitle = resolveLocalizedArticle(article, uiLang).title
      onFeedback({
        type: 'success',
        message: `"${localizedTitle}" ${
          nextStatus === 'published'
            ? ui(
                'is now Published (Live on /knowledge).',
                'sasa Imechapishwa (Moja kwa moja kwenye /knowledge).',
                'ahora está Publicado (En vivo en /knowledge).',
              )
            : ui(
                'is now Draft (Hidden from public).',
                'sasa ni Rasimu (Imefichwa kwa umma).',
                'ahora es Borrador (Oculto al público).',
              )
        }`,
      })
      await loadArticles()
    } finally {
      setBusyId(null)
    }
  }

  const handleDelete = async (article: KnowledgeArticleRecord) => {
    const localizedTitle = resolveLocalizedArticle(article, uiLang).title
    if (
      !window.confirm(
        ui(
          `Permanently delete "${localizedTitle}" from the Knowledge & News Desk?`,
          `Futa kabisa "${localizedTitle}" kutoka Dawati la Maarifa na Habari?`,
          `¿Eliminar permanentemente "${localizedTitle}" de la Mesa de Conocimiento y Noticias?`,
        ),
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
        message: `${ui('Deleted', 'Imefutwa', 'Eliminado')} "${localizedTitle}".`,
      })
      if (editor?.id === article.id) {
        setEditor(null)
      }
      await loadArticles()
    } finally {
      setBusyId(null)
    }
  }

  const activeOverrideDraft = editor ? editor.locales[overrideLang] : null
  const customOverrideCount = editor
    ? ALL_LANGS.filter((c) => Boolean(editor.manualOverrides[c])).length
    : 0

  return (
    <section className="space-y-6 rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-5 text-[#1C1917] sm:p-7">
      {/* Header Row */}
      <div className="flex flex-col justify-between gap-4 border-b border-[#E6DFD3] pb-5 lg:flex-row lg:items-end">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#B85D19]">
            <BookOpen size={13} />
            <span>
              {ui(
                'Write-Once · Auto-Translated Publisher (EN · SW · ES)',
                'Andika Mara Moja · Tafsiri Kiotomatiki (EN · SW · ES)',
                'Redacte Una Vez · Traducción Automática (EN · SW · ES)',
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
              'Write once in any language with rich Markdown, header & inline images, and supporting documents. MineConnect automatically translates every post to EN, SW, and ES on save for',
              'Andika mara moja kwa lugha yoyote ukiwa na picha za jalada, picha za ndani na nyaraka za rejea. MineConnect hutafsiri kiotomatiki kwa EN, SW na ES unapohifadhi kwenye',
              'Redacte una sola vez en cualquier idioma con Markdown, imágenes y documentos. MineConnect traduce automáticamente cada publicación a EN, SW y ES al guardar en',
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

      {/* Single-Input Admin Composer with Automatic Multi-Language Conversion */}
      {editor && (
        <form
          onSubmit={handleSaveEditor}
          className="space-y-5 rounded-2xl border border-[#B85D19]/40 bg-[#F3EFE6] p-5 sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD4C4] pb-3.5">
            <div>
              <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#B85D19]">
                {editor.id
                  ? ui('Edit Entry', 'Hariri Taarifa', 'Editar Artículo')
                  : ui('Compose Once · Auto-Translate', 'Andika Mara Moja · Tafsiri Kiotomatiki', 'Redactar Una Vez · Traducción Automática')}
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
                setTranslationNotice(null)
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

          {/* Core Routing & Publication Controls */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
            <div className="lg:col-span-2">
              <label className="mb-1 block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                {ui('Pillar *', 'Nguzo *', 'Pilar *')}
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
                {ui('Status *', 'Hali *', 'Estado *')}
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
                <option value="published">
                  {ui('Published', 'Imechapishwa', 'Publicado')}
                </option>
                <option value="draft">
                  {ui('Draft', 'Rasimu', 'Borrador')}
                </option>
              </select>
            </div>

            <div>
              <label className="mb-1 block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                {editor.pillar === 'sector_news'
                  ? ui('Publish Date *', 'Tarehe ya Tangazo *', 'Fecha de Publicación *')
                  : ui('Verified Date', 'Tarehe ya Uhakiki', 'Fecha Verificada')}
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
                {ui('URL Slug (Auto)', 'URL Slug (Otomatiki)', 'Slug URL (Auto)')}
              </label>
              <input
                type="text"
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
                placeholder="auto-generated-from-headline"
                className="min-h-[42px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 font-mono text-xs text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
              />
            </div>
          </div>

          {/* Automatic Multi-Language Detection & Sync Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] px-4 py-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#B85D19]/35 bg-[#FDF6EE] px-2.5 py-1 font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#9A470E]">
                <Sparkles size={12} />
                <span>
                  {ui(
                    'Auto-translates to EN · SW · ES on save',
                    'Hutafsiriwa kiotomatiki kwa EN · SW · ES unapohifadhi',
                    'Traducción automática a EN · SW · ES al guardar',
                  )}
                </span>
              </span>
              <span className="text-xs text-[#57534E]">
                {ui(
                  'Write once in any language—mining terms (PML, PL, ML, SML, Tume ya Madini, GePG, NEMC, ERB) are preserved automatically.',
                  'Andika mara moja kwa lugha yoyote—istilahi za madini (PML, PL, ML, SML, Tume ya Madini, GePG, NEMC, ERB) huhifadhiwa zilivyo.',
                  'Redacte una vez en cualquier idioma: los términos mineros (PML, PL, ML, SML, Tume ya Madini, GePG, NEMC, ERB) se conservan intactos.',
                )}
              </span>
            </div>

            <label className="inline-flex shrink-0 items-center gap-2 text-xs text-[#57534E]">
              <Globe size={13} className="text-[#B85D19]" />
              <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider">
                {ui('Written In:', 'Imeandikwa Kwa:', 'Escrito En:')}
              </span>
              <select
                value={editor.sourceLangOverride ?? 'auto'}
                onChange={(e) => {
                  const val = e.target.value
                  setEditor((prev) =>
                    prev
                      ? {
                          ...prev,
                          sourceLangOverride:
                            val === 'auto' ? null : (val as LanguageCode),
                          primaryDirty: true,
                        }
                      : prev,
                  )
                }}
                aria-label="Source language detection"
                className="min-h-[32px] rounded-lg border border-[#DDD4C4] bg-white px-2.5 py-1 text-xs font-semibold text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
              >
                <option value="auto">
                  {ui('Auto', 'Otomatiki', 'Auto')} ({getLangDisplayName(detectedSourceLang)})
                </option>
                {LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label} ({l.code.toUpperCase()})
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Single-Input Title + Optional Metadata */}
          <div className="space-y-3.5">
            <div>
              <label className="mb-1 block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                {ui('Headline / Title *', 'Kichwa cha Habari / Mwongozo *', 'Titular / Título *')}
              </label>
              <input
                type="text"
                required
                maxLength={220}
                value={editor.primary.title}
                onChange={(e) => updatePrimaryField('title', e.target.value)}
                placeholder={ui(
                  'Write your headline in English, Kiswahili, or Español...',
                  'Andika kichwa cha habari kwa Kiswahili, Kiingereza au Kihispania...',
                  'Escriba el titular en Español, English o Kiswahili...',
                )}
                className="min-h-[44px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-2 text-sm font-medium text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
              <div>
                <label className="mb-1 block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                  {ui('Subtopic Tag (Optional)', 'Kipengele (Hiari)', 'Subtema (Opcional)')}
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={editor.primary.subtopic_tag}
                  onChange={(e) =>
                    updatePrimaryField('subtopic_tag', e.target.value)
                  }
                  placeholder={ui(
                    'e.g. Commission Notice, Cadastre Guide',
                    'mf. Tangazo la Tume, Mwongozo wa Leseni',
                    'ej. Aviso Oficial, Guía de Catastro',
                  )}
                  className="min-h-[40px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                  {ui('Source / Authority (Optional)', 'Chanzo / Mamlaka (Hiari)', 'Fuente / Autoridad (Opcional)')}
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={editor.primary.source_authority}
                  onChange={(e) =>
                    updatePrimaryField('source_authority', e.target.value)
                  }
                  placeholder="e.g. Tume ya Madini · Ministry of Minerals"
                  className="min-h-[40px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                  {ui('Read Time (min, auto if blank)', 'Muda wa Kusoma (dakika)', 'Tiempo de Lectura (min)')}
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
                {ui('Short Summary / Card Lede (Optional)', 'Muhtasari Mfupi wa Kadi (Hiari)', 'Resumen Breve (Opcional)')}
              </label>
              <textarea
                rows={2}
                maxLength={1000}
                value={editor.primary.summary}
                onChange={(e) => updatePrimaryField('summary', e.target.value)}
                placeholder={ui(
                  'Optional 1–2 sentence preview displayed on Knowledge Desk cards...',
                  'Muhtasari mfupi wa sentensi 1–2 utakaoonekana kwenye kadi za Dawati la Maarifa...',
                  'Vista previa opcional de 1–2 frases mostrada en las tarjetas...',
                )}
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
                value={editor.primary.body_content}
                onChange={(e) =>
                  updatePrimaryField('body_content', e.target.value)
                }
                placeholder={ui(
                  'Write once in any language using paragraphs, ## Headings, **bold**, bullet or numbered lists, tables, > blockquotes, links, or click "Insert Image" above...',
                  'Andika mara moja kwa lugha yoyote ukitumia aya, ## Vichwa, **herufi nzito**, orodha, majedwali, nukuu au bonyeza "Weka Picha" hapo juu...',
                  'Redacte una vez en cualquier idioma usando párrafos, ## Encabezados, **negrita**, listas, tablas, > citas o "Insertar Imagen"...',
                )}
                className="w-full resize-y border-0 bg-white px-4 py-3.5 font-sans text-sm leading-relaxed text-[#1C1917] focus:outline-none"
              />
            ) : (
              <div className="min-h-[260px] bg-[#FAF8F5] p-5">
                {editor.primary.body_content.trim() ? (
                  <KnowledgeRichBody
                    bodyContent={editor.primary.body_content}
                    articleTitle={editor.primary.title}
                    lang={detectedSourceLang}
                  />
                ) : (
                  <p className="text-sm italic text-[#57534E]">
                    {ui(
                      'Nothing written yet. Switch to Write mode to compose content.',
                      'Hakuna kilichoandikwa bado. Rudi kwenye Andika ili kuandika maudhui.',
                      'Aún no hay contenido. Cambie a Escribir para redactar.',
                    )}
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
                  {ui(
                    'Featured Header Image (Optional · Max 5 MB)',
                    'Picha ya Jalada (Hiari · Upeo 5 MB)',
                    'Imagen de Portada (Opcional · Máx. 5 MB)',
                  )}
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
                      {editor.cover_image_url
                        ? ui('Replace Image', 'Badilisha Picha', 'Cambiar Imagen')
                        : ui('Upload Header Image', 'Pakia Picha ya Jalada', 'Subir Portada')}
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
                      <span>{ui('Remove', 'Ondoa', 'Quitar')}</span>
                    </button>
                  )}
                </div>
              </div>

              {editor.cover_image_url ? (
                <div className="mt-3 aspect-[16/9] overflow-hidden rounded-lg border border-[#DDD4C4] bg-[#F3EFE6]">
                  <img
                    src={editor.cover_image_url}
                    alt={editor.primary.title || 'Featured header visual'}
                    className="h-full w-full object-cover"
                  />
                </div>
              ) : (
                <p className="mt-2 text-xs text-[#57534E]">
                  {ui(
                    'JPEG, PNG, or WebP—EXIF/device metadata are automatically stripped and stored under anonymous UUID paths. If left empty, the first inline or attached image is promoted to the 16:9 front header automatically.',
                    'JPEG, PNG au WebP—taarifa za kifaa (EXIF) huondolewa kiotomatiki na kuhifadhiwa kwa UUID salama. Ikiachwa wazi, picha ya kwanza ya ndani itatumika kama jalada la 16:9.',
                    'JPEG, PNG o WebP: los metadatos EXIF se eliminan automáticamente y se almacenan con UUID anónimos. Si se omite, se promueve la primera imagen adjunta o en línea.',
                  )}
                </p>
              )}
            </div>

            {/* Supporting Documents & Attachments Card */}
            <div className="rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#1C1917]">
                  <Paperclip size={12} className="text-[#B85D19]" />
                  <span>
                    {ui('Supporting Documents', 'Nyaraka za Ziada', 'Documentos de Apoyo')} (
                    {editor.attachments.length} · Max 15 MB)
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
                    {uploadingAttachment
                      ? ui('Uploading...', 'Inapakia...', 'Subiendo...')
                      : ui('Attach PDF / DOCX / XLSX', 'Ambatanisha PDF / DOCX / XLSX', 'Adjuntar PDF / DOCX / XLSX')}
                  </span>
                </button>
              </div>

              {editor.attachments.length === 0 ? (
                <p className="mt-2 text-xs text-[#57534E]">
                  {ui(
                    'Upload official forms, fee schedules, templates, or visuals (PDF, DOCX, XLSX, JPG, PNG, WebP). Raw filenames are never exposed—enter one clean editorial label and it will auto-translate across EN · SW · ES.',
                    'Pakia fomu rasmi, ratiba za ada au picha (PDF, DOCX, XLSX, JPG, PNG, WebP). Majina ghafi ya faili hayaonyeshwi—andika jina safi mara moja na litatafsiriwa kwa EN · SW · ES.',
                    'Suba formularios oficiales o gráficos (PDF, DOCX, XLSX, JPG, PNG, WebP). Nunca se exponen nombres de archivo; escriba una etiqueta limpia y se traducirá a EN · SW · ES.',
                  )}
                </p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {editor.attachments.map((att) => {
                    const currentLabel =
                      editor.primaryAttachmentLabels[att.id] ?? att.label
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
                              handlePrimaryAttachmentLabelChange(
                                att.id,
                                e.target.value,
                              )
                            }
                            placeholder={ui(
                              'Clean editorial document label (auto-translated)...',
                              'Jina safi la nyaraka (litatafsiriwa kiotomatiki)...',
                              'Título editorial limpio (traducción automática)...',
                            )}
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
                          aria-label={`Remove ${currentLabel || formatMeta.formatLabel}`}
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
              {ui(
                'Key Checklist & Requirements (Optional — 1 item per line)',
                'Orodha ya Mahitaji Muhimu (Hiari — kipengele 1 kwa mstari)',
                'Lista de Verificación y Requisitos (Opcional — 1 por línea)',
              )}
            </label>
            <textarea
              rows={3}
              value={editor.primary.checklistText}
              onChange={(e) =>
                updatePrimaryField('checklistText', e.target.value)
              }
              placeholder={ui(
                'Leave empty for short circulars/notices, or list one requirement per line...',
                'Acha wazi kwa matangazo mafupi, au orodhesha hitaji moja kwa mstari...',
                'Deje vacío para avisos breves o enumere un requisito por línea...',
              )}
              className="w-full rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-2.5 text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
            />
          </div>

          {/* Optional Collapsed "Edit Auto-Translations" Fine-Tuning Drawer */}
          <div className="overflow-hidden rounded-xl border border-[#DDD4C4] bg-[#FAF8F5]">
            <button
              type="button"
              onClick={() => setShowManualTranslations((prev) => !prev)}
              aria-expanded={showManualTranslations}
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-[#F3EFE6]/70"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Languages size={15} className="text-[#B85D19]" />
                <span className="text-xs font-semibold text-[#1C1917]">
                  {ui(
                    'Edit Auto-Translations (Optional)',
                    'Hariri Tafsiri za Kiotomatiki (Hiari)',
                    'Editar Traducciones Automáticas (Opcional)',
                  )}
                </span>
                <span className="rounded-full border border-[#DDD4C4] bg-white px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#57534E]">
                  EN · SW · ES
                </span>
                {customOverrideCount > 0 && (
                  <span className="rounded-full border border-[#B7D7C4] bg-[#E7F3EC] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#14532D]">
                    {customOverrideCount}{' '}
                    {ui('customized', 'imehaririwa', 'personalizado')}
                  </span>
                )}
              </div>
              {showManualTranslations ? (
                <ChevronUp size={15} className="shrink-0 text-[#57534E]" />
              ) : (
                <ChevronDown size={15} className="shrink-0 text-[#57534E]" />
              )}
            </button>

            {showManualTranslations && activeOverrideDraft && (
              <div className="space-y-4 border-t border-[#E6DFD3] bg-[#FAF8F5] p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {LANGUAGES.map((l) => {
                      const active = overrideLang === l.code
                      const isSource = detectedSourceLang === l.code
                      const isCustom = Boolean(editor.manualOverrides[l.code])
                      const populated =
                        isSource || hasLocaleContent(editor.locales[l.code])
                      return (
                        <button
                          key={l.code}
                          type="button"
                          onClick={() => setOverrideLang(l.code)}
                          className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-3 py-1 text-xs font-semibold transition ${
                            active
                              ? 'border-[#B85D19] bg-[#B85D19] text-[#FAF8F5]'
                              : 'border-[#DDD4C4] bg-white text-[#1C1917] hover:border-[#B85D19]'
                          }`}
                        >
                          <span>{l.label}</span>
                          {isSource && (
                            <span
                              className={`rounded px-1 py-0.2 font-mono text-[9px] uppercase ${
                                active
                                  ? 'bg-white/20 text-[#FAF8F5]'
                                  : 'bg-[#FDF6EE] text-[#9A470E]'
                              }`}
                            >
                              {ui('Source', 'Chanzo', 'Origen')}
                            </span>
                          )}
                          {isCustom && !isSource && (
                            <span
                              className={`h-2 w-2 rounded-full ${
                                active ? 'bg-[#FAF8F5]' : 'bg-[#14532D]'
                              }`}
                              title={ui('Manually customized', 'Imehaririwa', 'Personalizado')}
                            />
                          )}
                          {!isCustom && !isSource && populated && (
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                active ? 'bg-[#FAF8F5]/80' : 'bg-[#B85D19]'
                              }`}
                              title={ui('Translation ready', 'Tafsiri tayari', 'Traducción lista')}
                            />
                          )}
                        </button>
                      )
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {editor.manualOverrides[overrideLang] &&
                      overrideLang !== detectedSourceLang && (
                        <button
                          type="button"
                          onClick={() => handleResetLocaleOverride(overrideLang)}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#DDD4C4] bg-white px-2.5 py-1 text-xs font-semibold text-[#57534E] hover:border-[#B85D19] hover:text-[#1C1917]"
                        >
                          <RotateCcw size={12} />
                          <span>
                            {ui('Reset to Auto', 'Rejesha Otomatiki', 'Restablecer Auto')}
                          </span>
                        </button>
                      )}
                    <button
                      type="button"
                      disabled={translatingPreview}
                      onClick={() => void handleGenerateTranslationsPreview()}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#B85D19]/40 bg-[#FDF6EE] px-3 py-1 text-xs font-semibold text-[#9A470E] transition hover:bg-[#B85D19] hover:text-[#FAF8F5] disabled:opacity-50"
                    >
                      {translatingPreview ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        <Sparkles size={13} />
                      )}
                      <span>
                        {translatingPreview
                          ? ui('Translating...', 'Inatafsiri...', 'Traduciendo...')
                          : ui(
                              'Generate / Refresh Auto-Translations',
                              'Tengeneza / Sasisha Tafsiri',
                              'Generar / Actualizar Traducciones',
                            )}
                      </span>
                    </button>
                  </div>
                </div>

                {translationNotice && (
                  <p className="rounded-lg border border-[#DDD4C4] bg-white px-3 py-2 text-xs text-[#57534E]">
                    {translationNotice}
                  </p>
                )}

                {overrideLang === detectedSourceLang ? (
                  <p className="rounded-lg border border-dashed border-[#DDD4C4] bg-white/80 px-3.5 py-3 text-xs text-[#57534E]">
                    {ui(
                      `${getLangDisplayName(overrideLang)} is your active written source language. Edit it directly in the primary composer above, or choose another language tab here to inspect or fine-tune its translation.`,
                      `${getLangDisplayName(overrideLang)} ndiyo lugha uliyoandikia hapo juu. Hariri moja kwa moja kwenye fomu kuu, au chagua lugha nyingine hapa kuhakiki tafsiri yake.`,
                      `${getLangDisplayName(overrideLang)} es el idioma original que está redactando arriba. Seleccione otro idioma aquí para revisar o ajustar su traducción.`,
                    )}
                  </p>
                ) : (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <label className="mb-1 block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]">
                          {ui('Headline', 'Kichwa', 'Título')} ({overrideLang.toUpperCase()})
                        </label>
                        <input
                          type="text"
                          value={activeOverrideDraft.title}
                          onChange={(e) =>
                            updateOverrideLocaleField(
                              overrideLang,
                              'title',
                              e.target.value,
                            )
                          }
                          placeholder={ui(
                            'Auto-generated on save if left blank...',
                            'Itatengenezwa kiotomatiki unapohifadhi ikiachwa wazi...',
                            'Se generará automáticamente al guardar si se deja vacío...',
                          )}
                          className="min-h-[38px] w-full rounded-lg border border-[#DDD4C4] bg-white px-3 py-1.5 text-xs font-medium text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]">
                          {ui('Subtopic Tag', 'Kipengele', 'Subtema')} ({overrideLang.toUpperCase()})
                        </label>
                        <input
                          type="text"
                          value={activeOverrideDraft.subtopic_tag}
                          onChange={(e) =>
                            updateOverrideLocaleField(
                              overrideLang,
                              'subtopic_tag',
                              e.target.value,
                            )
                          }
                          className="min-h-[36px] w-full rounded-lg border border-[#DDD4C4] bg-white px-3 py-1.5 text-xs text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]">
                          {ui('Source / Authority', 'Mamlaka', 'Autoridad')} ({overrideLang.toUpperCase()})
                        </label>
                        <input
                          type="text"
                          value={activeOverrideDraft.source_authority}
                          onChange={(e) =>
                            updateOverrideLocaleField(
                              overrideLang,
                              'source_authority',
                              e.target.value,
                            )
                          }
                          className="min-h-[36px] w-full rounded-lg border border-[#DDD4C4] bg-white px-3 py-1.5 text-xs text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]">
                        {ui('Summary', 'Muhtasari', 'Resumen')} ({overrideLang.toUpperCase()})
                      </label>
                      <textarea
                        rows={2}
                        value={activeOverrideDraft.summary}
                        onChange={(e) =>
                          updateOverrideLocaleField(
                            overrideLang,
                            'summary',
                            e.target.value,
                          )
                        }
                        className="w-full rounded-lg border border-[#DDD4C4] bg-white px-3 py-1.5 text-xs text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]">
                        {ui('Body (Markdown)', 'Maudhui (Markdown)', 'Contenido (Markdown)')} ({overrideLang.toUpperCase()})
                      </label>
                      <textarea
                        rows={6}
                        value={activeOverrideDraft.body_content}
                        onChange={(e) =>
                          updateOverrideLocaleField(
                            overrideLang,
                            'body_content',
                            e.target.value,
                          )
                        }
                        placeholder={ui(
                          'Click "Generate / Refresh Auto-Translations" above to preview, or leave blank to auto-translate on save.',
                          'Bonyeza "Tengeneza / Sasisha Tafsiri" hapo juu ili kuhakiki, au acha wazi itafsiriwe unapohifadhi.',
                          'Haga clic en "Generar / Actualizar Traducciones" arriba o deje vacío para traducir al guardar.',
                        )}
                        className="w-full resize-y rounded-lg border border-[#DDD4C4] bg-white px-3 py-2 text-xs leading-relaxed text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]">
                        {ui('Checklist (1 per line)', 'Orodha ya Mahitaji', 'Lista de Verificación')} ({overrideLang.toUpperCase()})
                      </label>
                      <textarea
                        rows={2}
                        value={activeOverrideDraft.checklistText}
                        onChange={(e) =>
                          updateOverrideLocaleField(
                            overrideLang,
                            'checklistText',
                            e.target.value,
                          )
                        }
                        className="w-full rounded-lg border border-[#DDD4C4] bg-white px-3 py-1.5 text-xs text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
                      />
                    </div>

                    {editor.attachments.length > 0 && (
                      <div className="space-y-1.5">
                        <span className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]">
                          {ui('Document Labels', 'Majina ya Nyaraka', 'Etiquetas de Documentos')} ({overrideLang.toUpperCase()})
                        </span>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {editor.attachments.map((att) => {
                            const val =
                              overrideLang === 'en'
                                ? att.labels?.en ?? att.label
                                : att.labels?.[overrideLang] ?? ''
                            return (
                              <input
                                key={`${att.id}-${overrideLang}`}
                                type="text"
                                value={val}
                                onChange={(e) =>
                                  handleOverrideAttachmentLabelChange(
                                    att.id,
                                    overrideLang,
                                    e.target.value,
                                  )
                                }
                                placeholder={`${att.label} (${overrideLang.toUpperCase()})`}
                                className="min-h-[34px] w-full rounded-lg border border-[#DDD4C4] bg-white px-2.5 py-1 text-xs text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
                              />
                            )
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#DDD4C4] pt-4">
            <button
              type="button"
              onClick={() => {
                setEditor(null)
                setEditorError(null)
                setTranslationNotice(null)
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
                  ? savingPhase === 'translating'
                    ? ui(
                        'Auto-Translating (EN · SW · ES)...',
                        'Inatafsiri (EN · SW · ES)...',
                        'Traduciendo (EN · SW · ES)...',
                      )
                    : ui('Publishing...', 'Inahifadhi...', 'Guardando...')
                  : editor.id
                    ? ui(
                        'Save & Sync Translations',
                        'Hifadhi na Tafsiri Kiotomatiki',
                        'Guardar y Traducir',
                      )
                    : editor.status === 'published'
                      ? ui(
                          'Publish to Knowledge Desk',
                          'Chapisha kwenye Maarifa',
                          'Publicar en Conocimiento',
                        )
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
            const populatedLocales = [
              'EN',
              ...(article.translations?.sw?.title ||
              article.translations?.sw?.body_content
                ? ['SW']
                : []),
              ...(article.translations?.es?.title ||
              article.translations?.es?.body_content
                ? ['ES']
                : []),
            ]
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
                      <span>{populatedLocales.join(' · ')}</span>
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
                    {resolved.featured_image_url
                      ? ` · ${ui('Header Image', 'Picha ya Jalada', 'Imagen de Portada')}`
                      : ''}
                    {resolved.document_attachments.length > 0
                      ? ` · ${resolved.document_attachments.length} ${ui('document(s)', 'nyaraka', 'documento(s)')}`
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

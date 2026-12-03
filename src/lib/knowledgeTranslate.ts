import type {
  KnowledgeArticleRecord,
  KnowledgeLocaleTranslation,
} from '../types/database'
import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient'
import { waitForAuthReady } from './supabaseAuth'

export type KnowledgeLang = 'en' | 'sw'

export const KNOWLEDGE_LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'sw', label: 'Kiswahili' },
] as const

export interface LocalizedKnowledgeFields {
  title: string
  subtopic_tag: string
  summary: string
  body_content: string
  source_authority: string
  checklist: string[]
}

export interface AutoTranslateKnowledgeInput {
  title: string
  subtopic_tag?: string
  summary?: string
  body_content: string
  source_authority?: string
  checklist?: string[]
  attachments?: Array<{ id: string; label: string }>
  source_lang?: KnowledgeLang
  target_langs?: KnowledgeLang[]
}

export interface AutoTranslateKnowledgeResult {
  ok: boolean
  sourceLang: KnowledgeLang
  provider: string
  translations: Record<KnowledgeLang, LocalizedKnowledgeFields>
  attachmentLabels: Record<string, Partial<Record<KnowledgeLang, string>>>
  error?: string
}

export interface PublishedLocalizationResult {
  ok: boolean
  targetLang: KnowledgeLang
  translation?: KnowledgeLocaleTranslation
  attachmentLabels?: Record<string, string>
}

const VALID_LANGS: readonly KnowledgeLang[] = ['en', 'sw']
const CLIENT_TRANSLATE_TIMEOUT_MS = 20000
const PUBLISHED_CACHE_PREFIX = 'mc:knowledge-tr:v1:'

const SW_WORDS = new Set([
  'na',
  'kwa',
  'ya',
  'wa',
  'za',
  'la',
  'katika',
  'kwenye',
  'au',
  'ni',
  'kama',
  'hadi',
  'kutoka',
  'kabla',
  'baada',
  'pamoja',
  'kupitia',
  'madini',
  'leseni',
  'tume',
  'uchimbaji',
  'wachimbaji',
  'mchimbaji',
  'sheria',
  'kifungu',
  'mrabaha',
  'maombi',
  'serikali',
  'nyaraka',
  'mwongozo',
  'taarifa',
  'mkoa',
  'wilaya',
  'kampuni',
  'fursa',
  'huduma',
  'uthibitishaji',
  'malipo',
  'pango',
  'biashara',
  'uzingatiaji',
  'elimu',
  'habari',
  'sekta',
  'matangazo',
  'nchini',
  'tanzania',
  'raia',
  'wamiliki',
  'mmiliki',
  'mfumo',
  'ramani',
  'kadasta',
  'bei',
  'elekezi',
  'dhahabu',
  'vito',
])

const EN_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'under',
  'that',
  'this',
  'are',
  'must',
  'before',
  'after',
  'through',
  'mining',
  'mineral',
  'minerals',
  'licence',
  'license',
  'licences',
  'licenses',
  'royalty',
  'royalties',
  'compliance',
  'verification',
  'application',
  'applications',
  'guide',
  'notice',
  'brief',
  'sector',
  'commission',
  'statutory',
  'renewal',
  'company',
  'citizen',
  'opportunities',
  'services',
  'gold',
  'trade',
  'education',
])

export function isKnowledgeLang(v: unknown): v is KnowledgeLang {
  return v === 'en' || v === 'sw'
}

export function toKnowledgeLang(lang?: string | null): KnowledgeLang {
  return lang === 'sw' ? 'sw' : 'en'
}

/**
 * Heuristic language detector tuned for Tanzanian mining English vs Kiswahili.
 */
export function detectKnowledgeLanguage(sample: string): KnowledgeLang {
  const clean = sample.toLowerCase()
  const words = clean.match(/\b[\p{L}]+\b/gu) ?? []
  if (words.length === 0) return 'en'

  let swScore = 0
  let enScore = 0

  for (const w of words) {
    if (SW_WORDS.has(w)) swScore += 1
    if (EN_WORDS.has(w)) enScore += 1
  }

  if (swScore > enScore && swScore >= 2) return 'sw'
  return 'en'
}

function normalizeServerEntry(
  raw: unknown,
  fallback: LocalizedKnowledgeFields,
): LocalizedKnowledgeFields {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...fallback }
  }
  const rec = raw as Record<string, unknown>
  const checklist = Array.isArray(rec.checklist)
    ? rec.checklist
        .map((c) => (typeof c === 'string' ? c.trim() : ''))
        .filter(Boolean)
    : fallback.checklist
  return {
    title:
      typeof rec.title === 'string' && rec.title.trim()
        ? rec.title.trim()
        : fallback.title,
    subtopic_tag:
      typeof rec.subtopic_tag === 'string'
        ? rec.subtopic_tag.trim()
        : fallback.subtopic_tag,
    summary:
      typeof rec.summary === 'string' ? rec.summary.trim() : fallback.summary,
    body_content:
      typeof rec.body_content === 'string' && rec.body_content.trim()
        ? rec.body_content.trim()
        : fallback.body_content,
    source_authority:
      typeof rec.source_authority === 'string'
        ? rec.source_authority.trim()
        : fallback.source_authority,
    checklist,
  }
}

function parseTranslateResponse(
  raw: unknown,
  base: LocalizedKnowledgeFields,
  fallbackSource: KnowledgeLang,
  attachments: Array<{ id: string; label: string }>,
): AutoTranslateKnowledgeResult | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const rec = raw as Record<string, unknown>
  if (rec.ok !== true) return null

  const sourceLang: KnowledgeLang = isKnowledgeLang(rec.source_lang)
    ? rec.source_lang
    : fallbackSource
  const provider =
    typeof rec.provider === 'string' && rec.provider.trim()
      ? rec.provider.trim()
      : 'gtx'

  const rawTranslations =
    rec.translations && typeof rec.translations === 'object'
      ? (rec.translations as Record<string, unknown>)
      : {}

  const translations: Record<KnowledgeLang, LocalizedKnowledgeFields> = {
    en: normalizeServerEntry(rawTranslations.en, base),
    sw: normalizeServerEntry(rawTranslations.sw, base),
  }
  translations[sourceLang] = { ...base }

  const attachmentLabels: Record<string, Partial<Record<KnowledgeLang, string>>> = {}
  const rawAttLabels =
    rec.attachment_labels && typeof rec.attachment_labels === 'object'
      ? (rec.attachment_labels as Record<string, unknown>)
      : {}

  for (const att of attachments) {
    const entry = rawAttLabels[att.id]
    const mapped: Partial<Record<KnowledgeLang, string>> = {
      [sourceLang]: att.label,
    }
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const eRec = entry as Record<string, unknown>
      for (const code of VALID_LANGS) {
        const val = eRec[code]
        if (typeof val === 'string' && val.trim()) {
          mapped[code] = val.trim()
        }
      }
    }
    attachmentLabels[att.id] = mapped
  }

  return {
    ok: true,
    sourceLang,
    provider,
    translations,
    attachmentLabels,
  }
}

/**
 * Calls the Admin-authenticated translation endpoint (`/api/translate-knowledge`, with
 * automatic fallback to Supabase Edge Function `translate-knowledge`) to convert a
 * Knowledge Desk post between English (`en`) and Kiswahili (`sw`) while preserving
 * Markdown formatting and Tanzanian mining terminology.
 */
export async function autoTranslateKnowledgeEntry(
  input: AutoTranslateKnowledgeInput,
): Promise<AutoTranslateKnowledgeResult> {
  const base: LocalizedKnowledgeFields = {
    title: input.title.trim(),
    subtopic_tag: (input.subtopic_tag ?? '').trim(),
    summary: (input.summary ?? '').trim(),
    body_content: input.body_content.trim(),
    source_authority: (input.source_authority ?? '').trim(),
    checklist: (input.checklist ?? []).map((c) => c.trim()).filter(Boolean),
  }

  const attachments = (input.attachments ?? [])
    .map((a) => ({ id: a.id.trim(), label: a.label.trim() }))
    .filter((a) => a.id && a.label)

  const detectedSource: KnowledgeLang =
    input.source_lang ??
    detectKnowledgeLanguage(
      `${base.title}\n${base.summary}\n${base.body_content}`,
    )

  const targetLangs =
    input.target_langs && input.target_langs.length > 0
      ? Array.from(new Set<KnowledgeLang>(input.target_langs.filter(isKnowledgeLang)))
      : [...VALID_LANGS]

  const fallbackAttachmentLabels: Record<
    string,
    Partial<Record<KnowledgeLang, string>>
  > = {}
  for (const att of attachments) {
    fallbackAttachmentLabels[att.id] = {
      en: att.label,
      sw: att.label,
    }
  }

  const fallbackResult = (error: string): AutoTranslateKnowledgeResult => ({
    ok: false,
    sourceLang: detectedSource,
    provider: 'fallback',
    translations: {
      en: { ...base },
      sw: { ...base },
    },
    attachmentLabels: fallbackAttachmentLabels,
    error,
  })

  if (!targetLangs.some((t) => t !== detectedSource)) {
    return {
      ok: true,
      sourceLang: detectedSource,
      provider: 'identity',
      translations: {
        en: { ...base },
        sw: { ...base },
      },
      attachmentLabels: fallbackAttachmentLabels,
    }
  }

  const session = await waitForAuthReady()
  let accessToken = session?.accessToken || ''
  if (!accessToken && isSupabaseConfigured()) {
    const supabase = getSupabaseClient()
    if (supabase) {
      const { data } = await supabase.auth.getSession()
      accessToken = data.session?.access_token || ''
    }
  }
  if (!accessToken) {
    return fallbackResult('Admin session token unavailable for auto-translation.')
  }

  const payload = {
    mode: 'admin' as const,
    title: base.title,
    subtopic_tag: base.subtopic_tag,
    summary: base.summary,
    body_content: base.body_content,
    source_authority: base.source_authority,
    checklist: base.checklist,
    attachments,
    source_lang: detectedSource,
    target_langs: targetLangs,
  }

  let primaryError = ''

  if (typeof window !== 'undefined' && typeof fetch === 'function') {
    const controller = new AbortController()
    const timer = window.setTimeout(
      () => controller.abort(),
      CLIENT_TRANSLATE_TIMEOUT_MS,
    )
    try {
      const res = await fetch('/api/translate-knowledge', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      })
      const contentType = res.headers.get('content-type') || ''
      if (res.ok && contentType.includes('application/json')) {
        const json = (await res.json()) as unknown
        const parsed = parseTranslateResponse(
          json,
          base,
          detectedSource,
          attachments,
        )
        if (parsed) return parsed
      } else if (contentType.includes('application/json')) {
        const errJson = (await res.json().catch(() => null)) as {
          error?: string
        } | null
        primaryError = errJson?.error || `HTTP ${res.status}`
        if (res.status === 401 || res.status === 403 || res.status === 413) {
          return fallbackResult(primaryError)
        }
      } else {
        primaryError = `HTTP ${res.status}`
      }
    } catch (err) {
      primaryError =
        err instanceof Error ? err.message : 'Translation endpoint unreachable.'
    } finally {
      window.clearTimeout(timer)
    }
  }

  if (isSupabaseConfigured()) {
    const supabase = getSupabaseClient()
    if (supabase) {
      try {
        const { data, error } = await supabase.functions.invoke(
          'translate-knowledge',
          {
            body: payload,
            headers: {
              Authorization: `Bearer ${accessToken}`,
            },
          },
        )
        if (!error && data) {
          const parsed = parseTranslateResponse(
            data,
            base,
            detectedSource,
            attachments,
          )
          if (parsed) return parsed
        }
      } catch {
        // Fall through to safe fallback
      }
    }
  }

  return fallbackResult(
    primaryError || 'Auto-translation service temporarily unavailable.',
  )
}

// ---------------------------------------------------------------------------
// Cached On-Demand Localization for Legacy Published DB Articles (EN <-> SW)
// ---------------------------------------------------------------------------
const publishedMemoryCache = new Map<string, PublishedLocalizationResult>()
const publishedInFlight = new Map<string, Promise<PublishedLocalizationResult>>()

function buildPublishedCacheKey(
  article: Pick<KnowledgeArticleRecord, 'slug' | 'updated_at'>,
  targetLang: KnowledgeLang,
): string {
  return `${article.slug}::${article.updated_at || 'v1'}::${targetLang}`
}

function readCachedPublished(
  cacheKey: string,
): PublishedLocalizationResult | null {
  const mem = publishedMemoryCache.get(cacheKey)
  if (mem) return mem
  if (typeof window === 'undefined') return null
  try {
    const raw = window.sessionStorage.getItem(
      `${PUBLISHED_CACHE_PREFIX}${cacheKey}`,
    )
    if (!raw) return null
    const parsed = JSON.parse(raw) as PublishedLocalizationResult
    if (parsed?.ok && parsed.translation) {
      publishedMemoryCache.set(cacheKey, parsed)
      return parsed
    }
  } catch {
    // ignore storage parse/quota errors
  }
  return null
}

function writeCachedPublished(
  cacheKey: string,
  val: PublishedLocalizationResult,
): void {
  publishedMemoryCache.set(cacheKey, val)
  if (!val.ok || !val.translation || typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem(
      `${PUBLISHED_CACHE_PREFIX}${cacheKey}`,
      JSON.stringify(val),
    )
  } catch {
    // ignore storage quota errors
  }
}

function parsePublishedLocalizationResponse(
  raw: unknown,
  targetLang: KnowledgeLang,
): PublishedLocalizationResult | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const rec = raw as Record<string, unknown>
  if (rec.ok !== true) return null
  const trRaw = rec.translation
  if (!trRaw || typeof trRaw !== 'object' || Array.isArray(trRaw)) return null
  const trRec = trRaw as Record<string, unknown>

  const translation: KnowledgeLocaleTranslation = {}
  if (typeof trRec.title === 'string' && trRec.title.trim()) {
    translation.title = trRec.title.trim()
  }
  if (typeof trRec.subtopic_tag === 'string' && trRec.subtopic_tag.trim()) {
    translation.subtopic_tag = trRec.subtopic_tag.trim()
  }
  if (typeof trRec.summary === 'string' && trRec.summary.trim()) {
    translation.summary = trRec.summary.trim()
  }
  if (typeof trRec.body_content === 'string' && trRec.body_content.trim()) {
    translation.body_content = trRec.body_content.trim()
  }
  if (
    typeof trRec.source_authority === 'string' &&
    trRec.source_authority.trim()
  ) {
    translation.source_authority = trRec.source_authority.trim()
  }
  if (Array.isArray(trRec.checklist)) {
    const list = trRec.checklist
      .map((c) => (typeof c === 'string' ? c.trim() : ''))
      .filter(Boolean)
    if (list.length > 0) translation.checklist = list
  }

  if (!translation.title && !translation.body_content) return null

  const attachmentLabels: Record<string, string> = {}
  if (
    rec.attachment_labels &&
    typeof rec.attachment_labels === 'object' &&
    !Array.isArray(rec.attachment_labels)
  ) {
    for (const [id, val] of Object.entries(
      rec.attachment_labels as Record<string, unknown>,
    )) {
      if (typeof val === 'string' && val.trim()) {
        attachmentLabels[id] = val.trim()
      }
    }
  }

  return {
    ok: true,
    targetLang,
    translation,
    attachmentLabels,
  }
}

/**
 * Merges a fetched localization payload into a `KnowledgeArticleRecord` cleanly
 * without mutating the original object.
 */
export function mergeArticleLocalization(
  article: KnowledgeArticleRecord,
  result: PublishedLocalizationResult,
): KnowledgeArticleRecord {
  if (!result.ok || !result.translation) return article
  const lang = result.targetLang
  const attLabels = result.attachmentLabels ?? {}

  return {
    ...article,
    translations: {
      ...(article.translations ?? {}),
      [lang]: {
        ...(article.translations?.[lang] ?? {}),
        ...result.translation,
      },
    },
    attachments: (article.attachments ?? []).map((att) => {
      const nextLabel = attLabels[att.id]?.trim()
      if (!nextLabel) return att
      return {
        ...att,
        labels: {
          ...(att.labels ?? {}),
          [lang]: nextLabel,
        },
      }
    }),
  }
}

/**
 * Synchronously checks if a cached translation already exists in memory / sessionStorage
 * for a published article so switching EN <-> SW is instantaneous on repeat toggles.
 */
export function getCachedArticleLocalization(
  article: KnowledgeArticleRecord,
  targetLang: KnowledgeLang,
): KnowledgeArticleRecord {
  const key = buildPublishedCacheKey(article, targetLang)
  const cached = readCachedPublished(key)
  return cached ? mergeArticleLocalization(article, cached) : article
}

/**
 * Fetches an on-demand EN <-> SW localization for an already-published Knowledge article
 * that does not yet have `translations[targetLang]` stored in Postgres.
 * Safe & read-only: the server reads strictly `status = 'published'` rows by slug.
 */
export async function localizePublishedKnowledgeArticle(
  article: KnowledgeArticleRecord,
  targetLang: KnowledgeLang,
): Promise<PublishedLocalizationResult> {
  const cacheKey = buildPublishedCacheKey(article, targetLang)
  const cached = readCachedPublished(cacheKey)
  if (cached) return cached

  const existingPromise = publishedInFlight.get(cacheKey)
  if (existingPromise) return existingPromise

  const work = (async (): Promise<PublishedLocalizationResult> => {
    const payload = {
      mode: 'published' as const,
      slug: article.slug,
      target_lang: targetLang,
    }

    if (typeof window !== 'undefined' && typeof fetch === 'function') {
      const controller = new AbortController()
      const timer = window.setTimeout(
        () => controller.abort(),
        CLIENT_TRANSLATE_TIMEOUT_MS,
      )
      try {
        const res = await fetch('/api/translate-knowledge', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal,
        })
        const contentType = res.headers.get('content-type') || ''
        if (res.ok && contentType.includes('application/json')) {
          const json = (await res.json()) as unknown
          const parsed = parsePublishedLocalizationResponse(json, targetLang)
          if (parsed) {
            writeCachedPublished(cacheKey, parsed)
            return parsed
          }
        }
      } catch {
        // fall through to Edge Function fallback
      } finally {
        window.clearTimeout(timer)
      }
    }

    if (isSupabaseConfigured()) {
      const supabase = getSupabaseClient()
      if (supabase) {
        try {
          const { data, error } = await supabase.functions.invoke(
            'translate-knowledge',
            { body: payload },
          )
          if (!error && data) {
            const parsed = parsePublishedLocalizationResponse(data, targetLang)
            if (parsed) {
              writeCachedPublished(cacheKey, parsed)
              return parsed
            }
          }
        } catch {
          // ignore
        }
      }
    }

    return { ok: false, targetLang }
  })()

  publishedInFlight.set(cacheKey, work)
  try {
    return await work
  } finally {
    publishedInFlight.delete(cacheKey)
  }
}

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
  translations: Partial<Record<KnowledgeLang, LocalizedKnowledgeFields>>
  attachmentLabels: Record<string, Partial<Record<KnowledgeLang, string>>>
  error?: string
}

export interface PublishedLocalizationResult {
  ok: boolean
  targetLang: KnowledgeLang
  translation?: KnowledgeLocaleTranslation
  attachmentLabels?: Record<string, string>
}

export interface ArticleTranslationStatus {
  hasValidEn: boolean
  hasValidSw: boolean
  needsSync: boolean
  sourceLang: KnowledgeLang
}

const VALID_LANGS: readonly KnowledgeLang[] = ['en', 'sw']
const CLIENT_TRANSLATE_TIMEOUT_MS = 22000
const PUBLISHED_CACHE_PREFIX = 'mc:knowledge-tr:v2:'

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
  'uwekezaji',
  'mkakati',
  'muhimu',
  'yaendelea',
  'inaendelea',
  'kuvutia',
  'wawekezaji',
  'mwekezaji',
  'wizara',
  'waziri',
  'mpango',
  'mipango',
  'utafiti',
  'uzalishaji',
  'usafishaji',
  'uchenjuaji',
  'usajili',
  'uhuishaji',
  'uhakiki',
  'soko',
  'masoko',
  'kodi',
  'ada',
  'mkataba',
  'mikataba',
  'ubia',
  'miradi',
  'mradi',
  'eneo',
  'maeneo',
  'kibali',
  'vibali',
  'cheti',
  'vyeti',
  'kazi',
  'ajira',
  'mafunzo',
  'chuo',
  'vyuo',
  'wanafunzi',
  'maendeleo',
  'uchumi',
  'kujenga',
  'kuongeza',
  'thamani',
  'ndani',
  'nje',
  'mpya',
  'hii',
  'hizi',
  'hiyo',
  'yake',
  'wake',
  'zaidi',
  'sasa',
  'pia',
  'ili',
  'ambayo',
  'ambao',
  'ambapo',
  'lakini',
  'wakati',
  'kuhusu',
  'dhidi',
  'chini',
  'juu',
  'kati',
  'kubwa',
  'ndogo',
  'wote',
  'yote',
  'kila',
  'bila',
  'hapa',
  'kwamba',
  'hivyo',
  'baadhi',
  'miongoni',
  'kutokana',
  'kupata',
  'kufanya',
  'kuwa',
  'kuweza',
  'lazima',
  'inapaswa',
  'inahitaji',
  'inatoa',
  'imekuwa',
  'yamekuwa',
  'zimekuwa',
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
  'into',
  'over',
  'their',
  'which',
  'about',
  'continues',
  'attract',
  'investment',
  'strategic',
  'critical',
  'important',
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
  'ministry',
  'government',
  'investors',
  'projects',
  'production',
  'processing',
  'export',
])

function readPublicAnonKey(): string {
  const metaEnv =
    (import.meta as unknown as { env?: Record<string, string | undefined> })
      .env ?? {}
  return (
    metaEnv.VITE_SUPABASE_ANON_KEY ||
    metaEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  ).trim()
}

export function isKnowledgeLang(v: unknown): v is KnowledgeLang {
  return v === 'en' || v === 'sw'
}

export function toKnowledgeLang(lang?: string | null): KnowledgeLang {
  return lang === 'sw' ? 'sw' : 'en'
}

/**
 * Heuristic language detector tuned for Tanzanian mining English vs Kiswahili.
 * Strips shared proper nouns (`Tume ya Madini`, `Masoko ya Madini`) so English
 * prose mentioning Tanzanian institutions is never misclassified as Swahili.
 */
export function detectKnowledgeLanguage(sample: string): KnowledgeLang {
  const stripped = sample
    .replace(/https?:\/\/[^\s)]+/gi, ' ')
    .replace(/\b(?:tume ya madini|masoko ya madini|local content)\b/gi, ' ')
    .toLowerCase()
  const words = stripped.match(/\b[\p{L}]+\b/gu) ?? []
  if (words.length === 0) return 'en'

  let swScore = 0
  let enScore = 0

  for (const w of words) {
    if (SW_WORDS.has(w)) swScore += 1
    if (EN_WORDS.has(w)) enScore += 1
  }

  if (swScore > enScore && (swScore >= 2 || (words.length <= 8 && swScore >= 1))) {
    return 'sw'
  }
  return 'en'
}

/**
 * Inspects whether a `KnowledgeArticleRecord` genuinely holds valid English (`en`)
 * AND valid Kiswahili (`sw`) translations (catching missing locales as well as
 * accidental Swahili text stored in English columns / `translations.en`).
 */
export function inspectArticleTranslationStatus(
  article: KnowledgeArticleRecord,
): ArticleTranslationStatus {
  const enTr = article.translations?.en
  const swTr = article.translations?.sw

  const topSample = `${article.title}\n${article.summary}\n${article.body_content}`
  const topLang = detectKnowledgeLanguage(topSample)

  const enSample = enTr
    ? `${enTr.title ?? ''}\n${enTr.summary ?? ''}\n${enTr.body_content ?? ''}`.trim()
    : ''
  const swSample = swTr
    ? `${swTr.title ?? ''}\n${swTr.summary ?? ''}\n${swTr.body_content ?? ''}`.trim()
    : ''

  const hasValidEn = Boolean(
    (enSample && detectKnowledgeLanguage(enSample) === 'en') ||
      (!enSample && topSample.trim() && topLang === 'en'),
  )
  const hasValidSw = Boolean(
    (swSample && detectKnowledgeLanguage(swSample) === 'sw') ||
      (!swSample && topSample.trim() && topLang === 'sw'),
  )

  return {
    hasValidEn,
    hasValidSw,
    needsSync: !hasValidEn || !hasValidSw,
    sourceLang: hasValidSw && !hasValidEn ? 'sw' : topLang,
  }
}

function normalizeServerEntry(
  raw: unknown,
  fallback: LocalizedKnowledgeFields,
): LocalizedKnowledgeFields | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null
  }
  const rec = raw as Record<string, unknown>
  const title = typeof rec.title === 'string' ? rec.title.trim() : ''
  const body = typeof rec.body_content === 'string' ? rec.body_content.trim() : ''
  if (!title && !body) return null

  const checklist = Array.isArray(rec.checklist)
    ? rec.checklist
        .map((c) => (typeof c === 'string' ? c.trim() : ''))
        .filter(Boolean)
    : fallback.checklist
  return {
    title: title || fallback.title,
    subtopic_tag:
      typeof rec.subtopic_tag === 'string'
        ? rec.subtopic_tag.trim()
        : fallback.subtopic_tag,
    summary:
      typeof rec.summary === 'string' ? rec.summary.trim() : fallback.summary,
    body_content: body || fallback.body_content,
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

  const translations: Partial<Record<KnowledgeLang, LocalizedKnowledgeFields>> = {
    [sourceLang]: { ...base },
  }
  for (const code of VALID_LANGS) {
    if (code === sourceLang) continue
    const parsed = normalizeServerEntry(rawTranslations[code], base)
    if (parsed) {
      translations[code] = parsed
    }
  }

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
 * Never pollutes target locale slots with untranslated source prose on failure.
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

  const sourceOnlyAttachmentLabels: Record<
    string,
    Partial<Record<KnowledgeLang, string>>
  > = {}
  for (const att of attachments) {
    sourceOnlyAttachmentLabels[att.id] = {
      [detectedSource]: att.label,
    }
  }

  const fallbackResult = (error: string): AutoTranslateKnowledgeResult => ({
    ok: false,
    sourceLang: detectedSource,
    provider: 'fallback',
    // Strictly populate ONLY the source language so target locale is never polluted
    translations: {
      [detectedSource]: { ...base },
    },
    attachmentLabels: sourceOnlyAttachmentLabels,
    error,
  })

  if (!targetLangs.some((t) => t !== detectedSource)) {
    return {
      ok: true,
      sourceLang: detectedSource,
      provider: 'identity',
      translations: {
        [detectedSource]: { ...base },
      },
      attachmentLabels: sourceOnlyAttachmentLabels,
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

  const publicAnonKey = readPublicAnonKey()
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
          ...(publicAnonKey ? { apikey: publicAnonKey } : {}),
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
// Cached On-Demand Localization for Published DB Articles (EN <-> SW)
// ---------------------------------------------------------------------------
const publishedMemoryCache = new Map<string, PublishedLocalizationResult>()
const publishedInFlight = new Map<string, Promise<PublishedLocalizationResult>>()
const publishedFailedAt = new Map<string, number>()
const FAILED_RETRY_COOLDOWN_MS = 30000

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
 * that does not yet have a valid `translations[targetLang]` stored in Postgres.
 * Requires an active authenticated member session; the server reads strictly
 * `status = 'published'` rows under authenticated Supabase RLS.
 */
export async function localizePublishedKnowledgeArticle(
  article: KnowledgeArticleRecord,
  targetLang: KnowledgeLang,
): Promise<PublishedLocalizationResult> {
  const authSession = await waitForAuthReady()
  if (!authSession) {
    return { ok: false, targetLang }
  }

  const cacheKey = buildPublishedCacheKey(article, targetLang)
  const cached = readCachedPublished(cacheKey)
  if (cached) return cached

  const lastFailed = publishedFailedAt.get(cacheKey)
  if (lastFailed && Date.now() - lastFailed < FAILED_RETRY_COOLDOWN_MS) {
    return { ok: false, targetLang }
  }

  const existingPromise = publishedInFlight.get(cacheKey)
  if (existingPromise) return existingPromise

  const publicAnonKey = readPublicAnonKey()
  let accessToken: string | undefined
  if (isSupabaseConfigured()) {
    const sb = getSupabaseClient()
    if (sb) {
      const { data: sessionData } = await sb.auth.getSession()
      accessToken = sessionData.session?.access_token
    }
  }

  if (!accessToken) {
    return { ok: false, targetLang }
  }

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
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
            ...(publicAnonKey ? { apikey: publicAnonKey } : {}),
          },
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

    publishedFailedAt.set(cacheKey, Date.now())
    return { ok: false, targetLang }
  })()

  publishedInFlight.set(cacheKey, work)
  try {
    return await work
  } finally {
    publishedInFlight.delete(cacheKey)
  }
}

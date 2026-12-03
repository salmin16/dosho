import type { LanguageCode } from '../i18n'
import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient'
import { waitForAuthReady } from './supabaseAuth'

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
  source_lang?: LanguageCode
  target_langs?: LanguageCode[]
}

export interface AutoTranslateKnowledgeResult {
  ok: boolean
  sourceLang: LanguageCode
  provider: string
  translations: Record<LanguageCode, LocalizedKnowledgeFields>
  attachmentLabels: Record<string, Partial<Record<LanguageCode, string>>>
  error?: string
}

const VALID_LANGS: readonly LanguageCode[] = ['en', 'sw', 'es']
const CLIENT_TRANSLATE_TIMEOUT_MS = 20000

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

const ES_WORDS = new Set([
  'el',
  'la',
  'los',
  'las',
  'de',
  'del',
  'para',
  'con',
  'por',
  'una',
  'uno',
  'que',
  'como',
  'sobre',
  'entre',
  'desde',
  'hasta',
  'minería',
  'mineria',
  'minero',
  'mineros',
  'licencia',
  'licencias',
  'cumplimiento',
  'regalías',
  'regalias',
  'guía',
  'guia',
  'noticias',
  'aviso',
  'avisos',
  'solicitud',
  'verificación',
  'verificacion',
  'documentos',
  'derechos',
  'oro',
  'comercio',
  'educación',
  'educacion',
  'empresa',
  'empresas',
  'ley',
  'mercado',
  'pagos',
  'renovación',
  'renovacion',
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

function isLanguageCode(v: unknown): v is LanguageCode {
  return v === 'en' || v === 'sw' || v === 'es'
}

/**
 * Lightweight heuristic language detector tuned for Tanzanian mining English,
 * Kiswahili, and Español so the Admin composer can detect the written language live.
 */
export function detectKnowledgeLanguage(sample: string): LanguageCode {
  const clean = sample.toLowerCase()
  const words = clean.match(/\b[\p{L}]+\b/gu) ?? []
  if (words.length === 0) return 'en'

  let swScore = 0
  let esScore = 0
  let enScore = 0

  for (const w of words) {
    if (SW_WORDS.has(w)) swScore += 1
    if (ES_WORDS.has(w)) esScore += 1
    if (EN_WORDS.has(w)) enScore += 1
  }

  if (/[ñáéíóúü¿¡]/i.test(sample)) {
    esScore += 3
  }

  if (swScore > enScore && swScore >= esScore && swScore >= 2) return 'sw'
  if (esScore > enScore && esScore > swScore && esScore >= 2) return 'es'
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
  fallbackSource: LanguageCode,
  attachments: Array<{ id: string; label: string }>,
): AutoTranslateKnowledgeResult | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const rec = raw as Record<string, unknown>
  if (rec.ok !== true) return null

  const sourceLang: LanguageCode = isLanguageCode(rec.source_lang)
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

  const translations: Record<LanguageCode, LocalizedKnowledgeFields> = {
    en: normalizeServerEntry(rawTranslations.en, base),
    sw: normalizeServerEntry(rawTranslations.sw, base),
    es: normalizeServerEntry(rawTranslations.es, base),
  }
  translations[sourceLang] = { ...base }

  const attachmentLabels: Record<string, Partial<Record<LanguageCode, string>>> = {}
  const rawAttLabels =
    rec.attachment_labels && typeof rec.attachment_labels === 'object'
      ? (rec.attachment_labels as Record<string, unknown>)
      : {}

  for (const att of attachments) {
    const entry = rawAttLabels[att.id]
    const mapped: Partial<Record<LanguageCode, string>> = {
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
 * Calls the Admin-authenticated server endpoint (`/api/translate-knowledge`, with
 * automatic fallback to Supabase Edge Function `translate-knowledge`) to convert a
 * single-language Knowledge Desk post into English, Kiswahili, and Español while
 * preserving Markdown structure and Tanzanian mining terminology.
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

  const detectedSource: LanguageCode =
    input.source_lang ??
    detectKnowledgeLanguage(
      `${base.title}\n${base.summary}\n${base.body_content}`,
    )

  const targetLangs =
    input.target_langs && input.target_langs.length > 0
      ? Array.from(new Set<LanguageCode>(input.target_langs))
      : [...VALID_LANGS]

  const fallbackAttachmentLabels: Record<
    string,
    Partial<Record<LanguageCode, string>>
  > = {}
  for (const att of attachments) {
    fallbackAttachmentLabels[att.id] = {
      en: att.label,
      sw: att.label,
      es: att.label,
    }
  }

  const fallbackResult = (error: string): AutoTranslateKnowledgeResult => ({
    ok: false,
    sourceLang: detectedSource,
    provider: 'fallback',
    translations: {
      en: { ...base },
      sw: { ...base },
      es: { ...base },
    },
    attachmentLabels: fallbackAttachmentLabels,
    error,
  })

  // If no non-source target language was requested, skip network call immediately.
  if (!targetLangs.some((t) => t !== detectedSource)) {
    return {
      ok: true,
      sourceLang: detectedSource,
      provider: 'identity',
      translations: {
        en: { ...base },
        sw: { ...base },
        es: { ...base },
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

  // 1. Primary: same-origin Vercel serverless endpoint (`/api/translate-knowledge`)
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
        // Do not retry on explicit auth/validation rejections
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

  // 2. Fallback: Supabase Edge Function (`translate-knowledge`)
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
        // Fall through to safe fallback result
      }
    }
  }

  return fallbackResult(
    primaryError || 'Auto-translation service temporarily unavailable.',
  )
}

import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient'
import { waitForAuthReady } from './supabaseAuth'
import {
  detectKnowledgeLanguage,
  getCachedArticleLocalization,
  toKnowledgeLang,
  type KnowledgeLang,
} from './knowledgeTranslate'
import type { LanguageCode } from '../i18n'
import type {
  Json,
  KnowledgeArticleRecord,
  KnowledgeArticleStatus,
  KnowledgeAttachmentRecord,
  KnowledgeContentSection,
  KnowledgeLocaleTranslation,
  KnowledgePillar,
} from '../types/database'

export const KNOWLEDGE_UPDATED_EVENT = 'mineconnect:knowledge-updated'
export const KNOWLEDGE_MEDIA_BUCKET = 'knowledge-media'
export const KNOWLEDGE_IMAGE_MAX_BYTES = 5 * 1024 * 1024 // 5 MB
export const KNOWLEDGE_ATTACHMENT_MAX_BYTES = 15 * 1024 * 1024 // 15 MB

const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp'])
const ALLOWED_IMAGE_EXT_RE = /\.(jpe?g|png|webp)$/i
const ALLOWED_ATTACHMENT_EXT_RE = /\.(pdf|docx?|xlsx?|jpe?g|png|webp)$/i
const BLOCKED_EXT_RE =
  /\.(svg|svgz|html?|xhtml|js|mjs|cjs|ts|xml|php|exe|sh|bat|cmd|msi|dll|ps1)$/i

export interface KnowledgePillarMeta {
  id: KnowledgePillar
  label: string
  shortLabel: string
  scope: string
  isDatedNews: boolean
  badgeClasses: string
  accentLabel: string
  defaultSubtopic: string
  defaultAuthority: string
}

export const KNOWLEDGE_PILLAR_ORDER: readonly KnowledgePillar[] = [
  'madini_licensing',
  'compliance_trade',
  'mining_education',
  'sector_news',
]

export const KNOWLEDGE_PILLARS: Record<KnowledgePillar, KnowledgePillarMeta> = {
  madini_licensing: {
    id: 'madini_licensing',
    label: 'Madini Portal and Licensing',
    shortLabel: 'Madini and Licensing',
    scope:
      'Step-by-step guides to portal.madini.go.tz registration, GePG control-number payments, and comparing PML, PL, ML, SML, Processing, and Dealer/Broker rights under the Mining Act (Cap. 123).',
    isDatedNews: false,
    badgeClasses: 'border-[#B85D19]/35 bg-[#FDF6EE] text-[#9A470E]',
    accentLabel: 'Evergreen Licensing Guide',
    defaultSubtopic: 'Online Cadastre Guide',
    defaultAuthority: 'Tume ya Madini (Tanzania Mining Commission)',
  },
  compliance_trade: {
    id: 'compliance_trade',
    label: 'Compliance and Mineral Trade',
    shortLabel: 'Compliance and Trade',
    scope:
      'Section 87 royalty benchmarks, Local Content Plans, Integrity Pledge, NEMC EIA, CSR plans, Masoko ya Madini valuation, domestic gold set-aside rules, export permits, and pre-deal cadastre due diligence.',
    isDatedNews: false,
    badgeClasses: 'border-[#B7D7C4] bg-[#E7F3EC] text-[#14532D]',
    accentLabel: 'Regulatory and Trade Reference',
    defaultSubtopic: 'Fiscal and Regulatory Compliance',
    defaultAuthority: 'Mining Act Cap. 123 · Tume ya Madini · NEMC · TRA',
  },
  mining_education: {
    id: 'mining_education',
    label: 'Mining Education and Careers',
    shortLabel: 'Education and Careers',
    scope:
      'Accredited Tanzanian mining engineering, metallurgy, and geoscience pathways—featuring UDSM School of Mines and Geosciences (SoMG), MRI Dodoma, VETA trades, and ERB / TGS registration.',
    isDatedNews: false,
    badgeClasses: 'border-[#DDD4C4] bg-[#F3EFE6] text-[#1C1917]',
    accentLabel: 'Accredited Directory',
    defaultSubtopic: 'Universities, Institutes and Careers',
    defaultAuthority: 'UDSM SoMG · MRI Dodoma · VETA · ERB · TGS',
  },
  sector_news: {
    id: 'sector_news',
    label: 'Sector News and Notices',
    shortLabel: 'Sector News',
    scope:
      'Dated circulars, Tume ya Madini licensing updates, indicative pricing announcements, and Tanzania Mining and Investment Conference (TMIC) policy briefs sorted newest-first.',
    isDatedNews: true,
    badgeClasses: 'border-[#E6C57A] bg-[#FEF3C7] text-[#78350F]',
    accentLabel: 'Dated Sector Notice',
    defaultSubtopic: 'Commission Notice and Sector Brief',
    defaultAuthority: 'Ministry of Minerals and Tume ya Madini',
  },
}

const LOCALIZED_PILLAR_COPY: Record<
  'sw',
  Record<
    KnowledgePillar,
    { label: string; shortLabel: string; scope: string; accentLabel: string }
  >
> = {
  sw: {
    madini_licensing: {
      label: 'Mfumo wa Madini na Leseni',
      shortLabel: 'Madini na Leseni',
      scope:
        'Miongozo ya hatua kwa hatua ya usajili kwenye portal.madini.go.tz, malipo kwa namba ya GePG na ulinganisho wa leseni za PML, PL, ML, SML, Uchenjuaji na Biashara (Dealer/Broker) chini ya Sheria ya Madini (Sura ya 123).',
      accentLabel: 'Mwongozo wa Leseni',
    },
    compliance_trade: {
      label: 'Uzingatiaji na Biashara ya Madini',
      shortLabel: 'Uzingatiaji na Biashara',
      scope:
        'Viwango vya mrabaha (Kifungu 87), Local Content, Kiapo cha Uadilifu, Cheti cha NEMC, CSR, uthamini katika Masoko ya Madini, utengaji wa dhahabu ya ndani, vibali vya kusafirisha nje na uhakiki kabla ya mkataba.',
      accentLabel: 'Rejea ya Kisheria na Biashara',
    },
    mining_education: {
      label: 'Elimu ya Madini na Taaluma',
      shortLabel: 'Elimu na Taaluma',
      scope:
        'Vyuo na programu zinazotambulika za uhandisi wa madini, uchenjuaji na jiolojia Tanzania—UDSM School of Mines and Geosciences (SoMG), Chuo cha Madini (MRI) Dodoma, VETA na usajili wa ERB / TGS.',
      accentLabel: 'Orodha ya Elimu na Taaluma',
    },
    sector_news: {
      label: 'Habari za Sekta na Matangazo',
      shortLabel: 'Habari na Matangazo',
      scope:
        'Matangazo yenye tarehe, miongozo ya Tume ya Madini, taarifa za bei elekezi za madini na muhtasari wa Mkutano wa Madini na Uwekezaji Tanzania (TMIC), yakiwa yamepangwa kuanzia mapya zaidi.',
      accentLabel: 'Taarifa ya Sekta Yenye Tarehe',
    },
  },
}

export function getLocalizedPillarMeta(
  pillar: KnowledgePillar,
  rawLang: LanguageCode | KnowledgeLang = 'en',
): KnowledgePillarMeta {
  const lang = toKnowledgeLang(rawLang)
  const base = KNOWLEDGE_PILLARS[pillar]
  if (lang === 'en') return base
  const override = LOCALIZED_PILLAR_COPY.sw[pillar]
  if (!override) return base
  return {
    ...base,
    label: override.label,
    shortLabel: override.shortLabel,
    scope: override.scope,
    accentLabel: override.accentLabel,
  }
}

export const KNOWLEDGE_PILLAR_LIST: readonly KnowledgePillarMeta[] =
  KNOWLEDGE_PILLAR_ORDER.map((id) => KNOWLEDGE_PILLARS[id])

export function slugifyKnowledgeTitle(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120)
}

const SHORT_MONTHS_EN = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const

const SHORT_MONTHS_SW = [
  'Jan',
  'Feb',
  'Mac',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Okt',
  'Nov',
  'Des',
] as const

export function formatKnowledgeDate(
  iso?: string | null,
  rawLang: LanguageCode | KnowledgeLang = 'en',
): string {
  const lang = toKnowledgeLang(rawLang)
  if (!iso) {
    return lang === 'sw' ? 'Imethibitishwa Hivi Karibuni' : 'Recently Verified'
  }
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) {
    return lang === 'sw' ? 'Imethibitishwa Hivi Karibuni' : 'Recently Verified'
  }
  const d = new Date(ts)
  const months = lang === 'sw' ? SHORT_MONTHS_SW : SHORT_MONTHS_EN
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}

export function formatKnowledgeReadTime(
  minutes?: number | null,
  rawLang: LanguageCode | KnowledgeLang = 'en',
): string {
  const lang = toKnowledgeLang(rawLang)
  const mins =
    Number.isFinite(Number(minutes)) && Number(minutes) >= 1
      ? Math.round(Number(minutes))
      : 5
  return lang === 'sw' ? `Dakika ${mins} za kusoma` : `${mins} min read`
}

export function formatKnowledgeFileSize(bytes?: number | null): string {
  const n = Number(bytes ?? 0)
  if (!Number.isFinite(n) || n <= 0) return ''
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(2)} MB`
}

export interface KnowledgeFormatMeta {
  ext: string
  badge: string
  formatLabel: string
  neutralFileName: string
  isImage: boolean
}

const RAW_FILENAME_EXT_RE =
  /\.(jpe?g|png|webp|gif|bmp|tiff?|heic|avif|pdf|docx?|xlsx?|csv|pptx?|txt|rtf|zip)$/i
const CAMERA_OR_SYSTEM_PREFIX_RE =
  /^(img|dsc|pxl|mvimg|vid|scan|doc|file|screenshot|screen[\s_-]?shot|whatsapp[\s_-]?image|photo|picture|image|untitled|document[\s_-]?final|copy[\s_-]?of)[\s_-]*\d*$/i
const UUID_OR_TIMESTAMP_PREFIX_RE =
  /(?:^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|^\d{10,14}[-_])/i
const STORAGE_OR_FS_PATH_RE =
  /(?:^https?:\/\/|[\\/]|^[a-z]:|storage\/v1\/object|knowledge-media\/|^(?:covers|media|docs|attachments|inline|cover)\/)/i

/**
 * Detects raw filenames, camera identifiers, local directory paths, storage keys, or URLs
 * so they are never exposed in public editorial labels, captions, or alt attributes.
 */
export function looksLikeRawFilenameOrPath(raw?: string | null): boolean {
  const text = (raw || '').trim()
  if (!text) return true
  if (RAW_FILENAME_EXT_RE.test(text)) return true
  if (STORAGE_OR_FS_PATH_RE.test(text)) return true
  if (UUID_OR_TIMESTAMP_PREFIX_RE.test(text)) return true
  if (CAMERA_OR_SYSTEM_PREFIX_RE.test(text)) return true
  // Detect camera/device patterns with numeric suffixes like "IMG 20261203 101522" or "DSC_0492"
  if (/^(?:img|dsc|pxl|mvimg|whatsapp\s+image|screenshot)[\s_-]+\d/i.test(text)) {
    return true
  }
  return false
}

function inferCleanExtension(
  mimeType?: string | null,
  fileUrl?: string | null,
  fileName?: string | null,
): string {
  const mime = (mimeType || '').toLowerCase().trim()
  if (mime === 'application/pdf') return 'pdf'
  if (mime === 'application/msword') return 'doc'
  if (
    mime ===
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'docx'
  }
  if (mime === 'application/vnd.ms-excel') return 'xls'
  if (
    mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ) {
    return 'xlsx'
  }
  if (mime === 'image/webp') return 'webp'
  if (mime === 'image/png') return 'png'
  if (mime === 'image/jpeg' || mime === 'image/jpg') return 'jpg'

  const probe = `${fileUrl || ''} ${fileName || ''}`.split('?')[0].toLowerCase()
  const extMatch = /\.(pdf|docx|doc|xlsx|xls|webp|png|jpe?g)\b/.exec(probe)
  if (extMatch) {
    return extMatch[1] === 'jpeg' ? 'jpg' : extMatch[1]
  }
  return 'file'
}

/**
 * Returns a localized (EN/SW), neutral format label and badge with zero raw filename leakage.
 */
export function getKnowledgeFormatMeta(
  mimeType?: string | null,
  fileUrl?: string | null,
  fileName?: string | null,
  rawLang: LanguageCode | KnowledgeLang = 'en',
): KnowledgeFormatMeta {
  const lang = toKnowledgeLang(rawLang)
  const ext = inferCleanExtension(mimeType, fileUrl, fileName)

  if (ext === 'pdf') {
    return {
      ext,
      badge: 'PDF',
      formatLabel: lang === 'sw' ? 'Nyaraka ya PDF' : 'PDF Document',
      neutralFileName: 'document.pdf',
      isImage: false,
    }
  }
  if (ext === 'docx' || ext === 'doc') {
    return {
      ext,
      badge: ext.toUpperCase(),
      formatLabel: lang === 'sw' ? 'Nyaraka ya Maandishi' : 'Word Document',
      neutralFileName: `document.${ext}`,
      isImage: false,
    }
  }
  if (ext === 'xlsx' || ext === 'xls') {
    return {
      ext,
      badge: ext.toUpperCase(),
      formatLabel: lang === 'sw' ? 'Jedwali la Rejea' : 'Reference Sheet',
      neutralFileName: `reference-sheet.${ext}`,
      isImage: false,
    }
  }
  if (ext === 'webp' || ext === 'jpg' || ext === 'png') {
    return {
      ext,
      badge: 'IMAGE',
      formatLabel: lang === 'sw' ? 'Picha ya Rejea' : 'Reference Visual',
      neutralFileName: `visual.${ext}`,
      isImage: true,
    }
  }
  return {
    ext: 'file',
    badge: 'DOC',
    formatLabel: lang === 'sw' ? 'Nyaraka ya Ziada' : 'Supporting Document',
    neutralFileName: 'document',
    isImage: false,
  }
}

export function extractFirstInlineImageUrl(
  markdown?: string | null,
): string | null {
  if (!markdown) return null
  const match = /!\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/.exec(markdown)
  if (!match?.[1]) return null
  const url = match[1].trim()
  return /^https?:\/\//i.test(url) && url.length <= 1500 ? url : null
}

export function isValidKnowledgePillar(raw: unknown): raw is KnowledgePillar {
  return (
    raw === 'madini_licensing' ||
    raw === 'compliance_trade' ||
    raw === 'mining_education' ||
    raw === 'sector_news'
  )
}

export function sectionsToMarkdown(sections: KnowledgeContentSection[]): string {
  return sections
    .map((sec) => {
      const parts: string[] = []
      if (sec.heading.trim()) parts.push(`## ${sec.heading.trim()}`)
      if (sec.body.trim()) parts.push(sec.body.trim())
      if (sec.steps && sec.steps.length > 0) {
        parts.push(
          sec.steps
            .map((step, i) => `${i + 1}. ${step.trim()}`)
            .join('\n'),
        )
      }
      if (sec.callout?.trim()) {
        parts.push(`> ${sec.callout.trim()}`)
      }
      return parts.join('\n\n')
    })
    .filter(Boolean)
    .join('\n\n')
}

function normalizeSections(raw: unknown): KnowledgeContentSection[] {
  if (!Array.isArray(raw)) return []
  const out: KnowledgeContentSection[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const heading = typeof rec.heading === 'string' ? rec.heading.trim() : ''
    const body = typeof rec.body === 'string' ? rec.body.trim() : ''
    if (!heading && !body) continue
    const steps = Array.isArray(rec.steps)
      ? rec.steps
          .map((s) => (typeof s === 'string' ? s.trim() : ''))
          .filter(Boolean)
      : undefined
    const callout =
      typeof rec.callout === 'string' && rec.callout.trim()
        ? rec.callout.trim()
        : undefined
    out.push({
      heading: heading || 'Overview',
      body,
      ...(steps && steps.length > 0 ? { steps } : {}),
      ...(callout ? { callout } : {}),
    })
  }
  return out
}

function normalizeAttachments(raw: unknown): KnowledgeAttachmentRecord[] {
  if (!Array.isArray(raw)) return []
  const out: KnowledgeAttachmentRecord[] = []
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i]
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const fileUrl = typeof rec.file_url === 'string' ? rec.file_url.trim() : ''
    if (!fileUrl || !/^https?:\/\//i.test(fileUrl)) continue
    const rawMime =
      typeof rec.mime_type === 'string' ? rec.mime_type : 'application/octet-stream'
    const rawFileName =
      typeof rec.file_name === 'string' ? rec.file_name.trim() : ''
    const formatMeta = getKnowledgeFormatMeta(rawMime, fileUrl, rawFileName, 'en')

    const labelsObj: Partial<Record<string, string>> = {}
    if (rec.labels && typeof rec.labels === 'object' && !Array.isArray(rec.labels)) {
      for (const [k, v] of Object.entries(rec.labels as Record<string, unknown>)) {
        const cleanKey = k.toLowerCase()
        if (cleanKey !== 'en' && cleanKey !== 'sw') continue
        if (typeof v === 'string' && v.trim() && !looksLikeRawFilenameOrPath(v)) {
          labelsObj[cleanKey] = v.trim()
        }
      }
    }

    const rawLabel = typeof rec.label === 'string' ? rec.label.trim() : ''
    const cleanLabel =
      rawLabel && !looksLikeRawFilenameOrPath(rawLabel)
        ? rawLabel
        : formatMeta.formatLabel

    out.push({
      id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `att-${i}`,
      label: cleanLabel,
      ...(Object.keys(labelsObj).length > 0 ? { labels: labelsObj } : {}),
      // Never retain local filenames or personal paths
      file_name: formatMeta.neutralFileName,
      file_url: fileUrl,
      mime_type: rawMime,
      file_size_bytes: Number(rec.file_size_bytes ?? 0) || 0,
      storage_path:
        typeof rec.storage_path === 'string' && rec.storage_path.trim()
          ? rec.storage_path.trim()
          : null,
    })
  }
  return out
}

function normalizeTranslations(
  raw: unknown,
): Partial<Record<string, KnowledgeLocaleTranslation>> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: Partial<Record<string, KnowledgeLocaleTranslation>> = {}
  for (const [locale, val] of Object.entries(raw as Record<string, unknown>)) {
    const cleanLocale = locale.toLowerCase()
    if (cleanLocale !== 'en' && cleanLocale !== 'sw') continue
    if (!val || typeof val !== 'object' || Array.isArray(val)) continue
    const rec = val as Record<string, unknown>
    const entry: KnowledgeLocaleTranslation = {}
    if (typeof rec.title === 'string' && rec.title.trim()) {
      entry.title = rec.title.trim()
    }
    if (typeof rec.subtopic_tag === 'string' && rec.subtopic_tag.trim()) {
      entry.subtopic_tag = rec.subtopic_tag.trim()
    }
    if (typeof rec.summary === 'string' && rec.summary.trim()) {
      entry.summary = rec.summary.trim()
    }
    if (typeof rec.body_content === 'string' && rec.body_content.trim()) {
      entry.body_content = rec.body_content.trim()
    }
    if (typeof rec.source_authority === 'string' && rec.source_authority.trim()) {
      entry.source_authority = rec.source_authority.trim()
    }
    if (Array.isArray(rec.content_sections)) {
      const secs = normalizeSections(rec.content_sections)
      if (secs.length > 0) entry.content_sections = secs
    }
    if (Array.isArray(rec.checklist)) {
      const list = rec.checklist
        .map((c) => (typeof c === 'string' ? c.trim() : ''))
        .filter(Boolean)
      if (list.length > 0) entry.checklist = list
    }
    if (Object.keys(entry).length > 0) {
      out[locale.toLowerCase()] = entry
    }
  }
  return out
}

function normalizeArticleRow(
  raw: Record<string, unknown>,
): KnowledgeArticleRecord | null {
  const id = typeof raw.id === 'string' ? raw.id : ''
  const slug = typeof raw.slug === 'string' ? raw.slug.trim().toLowerCase() : ''
  const title = typeof raw.title === 'string' ? raw.title.trim() : ''
  if (!slug || !title) return null

  const pillar: KnowledgePillar = isValidKnowledgePillar(raw.pillar)
    ? raw.pillar
    : 'madini_licensing'
  const status: KnowledgeArticleStatus =
    raw.status === 'published' ? 'published' : 'draft'
  const checklist = Array.isArray(raw.checklist)
    ? raw.checklist
        .map((c) => (typeof c === 'string' ? c.trim() : ''))
        .filter(Boolean)
    : []
  const sections = normalizeSections(raw.content_sections)
  const rawBody =
    typeof raw.body_content === 'string' ? raw.body_content.trim() : ''
  const readTime = Number(raw.read_time_minutes)
  const coverUrl =
    typeof raw.cover_image_url === 'string' &&
    /^https?:\/\//i.test(raw.cover_image_url.trim())
      ? raw.cover_image_url.trim()
      : null

  return {
    id: id || slug,
    slug,
    title,
    pillar,
    subtopic_tag:
      typeof raw.subtopic_tag === 'string' ? raw.subtopic_tag.trim() : '',
    summary: typeof raw.summary === 'string' ? raw.summary.trim() : '',
    body_content: rawBody || sectionsToMarkdown(sections),
    cover_image_url: coverUrl,
    attachments: normalizeAttachments(raw.attachments),
    content_sections: sections,
    checklist,
    translations: normalizeTranslations(raw.translations),
    source_authority:
      typeof raw.source_authority === 'string' ? raw.source_authority.trim() : '',
    read_time_minutes:
      Number.isFinite(readTime) && readTime >= 1 && readTime <= 60
        ? Math.round(readTime)
        : 5,
    status,
    published_at:
      typeof raw.published_at === 'string' && raw.published_at.trim()
        ? raw.published_at
        : null,
    created_at:
      typeof raw.created_at === 'string' ? raw.created_at : undefined,
    updated_at:
      typeof raw.updated_at === 'string' && raw.updated_at.trim()
        ? raw.updated_at
        : new Date().toISOString(),
  }
}

export interface ResolvedKnowledgeAttachment {
  id: string
  localizedLabel: string
  hasCustomLabel: boolean
  formatBadge: string
  formatLabel: string
  file_url: string
  file_size_bytes: number
  isImage: boolean
}

export interface ResolvedKnowledgeArticle {
  id: string
  slug: string
  pillar: KnowledgePillar
  title: string
  subtopic_tag: string
  summary: string
  body_content: string
  content_sections: KnowledgeContentSection[]
  checklist: string[]
  source_authority: string
  cover_image_url: string | null
  featured_image_url: string | null
  featured_image_source: 'cover' | 'inline' | 'attachment' | null
  attachments: ResolvedKnowledgeAttachment[]
  document_attachments: ResolvedKnowledgeAttachment[]
  gallery_attachments: ResolvedKnowledgeAttachment[]
  read_time_minutes: number
  status: KnowledgeArticleStatus
  published_at: string | null
  updated_at: string
  hasLocaleTranslation: boolean
  needsAutoLocalization: boolean
}

/**
 * Resolves localized article fields for `en` or `sw` (reading `translations[lang]` first,
 * then top-level columns, then alternate locale fallback), promotes the prominent 16:9
 * front-header image (`cover_image_url` -> first inline image -> first image attachment),
 * strips all raw filenames/paths, and signals whether a legacy DB row needs on-demand
 * EN <-> SW localization.
 */
export function resolveLocalizedArticle(
  rawArticle: KnowledgeArticleRecord,
  rawLang: LanguageCode | KnowledgeLang,
): ResolvedKnowledgeArticle {
  const lang: KnowledgeLang = toKnowledgeLang(rawLang)
  const otherLang: KnowledgeLang = lang === 'sw' ? 'en' : 'sw'

  // Merge any cached on-demand translation before resolving
  const article = getCachedArticleLocalization(rawArticle, lang)

  const targetTr = article.translations?.[lang]
  const otherTr = article.translations?.[otherLang]

  const resolveTrBody = (tr?: KnowledgeLocaleTranslation): string =>
    tr?.body_content?.trim() ||
    (tr?.content_sections && tr.content_sections.length > 0
      ? sectionsToMarkdown(tr.content_sections)
      : '')

  const baseBody =
    article.body_content.trim() || sectionsToMarkdown(article.content_sections)
  const targetBody = resolveTrBody(targetTr)
  const otherBody = resolveTrBody(otherTr)

  const body = targetBody || baseBody || otherBody

  const attachments: ResolvedKnowledgeAttachment[] = (article.attachments ?? []).map(
    (att) => {
      const formatMeta = getKnowledgeFormatMeta(
        att.mime_type,
        att.file_url,
        att.file_name,
        lang,
      )
      const enFormatMeta = getKnowledgeFormatMeta(
        att.mime_type,
        att.file_url,
        att.file_name,
        'en',
      )
      const swFormatMeta = getKnowledgeFormatMeta(
        att.mime_type,
        att.file_url,
        att.file_name,
        'sw',
      )

      const isDefaultFormatLabel = (val: string) => {
        const lower = val.toLowerCase()
        return (
          lower === enFormatMeta.formatLabel.toLowerCase() ||
          lower === swFormatMeta.formatLabel.toLowerCase()
        )
      }

      const pickClean = (candidate?: string | null): string => {
        const trimmed = (candidate || '').trim()
        if (!trimmed || looksLikeRawFilenameOrPath(trimmed)) return ''
        if (isDefaultFormatLabel(trimmed)) return ''
        return trimmed
      }

      const cleanTarget = pickClean(att.labels?.[lang])
      const cleanBase = pickClean(att.label)
      const cleanOther = pickClean(att.labels?.[otherLang])
      const localizedLabel =
        cleanTarget || cleanBase || cleanOther || formatMeta.formatLabel
      const hasCustomLabel = Boolean(cleanTarget || cleanBase || cleanOther)

      return {
        id: att.id,
        localizedLabel,
        hasCustomLabel,
        formatBadge: formatMeta.badge,
        formatLabel: formatMeta.formatLabel,
        file_url: att.file_url,
        file_size_bytes: att.file_size_bytes,
        isImage: formatMeta.isImage,
      }
    },
  )

  // Resolve prominent front-header image: cover -> first inline image -> first image attachment
  let featured_image_url: string | null = article.cover_image_url || null
  let featured_image_source: 'cover' | 'inline' | 'attachment' | null =
    featured_image_url ? 'cover' : null

  if (!featured_image_url) {
    const inlineImg =
      extractFirstInlineImageUrl(body) ||
      extractFirstInlineImageUrl(article.body_content)
    if (inlineImg) {
      featured_image_url = inlineImg
      featured_image_source = 'inline'
    }
  }

  let promotedAttachmentId: string | null = null
  if (!featured_image_url) {
    const firstImageAtt = attachments.find((a) => a.isImage)
    if (firstImageAtt) {
      featured_image_url = firstImageAtt.file_url
      featured_image_source = 'attachment'
      promotedAttachmentId = firstImageAtt.id
    }
  }

  const document_attachments = attachments.filter((a) => !a.isImage)
  const gallery_attachments = attachments.filter(
    (a) => a.isImage && a.id !== promotedAttachmentId,
  )

  const resolvedTitle =
    targetTr?.title?.trim() || article.title.trim() || otherTr?.title?.trim() || ''
  const resolvedSubtopic =
    targetTr?.subtopic_tag?.trim() ||
    article.subtopic_tag.trim() ||
    otherTr?.subtopic_tag?.trim() ||
    ''
  const resolvedSummary =
    targetTr?.summary?.trim() ||
    article.summary.trim() ||
    otherTr?.summary?.trim() ||
    ''
  const resolvedAuthority =
    targetTr?.source_authority?.trim() ||
    article.source_authority.trim() ||
    otherTr?.source_authority?.trim() ||
    ''
  const resolvedChecklist =
    targetTr?.checklist && targetTr.checklist.length > 0
      ? targetTr.checklist
      : article.checklist.length > 0
        ? article.checklist
        : otherTr?.checklist ?? []

  // Determine whether the resolved article prose actually matches the requested language (`en` | `sw`).
  // Even if `translations[lang]` exists in Postgres, if it holds untranslated prose in the opposite
  // language (e.g. Swahili authored text stored before EN backfill), flag `needsAutoLocalization`.
  const detectedDisplayedLang = detectKnowledgeLanguage(
    `${resolvedTitle}\n${resolvedSummary}\n${body}`,
  )
  const hasValidTargetTranslation =
    Boolean(targetTr && (targetTr.title?.trim() || targetBody)) &&
    detectedDisplayedLang === lang
  const needsAutoLocalization =
    detectedDisplayedLang !== lang && !article.id.startsWith('seed-')

  return {
    id: article.id,
    slug: article.slug,
    pillar: article.pillar,
    title: resolvedTitle,
    subtopic_tag: resolvedSubtopic,
    summary: resolvedSummary,
    body_content: body,
    content_sections:
      targetTr?.content_sections && targetTr.content_sections.length > 0
        ? targetTr.content_sections
        : article.content_sections.length > 0
          ? article.content_sections
          : otherTr?.content_sections ?? [],
    checklist: resolvedChecklist,
    source_authority: resolvedAuthority,
    cover_image_url: article.cover_image_url,
    featured_image_url,
    featured_image_source,
    attachments,
    document_attachments,
    gallery_attachments,
    read_time_minutes: article.read_time_minutes,
    status: article.status,
    published_at: article.published_at,
    updated_at: article.updated_at,
    hasLocaleTranslation:
      hasValidTargetTranslation || detectedDisplayedLang === lang,
    needsAutoLocalization,
  }
}

function sortKnowledgeArticles(
  articles: KnowledgeArticleRecord[],
): KnowledgeArticleRecord[] {
  return [...articles].sort((a, b) => {
    const timeA = Date.parse(a.published_at || a.updated_at || '') || 0
    const timeB = Date.parse(b.published_at || b.updated_at || '') || 0
    return timeB - timeA
  })
}

function notifyKnowledgeUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(KNOWLEDGE_UPDATED_EVENT))
  }
}

function isMissingTableError(
  error: { code?: string; message?: string } | null,
): boolean {
  if (!error) return false
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    /relation .* does not exist|could not find the table/i.test(
      error.message || '',
    )
  )
}

/**
 * Verified Four-Pillar Bilingual (EN + SW) Seed Briefs.
 * Mirrors migrations 20261203000001 + 20261203000002 cleanly.
 */
export const SEED_KNOWLEDGE_ARTICLES: readonly KnowledgeArticleRecord[] = [
  {
    id: 'seed-madini-portal-cadastre',
    slug: 'registering-lodging-applications-madini-cadastre-portal',
    title:
      'Registering and Lodging Applications on the Tanzania Mining Cadastre (portal.madini.go.tz)',
    pillar: 'madini_licensing',
    subtopic_tag: 'Online Cadastre Guide',
    summary:
      'Step-by-step operational guide to setting up a Mining Commission cadastre account, verifying open grid blocks, paying via GePG control numbers, preserving first-in-time priority, and avoiding arrears or late-renewal penalties.',
    body_content: `## 1. Creating and Activating Your Cadastre Account

All mineral right applications, renewals, transfers, and annual rent filings in mainland Tanzania are administered through the Mining Commission Online Mining Cadastre Portal ([portal.madini.go.tz](https://portal.madini.go.tz)). Applicants register either as an **Individual** (Tanzanian citizen with NIDA) or as a **Corporate Entity** (BRELA Certificate of Incorporation, Memorandum and Articles, TIN, and authorized director credentials).

1. Navigate to [portal.madini.go.tz](https://portal.madini.go.tz) and select **Applicant Registration** (Individual or Company).
2. Enter exact legal identity details matching your **NIDA** or **BRELA** incorporation certificate and **TRA TIN**.
3. Upload certified identification and corporate authorization letters where prompted, then confirm your account via the registered email/SMS OTP.
4. Confirm your **Resident Mines Office (RMO)** jurisdiction so correspondence and site verification notices route to the correct region.

## 2. Verifying Open Coordinates on the Public Cadastre Map

Before preparing an application fee payment, inspect the Tanzania Mining Cadastre Map Portal to confirm that your target graticule cells are free of overlapping active licences, pending applications, national parks, forest reserves, or restricted buffer zones. Tanzania applies a strict **first-in-time priority rule**: the earliest complete application lodged over an open block holds priority.

1. Open the Mining Commission public cadastre map and enter your **WGS84 / Arc 1960** corner coordinates.
2. Check for overlaps with existing **PML, PL, ML, SML**, or reserved areas and verify surface-land status.
3. Record exact corner coordinates and compute total area in hectares or square kilometres.

## 3. GePG Control Numbers, Priority and Avoiding Arrears

Once your digital application form and attachments are submitted on \`portal.madini.go.tz\`, the system generates a **Government e-Payment Gateway (GePG)** control number. Applications are queued for priority processing only upon confirmed payment.

1. Generate the **GePG control number** inside the portal and settle payment via commercial bank or approved mobile money channels before expiry.
2. Retain the official GePG receipt and verify that portal status updates from *Pending Payment* to *Lodged / Under Review*.
3. Track statutory annual rent deadlines and submit renewals well ahead of statutory windows (**at least 3 months before expiry for PML** and **at least 6 months for ML/SML**).

> **Advisory Notice:** Statutory application fees, annual rent rates, and portal workflows are governed by official Government Notices and Mining Commission directives. Always confirm current schedules directly on [portal.madini.go.tz](https://portal.madini.go.tz) prior to lodging or remitting funds.`,
    cover_image_url: null,
    attachments: [],
    content_sections: [],
    checklist: [
      'Active portal.madini.go.tz account matching NIDA (individual) or BRELA + TIN (company)',
      'Verified open block coordinates checked against the public Mining Cadastre Map',
      'Complete technical work programme, financial capability proof, and Integrity Pledge',
      'GePG control-number payment settled within validity window to lock first-in-time priority',
      'Calendar reminders for annual rent and statutory renewal windows (3 months PML / 6 months ML and SML)',
    ],
    translations: {
      sw: {
        title:
          'Usajili na Uwasilishaji wa Maombi kwenye Mfumo wa Kadasta ya Madini (portal.madini.go.tz)',
        subtopic_tag: 'Mwongozo wa Kadasta Mtandaoni',
        summary:
          'Mwongozo wa hatua kwa hatua wa kufungua akaunti kwenye mfumo wa Tume ya Madini, kuhakiki mipaka ya maeneo yaliyo wazi, kulipa kwa namba ya kumbukumbu ya GePG, kulinda kipaumbele cha maombi na kuepuka malimbikizo ya kodi ya pango.',
        source_authority: 'Tume ya Madini Tanzania',
        body_content: `## 1. Kufungua na Kuwezesha Akaunti ya Kadasta

Maombi yote ya leseni za madini, uhuishaji, uhamisho wa leseni na malipo ya ada za mwaka Tanzania Bara yanasimamiwa kupitia mfumo wa kidijitali wa Tume ya Madini ([portal.madini.go.tz](https://portal.madini.go.tz)). Mwombaji anaweza kujisajili kama **Mtu Binafsi** (raia wa Tanzania mwenye NIDA) au **Kampuni / Ushirika** (Cheti cha BRELA, Katiba ya Kampuni, TIN na barua ya uidhinishaji wa wakurugenzi).

1. Fungua [portal.madini.go.tz](https://portal.madini.go.tz) kisha chagua **Usajili wa Mwombaji** (Mtu Binafsi au Kampuni).
2. Ingiza taarifa sahihi zinazolingana na **NIDA** au cheti cha usajili cha **BRELA** na namba ya mlipa kodi (**TRA TIN**).
3. Pakia nakala zilizothibitishwa za vitambulisho na barua ya uidhinishaji, kisha thibitisha akaunti kwa msimbo wa OTP kupitia barua pepe au SMS.
4. Hakiki **Ofisi ya Afisa Madini Mkazi (RMO)** ya mkoa husika ili taarifa na ukaguzi wa eneo vifike kwa wakati.

## 2. Kuhakiki Mipaka na Maeneo Yaliyo Wazi kwenye Ramani ya Kadasta

Kabla ya kulipa ada ya maombi, kagua ramani ya wazi ya Kadasta ya Madini ili kuhakikisha eneo unalolenga halina mwingiliano na leseni hai, maombi yanayosubiri, hifadhi za taifa, misitu ya hifadhi au maeneo tengefu. Tanzania inatumia kanuni ya **kipaumbele cha aliyewasilisha kwanza (first-in-time)**.

1. Ingiza majira ya nukta za pembe (**WGS84 / Arc 1960**) kwenye ramani ya wazi ya Tume ya Madini.
2. Hakikisha hakuna mwingiliano na leseni za **PML, PL, ML, SML** au maeneo yaliyotengwa.
3. Hifadhi majira sahihi ya eneo na ukubwa wake kwa hekta au kilomita za mraba.

## 3. Namba ya Malipo ya GePG, Kipaumbele na Kuepuka Adhabu

Baada ya kujaza fomu na kupakia viambatisho kwenye \`portal.madini.go.tz\`, mfumo hutoa **namba ya kumbukumbu ya malipo ya Serikali (GePG)**. Maombi huingizwa kwenye foleni ya kipaumbele baada tu ya malipo kuthibitishwa.

1. Tengeneza **namba ya GePG** ndani ya mfumo na ulipe kupitia benki au mitandao ya simu kabla ya muda wa namba hiyo kuisha.
2. Hifadhi risiti rasmi ya GePG na hakikisha hali ya ombi inabadilika kutoka *Pending Payment* kwenda *Lodged / Under Review*.
3. Fuatilia ada za pango la mwaka (annual rent) na wasilisha maombi ya uhuishaji mapema (**angalau miezi 3 kabla ya kwisha kwa PML** na **angalau miezi 6 kabla ya kwisha kwa ML/SML**).

> **Angalizo la Kisheria:** Viwango vya ada za maombi, pango la mwaka na taratibu za mfumo vinaongozwa na Matangazo rasmi ya Serikali (Government Notices). Thibitisha viwango vya sasa moja kwa moja kupitia [portal.madini.go.tz](https://portal.madini.go.tz) kabla ya kufanya malipo.`,
        checklist: [
          'Akaunti hai ya portal.madini.go.tz inayolingana na NIDA (binafsi) au BRELA + TIN (kampuni)',
          'Majira ya eneo yaliyohakikiwa kuwa wazi kwenye Ramani ya Kadasta ya Madini',
          'Mpango wa kazi ya kiufundi, uthibitisho wa uwezo wa kifedha na Kiapo cha Uadilifu (Integrity Pledge)',
          'Risiti ya malipo ya GePG iliyolipwa ndani ya muda ili kufunga kipaumbele cha maombi',
          'Kumbusho la ada ya pango la mwaka na muda wa kuhuisha leseni (miezi 3 PML / miezi 6 ML na SML)',
        ],
      },
    },
    source_authority: 'Tume ya Madini (Tanzania Mining Commission)',
    read_time_minutes: 6,
    status: 'published',
    published_at: '2026-11-28T09:00:00Z',
    updated_at: '2026-12-01T09:00:00Z',
  },
  {
    id: 'seed-mineral-rights-cap-123',
    slug: 'comparing-tanzanian-mineral-rights-mining-act-cap-123',
    title: 'Comparing Tanzanian Mineral Rights under the Mining Act, Cap. 123',
    pillar: 'madini_licensing',
    subtopic_tag: 'Mineral Rights Framework',
    summary:
      "Clear breakdown of Tanzania's statutory mineral right classes—PML, PL, ML, SML, Processing/Refining/Smelting, and Dealer/Broker licences—covering eligibility, tenure, renewal notice periods, and operational scope.",
    body_content: `## Primary Mining Licence (PML) — Small-Scale Citizen Operations

**Primary Mining Licences (PML)** are reserved exclusively for Tanzanian citizens or corporate bodies/partnerships wholly owned and controlled by Tanzanian citizens. PMLs cover small-scale prospecting and mining operations with a statutory tenure of **up to 7 years**, renewable upon compliance with work, safety, and rent obligations. Renewal applications must be lodged **at least 3 months before expiry**.

- **Eligibility:** Tanzanian citizen(s), cooperatives, or 100% citizen-owned companies registered in Tanzania.
- **Tenure and Renewal:** Valid for up to 7 years; submit renewal application at least 3 months before expiry via \`portal.madini.go.tz\`.
- **Technical Partnerships:** Foreign or local technical partners may support PML holders via compliant technical assistance, service contracts, or approved joint-venture structures under the Mining Act.

## Prospecting Licence (PL) — Systematic Exploration

A **Prospecting Licence (PL)** grants exclusive rights to explore for specified mineral groups (metallic, gemstones, industrial, building, or energy minerals) over defined graticular blocks. PL holders must execute approved exploration expenditure commitments, submit quarterly geological progress reports to the Mining Commission, and relinquish statutory portions at renewal intervals.

## Mining Licence (ML) and Special Mining Licence (SML)

Medium-scale operations (**Mining Licence — ML**) and large-scale capital-intensive developments (**Special Mining Licence — SML**) require a completed feasibility study, **NEMC Environmental Impact Assessment (EIA)** certificate, **Local Content Plan**, **Corporate Social Responsibility (CSR)** plan, and lawful land compensation/relocation compliance.

| Mineral Right | Primary Scope | Typical Tenure | Renewal Notice |
| --- | --- | --- | --- |
| PML | Small-scale citizen mining | Up to 7 years | At least 3 months before expiry |
| PL | Systematic exploration | Statutory exploration term | Per Mining Act relinquishment rules |
| ML | Medium-scale commercial mining | Up to 10 years | At least 6 months before expiry |
| SML | Large-scale commercial mining | Life of mine / statutory term | At least 6 months before expiry |

## Processing, Refining, Smelting and Mineral Trading Licences

Downstream value addition and mineral trading are licensed separately from extraction under Cap. 123. Standalone cyanidation/elution plants, crushers, refineries, or smelters require a **Processing, Refining, or Smelting Licence**. Commercial mineral buyers require either a **Mineral Dealer Licence** (authorized to buy, process, and export via official centres) or a **Broker Licence** (limited to buying from miners and selling exclusively to licensed Dealers inside Tanzania).

> **Advisory Notice:** Exact capital thresholds, tenure durations, relinquishment rules, and statutory fees are subject to amendments in the Mining Act (Cap. 123) and subsequent Government Notices. Confirm current terms on [portal.madini.go.tz](https://portal.madini.go.tz) before structuring transactions.`,
    cover_image_url: null,
    attachments: [],
    content_sections: [],
    checklist: [
      'Confirm citizenship/ownership eligibility (PML strictly reserved for Tanzanian citizens/entities)',
      'Match project capital scale and resource stage to PL, PML, ML, or SML requirements',
      'Observe mandatory renewal lead times (3 months minimum for PML; 6 months minimum for ML/SML)',
      'Obtain separate Processing, Refining, or Smelting Licences for standalone beneficiation plants',
      'Verify Dealer vs Broker authority before contracting any mineral off-take or purchase',
    ],
    translations: {
      sw: {
        title:
          'Ulinganisho wa Leseni za Madini Chini ya Sheria ya Madini, Sura ya 123',
        subtopic_tag: 'Mfumo wa Leseni za Madini',
        summary:
          'Ufafanuzi wa kina wa madaraja ya leseni za madini Tanzania—PML (raia pekee, miaka 7), PL, ML, SML, Leseni za Uchenjuaji/Usafishaji na Leseni za Wafanyabiashara (Dealer / Broker)—ikiwemo sifa, muda na masharti ya uhuishaji.',
        source_authority: 'Sheria ya Madini (Sura ya 123) na Tume ya Madini',
        body_content: `## Leseni ya Uchimbaji Mdogo (PML) — Kwa Raia wa Tanzania Pekee

**Leseni ya Uchimbaji Mdogo (Primary Mining Licence — PML)** imetengwa mahususi kwa raia wa Tanzania pekee au kampuni/ushirika unaomilikiwa na kuongozwa kwa asilimia 100 na raia wa Tanzania. PML hudumu kwa **hadi miaka 7**, na maombi ya uhuishaji lazima yawasilishwe **angalau miezi 3 kabla ya tarehe ya kwisha**.

- **Sifa za Mwombaji:** Raia wa Tanzania, vyama vya ushirika au kampuni zilizosajiliwa Tanzania zinazomilikiwa na raia pekee.
- **Muda na Uhuishaji:** Miaka 7; wasilisha maombi ya kuhuisha angalau miezi 3 kabla ya kumalizika kupitia \`portal.madini.go.tz\`.
- **Ubia wa Kiufundi:** Washirika wa ndani au nje wanaweza kutoa msaada wa kiufundi, mikataba ya huduma au ubia uliothibitishwa kwa mujibu wa Sheria ya Madini.

## Leseni ya Utafiti wa Madini (PL)

**Prospecting Licence (PL)** humpa mmiliki haki ya kipekee kufanya utafiti wa makundi maalum ya madini (metali, vito, madini ya viwandani, ujenzi au nishati). Mmiliki anawajibika kutekeleza mpango wa utafiti, kuwasilisha ripoti za robo mwaka Tume ya Madini na kurejesha sehemu ya eneo wakati wa uhuishaji kwa mujibu wa sheria.

## Leseni ya Uchimbaji wa Kati (ML) na Uchimbaji Mkubwa (SML)

Miradi ya kati (**Mining Licence — ML**) na miradi mikubwa ya mitaji (**Special Mining Licence — SML**) inahitaji upembuzi yakinifu (feasibility study), **Cheti cha Tathmini ya Athari kwa Mazingira (NEMC EIA)**, **Mpango wa Ushirikishwaji wa Wazawa (Local Content)**, **Mpango wa Uwajibikaji kwa Jamii (CSR)** na fidia halali ya ardhi.

| Aina ya Leseni | Matumizi Makuu | Muda wa Kawaida | Muda wa Kuomba Uhuishaji |
| --- | --- | --- | --- |
| PML | Uchimbaji mdogo (raia pekee) | Hadi miaka 7 | Angalau miezi 3 kabla ya kwisha |
| PL | Utafiti wa kitaalamu wa madini | Muda wa kisheria wa utafiti | Kwa masharti ya Sheria ya Madini |
| ML | Uchimbaji wa kati wa kibiashara | Hadi miaka 10 | Angalau miezi 6 kabla ya kwisha |
| SML | Uchimbaji mkubwa wa kibiashara | Uhai wa mgodi / muda wa kisheria | Angalau miezi 6 kabla ya kwisha |

## Leseni za Uchenjuaji, Usafishaji (Refining/Smelting) na Biashara (Dealer / Broker)

Uongezaji thamani na biashara ya madini vinahitaji leseni tofauti chini ya Sura ya 123. Mitambo ya uchenjuaji (cyanidation/elution), viwanda vya kusafisha au kuyeyusha madini vinahitaji **Processing, Refining au Smelting Licence**. Wanunuzi wa kibiashara wanahitaji **Mineral Dealer Licence** (ruhusa ya kununua, kuongeza thamani na kusafirisha nje) au **Broker Licence** (kununua kutoka kwa wachimbaji na kuuza kwa Dealers waliosajiliwa ndani ya Tanzania pekee).

> **Angalizo la Kisheria:** Viwango vya mitaji, muda wa leseni na ada za kisheria vinaweza kubadilika kupitia marekebisho ya Sheria ya Madini (Sura ya 123) na Matangazo ya Serikali. Hakiki masharti ya sasa kwenye [portal.madini.go.tz](https://portal.madini.go.tz).`,
        checklist: [
          'Thibitisha sifa za umiliki wa uraia (PML imetengwa kwa raia/kampuni za Watanzania pekee)',
          'Linganisha ukubwa wa mtaji na hatua ya mradi na masharti ya PL, PML, ML au SML',
          'Zingatia muda wa kisheria wa kuhuisha leseni (miezi 3 kwa PML; miezi 6 kwa ML/SML)',
          'Pata Leseni tofauti za Processing, Refining au Smelting kwa mitambo ya uchenjuaji',
          'Hakiki tofauti ya mamlaka kati ya Dealer na Broker kabla ya kusaini mkataba wa ununuzi wa madini',
        ],
      },
    },
    source_authority: 'Mining Act (Cap. 123) and Tume ya Madini',
    read_time_minutes: 7,
    status: 'published',
    published_at: '2026-11-27T09:00:00Z',
    updated_at: '2026-12-01T09:00:00Z',
  },
  {
    id: 'seed-royalties-local-content-nemc-csr',
    slug: 'statutory-royalties-local-content-integrity-nemc-csr',
    title:
      'Statutory Royalties (Section 87), Local Content, Integrity Pledge, NEMC and CSR Compliance',
    pillar: 'compliance_trade',
    subtopic_tag: 'Fiscal and Regulatory Compliance',
    summary:
      'Operational overview of Section 87 mineral royalty benchmarks, inspection/clearance fees, TRA tax clearance, Local Content Plans, Integrity Pledge obligations, NEMC EIA certification, and Local Government Authority CSR plans.',
    body_content: `## 1. Statutory Royalty Rates (Mining Act Section 87) and Inspection Fee

Under **Section 87 of the Mining Act (Cap. 123)**, mineral right holders and authorized dealers pay *ad valorem* royalties calculated on gross value at valuation/export, alongside a statutory **1% inspection and clearance fee** where applicable. Concessional rates incentivize domestic refining and beneficiation inside Tanzania.

| Mineral Category | Indicative Royalty Rate | Notes |
| --- | --- | --- |
| Gold (non-refinery export), metallic minerals, rough gemstones and diamonds | **6%** | Gross value at valuation / export |
| Uranium minerals | **5%** | Statutory energy mineral tier |
| Gold sold to approved domestic refineries | **4%** | Domestic value-addition incentive |
| Industrial and building minerals (graphite, limestone, salt, gypsum, kaolin) | **3%** | Industrial and construction inputs |
| Inspection and clearance fee | **1%** | Assessed where applicable on cleared consignments |

## 2. Local Content Plans and Tanzanian Participation

The **Mining (Local Content) Regulations** require mineral right holders, contractors, and subcontractors to submit annual and five-year Local Content Plans to the Mining Commission prioritizing indigenous Tanzanian companies for drilling, assaying, engineering, goods supply, insurance, legal, and banking services.

1. Prioritize indigenous Tanzanian firms in procurement tenders and submit quarterly procurement and employment returns.
2. Maintain operational bank accounts with Tanzanian financial institutions and place mine insurance through locally registered insurers.
3. Implement structured training, technology transfer, and succession plans for Tanzanian technical personnel.

## 3. Integrity Pledge, NEMC EIA, TRA Clearance and LGA CSR Plans

Good standing requires parallel compliance across four statutory pillars beyond the Mining Commission itself:

1. **Integrity Pledge:** Executed by every mineral right holder and contractor committing to transparent, corruption-free operations.
2. **NEMC Environmental Impact Assessment (EIA):** Mandatory Environmental Certificate from the National Environment Management Council prior to commercial extraction or processing plant commissioning.
3. **TRA Tax Clearance:** Current TIN, corporate/withholding tax compliance, and valid Tax Clearance Certificate for licence renewals and exports.
4. **Corporate Social Responsibility (CSR) Plan:** Prepared annually in consultation with the host Local Government Authority (District/Municipal Council) and submitted for approval.

> **Advisory Notice:** Royalty percentages, domestic refinery concessions, service levies, and inspection fees are subject to Finance Act amendments and official Government Notices. Always verify active statutory rates with Tume ya Madini ([portal.madini.go.tz](https://portal.madini.go.tz)) and TRA before commercial settlement.`,
    cover_image_url: null,
    attachments: [],
    content_sections: [],
    checklist: [
      'Budget statutory Section 87 royalties (6% gold/metallic/rough gems, 5% uranium, 4% domestic refinery gold, 3% industrial/building) + 1% inspection fee',
      'Maintain valid TRA TIN and current Tax Clearance Certificate',
      'File approved Local Content Plan and quarterly procurement/employment returns',
      'Execute and keep current the statutory Integrity Pledge',
      'Hold an active NEMC EIA Certificate / Environmental Management Plan',
      'Submit an LGA-agreed annual Corporate Social Responsibility (CSR) Plan',
    ],
    translations: {
      sw: {
        title:
          'Mrabaha wa Kisheria (Kifungu 87), Local Content, Kiapo cha Uadilifu, NEMC na CSR',
        subtopic_tag: 'Uzingatiaji wa Kodi na Sheria',
        summary:
          'Muhtasari wa viwango vya mrabaha chini ya Kifungu cha 87, ada ya ukaguzi ya 1%, TRA Tax Clearance, Mipango ya Ushirikishwaji wa Wazawa (Local Content), Kiapo cha Uadilifu, Cheti cha NEMC na Mipango ya CSR kwa Halmashauri.',
        source_authority: 'Sheria ya Madini Sura 123 · Tume ya Madini · NEMC · TRA',
        body_content: `## 1. Viwango vya Mrabaha (Kifungu cha 87) na Ada ya Ukaguzi

Chini ya **Kifungu cha 87 cha Sheria ya Madini (Sura ya 123)**, wamiliki wa leseni na wafanyabiashara wa madini hulipa mrabaha kwa asilimia ya thamani ghafi ya madini, pamoja na **ada ya ukaguzi ya 1%** pale inapohusika. Viwango nafuu vimewekwa kuhamasisha usafishaji na uongezaji thamani ndani ya Tanzania.

| Kundi la Madini | Kiwango Elekezi cha Mrabaha | Maelezo |
| --- | --- | --- |
| Dhahabu (nje ya kiwanda cha ndani), madini ya metali, vito ghafi na almasi | **6%** | Thamani ghafi wakati wa uthamini / usafirishaji |
| Madini ya Urani (Uranium) | **5%** | Daraja la madini ya nishati |
| Dhahabu inayouzwa kwenye viwanda vya ndani vilivyoidhinishwa (Refineries) | **4%** | Motisha ya uongezaji thamani nchini |
| Madini ya viwandani na ujenzi (graphite, chokaa, chumvi, jasi, kaolin) | **3%** | Malighafi za viwandani na ujenzi |
| Ada ya ukaguzi na uthibitishaji (Inspection Fee) | **1%** | Hutozwa kwenye shehena zinazothibitishwa |

## 2. Mipango ya Ushirikishwaji wa Wazawa (Local Content)

Kanuni za **Local Content** zinawataka wamiliki wa leseni na wakandarasi kuwasilisha mipango ya kila mwaka na ya miaka mitano inayotoa kipaumbele kwa kampuni za Watanzania katika huduma za uchorongaji, maabara, uhandisi, usambazaji vifaa, bima, sheria na benki.

1. Toa kipaumbele kwa kampuni za ndani kwenye zabuni na wasilisha ripoti za robo mwaka za manunuzi na ajira.
2. Tumia akaunti za benki za ndani na bima zilizosajiliwa Tanzania kwa shughuli za migodi.
3. Tekeleza mipango ya mafunzo, uhamishaji teknolojia na urithishaji wa nafasi za kiufundi kwa Watanzania.

## 3. Kiapo cha Uadilifu, Cheti cha NEMC, TRA na Mpango wa CSR

1. **Kiapo cha Uadilifu (Integrity Pledge):** Husainiwa na kila mmiliki wa leseni na mkandarasi kuahidi uendeshaji wazi usio na rushwa.
2. **Cheti cha Mazingira (NEMC EIA):** Lazima kipatikane kutoka Baraza la Taifa la Hifadhi na Usimamizi wa Mazingira kabla ya kuanza uzalishaji au kuwasha mtambo wa uchenjuaji.
3. **TRA Tax Clearance:** Kuwa na TIN hai na Cheti cha Utii wa Kodi kwa ajili ya kuhuisha leseni na kusafirisha madini.
4. **Mpango wa CSR:** Huandaliwa kila mwaka kwa kushirikiana na Halmashauri ya Wilaya/Manispaa husika na kuwasilishwa kwa idhini.

> **Angalizo la Kisheria:** Viwango vya mrabaha, tozo za halmashauri na ada za ukaguzi vinaweza kufanyiwa marekebisho kupitia Sheria ya Fedha (Finance Act) na Matangazo rasmi ya Serikali. Hakiki viwango halisi kupitia [portal.madini.go.tz](https://portal.madini.go.tz) na TRA.`,
        checklist: [
          'Panga bajeti ya mrabaha wa Kifungu 87 (6% dhahabu/metali/vito ghafi, 5% urani, 4% dhahabu kiwanda cha ndani, 3% viwandani/ujenzi) + ada ya ukaguzi 1%',
          'Hakikisha una TIN hai ya TRA na Cheti cha Tax Clearance',
          'Wasilisha Mpango wa Local Content ulioidhinishwa na ripoti za robo mwaka',
          'Saini na utunze Kiapo cha Uadilifu (Integrity Pledge)',
          'Pata Cheti hai cha Tathmini ya Mazingira (NEMC EIA)',
          'Wasilisha Mpango wa Mwaka wa CSR uliokubaliwa na Halmashauri husika',
        ],
      },
    },
    source_authority: 'Mining Act Cap. 123 · Tume ya Madini · NEMC · TRA',
    read_time_minutes: 7,
    status: 'published',
    published_at: '2026-11-26T09:00:00Z',
    updated_at: '2026-12-01T09:00:00Z',
  },
  {
    id: 'seed-mineral-gem-houses-export',
    slug: 'mineral-gem-houses-valuation-gold-set-aside-export',
    title:
      'Mineral and Gem Houses (Auction Centres), Valuation, Gold Set-Aside and Export Permits',
    pillar: 'compliance_trade',
    subtopic_tag: 'Mineral Trade and Export',
    summary:
      "Practical workflow for trading minerals lawfully through Tanzania's Mineral and Gem Houses (Masoko ya Madini), obtaining valuation and identification certificates, meeting domestic gold set-aside rules, and clearing export permits.",
    body_content: `## 1. Mandatory Trading Through Masoko ya Madini and Buying Centres

To guarantee transparent pricing, accurate weighing, and lawful royalty collection, all primary miners, brokers, and dealers must trade minerals through officially established **Mineral Markets (Masoko ya Madini)**, **Mineral Buying Centres**, or designated **Gem Houses** supervised by the Mining Commission.

1. Present valid mineral right (\`PML/ML/SML\`) or **Broker / Dealer** licence credentials upon entry to the Mineral Market.
2. Have lots weighed, assayed/sorted, and valued by authorized **Resident Mines Office (RMO)** and Government Mineral Valuers.
3. Issue and retain the official **Mineral Identification / Valuation Certificate** before any transfer of title.

## 2. Domestic Gold Set-Aside and Refinery Allocation Rules

Under Tanzania's domestic gold reserve and value-addition directives (including **Bank of Tanzania** domestic gold purchase frameworks and domestic refinery initiatives), gold producers and licensed dealers must comply with prevailing statutory allocation/set-aside percentages before clearing remaining bullion for export.

1. Confirm current **Bank of Tanzania (BoT)** and Mining Commission domestic gold set-aside percentages with your regional Resident Mines Officer.
2. Deliver allocated gold portions to approved domestic refineries or designated BoT buying desks to qualify for applicable concessional royalty treatment (such as the **4%** domestic refinery benchmark).
3. Obtain official settlement receipts evidencing compliance prior to lodging export permit requests.

## 3. Clearing Export Permits Through Tume ya Madini

No raw, semi-processed, or refined minerals may exit Tanzania without an official **Export Permit** issued by the Mining Commission and cleared through **Tanzania Revenue Authority (TRA) Customs**.

1. Submit the valuation certificate, GePG royalty and **1% inspection fee** payment receipts, and domestic set-aside proof via [portal.madini.go.tz](https://portal.madini.go.tz).
2. Complete physical sealing of the consignment in the presence of Mining Commission and Customs officers.
3. Accompany the sealed shipment with the signed Export Permit, packing list, invoice, and Certificate of Origin (plus Kimberley Process certification for rough diamonds).

> **Advisory Notice:** Domestic gold set-aside quotas, valuation procedures, and export clearance rules are updated periodically via Mining Commission circulars and Government Notices. Confirm current directives with your Resident Mines Office and [portal.madini.go.tz](https://portal.madini.go.tz).`,
    cover_image_url: null,
    attachments: [],
    content_sections: [],
    checklist: [
      'Conduct all mineral trades inside official Masoko ya Madini, Buying Centres, or Gem Houses',
      'Obtain official weighing, assay, and Mineral Valuation / Identification Certificate',
      'Verify and fulfill active Bank of Tanzania / domestic gold set-aside obligations',
      'Settle GePG royalty and 1% inspection/clearance fee receipts prior to export filing',
      'Secure Tume ya Madini Export Permit and physical customs sealing before dispatch',
    ],
    translations: {
      sw: {
        title:
          'Masoko ya Madini na Vito, Uthamini, Utengaji wa Dhahabu ya Ndani na Vibali vya Kusafirisha Nje',
        subtopic_tag: 'Biashara na Usafirishaji wa Madini',
        summary:
          'Utaratibu wa kisheria wa kuuza madini kupitia Masoko ya Madini na Vituo vya Ununuzi, kupata vyeti vya uthamini, kutekeleza masharti ya utengaji wa dhahabu ndani ya nchi na kupata vibali vya kusafirisha nje (Export Permits).',
        source_authority: 'Tume ya Madini na Masoko ya Madini ya Mikoa',
        body_content: `## 1. Biashara Halali Kupitia Masoko ya Madini na Vituo vya Ununuzi

Ili kuhakikisha uwazi wa bei, upimaji sahihi na ukusanyaji halali wa mrabaha, wachimbaji wote, madalali (Brokers) na wafanyabiashara (Dealers) lazima wafanye biashara ndani ya **Masoko ya Madini**, **Vituo vya Ununuzi** au **Nyumba za Vito (Gem Houses)** zinazosimamiwa na Tume ya Madini.

1. Wasilisha leseni halali ya uchimbaji (\`PML/ML/SML\`) au leseni ya **Broker / Dealer** unapoingia sokoni.
2. Hakikisha mzigo unapimwa uzito, ubora (assay/sorting) na kuthaminiwa na wataalamu wa **Ofisi ya Afisa Madini Mkazi (RMO)** na Wathamini wa Serikali.
3. Pata na utunze **Cheti rasmi cha Utambulisho na Uthamini wa Madini** kabla ya kuhamisha umiliki.

## 2. Masharti ya Utengaji wa Dhahabu ya Ndani (Gold Set-Aside) na Viwanda vya Kusafisha

Chini ya miongozo ya akiba ya dhahabu ya ndani na uongezaji thamani (ikiwemo ununuzi wa dhahabu wa **Benki Kuu ya Tanzania — BoT** na viwanda vya ndani), wazalishaji na wauzaji wa dhahabu wanapaswa kuzingatia asilimia za kisheria za utengaji wa dhahabu kabla ya kuomba kibali cha kusafirisha nje.

1. Thibitisha asilimia za sasa za utengaji wa dhahabu (set-aside) kutoka Ofisi ya Afisa Madini Mkazi wa mkoa wako.
2. Wasilisha sehemu iliyotengwa kwenye viwanda vya ndani vilivyoidhinishwa au madawati ya BoT ili kunufaika na viwango nafuu vya mrabaha (kama **4%** kwa dhahabu inayosafishwa nchini).
3. Hifadhi risiti rasmi za utekelezaji kabla ya kuwasilisha ombi la kibali cha kusafirisha nje.

## 3. Kupata Vibali vya Kusafirisha Madini Nje (Export Permits)

Hakuna madini ghafi, yaliyochenjuliwa nusu au yaliyosafishwa yanayoruhusiwa kuondoka Tanzania bila **Export Permit** rasmi ya Tume ya Madini na idhini ya **Forodha ya TRA**.

1. Wasilisha cheti cha uthamini, risiti za GePG za mrabaha na **ada ya ukaguzi ya 1%**, pamoja na uthibitisho wa utengaji wa dhahabu kupitia [portal.madini.go.tz](https://portal.madini.go.tz).
2. Kagua na kufunga mzigo kwa lakiri (physical sealing) mbele ya maofisa wa Tume ya Madini na Forodha.
3. Ambatanisha kibali kilichosainiwa, orodha ya shehena (packing list), ankara na Cheti cha Asili (pamoja na Cheti cha Kimberley Process kwa almasi ghafi).

> **Angalizo la Kisheria:** Viwango vya utengaji wa dhahabu, taratibu za uthamini na sheria za usafirishaji huboreshwa mara kwa mara kupitia nyaraka za Tume ya Madini. Hakiki maelekezo ya hivi karibuni kupitia [portal.madini.go.tz](https://portal.madini.go.tz).`,
        checklist: [
          'Fanya biashara zote za madini ndani ya Masoko ya Madini, Vituo vya Ununuzi au Gem Houses',
          'Pata upimaji sahihi wa uzito/ubora na Cheti rasmi cha Uthamini wa Madini',
          'Hakiki na kutekeleza wajibu wa utengaji wa dhahabu ndani ya nchi (BoT / Viwanda vya ndani)',
          'Lipa mrabaha na ada ya ukaguzi ya 1% kupitia GePG kabla ya kuomba Export Permit',
          'Pata Export Permit ya Tume ya Madini na ufungaji rasmi wa Forodha kabla ya kusafirisha',
        ],
      },
    },
    source_authority: 'Tume ya Madini and Regional Mineral Markets (Masoko ya Madini)',
    read_time_minutes: 6,
    status: 'published',
    published_at: '2026-11-25T09:00:00Z',
    updated_at: '2026-12-01T09:00:00Z',
  },
  {
    id: 'seed-pre-deal-cadastre-dd',
    slug: 'pre-deal-cadastre-due-diligence-checklist-jv-offtake',
    title:
      'Pre-Deal Cadastre Due Diligence Checklist Before Signing a JV or Off-Take Agreement',
    pillar: 'compliance_trade',
    subtopic_tag: 'Transaction Due Diligence',
    summary:
      'Essential verification protocol for investors, JV desks, and off-takers evaluating Tanzanian tenements—covering live cadastre confirmation, holder standing, expiry windows, surface-right consent, and encumbrances.',
    body_content: `## 1. Verify Licence Number and Holder Standing on portal.madini.go.tz

Never rely solely on scanned PDF copies of licence certificates during JV, farm-in, acquisition, or off-take negotiations. Independently cross-check the exact licence code (\`PML\`, \`PL\`, \`ML\`, or \`SML\`) against the **Mining Commission Online Cadastre** and request an official **Search Certificate** from the Mining Commission.

1. Confirm the legal name of the registered holder matches the counterparty's **BRELA Certificate of Incorporation** or **NIDA** identity.
2. Verify current status is **Active** (not Suspended, Expired, Defaulted, or Cancelled) and confirm exact granted area coordinates.
3. Check whether any competing application or partial relinquishment affects the mineralized target zone.

## 2. Audit Expiry Windows, Rent Arrears and Encumbrances

A tenement nearing expiration without a timely renewal filing or carrying unpaid annual rent arrears creates immediate title risk. Equally, third-party caveats, mortgages, or prior unapproved option agreements can block Mining Commission consent to assign or form a joint venture.

1. Inspect grant and expiry dates against mandatory renewal lead times (**3 months for PML**; **6 months for ML/SML**).
2. Request official **GePG annual rent payment history** and **TRA tax clearance** confirming zero arrears.
3. Verify via Mining Commission registry search that no registered charge, caveat, dispute, or prior transfer encumbers the tenement.

## 3. Confirm Surface-Right Consent, NEMC Status and Ministerial Approvals

Mineral rights under Cap. 123 are separate from surface land occupancy rights. Before committing drilling or development capital, confirm lawful landowner access agreements, village council minutes, **NEMC EIA** standing, and whether Mining Commission or Ministerial consent is required for the proposed transfer or change of control.

> **Advisory Notice:** MineConnect verifies counterparty account identity once under our Verify-Once model, but independent legal, geological, and Mining Commission cadastre due diligence remains essential before executing binding agreements or releasing capital.`,
    cover_image_url: null,
    attachments: [],
    content_sections: [],
    checklist: [
      'Cross-check licence number and coordinates directly on portal.madini.go.tz and obtain an official Search Certificate',
      'Verify registered holder identity against BRELA directors/shareholders or NIDA records',
      'Confirm Active status, remaining tenure, and compliance with 3-month (PML) / 6-month (ML/SML) renewal windows',
      'Inspect GePG annual rent receipts and confirm zero statutory arrears or registered encumbrances',
      'Verify surface-land access consent, NEMC EIA standing, and required Mining Commission transfer consents',
    ],
    translations: {
      sw: {
        title:
          'Orodha ya Uhakiki wa Kadasta Kabla ya Kusaini Mkataba wa Ubia (JV) au Ununuzi (Off-Take)',
        subtopic_tag: 'Uhakiki Kabla ya Mkataba',
        summary:
          'Hatua muhimu za uhakiki kwa wawekezaji, washirika wa JV na wanunuzi wa madini wanaotathmini leseni za Tanzania—uhakiki wa namba ya leseni, hadhi ya mmiliki, muda wa uhuishaji, ridhaa ya ardhi na madeni.',
        source_authority: 'Dawati la Uzingatiaji MineConnect na Kadasta ya Tume ya Madini',
        body_content: `## 1. Hakiki Namba ya Leseni na Hadhi ya Mmiliki kwenye portal.madini.go.tz

Usitegemee nakala za PDF za leseni pekee wakati wa majadiliano ya ubia (JV), ununuzi wa mradi au mkataba wa off-take. Hakiki mwenyewe namba halisi ya leseni (\`PML\`, \`PL\`, \`ML\` au \`SML\`) kwenye **Kadasta ya Mtandaoni ya Tume ya Madini** na uombe **Cheti rasmi cha Upekuzi (Search Certificate)** kutoka Tume ya Madini.

1. Thibitisha jina la kisheria la mmiliki aliyesajiliwa linalingana na **Cheti cha BRELA** au kitambulisho cha **NIDA**.
2. Hakikisha hali ya leseni ni **Hai (Active)** (sio Imesitishwa, Imeisha muda au Imefutwa) na kagua majira sahihi ya eneo.
3. Kagua kama kuna ombi shindani au punguzo la eneo (relinquishment) linaloathiri ukanda wa madini.

## 2. Kagua Muda wa Kwisha, Malimbikizo ya Pango na Vizuizi (Encumbrances)

Leseni inayokaribia kwisha bila kuwasilisha maombi ya uhuishaji kwa wakati au yenye madeni ya pango la mwaka ina hatari kubwa ya kisheria. Pia rehani, vizuizi vya mahakama au mikataba ya awali isiyoidhinishwa inaweza kuzuia kibali cha uhamisho au ubia.

1. Kagua tarehe ya kutolewa na kwisha dhidi ya muda wa kisheria wa kuhuisha (**miezi 3 kwa PML**; **miezi 6 kwa ML/SML**).
2. Omba historia rasmi ya **risiti za GePG za pango la mwaka** na **TRA Tax Clearance** kuthibitisha hakuna malimbikizo.
3. Thibitisha kupitia masijala ya Tume ya Madini kuwa hakuna rehani, mgogoro au zuio lililosajiliwa dhidi ya leseni hiyo.

## 3. Thibitisha Ridhaa ya Ardhi ya Juu, Hali ya NEMC na Idhini za Kisheria

Haki ya madini chini ya Sura ya 123 ni tofauti na umiliki wa ardhi ya juu. Kabla ya kutoa mtaji wa uchorongaji au uendelezaji, hakiki makubaliano halali na wamiliki wa ardhi, kumbukumbu za Serikali ya Kijiji, hali ya **NEMC EIA** na kama idhini ya Tume ya Madini au Waziri inahitajika kwa uhamisho au mabadiliko ya umiliki.

> **Angalizo la Kisheria:** MineConnect huhakiki utambulisho wa akaunti ya mshirika mara moja chini ya mfumo wa *Verify-Once*, lakini uhakiki huru wa kisheria, kijiolojia na kadasta ya Tume ya Madini ni lazima kabla ya kusaini mikataba au kulipa fedha.`,
        checklist: [
          'Hakiki namba ya leseni na majira moja kwa moja kwenye portal.madini.go.tz na upate Search Certificate rasmi',
          'Linganisha jina la mmiliki na rekodi za BRELA au NIDA',
          'Thibitisha leseni iko Active na ndani ya muda wa uhuishaji (miezi 3 PML / miezi 6 ML na SML)',
          'Kagua risiti za GePG za pango la mwaka na thibitisha hakuna malimbikizo wala vizuizi vya kisheria',
          'Hakiki ridhaa ya wamiliki wa ardhi ya juu, cheti cha NEMC EIA na vibali vya uhamisho vya Tume ya Madini',
        ],
      },
    },
    source_authority: 'MineConnect Compliance Desk and Tume ya Madini Cadastre',
    read_time_minutes: 5,
    status: 'published',
    published_at: '2026-11-24T09:00:00Z',
    updated_at: '2026-12-01T09:00:00Z',
  },
  {
    id: 'seed-mining-education-tanzania',
    slug: 'accredited-mining-geoscience-education-tanzania',
    title: 'Accredited Mining and Geoscience Education in Tanzania',
    pillar: 'mining_education',
    subtopic_tag: 'Universities, Institutes and Careers',
    summary:
      "Structured directory of Tanzania's premier mining engineering, metallurgy, and geoscience training pathways—featuring UDSM School of Mines and Geosciences (SoMG), MRI Dodoma, VETA mining trades, and ERB/TGS professional registration.",
    body_content: `## 1. University of Dar es Salaam — School of Mines and Geosciences (SoMG)

The **University of Dar es Salaam — School of Mines and Geosciences (SoMG)** is Tanzania's flagship university centre for higher education, research, and technical consultancy in earth sciences and mineral resource engineering. SoMG offers five accredited **4-year undergraduate Bachelor of Science** programmes alongside postgraduate MSc and PhD tracks:

1. **BSc in Mining Engineering (4 years)** — surface and underground mine design, rock mechanics, drilling and blasting, mine ventilation, and mineral economics.
2. **BSc in Metallurgy and Mineral Processing Engineering (4 years)** — comminution, flotation, hydrometallurgy, pyrometallurgy, plant design, and tailings engineering.
3. **BSc in Geology (4 years)** — regional and structural geology, mineralogy, petrology, stratigraphy, and mineral exploration mapping.
4. **BSc in Engineering Geology (4 years)** — geotechnical site investigation, slope stability, hydrogeology, and mine infrastructure foundations.
5. **BSc in Geology and Geothermal Resources (4 years)** — geothermal exploration, rift-basin geology, geochemistry, and renewable subsurface energy.

## 2. Mineral Resources Institute (MRI) — Dodoma

Operating under the Ministry of Minerals in Dodoma, the **Mineral Resources Institute (MRI)** trains operational technicians and diploma specialists essential to active mine sites, assay laboratories, and regional mineral markets:

- **Certificate and Diploma programmes** in Exploration and Mining Geology, Mining Engineering, Mineral Processing Engineering, and Environmental Engineering in Mining.
- **Specialized practical tracks** in gemology, lapidary, mine surveying, and geoscience laboratory operations.

## 3. VETA Mining Trades and Artisanal Skills Centres

The **Vocational Education and Training Authority (VETA)** and regional Centres of Excellence in key mining zones (including Shinyanga, Geita, Mara, and Dodoma) deliver hands-on vocational certification for heavy plant operators, blasters, drill rig assistants, mine electricians, welders, and occupational safety technicians.

## 4. Professional Registration Pathways (ERB and TGS)

Graduates entering commercial mining projects, consulting, or statutory reporting should pursue formal accreditation:

- **Engineers Registration Board (ERB):** Mandatory statutory registration for Graduate, Professional, and Consulting Mining and Mineral Processing Engineers practising in Tanzania.
- **Tanzania Geological Society (TGS):** National professional body advancing geoscience standards, continuing professional development (CPD), and ethical exploration practice.

> **Advisory Notice:** Programme entry requirements, TCU/NACTVET accreditation updates, and intake calendars are governed by the respective institutions. Verify current prospectuses directly with UDSM SoMG, MRI Dodoma, VETA, ERB, and TGS.`,
    cover_image_url: null,
    attachments: [],
    content_sections: [],
    checklist: [
      'Explore UDSM School of Mines and Geosciences (SoMG) 4-year BSc degrees in Mining Engineering, Metallurgy, Geology, Engineering Geology, and Geothermal Resources',
      'Review technician diplomas and certificates at Mineral Resources Institute (MRI) Dodoma',
      'Check VETA vocational certifications for mine safety, drilling, heavy equipment, and electrical trades',
      'Register with the Engineers Registration Board (ERB) upon graduation for statutory engineering practice',
      'Join the Tanzania Geological Society (TGS) for geoscience networking, CPD, and field ethics',
    ],
    translations: {
      sw: {
        title:
          'Elimu Inayotambulika ya Madini na Sayansi ya Ardhi Nchini Tanzania',
        subtopic_tag: 'Vyuo Vikuu, Taasisi na Taaluma',
        summary:
          'Mwongozo rasmi wa vyuo na njia za kitaaluma za uhandisi wa madini, uchenjuaji na jiolojia Tanzania—ukihusisha UDSM School of Mines and Geosciences (SoMG), Chuo cha Madini (MRI) Dodoma, VETA na usajili wa ERB / TGS.',
        source_authority: 'UDSM SoMG · MRI Dodoma · VETA · ERB · TGS',
        body_content: `## 1. Chuo Kikuu cha Dar es Salaam — School of Mines and Geosciences (SoMG)

**Shule ya Madini na Sayansi ya Ardhi (SoMG)** katika Chuo Kikuu cha Dar es Salaam ndicho kituo kikuu cha elimu ya juu, utafiti na ushauri wa kitaalamu katika sayansi ya ardhi na uhandisi wa rasilimali za madini nchini Tanzania. SoMG inatoa shahada tano za **miaka 4 za BSc** pamoja na programu za uzamili (MSc) na uzamivu (PhD):

1. **BSc in Mining Engineering (Miaka 4)** — usanifu wa migodi ya wazi na chini ya ardhi, rock mechanics, uchorongaji na ulipuaji, uingizaji hewa na uchumi wa madini.
2. **BSc in Metallurgy and Mineral Processing Engineering (Miaka 4)** — usagaji mawe, flotation, hydrometallurgy, pyrometallurgy, usanifu wa mitambo na usimamizi wa mabaki (tailings).
3. **BSc in Geology (Miaka 4)** — jiolojia ya kikanda na kimuundo, madini (mineralogy), petrolojia na uchoraji ramani za utafiti.
4. **BSc in Engineering Geology (Miaka 4)** — uchunguzi wa kijioteknolojia, uthabiti wa miteremko, haidrojiolojia na misingi ya miundombinu ya migodi.
5. **BSc in Geology and Geothermal Resources (Miaka 4)** — utafiti wa nishati ya jotoardhi, jiolojia ya bonde la ufa na jiokemia.

## 2. Chuo cha Madini — Mineral Resources Institute (MRI) Dodoma

Chini ya Wizara ya Madini jijini Dodoma, **Chuo cha Madini (MRI)** kinafundisha mafundi sanifu na wataalamu wa diploma wanaohitajika moja kwa moja migodini, kwenye maabara za upimaji madini na masoko ya madini ya mikoa:

- **Astashahada na Stashahada (Certificate and Diploma)** katika Exploration and Mining Geology, Mining Engineering, Mineral Processing Engineering na Environmental Engineering in Mining.
- **Mafunzo ya vitendo** katika utambuzi na ukataji vito (gemology and lapidary), upimaji wa migodi na maabara za jiolojia.

## 3. Mafunzo ya Ufundi Stadi ya VETA kwa Sekta ya Madini

**Mamlaka ya Elimu na Mafunzo ya Ufundi Stadi (VETA)** kupitia vituo vya kanda katika mikoa ya madini (ikiwemo Shinyanga, Geita, Mara na Dodoma) hutoa vyeti vya vitendo kwa waendeshaji mitambo mikubwa, wataalamu wa vilipuzi (blasters), wasaidizi wa mitambo ya uchorongaji, mafundi umeme wa migodi, wachomeleaji na wataalamu wa usalama kazini.

## 4. Usajili wa Kitaaluma (ERB and TGS)

Wahitimu wanaoingia kwenye miradi ya kibiashara, ushauri elekezi au uandaaji wa ripoti za kisheria wanapaswa kukamilisha usajili wa kitaaluma:

- **Bodi ya Usajili wa Wahandisi (ERB):** Usajili wa lazima wa kisheria kwa Wahandisi Wahitimu, Wataalamu na Washauri wa Madini na Uchenjuaji nchini Tanzania.
- **Tanzania Geological Society (TGS):** Chama cha kitaifa cha wanajiolojia kinachosimamia viwango vya taaluma, maendeleo endelevu (CPD) na maadili ya utafiti wa madini.

> **Angalizo:** Sifa za kujiunga, vibali vya TCU/NACTVET na kalenda za udahili husimamiwa na taasisi husika. Thibitisha miongozo ya hivi karibuni moja kwa moja kupitia UDSM SoMG, MRI Dodoma, VETA, ERB na TGS.`,
        checklist: [
          'Chunguza shahada 5 za miaka 4 za UDSM SoMG (Mining Engineering, Metallurgy, Geology, Engineering Geology na Geothermal Resources)',
          'Kagua programu za astashahada na stashahada za Chuo cha Madini (MRI) Dodoma',
          'Tazama vyeti vya ufundi stadi vya VETA kwa usalama mgodini, uchorongaji, mitambo na umeme',
          'Jisajili na Bodi ya Wahandisi (ERB) mara baada ya kuhitimu ili kufanya kazi za uhandisi kisheria',
          'Jiunge na Tanzania Geological Society (TGS) kwa mtandao wa kitaaluma na mafunzo endelevu (CPD)',
        ],
      },
    },
    source_authority: 'UDSM SoMG · MRI Dodoma · VETA · ERB · TGS',
    read_time_minutes: 6,
    status: 'published',
    published_at: '2026-11-23T09:00:00Z',
    updated_at: '2026-12-01T09:00:00Z',
  },
  {
    id: 'seed-tume-madini-tmic-brief',
    slug: 'tume-ya-madini-licensing-guidance-small-scale-mining-brief',
    title: 'Tume ya Madini Licensing Guidance and Small-Scale Mining Investment Brief',
    pillar: 'sector_news',
    subtopic_tag: 'Commission Notice and Sector Brief',
    summary:
      'Dated sector briefing highlighting Mining Commission online licensing guidance for small- and medium-scale operators, indicative mineral pricing reference discipline, and key investment priorities spotlighted at the Tanzania Mining and Investment Conference (TMIC).',
    body_content: `## Mining Commission Digital Licensing and Compliance Emphasis

**Tume ya Madini** continues to emphasize end-to-end digital compliance through [portal.madini.go.tz](https://portal.madini.go.tz)—encouraging Primary Mining Licence (\`PML\`) holders, cooperatives, and medium-scale developers to keep annual rent accounts current, file timely quarterly production returns, and utilize official Regional Mineral Markets (**Masoko ya Madini**) for all bullion and gemstone transactions.

## Indicative Mineral Pricing and Transparent Off-Take Benchmarks

Transparent pricing remains central to small-scale mining bankability. Operators and buyers should benchmark local transactions against official Tume ya Madini indicative prices alongside international LBMA/LME spot references, factoring in assay purity, statutory Section 87 royalties, domestic refinery incentives, and refining/logistics spreads.

1. Cross-check daily gold, copper, and industrial mineral reference prices on **MineConnect Markets** before negotiating off-take terms.
2. Confirm independent fire-assay or XRF purity certificates at regional Mineral Markets prior to valuation.

## Tanzania Mining and Investment Conference (TMIC) Investment Priorities

Key themes highlighted across recent **Tanzania Mining and Investment Conference (TMIC)** dialogues include:

- Accelerating domestic mineral value addition (refining, smelting, and lapidary).
- De-risking critical and battery minerals (graphite, nickel, rare earths, lithium).
- Expanding geoscientific data coverage via the **Geological Survey of Tanzania (GST)**.
- Connecting verified local licence holders with institutional capital and compliant local-content service contractors.

> **Sector Notice:** Statutory fees, royalty benchmarks, and licensing notices are subject to official Government Notices and circulars published by the Ministry of Minerals and Tume ya Madini ([portal.madini.go.tz](https://portal.madini.go.tz)).`,
    cover_image_url: null,
    attachments: [],
    content_sections: [],
    checklist: [
      'Confirm latest circulars and licence notices directly on portal.madini.go.tz',
      'Benchmark local transactions against Tume ya Madini indicative mineral prices and LBMA/LME spot feeds',
      'Prepare verified geological, cadastre, and Local Content documentation ahead of institutional JV discussions',
      'Complete MineConnect One-Time Account Verification before publishing opportunities or technical services',
    ],
    translations: {
      sw: {
        title:
          'Mwongozo wa Leseni wa Tume ya Madini na Taarifa ya Uwekezaji kwa Uchimbaji Mdogo',
        subtopic_tag: 'Taarifa ya Tume na Habari za Sekta',
        summary:
          'Taarifa yenye tarehe ya sekta inayoangazia miongozo ya leseni mtandaoni ya Tume ya Madini kwa wachimbaji wadogo na wa kati, matumizi ya bei elekezi za madini na vipaumbele vya uwekezaji vya Mkutano wa Madini na Uwekezaji Tanzania (TMIC).',
        source_authority: 'Wizara ya Madini na Tume ya Madini · Muhtasari wa TMIC',
        body_content: `## Msisitizo wa Tume ya Madini juu ya Leseni za Kidijitali na Uzingatiaji

**Tume ya Madini** inaendelea kusisitiza matumizi kamili ya mfumo wa kidijitali kupitia [portal.madini.go.tz](https://portal.madini.go.tz)—ikiwahimiza wamiliki wa leseni za uchimbaji mdogo (\`PML\`), vyama vya ushirika na waendelezaji wa kati kulipa ada za pango la mwaka kwa wakati, kuwasilisha taarifa za uzalishaji za robo mwaka na kutumia **Masoko ya Madini ya Mikoa** kwa miamala yote ya dhahabu na vito.

## Bei Elekezi za Madini na Uwazi katika Mikataba ya Ununuzi

Uwazi wa bei ni msingi mkuu wa kuaminika kifedha kwa wachimbaji wadogo. Wachimbaji na wanunuzi wanashauriwa kulinganisha miamala ya ndani na bei elekezi za Tume ya Madini pamoja na bei za soko la dunia (LBMA/LME), wakizingatia ubora wa madini (assay), mrabaha wa Kifungu cha 87, motisha ya viwanda vya ndani na gharama za usafishaji.

1. Kagua bei elekezi za kila siku za dhahabu, shaba na madini ya viwandani kwenye ukurasa wa **Masoko wa MineConnect** kabla ya makubaliano ya mauzo.
2. Hakikisha unatumia vyeti huru vya upimaji ubora (fire-assay au XRF) katika Masoko ya Madini ya Mikoa kabla ya uthamini.

## Vipaumbele vya Uwekezaji vya Mkutano wa Madini na Uwekezaji Tanzania (TMIC)

Mada kuu zilizopewa kipaumbele katika mijadala ya **Tanzania Mining and Investment Conference (TMIC)** ni pamoja na:

- Kuharakisha uongezaji thamani wa madini ndani ya nchi (usafishaji, uyeyushaji na ukataji vito).
- Kukuza uwekezaji katika madini mkakati na ya betri (graphite, nickel, rare earths, lithium).
- Kupanua upatikanaji wa taarifa za kijiolojia kupitia **Taasisi ya Jiolojia na Utafiti wa Madini Tanzania (GST)**.
- Kuwaunganisha wamiliki wa leseni waliothibitishwa na mitaji ya kitaasisi pamoja na wakandarasi wa huduma za kiufundi wanaozingatia Local Content.

> **Taarifa ya Sekta:** Ada za kisheria, viwango vya mrabaha na matangazo ya leseni vinaongozwa na Matangazo rasmi ya Serikali na nyaraka za Wizara ya Madini na Tume ya Madini ([portal.madini.go.tz](https://portal.madini.go.tz)).`,
        checklist: [
          'Thibitisha matangazo na miongozo ya hivi karibuni moja kwa moja kwenye portal.madini.go.tz',
          'Linganisha miamala ya ndani na bei elekezi za Tume ya Madini na bei za LBMA/LME',
          'Andaa nyaraka zilizothibitishwa za jiolojia, kadasta na Local Content kabla ya mazungumzo ya ubia (JV)',
          'Kamilisha Uthibitishaji wa Akaunti Mara Moja (One-Time Verification) kwenye MineConnect kabla ya kuchapisha fursa au huduma',
        ],
      },
    },
    source_authority: 'Ministry of Minerals and Tume ya Madini · TMIC Brief',
    read_time_minutes: 4,
    status: 'published',
    published_at: '2026-12-02T08:00:00Z',
    updated_at: '2026-12-02T08:00:00Z',
  },
]

const SEED_BY_SLUG = new Map<string, KnowledgeArticleRecord>(
  SEED_KNOWLEDGE_ARTICLES.map((item) => [item.slug, item]),
)

/**
 * Enriches DB rows for seeded slugs with verified Kiswahili (`sw`) / `body_content`
 * defaults whenever those fields are missing or blank in Postgres.
 */
function hydrateSeedDefaultsIfEmpty(
  article: KnowledgeArticleRecord,
): KnowledgeArticleRecord {
  const seed = SEED_BY_SLUG.get(article.slug)
  if (!seed) return article
  const existingSw = article.translations?.sw
  const seedSw = seed.translations?.sw
  const mergedSw =
    existingSw && (existingSw.title?.trim() || existingSw.body_content?.trim())
      ? {
          ...seedSw,
          ...existingSw,
        }
      : seedSw

  const mergedTranslations: Partial<Record<string, KnowledgeLocaleTranslation>> = {
    ...(article.translations ?? {}),
    ...(mergedSw ? { sw: mergedSw } : {}),
  }
  delete mergedTranslations.es

  return {
    ...article,
    body_content: article.body_content.trim() || seed.body_content,
    translations: mergedTranslations,
  }
}

const PUBLIC_KNOWLEDGE_COLUMNS =
  'id, slug, title, pillar, subtopic_tag, summary, body_content, cover_image_url, attachments, content_sections, checklist, translations, source_authority, read_time_minutes, status, published_at, updated_at'

const LEGACY_PUBLIC_KNOWLEDGE_COLUMNS =
  'id, slug, title, pillar, subtopic_tag, summary, content_sections, checklist, source_authority, read_time_minutes, status, published_at, updated_at'

export async function fetchPublishedKnowledgeArticles(): Promise<{
  articles: KnowledgeArticleRecord[]
  source: 'database' | 'seed'
}> {
  const session = await waitForAuthReady()
  if (!session) {
    return { articles: [], source: 'database' }
  }

  if (!isSupabaseConfigured()) {
    return {
      articles: sortKnowledgeArticles([...SEED_KNOWLEDGE_ARTICLES]),
      source: 'seed',
    }
  }
  const supabase = getSupabaseClient()
  if (!supabase) {
    return {
      articles: sortKnowledgeArticles([...SEED_KNOWLEDGE_ARTICLES]),
      source: 'seed',
    }
  }

  let { data, error } = await supabase
    .from('knowledge_articles')
    .select(PUBLIC_KNOWLEDGE_COLUMNS)
    .eq('status', 'published')
    .order('published_at', { ascending: false, nullsFirst: false })
    .order('updated_at', { ascending: false })

  if (error && /body_content|cover_image_url|attachments|translations|42703/i.test(`${error.code ?? ''} ${error.message ?? ''}`)) {
    const retry = await supabase
      .from('knowledge_articles')
      .select(LEGACY_PUBLIC_KNOWLEDGE_COLUMNS)
      .eq('status', 'published')
      .order('published_at', { ascending: false, nullsFirst: false })
      .order('updated_at', { ascending: false })
    data = retry.data as typeof data
    error = retry.error
  }

  if (error) {
    return {
      articles: sortKnowledgeArticles([...SEED_KNOWLEDGE_ARTICLES]),
      source: 'seed',
    }
  }

  const normalized = (data ?? [])
    .map((row) => normalizeArticleRow(row as unknown as Record<string, unknown>))
    .filter((a): a is KnowledgeArticleRecord => a !== null)
    .map(hydrateSeedDefaultsIfEmpty)

  if (normalized.length === 0) {
    return {
      articles: sortKnowledgeArticles([...SEED_KNOWLEDGE_ARTICLES]),
      source: 'seed',
    }
  }

  return {
    articles: sortKnowledgeArticles(normalized),
    source: 'database',
  }
}

export async function fetchPublishedKnowledgeArticleBySlug(
  slug: string,
): Promise<KnowledgeArticleRecord | null> {
  const session = await waitForAuthReady()
  if (!session) return null

  const cleanSlug = (slug || '').trim().toLowerCase()
  if (!cleanSlug) return null

  if (isSupabaseConfigured()) {
    const supabase = getSupabaseClient()
    if (supabase) {
      let { data, error } = await supabase
        .from('knowledge_articles')
        .select(PUBLIC_KNOWLEDGE_COLUMNS)
        .eq('slug', cleanSlug)
        .eq('status', 'published')
        .maybeSingle()

      if (error && /body_content|cover_image_url|attachments|translations|42703/i.test(`${error.code ?? ''} ${error.message ?? ''}`)) {
        const retry = await supabase
          .from('knowledge_articles')
          .select(LEGACY_PUBLIC_KNOWLEDGE_COLUMNS)
          .eq('slug', cleanSlug)
          .eq('status', 'published')
          .maybeSingle()
        data = retry.data as typeof data
        error = retry.error
      }

      if (!error && data) {
        const normalized = normalizeArticleRow(
          data as unknown as Record<string, unknown>,
        )
        return normalized ? hydrateSeedDefaultsIfEmpty(normalized) : null
      }
      if (!error && !data) {
        const { count } = await supabase
          .from('knowledge_articles')
          .select('id', { head: true, count: 'exact' })
        if ((count ?? 0) > 0) {
          return null
        }
      }
    }
  }

  return SEED_BY_SLUG.get(cleanSlug) ?? null
}

/**
 * Admin-only: fetches all draft + published knowledge articles for governance.
 */
export async function fetchAdminKnowledgeArticles(): Promise<{
  articles: KnowledgeArticleRecord[]
  error?: string
}> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { articles: [], error: 'Admin authentication required.' }
  }
  const supabase = getSupabaseClient()
  if (!supabase) {
    return { articles: [], error: 'Database client unavailable.' }
  }

  const { data, error } = await supabase
    .from('knowledge_articles')
    .select('*')
    .order('updated_at', { ascending: false })

  if (error) {
    return {
      articles: [],
      error: isMissingTableError(error)
        ? 'Knowledge Desk migration is still propagating in Supabase.'
        : error.message,
    }
  }

  const articles = (data ?? [])
    .map((row) => normalizeArticleRow(row as unknown as Record<string, unknown>))
    .filter((a): a is KnowledgeArticleRecord => a !== null)
    .map(hydrateSeedDefaultsIfEmpty)

  return { articles: sortKnowledgeArticles(articles) }
}

async function hasValidRasterMagicBytes(file: File): Promise<boolean> {
  try {
    const buf = await file.slice(0, 12).arrayBuffer()
    const bytes = new Uint8Array(buf)
    if (bytes.length < 12) return false
    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
    const isPng =
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    const isWebp =
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    return isJpeg || isPng || isWebp
  } catch {
    return false
  }
}

function generateAnonymousUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().toLowerCase()
  }
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16)
    crypto.getRandomValues(bytes)
    bytes[6] = (bytes[6] & 0x0f) | 0x40
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  }
  return `mc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), mimeType, quality)
    } catch {
      resolve(null)
    }
  })
}

async function decodeRasterImage(
  file: File,
): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; cleanup: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file)
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        cleanup: () => {
          try {
            bitmap.close()
          } catch {
            // ignore
          }
        },
      }
    } catch {
      // Fallback to HTMLImageElement below
    }
  }

  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Image decode failed'))
      el.src = objectUrl
    })
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      cleanup: () => URL.revokeObjectURL(objectUrl),
    }
  } catch (err) {
    URL.revokeObjectURL(objectUrl)
    throw err
  }
}

/**
 * Re-encodes any validated raster image via HTML5 Canvas into a fresh WebP (fallback JPEG)
 * blob so all EXIF, GPS, camera model, software, IPTC, and XMP metadata are 100% stripped.
 */
async function reencodeImageWithoutMetadata(
  file: File,
  maxDimension = 1920,
): Promise<{ blob: Blob; ext: 'webp' | 'jpg'; mimeType: 'image/webp' | 'image/jpeg' }> {
  if (typeof document === 'undefined') {
    throw new Error('Browser canvas is required to sanitize image uploads.')
  }

  const decoded = await decodeRasterImage(file)
  try {
    const srcW = decoded.width
    const srcH = decoded.height
    if (!srcW || !srcH) {
      throw new Error('Unable to read image dimensions.')
    }

    const scale = Math.min(1, maxDimension / Math.max(srcW, srcH))
    const targetW = Math.max(1, Math.round(srcW * scale))
    const targetH = Math.max(1, Math.round(srcH * scale))

    const canvas = document.createElement('canvas')
    canvas.width = targetW
    canvas.height = targetH
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      throw new Error('Unable to initialize image sanitization canvas.')
    }

    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    decoded.draw(ctx, targetW, targetH)

    // Prefer crisp WebP; fall back to JPEG if the browser canvas cannot encode WebP
    let blob = await canvasToBlob(canvas, 'image/webp', 0.88)
    let ext: 'webp' | 'jpg' = 'webp'
    let mimeType: 'image/webp' | 'image/jpeg' = 'image/webp'

    if (!blob || blob.type !== 'image/webp') {
      blob = await canvasToBlob(canvas, 'image/jpeg', 0.9)
      ext = 'jpg'
      mimeType = 'image/jpeg'
    }

    if (blob && blob.size > KNOWLEDGE_IMAGE_MAX_BYTES) {
      blob = await canvasToBlob(canvas, mimeType, 0.78)
    }

    if (!blob || blob.size <= 0) {
      throw new Error('Failed to sanitize image via canvas.')
    }

    return { blob, ext, mimeType }
  } finally {
    decoded.cleanup()
  }
}

/**
 * Admin-only: validates a raster image (`JPEG/PNG/WebP`, max 5 MB, magic-byte checked),
 * strips all EXIF/device metadata via HTML5 Canvas, and uploads it to a non-identifying
 * UUID path (`covers/{uuid}.webp` or `media/{uuid}.webp`) in `knowledge-media`.
 */
export async function uploadKnowledgeImage(
  file: File,
  kind: 'cover' | 'inline' = 'inline',
): Promise<{ url: string | null; storagePath?: string; error?: string }> {
  if (!file || file.size <= 0) {
    return { url: null, error: 'Please choose a valid image file.' }
  }
  if (file.size > KNOWLEDGE_IMAGE_MAX_BYTES) {
    return { url: null, error: 'Image exceeds the 5 MB limit.' }
  }
  if (BLOCKED_EXT_RE.test(file.name)) {
    return {
      url: null,
      error: 'SVG, HTML, and executable files are strictly blocked. Use JPEG, PNG, or WebP.',
    }
  }
  if (!ALLOWED_IMAGE_MIME.has(file.type) || !ALLOWED_IMAGE_EXT_RE.test(file.name)) {
    return {
      url: null,
      error: 'Only JPEG, PNG, and WebP images are permitted.',
    }
  }
  const magicOk = await hasValidRasterMagicBytes(file)
  if (!magicOk) {
    return {
      url: null,
      error: 'Image signature does not match a genuine JPEG, PNG, or WebP file.',
    }
  }

  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { url: null, error: 'Admin sign-in required to upload images.' }
  }
  const supabase = getSupabaseClient()
  if (!supabase) {
    return { url: null, error: 'Storage client unavailable.' }
  }

  let sanitized: { blob: Blob; ext: 'webp' | 'jpg'; mimeType: 'image/webp' | 'image/jpeg' }
  try {
    sanitized = await reencodeImageWithoutMetadata(file)
  } catch (err) {
    return {
      url: null,
      error:
        err instanceof Error
          ? err.message
          : 'Unable to process and strip metadata from image.',
    }
  }

  if (sanitized.blob.size > KNOWLEDGE_IMAGE_MAX_BYTES) {
    return { url: null, error: 'Processed image exceeds the 5 MB limit.' }
  }

  const folder = kind === 'cover' ? 'covers' : 'media'
  const storagePath = `${folder}/${generateAnonymousUuid()}.${sanitized.ext}`

  const { error: uploadErr } = await supabase.storage
    .from(KNOWLEDGE_MEDIA_BUCKET)
    .upload(storagePath, sanitized.blob, {
      contentType: sanitized.mimeType,
      cacheControl: '3600',
      upsert: false,
    })

  if (uploadErr) {
    return {
      url: null,
      error: uploadErr.message || 'Unable to upload image to knowledge-media.',
    }
  }

  const { data } = supabase.storage
    .from(KNOWLEDGE_MEDIA_BUCKET)
    .getPublicUrl(storagePath)

  if (!data?.publicUrl) {
    await supabase.storage.from(KNOWLEDGE_MEDIA_BUCKET).remove([storagePath])
    return { url: null, error: 'Could not generate public image URL.' }
  }

  return { url: data.publicUrl, storagePath }
}

const DOC_EXTENSION_TO_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}

/**
 * Admin-only: uploads a downloadable supporting document (`PDF`, `DOCX`, `XLSX`, `JPG`, `PNG`, `WebP`, max 15 MB)
 * to a non-identifying UUID path (`docs/{uuid}.{ext}` or `media/{uuid}.webp` with EXIF stripped).
 * Never stores or exposes the Admin's local filename or personal directory path.
 */
export async function uploadKnowledgeAttachment(
  file: File,
  customLabel?: string,
): Promise<{ attachment?: KnowledgeAttachmentRecord; error?: string }> {
  if (!file || file.size <= 0) {
    return { error: 'Please select a valid document file.' }
  }
  if (file.size > KNOWLEDGE_ATTACHMENT_MAX_BYTES) {
    return { error: 'Supporting document exceeds the 15 MB limit.' }
  }
  if (BLOCKED_EXT_RE.test(file.name)) {
    return {
      error: 'SVG, HTML, script, and executable files are strictly blocked.',
    }
  }
  if (!ALLOWED_ATTACHMENT_EXT_RE.test(file.name)) {
    return {
      error: 'Allowed formats: PDF, DOC, DOCX, XLS, XLSX, JPG, PNG, or WebP.',
    }
  }

  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { error: 'Admin sign-in required to upload supporting documents.' }
  }
  const supabase = getSupabaseClient()
  if (!supabase) {
    return { error: 'Storage client unavailable.' }
  }

  const isRasterUpload =
    ALLOWED_IMAGE_MIME.has(file.type) || ALLOWED_IMAGE_EXT_RE.test(file.name)

  let uploadBody: Blob | File = file
  let contentType = file.type || 'application/octet-stream'
  let storagePath = ''
  let finalByteSize = file.size

  if (isRasterUpload) {
    if (file.size > KNOWLEDGE_IMAGE_MAX_BYTES) {
      return { error: 'Attached images must be 5 MB or smaller.' }
    }
    const magicOk = await hasValidRasterMagicBytes(file)
    if (!magicOk) {
      return {
        error: 'Image signature does not match a genuine JPEG, PNG, or WebP file.',
      }
    }
    try {
      const sanitized = await reencodeImageWithoutMetadata(file)
      uploadBody = sanitized.blob
      contentType = sanitized.mimeType
      finalByteSize = sanitized.blob.size
      storagePath = `media/${generateAnonymousUuid()}.${sanitized.ext}`
    } catch (err) {
      return {
        error:
          err instanceof Error
            ? err.message
            : 'Unable to strip metadata from attached image.',
      }
    }
  } else {
    const extMatch = /\.(pdf|docx|doc|xlsx|xls)$/i.exec(file.name)
    const canonicalExt = extMatch ? extMatch[1].toLowerCase() : ''
    if (!canonicalExt || !(canonicalExt in DOC_EXTENSION_TO_MIME)) {
      return {
        error: 'Unsupported document format. Use PDF, DOC, DOCX, XLS, or XLSX.',
      }
    }
    contentType = DOC_EXTENSION_TO_MIME[canonicalExt]
    storagePath = `docs/${generateAnonymousUuid()}.${canonicalExt}`
  }

  const { error: uploadErr } = await supabase.storage
    .from(KNOWLEDGE_MEDIA_BUCKET)
    .upload(storagePath, uploadBody, {
      contentType,
      cacheControl: '3600',
      upsert: false,
    })

  if (uploadErr) {
    return {
      error: uploadErr.message || 'Unable to upload file to knowledge-media.',
    }
  }

  const { data } = supabase.storage
    .from(KNOWLEDGE_MEDIA_BUCKET)
    .getPublicUrl(storagePath)

  if (!data?.publicUrl) {
    await supabase.storage.from(KNOWLEDGE_MEDIA_BUCKET).remove([storagePath])
    return { error: 'Could not generate public download URL.' }
  }

  const formatMeta = getKnowledgeFormatMeta(contentType, data.publicUrl, null, 'en')
  const cleanCustom = customLabel?.trim() || ''
  const defaultLabel =
    cleanCustom && !looksLikeRawFilenameOrPath(cleanCustom)
      ? cleanCustom
      : formatMeta.formatLabel

  return {
    attachment: {
      id: generateAnonymousUuid(),
      label: defaultLabel,
      labels: { en: defaultLabel },
      // Strict privacy: never store local filename
      file_name: formatMeta.neutralFileName,
      file_url: data.publicUrl,
      mime_type: contentType,
      file_size_bytes: finalByteSize,
      storage_path: storagePath,
    },
  }
}

export async function deleteKnowledgeMediaObject(
  storagePath?: string | null,
): Promise<void> {
  if (!storagePath || !isSupabaseConfigured()) return
  const supabase = getSupabaseClient()
  if (!supabase) return
  try {
    await supabase.storage.from(KNOWLEDGE_MEDIA_BUCKET).remove([storagePath])
  } catch {
    // Non-blocking storage cleanup
  }
}

export interface SaveKnowledgeArticleInput {
  id?: string
  slug: string
  title: string
  pillar: KnowledgePillar
  subtopic_tag?: string
  summary?: string
  body_content: string
  cover_image_url?: string | null
  attachments?: KnowledgeAttachmentRecord[]
  content_sections?: KnowledgeContentSection[]
  checklist?: string[]
  translations?: Partial<Record<string, KnowledgeLocaleTranslation>>
  source_authority?: string
  read_time_minutes?: number
  status: KnowledgeArticleStatus
  published_at?: string | null
}

function estimateReadTimeMinutes(body: string, explicit?: number): number {
  if (explicit && Number.isFinite(explicit) && explicit >= 1 && explicit <= 60) {
    return Math.round(explicit)
  }
  const words = body.trim().split(/\s+/).filter(Boolean).length
  return Math.min(60, Math.max(1, Math.ceil(words / 180)))
}

export async function adminSaveKnowledgeArticle(
  input: SaveKnowledgeArticleInput,
): Promise<{ article?: KnowledgeArticleRecord; error?: string }> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { error: 'Admin authentication required.' }
  }
  const supabase = getSupabaseClient()
  if (!supabase) {
    return { error: 'Database client unavailable.' }
  }

  const cleanTitle = input.title.trim()
  const cleanSlug = slugifyKnowledgeTitle(input.slug || cleanTitle)
  const cleanBody = (input.body_content || '').trim()
  const cleanSummary = (input.summary || '').trim()
  const cleanSubtopic = (input.subtopic_tag || '').trim()
  const cleanAuthority = (input.source_authority || '').trim()

  if (cleanTitle.length < 5) {
    return { error: 'Headline / title must be at least 5 characters.' }
  }
  if (cleanSlug.length < 3) {
    return {
      error: 'URL slug must be at least 3 characters (letters, numbers, hyphens).',
    }
  }
  if (
    !cleanBody &&
    (!input.content_sections || input.content_sections.length === 0)
  ) {
    return { error: 'Write article body content before saving.' }
  }

  const cleanChecklist = (input.checklist ?? [])
    .map((item) => item.trim())
    .filter(Boolean)

  const cleanAttachments = normalizeAttachments(input.attachments ?? [])
  const cleanTranslations = normalizeTranslations(input.translations ?? {})
  const cleanCover =
    input.cover_image_url && /^https?:\/\//i.test(input.cover_image_url.trim())
      ? input.cover_image_url.trim()
      : null

  const readTime = estimateReadTimeMinutes(cleanBody, input.read_time_minutes)
  const resolvedPublishedAt =
    input.published_at && Number.isFinite(Date.parse(input.published_at))
      ? new Date(input.published_at).toISOString()
      : input.status === 'published'
        ? new Date().toISOString()
        : null

  // Keep a clean summary fallback only if completely blank & needed by older constraints
  const effectiveSummary =
    cleanSummary ||
    cleanBody
      .replace(/^#+\s+/gm, '')
      .replace(/[*_`>-]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 220)

  const fullPayload = {
    slug: cleanSlug,
    title: cleanTitle,
    pillar: input.pillar,
    subtopic_tag: cleanSubtopic,
    summary: cleanSummary,
    body_content: cleanBody,
    cover_image_url: cleanCover,
    attachments: cleanAttachments as unknown as Json,
    content_sections: (input.content_sections ?? []) as unknown as Json,
    checklist: cleanChecklist,
    translations: cleanTranslations as unknown as Json,
    source_authority: cleanAuthority,
    read_time_minutes: readTime,
    status: input.status,
    published_at: resolvedPublishedAt,
    updated_at: new Date().toISOString(),
  }

  const executeSave = async (payload: Record<string, unknown>) => {
    if (input.id) {
      return await supabase
        .from('knowledge_articles')
        .update(payload as never)
        .eq('id', input.id)
        .select('*')
        .single()
    }
    return await supabase
      .from('knowledge_articles')
      .insert(payload as never)
      .select('*')
      .single()
  }

  let { data, error } = await executeSave(fullPayload)

  // Graceful fallback if migration 20261203000002 columns are still propagating
  if (
    error &&
    /body_content|cover_image_url|attachments|translations|check constraint|42703/i.test(
      `${error.code ?? ''} ${error.message ?? ''}`,
    )
  ) {
    const legacyPayload = {
      slug: cleanSlug,
      title: cleanTitle,
      pillar: input.pillar,
      subtopic_tag:
        cleanSubtopic || KNOWLEDGE_PILLARS[input.pillar].defaultSubtopic,
      summary:
        effectiveSummary.length >= 20
          ? effectiveSummary
          : `${cleanTitle} — MineConnect Knowledge Brief`,
      content_sections: [
        {
          heading: cleanTitle,
          body: cleanBody,
        },
      ] as unknown as Json,
      checklist: cleanChecklist,
      source_authority:
        cleanAuthority || KNOWLEDGE_PILLARS[input.pillar].defaultAuthority,
      read_time_minutes: readTime,
      status: input.status,
      published_at: resolvedPublishedAt,
      updated_at: new Date().toISOString(),
    }
    const retry = await executeSave(legacyPayload)
    data = retry.data
    error = retry.error
  }

  if (error || !data) {
    return { error: error?.message || 'Unable to save knowledge article.' }
  }
  const normalized = normalizeArticleRow(
    data as unknown as Record<string, unknown>,
  )
  notifyKnowledgeUpdated()
  return { article: normalized ?? undefined }
}

export async function adminToggleKnowledgeArticleStatus(
  id: string,
  nextStatus: KnowledgeArticleStatus,
  existingPublishedAt?: string | null,
): Promise<{ article?: KnowledgeArticleRecord; error?: string }> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { error: 'Admin authentication required.' }
  }
  const supabase = getSupabaseClient()
  if (!supabase) {
    return { error: 'Database client unavailable.' }
  }

  const { data, error } = await supabase
    .from('knowledge_articles')
    .update({
      status: nextStatus,
      published_at:
        nextStatus === 'published'
          ? existingPublishedAt || new Date().toISOString()
          : existingPublishedAt ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select('*')
    .single()

  if (error || !data) {
    return { error: error?.message || 'Unable to update publication status.' }
  }
  const normalized = normalizeArticleRow(
    data as unknown as Record<string, unknown>,
  )
  notifyKnowledgeUpdated()
  return { article: normalized ?? undefined }
}

export async function adminDeleteKnowledgeArticle(
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { ok: false, error: 'Admin authentication required.' }
  }
  const supabase = getSupabaseClient()
  if (!supabase) {
    return { ok: false, error: 'Database client unavailable.' }
  }

  const { error } = await supabase
    .from('knowledge_articles')
    .delete()
    .eq('id', id)

  if (error) {
    return { ok: false, error: error.message }
  }
  notifyKnowledgeUpdated()
  return { ok: true }
}

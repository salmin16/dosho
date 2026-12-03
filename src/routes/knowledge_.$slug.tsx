import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Compass,
  ExternalLink,
  FileCheck2,
  FileText,
  ShieldCheck,
  Wrench,
} from 'lucide-react'
import KnowledgeRichBody from '../components/KnowledgeRichBody'
import { useActiveLanguage, type LanguageCode } from '../i18n'
import {
  fetchPublishedKnowledgeArticleBySlug,
  fetchPublishedKnowledgeArticles,
  formatKnowledgeDate,
  formatKnowledgeFileSize,
  getLocalizedPillarMeta,
  isValidKnowledgePillar,
  KNOWLEDGE_UPDATED_EVENT,
  resolveLocalizedArticle,
} from '../lib/knowledgeDesk'
import type { KnowledgeArticleRecord, KnowledgePillar } from '../types/database'

export interface KnowledgeBriefSearch {
  from?: string
}

/**
 * Strictly validates an internal relative return path to prevent open redirects
 * or protocol/path injection (`//evil.com`, `javascript:`, backslashes, control chars).
 */
function sanitizeInternalReturnPath(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 300) return undefined
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return undefined
  if (/[\\\r\n\0]/.test(trimmed)) return undefined
  if (/^\/[a-z][a-z0-9+.-]*:/i.test(trimmed)) return undefined
  return trimmed
}

export const Route = createFileRoute('/knowledge_/$slug')({
  validateSearch: (raw: Record<string, unknown>): KnowledgeBriefSearch => {
    const from = sanitizeInternalReturnPath(raw.from)
    return from ? { from } : {}
  },
  head: () => ({
    meta: [{ title: 'Knowledge Brief — MineConnect' }],
  }),
  component: KnowledgeArticleReaderPage,
})

function getReaderCopy(lang: LanguageCode) {
  if (lang === 'sw') {
    return {
      deskLabel: 'Dawati la Maarifa',
      notFoundTitle: 'Taarifa ya maarifa haikupatikana',
      notFoundBody:
        'Mwongozo au tangazo hili linaweza kuwa limehamishwa, kubadilishwa jina au kuondolewa.',
      returnDesk: 'Rudi kwenye Dawati la Maarifa',
      returnTo: (dest: string) => `Rudi kwenye ${dest}`,
      returnPrevious: 'Rudi ulipotoka',
      returnAdmin: 'Dashibodi ya Msimamizi',
      returnBarEyebrow: 'Umemaliza Kusoma Taarifa Hii?',
      returnBarSubtitle: (dest: string) =>
        `Endelea pale ulipokuwa katika ${dest} bila kupoteza vichujio vyako.`,
      returnBarSubtitlePrevious:
        'Rudi moja kwa moja kwenye ukurasa uliokuwa ukitazama kabla ya kufungua taarifa hii.',
      published: 'Imechapishwa',
      lastVerified: 'Ilithibitishwa',
      authorityLabel: 'Mamlaka ya Rejea / Chanzo:',
      minRead: 'dakika za kusoma',
      checklistTitle: 'Orodha Kuu ya Mahitaji na Hatua',
      downloadsTitle: 'Nyaraka za Ziada na Viambatisho',
      openAttachmentBtn: 'Fungua Kiambatisho',
      additionalVisualsLabel: 'Picha za Ziada za Rejea',
      portalTitle: 'Uthibitisho Rasmi wa Mfumo:',
      portalBody:
        'Ada za kisheria, viwango vya mrabaha, muda wa uhuishaji na miongozo ya kisheria vinaongozwa na Matangazo rasmi ya Serikali. Hakiki masharti ya sasa moja kwa moja kupitia',
      applyEyebrow: 'Tumia Mwongozo Huu Kwenye MineConnect',
      opportunities: 'Gundua Fursa',
      services: 'Tafuta Huduma za Kiufundi',
      verification: 'Uthibitishaji Mara Moja',
      moreIn: (label: string) => `Zaidi katika ${label}`,
      allPillars: 'Nguzo Zote',
      readBrief: 'Soma taarifa',
    }
  }
  if (lang === 'es') {
    return {
      deskLabel: 'Mesa de Conocimiento',
      notFoundTitle: 'Artículo no encontrado',
      notFoundBody:
        'Esta guía o aviso del sector puede haber sido movido, renombrado o despublicado.',
      returnDesk: 'Volver a Conocimiento',
      returnTo: (dest: string) => `Volver a ${dest}`,
      returnPrevious: 'Volver a donde estabas',
      returnAdmin: 'Panel de Administración',
      returnBarEyebrow: '¿Terminó de leer este informe?',
      returnBarSubtitle: (dest: string) =>
        `Regrese directamente a ${dest} conservando su vista y filtros activos.`,
      returnBarSubtitlePrevious:
        'Regrese directamente a la página donde se encontraba antes de abrir este informe.',
      published: 'Publicado',
      lastVerified: 'Verificado',
      authorityLabel: 'Autoridad de Referencia:',
      minRead: 'min de lectura',
      checklistTitle: 'Lista de Requisitos Clave',
      downloadsTitle: 'Documentos de Apoyo y Adjuntos',
      openAttachmentBtn: 'Abrir Adjunto',
      additionalVisualsLabel: 'Imágenes de Referencia Adicionales',
      portalTitle: 'Confirmación Oficial del Portal:',
      portalBody:
        'Las tarifas legales, regalías, plazos de renovación y directivas se rigen por Avisos Oficiales del Gobierno. Confirme las condiciones vigentes directamente en',
      applyEyebrow: 'Aplique Esta Guía en MineConnect',
      opportunities: 'Explorar Oportunidades',
      services: 'Servicios Técnicos',
      verification: 'Verificación Única',
      moreIn: (label: string) => `Más en ${label}`,
      allPillars: 'Todos los Pilares',
      readBrief: 'Leer informe',
    }
  }
  return {
    deskLabel: 'Knowledge Desk',
    notFoundTitle: 'Knowledge brief not found',
    notFoundBody:
      'This guide or sector notice may have been moved, renamed, or unpublished.',
    returnDesk: 'Return to Knowledge Desk',
    returnTo: (dest: string) => `Return to ${dest}`,
    returnPrevious: 'Return to where you were',
    returnAdmin: 'Admin Dashboard',
    returnBarEyebrow: 'Finished Reading This Brief?',
    returnBarSubtitle: (dest: string) =>
      `Head straight back to ${dest} with your active browsing view preserved.`,
    returnBarSubtitlePrevious:
      'Head straight back to the page you were viewing before opening this brief.',
    published: 'Published',
    lastVerified: 'Last Verified',
    authorityLabel: 'Issuing / Reference Authority:',
    minRead: 'min read',
    checklistTitle: 'Key Checklist & Requirements',
    downloadsTitle: 'Supporting Documents & Attachments',
    openAttachmentBtn: 'Open Attachment',
    additionalVisualsLabel: 'Additional Reference Visuals',
    portalTitle: 'Official Portal Confirmation:',
    portalBody:
      'Statutory fees, royalty schedules, renewal deadlines, and regulatory directives are subject to official Government Notices. Always confirm live terms directly on',
    applyEyebrow: 'Apply This Guidance on MineConnect',
    opportunities: 'Browse Opportunities',
    services: 'Find Technical Services',
    verification: 'One-Time Verification',
    moreIn: (label: string) => `More in ${label}`,
    allPillars: 'All Pillars',
    readBrief: 'Read brief',
  }
}

interface ReturnTargetInfo {
  href: string
  useHistoryBack: boolean
  buttonLabel: string
  destinationName: string | null
  isKnowledgeAll: boolean
}

function getSameOriginReferrerPath(currentSlug: string): string | undefined {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return undefined
  }
  const ref = document.referrer
  if (!ref) return undefined
  try {
    const refUrl = new URL(ref)
    if (refUrl.origin !== window.location.origin) return undefined
    const candidate = sanitizeInternalReturnPath(
      `${refUrl.pathname}${refUrl.search}`,
    )
    if (!candidate) return undefined
    if (candidate.split('?')[0] === `/knowledge/${currentSlug}`) return undefined
    return candidate
  } catch {
    return undefined
  }
}

function resolveReturnTarget({
  fromParam,
  sameOriginRef,
  currentSlug,
  articlePillar,
  lang,
  copy,
}: {
  fromParam?: string
  sameOriginRef?: string
  currentSlug: string
  articlePillar?: KnowledgePillar
  lang: LanguageCode
  copy: ReturnType<typeof getReaderCopy>
}): ReturnTargetInfo {
  const safeFrom =
    fromParam && fromParam.split('?')[0] !== `/knowledge/${currentSlug}`
      ? fromParam
      : undefined
  const fallbackHref = articlePillar
    ? `/knowledge?pillar=${articlePillar}`
    : '/knowledge'

  const effectiveHref = safeFrom || sameOriginRef || fallbackHref
  const useHistoryBack = Boolean(!safeFrom && sameOriginRef)

  const [pathname, queryStr = ''] = effectiveHref.split('?')
  if (pathname === '/knowledge') {
    const params = new URLSearchParams(queryStr)
    const pillarParam = params.get('pillar')
    if (isValidKnowledgePillar(pillarParam)) {
      const label = getLocalizedPillarMeta(pillarParam, lang).label
      return {
        href: effectiveHref,
        useHistoryBack,
        buttonLabel: copy.returnTo(label),
        destinationName: label,
        isKnowledgeAll: false,
      }
    }
    return {
      href: effectiveHref,
      useHistoryBack,
      buttonLabel: copy.returnTo(copy.deskLabel),
      destinationName: copy.deskLabel,
      isKnowledgeAll: true,
    }
  }

  if (pathname === '/admin') {
    return {
      href: effectiveHref,
      useHistoryBack,
      buttonLabel: copy.returnTo(copy.returnAdmin),
      destinationName: copy.returnAdmin,
      isKnowledgeAll: false,
    }
  }

  return {
    href: effectiveHref,
    useHistoryBack,
    buttonLabel: copy.returnPrevious,
    destinationName: null,
    isKnowledgeAll: false,
  }
}

function ArticleHeaderVisual({
  src,
  alt,
}: {
  src: string
  alt: string
}) {
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
  }, [src])

  if (failed) return null

  return (
    <figure className="mt-5 w-full overflow-hidden rounded-xl border border-[#DDD4C4] bg-[#F3EFE6]">
      <div className="aspect-[16/9] w-full overflow-hidden">
        <img
          src={src}
          alt={alt}
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      </div>
    </figure>
  )
}

function ArticleGalleryFigure({
  src,
  alt,
  caption,
}: {
  src: string
  alt: string
  caption?: string
}) {
  const [failed, setFailed] = useState(false)
  if (failed) return null

  return (
    <figure className="w-full max-w-full overflow-hidden rounded-xl border border-[#DDD4C4] bg-[#FAF8F5]">
      <img
        src={src}
        alt={alt}
        loading="lazy"
        onError={() => setFailed(true)}
        className="max-h-[460px] w-full bg-[#F3EFE6] object-contain"
      />
      {caption && (
        <figcaption className="border-t border-[#E6DFD3] px-4 py-2 font-sans text-xs text-[#57534E]">
          {caption}
        </figcaption>
      )}
    </figure>
  )
}

function RelatedCardBanner({
  src,
  alt,
}: {
  src: string
  alt: string
}) {
  const [failed, setFailed] = useState(false)
  if (failed) return null

  return (
    <div className="aspect-[16/9] w-full overflow-hidden border-b border-[#DDD4C4] bg-[#F3EFE6]">
      <img
        src={src}
        alt={alt}
        loading="lazy"
        onError={() => setFailed(true)}
        className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
      />
    </div>
  )
}

/**
 * Clean `max-w-3xl` editorial reader for `/knowledge/[slug]`.
 * Reactive to Language Selector via `useActiveLanguage()` and strictly isolated
 * from background live market/FX price ticks.
 */
function KnowledgeArticleReaderPage() {
  const { slug } = Route.useParams()
  const search = Route.useSearch()
  const router = useRouter()
  const lang = useActiveLanguage()
  const copy = useMemo(() => getReaderCopy(lang), [lang])

  const [rawArticle, setRawArticle] = useState<KnowledgeArticleRecord | null>(null)
  const [rawRelated, setRawRelated] = useState<KnowledgeArticleRecord[]>([])
  const [loading, setLoading] = useState(true)

  const sameOriginRef = useMemo(() => getSameOriginReferrerPath(slug), [slug])

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' })
    }
  }, [slug])

  useEffect(() => {
    let active = true
    const load = async () => {
      setLoading(true)
      try {
        const [resolved, allRes] = await Promise.all([
          fetchPublishedKnowledgeArticleBySlug(slug),
          fetchPublishedKnowledgeArticles(),
        ])
        if (!active) return
        setRawArticle(resolved)
        if (resolved) {
          setRawRelated(
            allRes.articles
              .filter(
                (item) =>
                  item.slug !== resolved.slug && item.pillar === resolved.pillar,
              )
              .slice(0, 2),
          )
        } else {
          setRawRelated([])
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    void load()
    const onUpdated = () => void load()
    if (typeof window !== 'undefined') {
      window.addEventListener(KNOWLEDGE_UPDATED_EVENT, onUpdated)
    }
    return () => {
      active = false
      if (typeof window !== 'undefined') {
        window.removeEventListener(KNOWLEDGE_UPDATED_EVENT, onUpdated)
      }
    }
  }, [slug])

  const article = useMemo(
    () => (rawArticle ? resolveLocalizedArticle(rawArticle, lang) : null),
    [rawArticle, lang],
  )

  const related = useMemo(
    () => rawRelated.map((r) => resolveLocalizedArticle(r, lang)),
    [rawRelated, lang],
  )

  const returnTarget = useMemo(
    () =>
      resolveReturnTarget({
        fromParam: search.from,
        sameOriginRef,
        currentSlug: slug,
        articlePillar: article?.pillar,
        lang,
        copy,
      }),
    [search.from, sameOriginRef, slug, article?.pillar, lang, copy],
  )

  const handleReturn = useCallback(() => {
    if (
      returnTarget.useHistoryBack &&
      typeof window !== 'undefined' &&
      window.history.length > 1
    ) {
      router.history.back()
      return
    }
    void router.navigate({ href: returnTarget.href })
  }, [returnTarget, router])

  useEffect(() => {
    if (article && typeof document !== 'undefined') {
      document.title = `${article.title} — MineConnect ${copy.deskLabel}`
    }
  }, [article, copy.deskLabel])

  if (loading) {
    return (
      <div className="min-h-[100dvh] w-full max-w-full overflow-x-hidden bg-[#F3EFE6] pb-20 pt-[88px] text-[#1C1917]">
        <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
          <div className="h-96 animate-pulse rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5]" />
        </div>
      </div>
    )
  }

  if (!article) {
    return (
      <div className="min-h-[100dvh] w-full max-w-full overflow-x-hidden bg-[#F3EFE6] pb-24 pt-[112px] text-[#1C1917]">
        <div className="mx-auto w-full max-w-2xl px-4 sm:px-6">
          <div className="rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-8 text-center">
            <BookOpen size={32} className="mx-auto text-[#B85D19]" />
            <h1 className="mt-4 font-display text-3xl font-light text-[#1C1917]">
              {copy.notFoundTitle}
            </h1>
            <p className="mt-2 font-sans text-sm text-[#57534E]">
              {copy.notFoundBody}
            </p>
            <button
              type="button"
              onClick={handleReturn}
              className="mt-6 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#B85D19] px-5 py-2.5 text-sm font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
            >
              <ArrowLeft size={15} />
              <span>{returnTarget.buttonLabel}</span>
            </button>
          </div>
        </div>
      </div>
    )
  }

  const pillarMeta = getLocalizedPillarMeta(article.pillar, lang)
  const isNews = pillarMeta.isDatedNews
  const formattedDate = formatKnowledgeDate(
    isNews
      ? article.published_at || article.updated_at
      : article.updated_at || article.published_at,
    lang,
  )
  const preservedReturnFrom =
    search.from || sameOriginRef || `/knowledge?pillar=${article.pillar}`

  return (
    <div
      data-language={lang}
      className="min-h-[100dvh] w-full max-w-full overflow-x-hidden bg-[#F3EFE6] pb-20 pt-[84px] text-[#1C1917]"
    >
      <div className="mx-auto w-full max-w-3xl min-w-0 px-4 py-6 sm:px-6 lg:py-10">
        {/* Top Smart Return Control & Clickable Pillar Breadcrumb */}
        <nav
          aria-label="Breadcrumb"
          className="mb-6 flex flex-wrap items-center justify-between gap-3"
        >
          <button
            type="button"
            onClick={handleReturn}
            className="inline-flex min-h-[38px] max-w-full min-w-0 items-center gap-2 rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] px-3.5 py-1.5 font-sans text-xs font-semibold text-[#1C1917] shadow-2xs transition hover:border-[#B85D19] hover:text-[#B85D19]"
          >
            <ArrowLeft size={14} className="shrink-0 text-[#B85D19]" />
            <span className="min-w-0 break-words text-left">
              {returnTarget.buttonLabel}
            </span>
          </button>

          <div className="flex min-w-0 flex-wrap items-center gap-1.5 font-sans text-xs font-medium text-[#57534E]">
            <Link
              to="/knowledge"
              className="transition hover:text-[#B85D19]"
            >
              {copy.deskLabel}
            </Link>
            <span aria-hidden="true" className="text-[#C7BEB0]">
              /
            </span>
            <Link
              to="/knowledge"
              search={{ pillar: article.pillar }}
              className="truncate text-[#B85D19] transition hover:underline"
            >
              {pillarMeta.label}
            </Link>
          </div>
        </nav>

        {/* Main Editorial Reader Card */}
        <article className="w-full max-w-full min-w-0 overflow-hidden rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] shadow-2xs">
          <div className="p-5 sm:p-8 lg:p-10">
            {/* Article Front Header: Pillar Badge, Headline, Date & Prominent Featured Visual */}
            <header className="border-b border-[#E6DFD3] pb-6">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex max-w-full items-center rounded-full border px-3 py-0.5 font-mono text-[10.5px] font-semibold uppercase tracking-wider ${pillarMeta.badgeClasses}`}
                >
                  {pillarMeta.label}
                </span>
                {article.subtopic_tag && (
                  <span className="inline-flex max-w-full items-center rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]">
                    {article.subtopic_tag}
                  </span>
                )}
                {isNews ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#B85D19] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#FAF8F5] tabular-nums">
                    <Calendar size={11} />
                    <span>
                      {copy.published} {formattedDate}
                    </span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DDD4C4] bg-white px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E] tabular-nums">
                    <FileCheck2 size={11} className="text-[#B85D19]" />
                    <span>
                      {copy.lastVerified} {formattedDate}
                    </span>
                  </span>
                )}
              </div>

              <h1 className="mt-4 font-display break-words text-2xl font-medium leading-[1.15] tracking-tight text-[#1C1917] sm:text-4xl">
                {article.title}
              </h1>

              {article.summary && (
                <p className="mt-3.5 break-words font-sans text-[15px] leading-relaxed text-[#3F3F46] sm:text-base">
                  {article.summary}
                </p>
              )}

              {/* Prominent Front-Header Visual (cover image or first uploaded image) */}
              {article.featured_image_url && (
                <ArticleHeaderVisual
                  src={article.featured_image_url}
                  alt={article.title}
                />
              )}

              {/* Issuing Authority Attribution & Read Time */}
              {(article.source_authority || article.read_time_minutes > 0) && (
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E6DFD3] bg-[#F3EFE6]/80 px-4 py-3 text-xs">
                  {article.source_authority ? (
                    <div className="flex min-w-0 items-center gap-2">
                      <ShieldCheck
                        size={15}
                        className="shrink-0 text-[#B85D19]"
                      />
                      <span className="min-w-0 break-words font-sans text-[#44403C]">
                        <strong className="font-semibold text-[#1C1917]">
                          {copy.authorityLabel}
                        </strong>{' '}
                        {article.source_authority}
                      </span>
                    </div>
                  ) : (
                    <span />
                  )}
                  <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] font-medium text-[#57534E] tabular-nums">
                    <Clock size={12} />
                    {article.read_time_minutes} {copy.minRead}
                  </span>
                </div>
              )}
            </header>

            {/* Freeform Rich Body Content (+ Additional Inline Images, Tables, Lists, Quotes) */}
            <div className="mt-7">
              <KnowledgeRichBody
                bodyContent={article.body_content}
                fallbackSections={article.content_sections}
                articleTitle={article.title}
                excludeImageUrl={
                  article.featured_image_source === 'inline'
                    ? article.featured_image_url
                    : null
                }
                lang={lang}
              />
            </div>

            {/* Additional Uploaded Reference Visuals (if attached separately from inline body) */}
            {article.gallery_attachments.length > 0 && (
              <section
                aria-label={copy.additionalVisualsLabel}
                className="mt-8 space-y-4"
              >
                {article.gallery_attachments.map((imgAtt) => (
                  <ArticleGalleryFigure
                    key={imgAtt.id}
                    src={imgAtt.file_url}
                    alt={
                      imgAtt.hasCustomLabel
                        ? imgAtt.localizedLabel
                        : article.title
                    }
                    caption={
                      imgAtt.hasCustomLabel ? imgAtt.localizedLabel : undefined
                    }
                  />
                ))}
              </section>
            )}

            {/* Optional Key Checklist & Requirements Card */}
            {article.checklist.length > 0 && (
              <section className="mt-9 rounded-2xl border border-[#B7D7C4] bg-[#F4F9F6] p-5 sm:p-6">
                <div className="flex items-center gap-2 border-b border-[#CFE5D8] pb-3">
                  <CheckCircle2
                    size={18}
                    className="shrink-0 text-[#14532D]"
                  />
                  <h2 className="font-display text-xl font-medium text-[#14532D]">
                    {copy.checklistTitle}
                  </h2>
                </div>
                <ul className="mt-4 space-y-2.5">
                  {article.checklist.map((item, idx) => (
                    <li
                      key={`chk-${idx}`}
                      className="flex min-w-0 items-start gap-2.5 text-sm leading-relaxed text-[#1C1917]"
                    >
                      <CheckCircle2
                        size={15}
                        className="mt-0.5 shrink-0 text-[#14532D]"
                      />
                      <span className="min-w-0 flex-1 break-words">{item}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Supporting Documents (PDF, DOCX, XLSX) — Clean Parchment Cards, Zero Raw Filenames */}
            {article.document_attachments.length > 0 && (
              <section className="mt-8 rounded-2xl border border-[#DDD4C4] bg-[#F3EFE6]/70 p-5 sm:p-6">
                <div className="flex items-center gap-2 border-b border-[#DDD4C4] pb-3">
                  <FileText size={17} className="shrink-0 text-[#B85D19]" />
                  <h2 className="font-display text-xl font-medium text-[#1C1917]">
                    {copy.downloadsTitle}
                  </h2>
                </div>
                <ul className="mt-4 space-y-2.5">
                  {article.document_attachments.map((att) => {
                    const sizeLabel = formatKnowledgeFileSize(att.file_size_bytes)
                    return (
                      <li
                        key={att.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] px-4 py-3"
                      >
                        <div className="flex min-w-0 flex-1 items-start gap-3">
                          <span className="mt-0.5 inline-flex shrink-0 rounded-md border border-[#B85D19]/30 bg-[#FDF6EE] px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#9A470E]">
                            {att.formatBadge}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="break-words font-sans text-sm font-semibold text-[#1C1917]">
                              {att.localizedLabel}
                            </p>
                            <p className="truncate font-mono text-[11px] text-[#57534E]">
                              {att.formatLabel}
                              {sizeLabel ? ` · ${sizeLabel}` : ''}
                            </p>
                          </div>
                        </div>
                        <a
                          href={att.file_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-[#B85D19] px-3.5 py-1.5 font-sans text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
                        >
                          <ExternalLink size={13} />
                          <span>{copy.openAttachmentBtn}</span>
                        </a>
                      </li>
                    )
                  })}
                </ul>
              </section>
            )}

            {/* End-of-Guide Return Action (Directly Inside Opened Guide After Body / Checklist / Attachments) */}
            <div
              role="region"
              aria-label={returnTarget.buttonLabel}
              className="mt-8 w-full max-w-full min-w-0 rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-5 shadow-2xs sm:p-6"
            >
              <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1">
                  <p className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.16em] text-[#B85D19]">
                    {copy.returnBarEyebrow}
                  </p>
                  <p className="mt-1 break-words font-sans text-sm leading-relaxed text-[#44403C]">
                    {returnTarget.destinationName
                      ? copy.returnBarSubtitle(returnTarget.destinationName)
                      : copy.returnBarSubtitlePrevious}
                  </p>
                </div>

                <div className="flex min-w-0 shrink-0 flex-col gap-2 sm:flex-row sm:items-center">
                  <button
                    type="button"
                    onClick={handleReturn}
                    className="inline-flex min-h-[44px] w-full max-w-full min-w-0 items-center justify-center gap-2 rounded-xl bg-[#B85D19] px-5 py-2.5 font-sans text-sm font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12] sm:w-auto"
                  >
                    <ArrowLeft size={15} className="shrink-0" />
                    <span className="min-w-0 break-words text-left sm:text-center">
                      {returnTarget.buttonLabel}
                    </span>
                  </button>

                  {!returnTarget.isKnowledgeAll && (
                    <Link
                      to="/knowledge"
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#DDD4C4] bg-[#F3EFE6] px-4 py-2.5 font-sans text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19] sm:w-auto"
                    >
                      <span>{copy.allPillars}</span>
                    </Link>
                  )}
                </div>
              </div>
            </div>

            {/* Official Statutory Confirmation Footer */}
            <div className="mt-7 rounded-xl border border-[#DDD4C4] bg-[#F3EFE6] p-4 text-xs leading-relaxed text-[#57534E]">
              <p className="break-words">
                <strong className="font-semibold text-[#1C1917]">
                  {copy.portalTitle}
                </strong>{' '}
                {copy.portalBody}{' '}
                <a
                  href="https://portal.madini.go.tz"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-[#B85D19] underline underline-offset-2 hover:text-[#9E4D12]"
                >
                  <span>portal.madini.go.tz</span>
                  <ExternalLink size={11} />
                </a>
                .
              </p>
            </div>

            {/* Contextual Platform Next Steps */}
            <div className="mt-7 border-t border-[#E6DFD3] pt-6">
              <p className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#B85D19]">
                {copy.applyEyebrow}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2.5">
                <Link
                  to="/opportunities"
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#B85D19] px-4 py-2 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
                >
                  <Compass size={14} />
                  <span>{copy.opportunities}</span>
                </Link>
                <Link
                  to="/services"
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#1C1917] bg-white px-4 py-2 text-xs font-semibold text-[#1C1917] transition hover:bg-[#1C1917] hover:text-[#FAF8F5]"
                >
                  <Wrench size={14} />
                  <span>{copy.services}</span>
                </Link>
                <Link
                  to="/verification"
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DDD4C4] bg-[#F3EFE6] px-4 py-2 text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19]"
                >
                  <ShieldCheck size={14} />
                  <span>{copy.verification}</span>
                </Link>
              </div>
            </div>
          </div>
        </article>

        {/* Related Briefs in the Same Pillar */}
        {related.length > 0 && (
          <section className="mt-10">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-medium text-[#1C1917] sm:text-2xl">
                {copy.moreIn(pillarMeta.label)}
              </h2>
              <Link
                to="/knowledge"
                search={{ pillar: article.pillar }}
                className="inline-flex items-center gap-1 font-sans text-xs font-semibold text-[#B85D19] hover:underline"
              >
                <span>{pillarMeta.shortLabel}</span>
                <ArrowRight size={13} />
              </Link>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {related.map((item) => (
                <Link
                  key={item.id}
                  to="/knowledge/$slug"
                  params={{ slug: item.slug }}
                  search={{ from: preservedReturnFrom }}
                  className="group flex min-w-0 flex-col justify-between overflow-hidden rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] transition hover:border-[#B85D19]"
                >
                  <div>
                    {item.featured_image_url && (
                      <RelatedCardBanner
                        src={item.featured_image_url}
                        alt={item.title}
                      />
                    )}
                    <div className="p-5 pb-0">
                      {item.subtopic_tag && (
                        <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#B85D19]">
                          {item.subtopic_tag}
                        </span>
                      )}
                      <h3 className="mt-1.5 font-display break-words text-lg font-medium leading-snug text-[#1C1917] group-hover:text-[#B85D19]">
                        {item.title}
                      </h3>
                    </div>
                  </div>
                  <span className="mt-3 inline-flex items-center gap-1 px-5 pb-5 text-xs font-semibold text-[#1C1917] group-hover:text-[#B85D19]">
                    <span>{copy.readBrief}</span>
                    <ArrowRight size={12} />
                  </span>
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}

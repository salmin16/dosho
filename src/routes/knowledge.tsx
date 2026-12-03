import { createFileRoute, Link } from '@tanstack/react-router'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Compass,
  ExternalLink,
  FileCheck2,
  GraduationCap,
  Landmark,
  Newspaper,
  Paperclip,
  Scale,
  Search,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react'
import { useActiveLanguage, type LanguageCode } from '../i18n'
import {
  fetchPublishedKnowledgeArticles,
  formatKnowledgeDate,
  getLocalizedPillarMeta,
  isValidKnowledgePillar,
  KNOWLEDGE_PILLAR_ORDER,
  KNOWLEDGE_UPDATED_EVENT,
  resolveLocalizedArticle,
  type ResolvedKnowledgeArticle,
} from '../lib/knowledgeDesk'
import type { KnowledgeArticleRecord, KnowledgePillar } from '../types/database'

export interface KnowledgeIndexSearch {
  pillar?: KnowledgePillar
  q?: string
}

export const Route = createFileRoute('/knowledge')({
  validateSearch: (raw: Record<string, unknown>): KnowledgeIndexSearch => {
    const pillar = isValidKnowledgePillar(raw.pillar) ? raw.pillar : undefined
    const q =
      typeof raw.q === 'string' && raw.q.trim()
        ? raw.q.trim().slice(0, 120)
        : undefined
    return {
      ...(pillar ? { pillar } : {}),
      ...(q ? { q } : {}),
    }
  },
  head: () => ({
    meta: [
      {
        title:
          'Mining Knowledge, Licensing, Education & Sector News Desk — MineConnect',
      },
      {
        name: 'description',
        content:
          'Four-pillar Tanzanian mining intelligence desk covering Madini Portal & Licensing, Compliance & Mineral Trade, Mining Education & Careers, and dated Sector News & Notices.',
      },
    ],
  }),
  component: KnowledgeDeskPage,
})

const PILLAR_ICONS: Record<KnowledgePillar, typeof BookOpen> = {
  madini_licensing: Landmark,
  compliance_trade: Scale,
  mining_education: GraduationCap,
  sector_news: Newspaper,
}

function getKnowledgeUiCopy(lang: LanguageCode) {
  if (lang === 'sw') {
    return {
      eyebrow: 'Dawati la Maarifa na Habari za Sekta · MineConnect',
      heroLead: 'Leseni, uzingatiaji, elimu na ',
      heroAccent: 'matangazo ya sekta',
      heroSubtitle:
        'Nguzo nne zilizopangwa kwa wachimbaji wa Tanzania, wamiliki wa leseni, wakandarasi wa huduma, wanafunzi na wawekezaji—zikitofautisha miongozo ya kudumu ya kisheria na taarifa zenye tarehe za Tume ya Madini.',
      accountVerification: 'Uthibitishaji wa Akaunti',
      referenceEyebrow: 'Rejea Rasmi za Kisheria na Mfumo wa Madini',
      referenceHeading: 'Mwongozo wa Mamlaka na Uthibitishaji wa Akaunti',
      advisoryTitle: 'Rejea ya Ushauri:',
      advisoryBodyPrefix:
        'Ada za kisheria, viwango vya mrabaha, masharti ya utengaji wa dhahabu na fomu za leseni zinaongozwa na Sheria ya Madini (Sura ya 123) na Matangazo rasmi ya Serikali. Hakiki viwango halisi moja kwa moja kwenye',
      advisoryBodySuffix: 'kabla ya kuwasilisha maombi au kufanya malipo.',
      allPillars: 'Nguzo Zote',
      searchPlaceholder: 'Tafuta PML, GePG, mrabaha, UDSM, TMIC...',
      searchAria: 'Tafuta miongozo na habari za sekta ya madini',
      clearSearch: 'Futa utafutaji',
      published: 'Imechapishwa',
      lastVerified: 'Ilithibitishwa',
      minRead: 'dakika za kusoma',
      readBrief: 'Soma Taarifa',
      readGuide: 'Soma Mwongozo',
      checklistPoints: (n: number) => `Inajumuisha Orodha ya Hatua ${n}`,
      attachmentsCount: (n: number) =>
        n === 1 ? 'Nyaraka 1 ya kupakua' : `Nyaraka ${n} za kupakua`,
      pillarLabel: (num: string) => `Nguzo ${num}`,
      viewAllIn: (label: string) => `Tazama yote katika ${label}`,
      backAllPillars: '← Nguzo Zote Nne',
      briefsCount: (n: number) => (n === 1 ? 'taarifa 1' : `taarifa ${n}`),
      emptyTitle: 'Hakuna taarifa zinazolingana na utafutaji wako',
      emptyBody:
        'Jaribu neno lingine au rudi kwenye Nguzo Zote ili kuona miongozo yote ya leseni, uzingatiaji, elimu na habari za sekta.',
      resetFilters: 'Ondoa Vichujio',
      emptyPillar: (label: string) =>
        `Hakuna taarifa zilizochapishwa kwa sasa katika ${label}.`,
      ctaEyebrow: 'Kutoka Uelewa wa Kisheria Hadi Miamala Halisi',
      ctaHeading:
        'Uko tayari kuunganishwa na washirika waliothibitishwa wa madini Tanzania?',
      ctaBody:
        'Gundua fursa zilizothibitishwa za madini, tafuta watoa huduma wa kiufundi au kamilisha uthibitishaji wa akaunti yako mara moja.',
      opportunities: 'Fursa za Madini',
      services: 'Huduma za Kiufundi',
      verification: 'Uthibitishaji',
    }
  }
  if (lang === 'es') {
    return {
      eyebrow: 'Mesa de Conocimiento y Noticias Mineras · MineConnect',
      heroLead: 'Licencias, cumplimiento, educación y ',
      heroAccent: 'avisos del sector',
      heroSubtitle:
        'Cuatro pilares estructurados para mineros, titulares de licencias, contratistas técnicos, estudiantes e inversores en Tanzania—separando guías legales permanentes de comunicados fechados.',
      accountVerification: 'Verificación de Cuenta',
      referenceEyebrow: 'Referencias Oficiales y Portal Minero',
      referenceHeading: 'Alcance Regulatorio y Verificación de Cuenta',
      advisoryTitle: 'Aviso de Referencia:',
      advisoryBodyPrefix:
        'Las tarifas legales, regalías, cuotas de reserva de oro y formularios de licencia se rigen por la Ley Minera (Cap. 123) y los Avisos Oficiales del Gobierno. Confirme las tarifas vigentes directamente en',
      advisoryBodySuffix: 'antes de presentar solicitudes o remitir pagos.',
      allPillars: 'Todos los Pilares',
      searchPlaceholder: 'Buscar PML, GePG, regalías, UDSM, TMIC...',
      searchAria: 'Buscar guías y noticias mineras',
      clearSearch: 'Limpiar búsqueda',
      published: 'Publicado',
      lastVerified: 'Verificado',
      minRead: 'min de lectura',
      readBrief: 'Leer Aviso',
      readGuide: 'Leer Guía',
      checklistPoints: (n: number) => `Incluye lista de ${n} puntos`,
      attachmentsCount: (n: number) =>
        n === 1 ? '1 documento descargable' : `${n} documentos descargables`,
      pillarLabel: (num: string) => `Pilar ${num}`,
      viewAllIn: (label: string) => `Ver todo en ${label}`,
      backAllPillars: '← Todos los Pilares',
      briefsCount: (n: number) => (n === 1 ? '1 informe' : `${n} informes`),
      emptyTitle: 'No se encontraron resultados',
      emptyBody:
        'Pruebe con otro término de búsqueda o vuelva a Todos los Pilares para explorar todas las guías y noticias.',
      resetFilters: 'Restablecer Filtros',
      emptyPillar: (label: string) =>
        `Actualmente no hay publicaciones en ${label}.`,
      ctaEyebrow: 'De la Preparación Regulatoria a Operaciones Reales',
      ctaHeading:
        '¿Listo para conectar con contrapartes mineras verificadas en Tanzania?',
      ctaBody:
        'Explore oportunidades verificadas, contrate servicios técnicos acreditados o complete su verificación única de cuenta.',
      opportunities: 'Oportunidades',
      services: 'Servicios Técnicos',
      verification: 'Verificación',
    }
  }
  return {
    eyebrow: 'MineConnect Knowledge & Sector Desk',
    heroLead: 'Licensing, compliance, education & ',
    heroAccent: 'sector notices',
    heroSubtitle:
      'Four structured reference pillars built for Tanzanian miners, mineral right holders, service contractors, students, and institutional investors—separating evergreen statutory guides from dated Mining Commission notices.',
    accountVerification: 'Account Verification',
    referenceEyebrow: 'Official Portal & Regulatory Scope',
    referenceHeading: 'Statutory Reference & Account Verification',
    advisoryTitle: 'Advisory Reference:',
    advisoryBodyPrefix:
      'Statutory fees, royalty benchmarks, gold set-aside directives, and licensing forms are governed by the Mining Act (Cap. 123) and official Government Notices. Confirm live schedules directly on',
    advisoryBodySuffix: 'before lodging applications or settling funds.',
    allPillars: 'All Pillars',
    searchPlaceholder: 'Search PML, GePG, royalties, UDSM, TMIC...',
    searchAria: 'Search mining knowledge guides and notices',
    clearSearch: 'Clear search',
    published: 'Published',
    lastVerified: 'Last Verified',
    minRead: 'min read',
    readBrief: 'Read Brief',
    readGuide: 'Read Guide',
    checklistPoints: (n: number) => `Includes ${n}-Point Action Checklist`,
    attachmentsCount: (n: number) =>
      n === 1 ? '1 downloadable document' : `${n} downloadable documents`,
    pillarLabel: (num: string) => `Pillar ${num}`,
    viewAllIn: (label: string) => `View all in ${label}`,
    backAllPillars: '← All Four Pillars',
    briefsCount: (n: number) => (n === 1 ? '1 brief' : `${n} briefs`),
    emptyTitle: 'No matching briefs found',
    emptyBody:
      'Try broadening your search keyword or switching back to All Pillars to browse all Tanzanian licensing, compliance, education, and sector news entries.',
    resetFilters: 'Reset Filters',
    emptyPillar: (label: string) => `No published briefs currently in ${label}.`,
    ctaEyebrow: 'From Statutory Readiness to Live Transactions',
    ctaHeading:
      'Ready to connect with verified Tanzanian mining counterparties?',
    ctaBody:
      'Explore verified mineral opportunities, engage compliant Tanzanian technical service contractors, or complete your one-time credibility verification.',
    opportunities: 'Opportunities',
    services: 'Technical Services',
    verification: 'Verification',
  }
}

function matchesSearch(
  resolved: ResolvedKnowledgeArticle,
  raw: KnowledgeArticleRecord,
  pillarLabel: string,
  q: string,
): boolean {
  if (!q) return true
  const haystack = [
    resolved.title,
    resolved.summary,
    resolved.subtopic_tag,
    resolved.source_authority,
    resolved.body_content,
    raw.title,
    raw.summary,
    pillarLabel,
    ...resolved.checklist,
    ...resolved.document_attachments.map((a) => `${a.localizedLabel} ${a.formatLabel}`),
  ]
    .join(' ')
    .toLowerCase()
  return haystack.includes(q)
}

function KnowledgeCardHeaderBanner({
  slug,
  imageUrl,
  title,
  returnFrom,
}: {
  slug: string
  imageUrl: string
  title: string
  returnFrom: string
}) {
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(false)
  }, [imageUrl])

  if (failed) return null

  return (
    <Link
      to="/knowledge/$slug"
      params={{ slug }}
      search={{ from: returnFrom }}
      className="block aspect-[16/9] w-full overflow-hidden rounded-t-2xl border-b border-[#DDD4C4] bg-[#F3EFE6]"
    >
      <img
        src={imageUrl}
        alt={title}
        loading="lazy"
        onError={() => setFailed(true)}
        className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
      />
    </Link>
  )
}

function KnowledgeArticleCard({
  article,
  lang,
  copy,
  returnFrom,
}: {
  article: ResolvedKnowledgeArticle
  lang: LanguageCode
  copy: ReturnType<typeof getKnowledgeUiCopy>
  returnFrom: string
}) {
  const meta = getLocalizedPillarMeta(article.pillar, lang)
  const isNews = meta.isDatedNews
  const displayDate = formatKnowledgeDate(
    isNews
      ? article.published_at || article.updated_at
      : article.updated_at || article.published_at,
    lang,
  )

  return (
    <article
      className={`group flex w-full max-w-full min-w-0 flex-col justify-between overflow-hidden rounded-2xl border transition hover:border-[#B85D19]/70 hover:shadow-sm ${
        isNews
          ? 'border-[#DFC9A4] bg-[#FBF7F0]'
          : 'border-[#DDD4C4] bg-[#FAF8F5]'
      }`}
    >
      <div className="min-w-0">
        {article.featured_image_url && (
          <KnowledgeCardHeaderBanner
            slug={article.slug}
            imageUrl={article.featured_image_url}
            title={article.title}
            returnFrom={returnFrom}
          />
        )}

        <div className="p-5 sm:p-6">
          {/* Top Metadata Row: Distinct treatment for Dated News vs Evergreen Guides */}
          <div className="flex flex-wrap items-center gap-2">
            {isNews ? (
              <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#B85D19]/40 bg-[#B85D19] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#FAF8F5] tabular-nums">
                <Calendar size={11} className="shrink-0" />
                <span>
                  {copy.published} {displayDate}
                </span>
              </span>
            ) : (
              <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E] tabular-nums">
                <FileCheck2 size={11} className="shrink-0 text-[#B85D19]" />
                <span>
                  {copy.lastVerified} {displayDate}
                </span>
              </span>
            )}
            {article.subtopic_tag && (
              <span
                className={`inline-flex max-w-full items-center rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${meta.badgeClasses}`}
              >
                <span className="truncate">{article.subtopic_tag}</span>
              </span>
            )}
          </div>

          <h3 className="mt-3.5 font-display break-words text-xl font-medium leading-snug text-[#1C1917] transition group-hover:text-[#B85D19] sm:text-2xl">
            <Link
              to="/knowledge/$slug"
              params={{ slug: article.slug }}
              search={{ from: returnFrom }}
              className="focus-visible:outline-none"
            >
              {article.title}
            </Link>
          </h3>

          {article.summary && (
            <p className="mt-2.5 break-words font-sans text-[14.5px] leading-relaxed text-[#44403C]">
              {article.summary}
            </p>
          )}

          {(article.checklist.length > 0 || article.document_attachments.length > 0) && (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {article.checklist.length > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#CFE5D8] bg-[#F4F9F6] px-2.5 py-1 font-mono text-[10px] font-semibold text-[#14532D]">
                  <CheckCircle2 size={11} className="shrink-0" />
                  <span>{copy.checklistPoints(article.checklist.length)}</span>
                </span>
              )}
              {article.document_attachments.length > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD4C4] bg-white px-2.5 py-1 font-mono text-[10px] font-semibold text-[#57534E]">
                  <Paperclip size={11} className="shrink-0 text-[#B85D19]" />
                  <span>{copy.attachmentsCount(article.document_attachments.length)}</span>
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Footer Attribution & Read Link */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E6DFD3] px-5 py-4 sm:px-6">
        <div className="min-w-0 flex-1">
          {article.source_authority && (
            <span className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-[#E6DFD3] bg-[#F3EFE6]/80 px-2 py-0.5 font-mono text-[10px] font-medium text-[#57534E]">
              <ShieldCheck size={11} className="shrink-0 text-[#B85D19]" />
              <span className="truncate">{article.source_authority}</span>
            </span>
          )}
          <div className="mt-1.5 flex items-center gap-1 font-mono text-[10.5px] text-[#57534E] tabular-nums">
            <Clock size={11} className="shrink-0" />
            <span>
              {article.read_time_minutes} {copy.minRead}
            </span>
          </div>
        </div>

        <Link
          to="/knowledge/$slug"
          params={{ slug: article.slug }}
          search={{ from: returnFrom }}
          className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl border border-[#1C1917] bg-[#FAF8F5] px-3.5 py-1.5 font-sans text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:bg-[#B85D19] hover:text-[#FAF8F5]"
        >
          <span>{isNews ? copy.readBrief : copy.readGuide}</span>
          <ArrowRight size={13} />
        </Link>
      </div>
    </article>
  )
}

/**
 * Four-Pillar Mining Knowledge, Licensing, Education & Sector News Desk.
 * Reactive to Language Selector via `useActiveLanguage()` and strictly isolated
 * from background live market/FX price ticks.
 */
function KnowledgeDeskPage() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const lang = useActiveLanguage()
  const copy = useMemo(() => getKnowledgeUiCopy(lang), [lang])

  const [articles, setArticles] = useState<KnowledgeArticleRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState(search.q ?? '')

  const selectedPillar: 'all' | KnowledgePillar = search.pillar ?? 'all'

  useEffect(() => {
    setQuery(search.q ?? '')
  }, [search.q])

  const setSelectedPillar = useCallback(
    (next: 'all' | KnowledgePillar) => {
      void navigate({
        search: (prev) => {
          const nextSearch: KnowledgeIndexSearch = {}
          if (next !== 'all') nextSearch.pillar = next
          const cleanQ = (prev.q ?? '').trim()
          if (cleanQ) nextSearch.q = cleanQ
          return nextSearch
        },
        replace: true,
      })
    },
    [navigate],
  )

  const handleQueryChange = useCallback(
    (nextValue: string) => {
      setQuery(nextValue)
      const trimmed = nextValue.trim().slice(0, 120)
      void navigate({
        search: (prev) => {
          const nextSearch: KnowledgeIndexSearch = {}
          if (prev.pillar) nextSearch.pillar = prev.pillar
          if (trimmed) nextSearch.q = trimmed
          return nextSearch
        },
        replace: true,
      })
    },
    [navigate],
  )

  const currentContextPath = useMemo(() => {
    const params = new URLSearchParams()
    if (selectedPillar !== 'all') params.set('pillar', selectedPillar)
    const trimmed = query.trim().slice(0, 120)
    if (trimmed) params.set('q', trimmed)
    const qs = params.toString()
    return qs ? `/knowledge?${qs}` : '/knowledge'
  }, [selectedPillar, query])

  const loadArticles = useCallback(async () => {
    try {
      const res = await fetchPublishedKnowledgeArticles()
      setArticles(res.articles)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadArticles()
  }, [loadArticles])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onUpdated = () => {
      void loadArticles()
    }
    window.addEventListener(KNOWLEDGE_UPDATED_EVENT, onUpdated)
    return () => window.removeEventListener(KNOWLEDGE_UPDATED_EVENT, onUpdated)
  }, [loadArticles])

  const localizedPillars = useMemo(
    () => KNOWLEDGE_PILLAR_ORDER.map((id) => getLocalizedPillarMeta(id, lang)),
    [lang],
  )

  const resolvedEntries = useMemo(
    () =>
      articles.map((raw) => ({
        raw,
        resolved: resolveLocalizedArticle(raw, lang),
      })),
    [articles, lang],
  )

  const normalizedQuery = query.trim().toLowerCase()

  const searchFiltered = useMemo(
    () =>
      resolvedEntries.filter(({ raw, resolved }) =>
        matchesSearch(
          resolved,
          raw,
          getLocalizedPillarMeta(raw.pillar, lang).label,
          normalizedQuery,
        ),
      ),
    [resolvedEntries, lang, normalizedQuery],
  )

  const countsByPillar = useMemo(() => {
    const counts: Record<KnowledgePillar, number> = {
      madini_licensing: 0,
      compliance_trade: 0,
      mining_education: 0,
      sector_news: 0,
    }
    for (const { resolved } of searchFiltered) {
      counts[resolved.pillar] += 1
    }
    return counts
  }, [searchFiltered])

  const articlesByPillar = useMemo(() => {
    const grouped: Record<KnowledgePillar, ResolvedKnowledgeArticle[]> = {
      madini_licensing: [],
      compliance_trade: [],
      mining_education: [],
      sector_news: [],
    }
    for (const { resolved } of searchFiltered) {
      grouped[resolved.pillar].push(resolved)
    }
    grouped.sector_news.sort((a, b) => {
      const tA = Date.parse(a.published_at || a.updated_at) || 0
      const tB = Date.parse(b.published_at || b.updated_at) || 0
      return tB - tA
    })
    return grouped
  }, [searchFiltered])

  const activeSinglePillarMeta =
    selectedPillar !== 'all'
      ? getLocalizedPillarMeta(selectedPillar, lang)
      : null
  const activeSinglePillarItems =
    selectedPillar !== 'all' ? articlesByPillar[selectedPillar] : []

  const totalMatching = searchFiltered.length

  return (
    <div
      data-language={lang}
      className="min-h-[100dvh] w-full max-w-full overflow-x-hidden bg-[#F3EFE6] pb-20 pt-[72px] text-[#1C1917]"
    >
      {/* Compact Editorial Header + Integrated Four-Pillar Filter Bar & Search */}
      <section className="border-b border-[#DDD4C4] bg-[#FAF8F5]/95">
        <div className="mx-auto w-full max-w-[1920px] min-w-0 px-4 py-5 sm:px-6 sm:py-6 lg:px-10">
          <div className="min-w-0 max-w-4xl">
            <p className="inline-flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-[#B85D19]">
              <BookOpen size={13} className="shrink-0" />
              <span>{copy.eyebrow}</span>
            </p>
            <h1 className="mt-1.5 font-display break-words text-2xl font-light leading-[1.08] tracking-tight text-[#1C1917] sm:text-4xl">
              {copy.heroLead}
              <em className="italic text-[#B85D19]">{copy.heroAccent}</em>
            </h1>
          </div>

          {/* All Pillars + 4 Explicit Pillar Tabs + Keyword Search */}
          <div className="mt-4 flex flex-col gap-3.5 xl:flex-row xl:items-center xl:justify-between">
            <div
              role="tablist"
              aria-label={copy.allPillars}
              className="flex flex-wrap items-center gap-2"
            >
              <button
                type="button"
                role="tab"
                aria-selected={selectedPillar === 'all'}
                onClick={() => setSelectedPillar('all')}
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border px-3.5 py-2 font-sans text-xs font-semibold transition sm:text-sm ${
                  selectedPillar === 'all'
                    ? 'border-[#1C1917] bg-[#1C1917] text-[#FAF8F5]'
                    : 'border-[#DDD4C4] bg-[#FAF8F5] text-[#1C1917] hover:border-[#B85D19] hover:text-[#B85D19]'
                }`}
              >
                <span>{copy.allPillars}</span>
                <span
                  className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                    selectedPillar === 'all'
                      ? 'bg-white/20 text-[#FAF8F5]'
                      : 'bg-[#F3EFE6] text-[#57534E]'
                  }`}
                >
                  {totalMatching}
                </span>
              </button>

              {localizedPillars.map((pillar) => {
                const Icon = PILLAR_ICONS[pillar.id]
                const active = selectedPillar === pillar.id
                const count = countsByPillar[pillar.id]
                return (
                  <button
                    key={pillar.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedPillar(pillar.id)}
                    className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border px-3.5 py-2 font-sans text-xs font-semibold transition sm:text-sm ${
                      active
                        ? 'border-[#B85D19] bg-[#B85D19] text-[#FAF8F5]'
                        : 'border-[#DDD4C4] bg-[#FAF8F5] text-[#1C1917] hover:border-[#B85D19] hover:text-[#B85D19]'
                    }`}
                  >
                    <Icon size={14} className="shrink-0" />
                    <span>{pillar.label}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                        active
                          ? 'bg-white/20 text-[#FAF8F5]'
                          : 'bg-[#F3EFE6] text-[#57534E]'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                )
              })}
            </div>

            {/* Keyword Search Input */}
            <div className="relative w-full min-w-0 xl:w-80 xl:shrink-0">
              <Search
                size={15}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#57534E]"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => handleQueryChange(e.target.value)}
                placeholder={copy.searchPlaceholder}
                aria-label={copy.searchAria}
                className="min-h-[42px] w-full rounded-xl border border-[#DDD4C4] bg-white py-2 pl-10 pr-9 font-sans text-sm text-[#1C1917] placeholder-[#8C857B] focus:border-[#B85D19] focus:outline-none focus:ring-2 focus:ring-[#B85D19]/20"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => handleQueryChange('')}
                  aria-label={copy.clearSearch}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#57534E] hover:text-[#1C1917]"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Main Content Body — Visual Front-Header Cards Immediately Visible on Load */}
      <div className="mx-auto w-full max-w-[1920px] min-w-0 px-4 pt-7 sm:px-6 sm:pt-8 lg:px-10">
        {loading ? (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((k) => (
              <div
                key={k}
                className="h-64 animate-pulse rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5]"
              />
            ))}
          </div>
        ) : totalMatching === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#D6CEC0] bg-[#FAF8F5] px-6 py-16 text-center">
            <BookOpen size={30} className="mx-auto text-[#B85D19]" />
            <h2 className="mt-3 font-display text-2xl font-medium text-[#1C1917]">
              {copy.emptyTitle}
            </h2>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-[#57534E]">
              {copy.emptyBody}
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery('')
                void navigate({ search: {}, replace: true })
              }}
              className="mt-5 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#B85D19] px-5 py-2 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
            >
              {copy.resetFilters}
            </button>
          </div>
        ) : selectedPillar === 'all' ? (
          /* ALL PILLARS MODE: 4 Distinct Editorial Sections (One Per Pillar) */
          <div className="space-y-11">
            {localizedPillars.map((pillar, idx) => {
              const items = articlesByPillar[pillar.id]
              if (normalizedQuery && items.length === 0) return null
              const Icon = PILLAR_ICONS[pillar.id]
              const pillarNumber = String(idx + 1).padStart(2, '0')

              return (
                <section
                  key={pillar.id}
                  id={`pillar-${pillar.id}`}
                  className="w-full max-w-full min-w-0"
                >
                  <div className="flex flex-col justify-between gap-3 border-b border-[#DDD4C4] pb-3.5 md:flex-row md:items-end">
                    <div className="min-w-0 max-w-3xl">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#B85D19]">
                          {copy.pillarLabel(pillarNumber)}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${pillar.badgeClasses}`}
                        >
                          <Icon size={11} className="shrink-0" />
                          <span>{pillar.accentLabel}</span>
                        </span>
                      </div>
                      <h2 className="mt-1.5 font-display break-words text-2xl font-medium text-[#1C1917] sm:text-3xl">
                        {pillar.label}
                      </h2>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelectedPillar(pillar.id)}
                      className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 self-start rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] px-4 py-1.5 font-sans text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19] md:self-end"
                    >
                      <span>{copy.viewAllIn(pillar.label)}</span>
                      <ArrowRight size={13} />
                    </button>
                  </div>

                  {items.length === 0 ? (
                    <div className="mt-5 rounded-xl border border-dashed border-[#DDD4C4] bg-[#FAF8F5]/70 p-6 text-sm text-[#57534E]">
                      {copy.emptyPillar(pillar.label)}
                    </div>
                  ) : (
                    <div
                      className={`mt-5 grid grid-cols-1 gap-5 ${
                        items.length === 1
                          ? 'lg:grid-cols-2'
                          : items.length === 2
                            ? 'md:grid-cols-2'
                            : 'md:grid-cols-2 xl:grid-cols-3'
                      }`}
                    >
                      {items.map((article) => (
                        <KnowledgeArticleCard
                          key={article.id}
                          article={article}
                          lang={lang}
                          copy={copy}
                          returnFrom={currentContextPath}
                        />
                      ))}
                    </div>
                  )}
                </section>
              )
            })}
          </div>
        ) : (
          /* SINGLE PILLAR FOCUSED VIEW */
          activeSinglePillarMeta && (
            <section className="w-full max-w-full min-w-0">
              <div className="flex flex-col justify-between gap-3 border-b border-[#DDD4C4] pb-4 md:flex-row md:items-end">
                <div className="min-w-0 max-w-3xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 font-mono text-[10.5px] font-semibold uppercase tracking-wider ${activeSinglePillarMeta.badgeClasses}`}
                    >
                      <span>{activeSinglePillarMeta.accentLabel}</span>
                    </span>
                    <span className="font-mono text-xs text-[#57534E] tabular-nums">
                      {copy.briefsCount(activeSinglePillarItems.length)}
                    </span>
                  </div>
                  <h2 className="mt-1.5 font-display break-words text-2xl font-medium text-[#1C1917] sm:text-3xl">
                    {activeSinglePillarMeta.label}
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedPillar('all')}
                  className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 self-start rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] px-4 py-1.5 font-sans text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19] md:self-end"
                >
                  <span>{copy.backAllPillars}</span>
                </button>
              </div>

              {activeSinglePillarItems.length === 0 ? (
                <div className="mt-5 rounded-2xl border border-dashed border-[#D6CEC0] bg-[#FAF8F5] p-10 text-center text-sm text-[#57534E]">
                  {copy.emptyPillar(activeSinglePillarMeta.label)}
                </div>
              ) : (
                <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
                  {activeSinglePillarItems.map((article) => (
                    <KnowledgeArticleCard
                      key={article.id}
                      article={article}
                      lang={lang}
                      copy={copy}
                      returnFrom={currentContextPath}
                    />
                  ))}
                </div>
              )}
            </section>
          )
        )}

        {/* Structured Bottom Reference Section (Portal, Account Verification, Scope & Advisory Reference) */}
        <section className="mt-14 space-y-5 rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6 sm:p-8">
          <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
            <div className="min-w-0 max-w-3xl">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#B85D19]">
                {copy.referenceEyebrow}
              </p>
              <h2 className="mt-1.5 font-display break-words text-2xl font-medium text-[#1C1917] sm:text-3xl">
                {copy.referenceHeading}
              </h2>
              <p className="mt-2 break-words font-sans text-sm leading-relaxed text-[#44403C]">
                {activeSinglePillarMeta
                  ? activeSinglePillarMeta.scope
                  : copy.heroSubtitle}
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2.5">
              <a
                href="https://portal.madini.go.tz"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#DDD4C4] bg-[#F3EFE6] px-4 py-2 font-sans text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19] sm:text-sm"
              >
                <span>portal.madini.go.tz</span>
                <ExternalLink size={13} />
              </a>
              <Link
                to="/verification"
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#B85D19] px-4 py-2 font-sans text-xs font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12] sm:text-sm"
              >
                <ShieldCheck size={14} />
                <span>{copy.accountVerification}</span>
              </Link>
            </div>
          </div>

          {/* Statutory Advisory Disclaimer Strip */}
          <div className="flex w-full max-w-full min-w-0 items-start gap-2.5 rounded-xl border border-[#DDD4C4] bg-[#F3EFE6] px-4 py-3.5 text-xs leading-relaxed text-[#57534E]">
            <ShieldCheck size={15} className="mt-0.5 shrink-0 text-[#B85D19]" />
            <p className="min-w-0 flex-1 break-words">
              <strong className="font-semibold text-[#1C1917]">
                {copy.advisoryTitle}
              </strong>{' '}
              {copy.advisoryBodyPrefix}{' '}
              <a
                href="https://portal.madini.go.tz"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[#B85D19] underline underline-offset-2 hover:text-[#9E4D12]"
              >
                portal.madini.go.tz
              </a>{' '}
              {copy.advisoryBodySuffix}
            </p>
          </div>
        </section>

        {/* Contextual Platform Action Strip */}
        <section className="mt-6 rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6 sm:p-8">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
            <div className="min-w-0 max-w-2xl">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#B85D19]">
                {copy.ctaEyebrow}
              </p>
              <h2 className="mt-2 font-display text-2xl font-medium text-[#1C1917] sm:text-3xl">
                {copy.ctaHeading}
              </h2>
              <p className="mt-1.5 font-sans text-sm leading-relaxed text-[#44403C]">
                {copy.ctaBody}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2.5">
              <Link
                to="/opportunities"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#B85D19] px-4 py-2.5 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12] sm:text-sm"
              >
                <Compass size={15} />
                <span>{copy.opportunities}</span>
              </Link>
              <Link
                to="/services"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#1C1917] bg-white px-4 py-2.5 text-xs font-semibold text-[#1C1917] transition hover:bg-[#1C1917] hover:text-[#FAF8F5] sm:text-sm"
              >
                <Wrench size={15} />
                <span>{copy.services}</span>
              </Link>
              <Link
                to="/verification"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#DDD4C4] bg-[#F3EFE6] px-4 py-2.5 text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19] sm:text-sm"
              >
                <ShieldCheck size={15} />
                <span>{copy.verification}</span>
              </Link>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}

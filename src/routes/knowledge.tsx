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
  Scale,
  Search,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react'
import { useI18n } from '../i18n'
import {
  fetchPublishedKnowledgeArticles,
  formatKnowledgeDate,
  KNOWLEDGE_PILLAR_LIST,
  KNOWLEDGE_PILLARS,
  KNOWLEDGE_UPDATED_EVENT,
} from '../lib/knowledgeDesk'
import type { KnowledgeArticleRecord, KnowledgePillar } from '../types/database'

export const Route = createFileRoute('/knowledge')({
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

function matchesSearch(article: KnowledgeArticleRecord, q: string): boolean {
  if (!q) return true
  const haystack = [
    article.title,
    article.summary,
    article.subtopic_tag,
    article.source_authority,
    KNOWLEDGE_PILLARS[article.pillar].label,
    ...article.checklist,
    ...article.content_sections.flatMap((s) => [
      s.heading,
      s.body,
      ...(s.steps ?? []),
      s.callout ?? '',
    ]),
  ]
    .join(' ')
    .toLowerCase()
  return haystack.includes(q)
}

function KnowledgeArticleCard({
  article,
}: {
  article: KnowledgeArticleRecord
}) {
  const meta = KNOWLEDGE_PILLARS[article.pillar]
  const isNews = meta.isDatedNews
  const displayDate = formatKnowledgeDate(
    isNews ? article.published_at || article.updated_at : article.updated_at || article.published_at,
  )

  return (
    <article
      className={`group flex w-full max-w-full min-w-0 flex-col justify-between rounded-2xl border p-5 transition hover:border-[#B85D19]/70 hover:shadow-sm sm:p-6 ${
        isNews
          ? 'border-[#DFC9A4] bg-[#FBF7F0]'
          : 'border-[#DDD4C4] bg-[#FAF8F5]'
      }`}
    >
      <div className="min-w-0">
        {/* Top Metadata Row: Distinct treatment for Dated News vs Evergreen Guides */}
        <div className="flex flex-wrap items-center gap-2">
          {isNews ? (
            <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#B85D19]/40 bg-[#B85D19] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#FAF8F5] tabular-nums">
              <Calendar size={11} className="shrink-0" />
              <span>Published {displayDate}</span>
            </span>
          ) : (
            <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E] tabular-nums">
              <FileCheck2 size={11} className="shrink-0 text-[#B85D19]" />
              <span>Last Verified {displayDate}</span>
            </span>
          )}
          <span
            className={`inline-flex max-w-full items-center rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${meta.badgeClasses}`}
          >
            <span className="truncate">{article.subtopic_tag}</span>
          </span>
        </div>

        <h3 className="mt-3.5 font-display break-words text-xl font-medium leading-snug text-[#1C1917] transition group-hover:text-[#B85D19] sm:text-2xl">
          <Link
            to="/knowledge/$slug"
            params={{ slug: article.slug }}
            className="focus-visible:outline-none"
          >
            {article.title}
          </Link>
        </h3>

        <p className="mt-2.5 break-words font-sans text-[14.5px] leading-relaxed text-[#44403C]">
          {article.summary}
        </p>

        {article.checklist.length > 0 && (
          <div className="mt-4 rounded-xl border border-[#E6DFD3] bg-white/80 px-3.5 py-2.5">
            <p className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#14532D]">
              <CheckCircle2 size={12} className="shrink-0 text-[#14532D]" />
              <span>
                Includes {article.checklist.length}-Point Action Checklist
              </span>
            </p>
          </div>
        )}
      </div>

      {/* Footer Attribution & Read Link */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#E6DFD3] pt-4">
        <div className="min-w-0 flex-1">
          <span className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-[#E6DFD3] bg-[#F3EFE6]/80 px-2 py-0.5 font-mono text-[10px] font-medium text-[#57534E]">
            <ShieldCheck size={11} className="shrink-0 text-[#B85D19]" />
            <span className="truncate">{article.source_authority}</span>
          </span>
          <div className="mt-1.5 flex items-center gap-1 font-mono text-[10.5px] text-[#57534E] tabular-nums">
            <Clock size={11} className="shrink-0" />
            <span>{article.read_time_minutes} min read</span>
          </div>
        </div>

        <Link
          to="/knowledge/$slug"
          params={{ slug: article.slug }}
          className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl border border-[#1C1917] bg-[#FAF8F5] px-3.5 py-1.5 font-sans text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:bg-[#B85D19] hover:text-[#FAF8F5]"
        >
          <span>{isNews ? 'Read Brief' : 'Read Guide'}</span>
          <ArrowRight size={13} />
        </Link>
      </div>
    </article>
  )
}

/**
 * Four-Pillar Mining Knowledge, Licensing, Education & Sector News Desk.
 * Strictly isolated from background live market/FX price ticks (`useI18n()` only).
 */
function KnowledgeDeskPage() {
  const { lang } = useI18n()
  const [articles, setArticles] = useState<KnowledgeArticleRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedPillar, setSelectedPillar] = useState<'all' | KnowledgePillar>('all')
  const [query, setQuery] = useState('')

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

  const normalizedQuery = query.trim().toLowerCase()

  const searchFiltered = useMemo(
    () => articles.filter((a) => matchesSearch(a, normalizedQuery)),
    [articles, normalizedQuery],
  )

  const countsByPillar = useMemo(() => {
    const counts: Record<KnowledgePillar, number> = {
      madini_licensing: 0,
      compliance_trade: 0,
      mining_education: 0,
      sector_news: 0,
    }
    for (const a of searchFiltered) {
      counts[a.pillar] += 1
    }
    return counts
  }, [searchFiltered])

  const articlesByPillar = useMemo(() => {
    const grouped: Record<KnowledgePillar, KnowledgeArticleRecord[]> = {
      madini_licensing: [],
      compliance_trade: [],
      mining_education: [],
      sector_news: [],
    }
    for (const a of searchFiltered) {
      grouped[a.pillar].push(a)
    }
    // Sort Sector News strictly newest-first by published_at
    grouped.sector_news.sort((a, b) => {
      const tA = Date.parse(a.published_at || a.updated_at) || 0
      const tB = Date.parse(b.published_at || b.updated_at) || 0
      return tB - tA
    })
    return grouped
  }, [searchFiltered])

  const activeSinglePillarMeta =
    selectedPillar !== 'all' ? KNOWLEDGE_PILLARS[selectedPillar] : null
  const activeSinglePillarItems =
    selectedPillar !== 'all' ? articlesByPillar[selectedPillar] : []

  const totalMatching = searchFiltered.length

  return (
    <div
      data-language={lang}
      className="min-h-[100dvh] w-full max-w-full overflow-x-hidden bg-[#F3EFE6] pb-20 pt-[72px] text-[#1C1917]"
    >
      {/* Editorial Hero Header */}
      <section className="border-b border-[#DDD4C4] bg-[#F3EFE6]">
        <div className="mx-auto w-full max-w-[1920px] min-w-0 px-4 py-10 sm:px-6 lg:px-10 lg:py-14">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div className="min-w-0 max-w-3xl">
              <p className="inline-flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-[#B85D19]">
                <BookOpen size={13} className="shrink-0" />
                <span>MineConnect Knowledge &amp; Sector Desk</span>
              </p>
              <h1 className="mt-3 font-display break-words text-3xl font-light leading-[1.06] tracking-tight text-[#1C1917] sm:text-5xl">
                Licensing, compliance, education &amp;{' '}
                <em className="italic text-[#B85D19]">sector notices</em>
              </h1>
              <p className="mt-4 break-words font-sans text-[15px] leading-relaxed text-[#44403C] sm:text-base">
                Four structured reference pillars built for Tanzanian miners, mineral right
                holders, service contractors, students, and institutional investors—separating
                evergreen statutory guides from dated Mining Commission notices.
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2.5">
              <a
                href="https://portal.madini.go.tz"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] px-4 py-2 font-sans text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19]"
              >
                <span>portal.madini.go.tz</span>
                <ExternalLink size={13} />
              </a>
              <Link
                to="/verification"
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#B85D19] px-4 py-2 font-sans text-xs font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12]"
              >
                <ShieldCheck size={14} />
                <span>Account Verification</span>
              </Link>
            </div>
          </div>

          {/* Statutory Advisory Disclaimer Strip */}
          <div className="mt-6 flex w-full max-w-full min-w-0 items-start gap-2.5 rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] px-4 py-3 text-xs leading-relaxed text-[#57534E]">
            <ShieldCheck size={15} className="mt-0.5 shrink-0 text-[#B85D19]" />
            <p className="min-w-0 flex-1 break-words">
              <strong className="font-semibold text-[#1C1917]">Advisory Reference:</strong>{' '}
              Statutory fees, royalty benchmarks, gold set-aside directives, and licensing forms
              are governed by the Mining Act (Cap. 123) and official Government Notices. Confirm
              live schedules directly on{' '}
              <a
                href="https://portal.madini.go.tz"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[#B85D19] underline underline-offset-2 hover:text-[#9E4D12]"
              >
                portal.madini.go.tz
              </a>{' '}
              before lodging applications or settling funds.
            </p>
          </div>
        </div>
      </section>

      {/* Filter Bar (All Pillars + 4 Explicit Pillar Tabs + Keyword Search) */}
      <section className="border-b border-[#DDD4C4] bg-[#FAF8F5]/90">
        <div className="mx-auto w-full max-w-[1920px] min-w-0 px-4 py-5 sm:px-6 lg:px-10">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            <div
              role="tablist"
              aria-label="Filter knowledge desk by pillar"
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
                <span>All Pillars</span>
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

              {KNOWLEDGE_PILLAR_LIST.map((pillar) => {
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
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search PML, GePG, royalties, UDSM, TMIC..."
                aria-label="Search mining knowledge guides and notices"
                className="min-h-[42px] w-full rounded-xl border border-[#DDD4C4] bg-white py-2 pl-10 pr-9 font-sans text-sm text-[#1C1917] placeholder-[#8C857B] focus:border-[#B85D19] focus:outline-none focus:ring-2 focus:ring-[#B85D19]/20"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#57534E] hover:text-[#1C1917]"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Main Content Body */}
      <div className="mx-auto w-full max-w-[1920px] min-w-0 px-4 pt-10 sm:px-6 lg:px-10">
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
              No matching briefs found
            </h2>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-[#57534E]">
              Try broadening your search keyword or switching back to All Pillars to browse all
              Tanzanian licensing, compliance, education, and sector news entries.
            </p>
            <button
              type="button"
              onClick={() => {
                setQuery('')
                setSelectedPillar('all')
              }}
              className="mt-5 inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#B85D19] px-5 py-2 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
            >
              Reset Filters
            </button>
          </div>
        ) : selectedPillar === 'all' ? (
          /* ALL PILLARS MODE: 4 Distinct Editorial Sections (One Per Pillar) */
          <div className="space-y-12">
            {KNOWLEDGE_PILLAR_LIST.map((pillar, idx) => {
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
                  <div className="flex flex-col justify-between gap-4 border-b border-[#DDD4C4] pb-5 md:flex-row md:items-end">
                    <div className="min-w-0 max-w-3xl">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#B85D19]">
                          Pillar {pillarNumber}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${pillar.badgeClasses}`}
                        >
                          <Icon size={11} className="shrink-0" />
                          <span>{pillar.accentLabel}</span>
                        </span>
                      </div>
                      <h2 className="mt-2 font-display break-words text-2xl font-medium text-[#1C1917] sm:text-3xl">
                        {pillar.label}
                      </h2>
                      <p className="mt-1.5 break-words font-sans text-sm leading-relaxed text-[#57534E]">
                        {pillar.scope}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelectedPillar(pillar.id)}
                      className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 self-start rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] px-4 py-2 font-sans text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19] md:self-end"
                    >
                      <span>View all in {pillar.label}</span>
                      <ArrowRight size={13} />
                    </button>
                  </div>

                  {items.length === 0 ? (
                    <div className="mt-5 rounded-xl border border-dashed border-[#DDD4C4] bg-[#FAF8F5]/70 p-6 text-sm text-[#57534E]">
                      No published briefs currently in {pillar.label}.
                    </div>
                  ) : (
                    <div
                      className={`mt-6 grid grid-cols-1 gap-5 ${
                        items.length === 1
                          ? 'lg:grid-cols-2'
                          : items.length === 2
                            ? 'md:grid-cols-2'
                            : 'md:grid-cols-2 xl:grid-cols-3'
                      }`}
                    >
                      {items.map((article) => (
                        <KnowledgeArticleCard key={article.id} article={article} />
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
              <div className="flex flex-col justify-between gap-4 border-b border-[#DDD4C4] pb-5 md:flex-row md:items-end">
                <div className="min-w-0 max-w-3xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 font-mono text-[10.5px] font-semibold uppercase tracking-wider ${activeSinglePillarMeta.badgeClasses}`}
                    >
                      <span>{activeSinglePillarMeta.accentLabel}</span>
                    </span>
                    <span className="font-mono text-xs text-[#57534E] tabular-nums">
                      {activeSinglePillarItems.length}{' '}
                      {activeSinglePillarItems.length === 1 ? 'brief' : 'briefs'}
                    </span>
                  </div>
                  <h2 className="mt-2 font-display break-words text-3xl font-medium text-[#1C1917] sm:text-4xl">
                    {activeSinglePillarMeta.label}
                  </h2>
                  <p className="mt-2 break-words font-sans text-sm leading-relaxed text-[#57534E] sm:text-base">
                    {activeSinglePillarMeta.scope}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedPillar('all')}
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 self-start rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] px-4 py-2 font-sans text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19] md:self-end"
                >
                  <span>← All Four Pillars</span>
                </button>
              </div>

              {activeSinglePillarItems.length === 0 ? (
                <div className="mt-6 rounded-2xl border border-dashed border-[#D6CEC0] bg-[#FAF8F5] p-10 text-center text-sm text-[#57534E]">
                  No briefs match your current filter in {activeSinglePillarMeta.label}.
                </div>
              ) : (
                <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
                  {activeSinglePillarItems.map((article) => (
                    <KnowledgeArticleCard key={article.id} article={article} />
                  ))}
                </div>
              )}
            </section>
          )
        )}

        {/* Contextual Platform Action Strip */}
        <section className="mt-14 rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6 sm:p-8">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
            <div className="min-w-0 max-w-2xl">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#B85D19]">
                From Statutory Readiness to Live Transactions
              </p>
              <h2 className="mt-2 font-display text-2xl font-medium text-[#1C1917] sm:text-3xl">
                Ready to connect with verified Tanzanian mining counterparties?
              </h2>
              <p className="mt-1.5 font-sans text-sm leading-relaxed text-[#44403C]">
                Explore verified mineral opportunities, engage compliant Tanzanian technical
                service contractors, or complete your one-time credibility verification.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2.5">
              <Link
                to="/opportunities"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#B85D19] px-4 py-2.5 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12] sm:text-sm"
              >
                <Compass size={15} />
                <span>Opportunities</span>
              </Link>
              <Link
                to="/services"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#1C1917] bg-white px-4 py-2.5 text-xs font-semibold text-[#1C1917] transition hover:bg-[#1C1917] hover:text-[#FAF8F5] sm:text-sm"
              >
                <Wrench size={15} />
                <span>Technical Services</span>
              </Link>
              <Link
                to="/verification"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#DDD4C4] bg-[#F3EFE6] px-4 py-2.5 text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19] sm:text-sm"
              >
                <ShieldCheck size={15} />
                <span>Verification</span>
              </Link>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}

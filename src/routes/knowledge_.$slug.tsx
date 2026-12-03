import { createFileRoute, Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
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
  ShieldCheck,
  Wrench,
} from 'lucide-react'
import { useI18n } from '../i18n'
import {
  fetchPublishedKnowledgeArticleBySlug,
  fetchPublishedKnowledgeArticles,
  formatKnowledgeDate,
  KNOWLEDGE_PILLARS,
  KNOWLEDGE_UPDATED_EVENT,
} from '../lib/knowledgeDesk'
import type { KnowledgeArticleRecord } from '../types/database'

export const Route = createFileRoute('/knowledge_/$slug')({
  head: () => ({
    meta: [{ title: 'Knowledge Brief — MineConnect' }],
  }),
  component: KnowledgeArticleReaderPage,
})

/**
 * Clean `max-w-3xl` editorial reader for `/knowledge/[slug]`.
 * Strictly isolated from background live market/FX ticks (`useI18n()` only).
 */
function KnowledgeArticleReaderPage() {
  const { slug } = Route.useParams()
  const { lang } = useI18n()

  const [article, setArticle] = useState<KnowledgeArticleRecord | null>(null)
  const [related, setRelated] = useState<KnowledgeArticleRecord[]>([])
  const [loading, setLoading] = useState(true)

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
        setArticle(resolved)
        if (resolved) {
          if (typeof document !== 'undefined') {
            document.title = `${resolved.title} — MineConnect Knowledge`
          }
          setRelated(
            allRes.articles
              .filter(
                (item) =>
                  item.slug !== resolved.slug && item.pillar === resolved.pillar,
              )
              .slice(0, 2),
          )
        } else {
          setRelated([])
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
              Knowledge brief not found
            </h1>
            <p className="mt-2 font-sans text-sm text-[#57534E]">
              This guide or sector notice may have been moved, renamed, or unpublished.
            </p>
            <Link
              to="/knowledge"
              className="mt-6 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#B85D19] px-5 py-2.5 text-sm font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
            >
              <ArrowLeft size={15} />
              <span>Return to Knowledge Desk</span>
            </Link>
          </div>
        </div>
      </div>
    )
  }

  const pillarMeta = KNOWLEDGE_PILLARS[article.pillar]
  const isNews = pillarMeta.isDatedNews
  const formattedDate = formatKnowledgeDate(
    isNews
      ? article.published_at || article.updated_at
      : article.updated_at || article.published_at,
  )

  return (
    <div
      data-language={lang}
      className="min-h-[100dvh] w-full max-w-full overflow-x-hidden bg-[#F3EFE6] pb-20 pt-[84px] text-[#1C1917]"
    >
      <div className="mx-auto w-full max-w-3xl min-w-0 px-4 py-6 sm:px-6 lg:py-10">
        {/* Editorial Breadcrumb */}
        <nav
          aria-label="Breadcrumb"
          className="mb-6 flex flex-wrap items-center gap-2 font-sans text-xs font-medium text-[#57534E]"
        >
          <Link
            to="/knowledge"
            className="inline-flex items-center gap-1.5 text-[#1C1917] transition hover:text-[#B85D19]"
          >
            <ArrowLeft size={14} />
            <span>Knowledge Desk</span>
          </Link>
          <span aria-hidden="true" className="text-[#C7BEB0]">
            /
          </span>
          <span className="text-[#B85D19]">{pillarMeta.label}</span>
        </nav>

        {/* Main Editorial Reader Card */}
        <article className="w-full max-w-full min-w-0 rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-5 shadow-2xs sm:p-8 lg:p-10">
          {/* Top Pillar & Date Strip */}
          <header className="border-b border-[#E6DFD3] pb-6">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex max-w-full items-center rounded-full border px-3 py-0.5 font-mono text-[10.5px] font-semibold uppercase tracking-wider ${pillarMeta.badgeClasses}`}
              >
                {pillarMeta.label}
              </span>
              <span className="inline-flex max-w-full items-center rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]">
                {article.subtopic_tag}
              </span>
              {isNews ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#B85D19] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#FAF8F5] tabular-nums">
                  <Calendar size={11} />
                  <span>Published {formattedDate}</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DDD4C4] bg-white px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E] tabular-nums">
                  <FileCheck2 size={11} className="text-[#B85D19]" />
                  <span>Last Verified {formattedDate}</span>
                </span>
              )}
            </div>

            <h1 className="mt-4 font-display break-words text-2xl font-medium leading-[1.15] tracking-tight text-[#1C1917] sm:text-4xl">
              {article.title}
            </h1>

            <p className="mt-3.5 break-words font-sans text-[15px] leading-relaxed text-[#3F3F46] sm:text-base">
              {article.summary}
            </p>

            {/* Issuing Authority Attribution & Read Time */}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E6DFD3] bg-[#F3EFE6]/80 px-4 py-3 text-xs">
              <div className="flex min-w-0 items-center gap-2">
                <ShieldCheck size={15} className="shrink-0 text-[#B85D19]" />
                <span className="min-w-0 break-words font-sans text-[#44403C]">
                  <strong className="font-semibold text-[#1C1917]">
                    Issuing / Reference Authority:
                  </strong>{' '}
                  {article.source_authority}
                </span>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] font-medium text-[#57534E] tabular-nums">
                <Clock size={12} />
                {article.read_time_minutes} min read
              </span>
            </div>
          </header>

          {/* Structured Content Sections */}
          <div className="mt-7 space-y-8">
            {article.content_sections.map((section, idx) => (
              <section
                key={`${section.heading}-${idx}`}
                className="w-full max-w-full min-w-0 space-y-3"
              >
                <h2 className="font-display break-words text-xl font-medium text-[#1C1917] sm:text-2xl">
                  {section.heading}
                </h2>
                {section.body && (
                  <p className="break-words font-sans text-[15px] leading-relaxed text-[#292524] sm:text-base">
                    {section.body}
                  </p>
                )}

                {section.steps && section.steps.length > 0 && (
                  <ol className="mt-3 space-y-2.5">
                    {section.steps.map((step, sIdx) => (
                      <li
                        key={`${idx}-step-${sIdx}`}
                        className="flex min-w-0 items-start gap-3 rounded-xl border border-[#E6DFD3] bg-white px-4 py-3 text-sm leading-relaxed text-[#292524]"
                      >
                        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#B85D19]/35 bg-[#FDF6EE] font-mono text-[11px] font-semibold text-[#B85D19] tabular-nums">
                          {sIdx + 1}
                        </span>
                        <span className="min-w-0 flex-1 break-words">{step}</span>
                      </li>
                    ))}
                  </ol>
                )}

                {section.callout && (
                  <aside className="mt-3 rounded-xl border border-[#DFC9A4] bg-[#FBF7F0] px-4 py-3.5 text-xs leading-relaxed text-[#57534E] sm:text-sm">
                    <p className="break-words text-[#44403C]">{section.callout}</p>
                  </aside>
                )}
              </section>
            ))}
          </div>

          {/* Dedicated Key Checklist & Requirements Card */}
          {article.checklist.length > 0 && (
            <section className="mt-9 rounded-2xl border border-[#B7D7C4] bg-[#F4F9F6] p-5 sm:p-6">
              <div className="flex items-center gap-2 border-b border-[#CFE5D8] pb-3">
                <CheckCircle2 size={18} className="shrink-0 text-[#14532D]" />
                <h2 className="font-display text-xl font-medium text-[#14532D]">
                  Key Checklist &amp; Requirements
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

          {/* Official Statutory Confirmation Footer */}
          <div className="mt-8 rounded-xl border border-[#DDD4C4] bg-[#F3EFE6] p-4 text-xs leading-relaxed text-[#57534E]">
            <p className="break-words">
              <strong className="font-semibold text-[#1C1917]">
                Official Portal Confirmation:
              </strong>{' '}
              Statutory fees, royalty schedules, renewal deadlines, and regulatory directives are
              subject to official Government Notices. Always confirm live terms directly on{' '}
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
              Apply This Guidance on MineConnect
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2.5">
              <Link
                to="/opportunities"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#B85D19] px-4 py-2 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
              >
                <Compass size={14} />
                <span>Browse Opportunities</span>
              </Link>
              <Link
                to="/services"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#1C1917] bg-white px-4 py-2 text-xs font-semibold text-[#1C1917] transition hover:bg-[#1C1917] hover:text-[#FAF8F5]"
              >
                <Wrench size={14} />
                <span>Find Technical Services</span>
              </Link>
              <Link
                to="/verification"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DDD4C4] bg-[#F3EFE6] px-4 py-2 text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19]"
              >
                <ShieldCheck size={14} />
                <span>One-Time Verification</span>
              </Link>
            </div>
          </div>
        </article>

        {/* Related Briefs in the Same Pillar */}
        {related.length > 0 && (
          <section className="mt-10">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-medium text-[#1C1917] sm:text-2xl">
                More in {pillarMeta.label}
              </h2>
              <Link
                to="/knowledge"
                className="inline-flex items-center gap-1 font-sans text-xs font-semibold text-[#B85D19] hover:underline"
              >
                <span>All Pillars</span>
                <ArrowRight size={13} />
              </Link>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {related.map((item) => (
                <Link
                  key={item.id}
                  to="/knowledge/$slug"
                  params={{ slug: item.slug }}
                  className="group flex min-w-0 flex-col justify-between rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-5 transition hover:border-[#B85D19]"
                >
                  <div>
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#B85D19]">
                      {item.subtopic_tag}
                    </span>
                    <h3 className="mt-1.5 font-display break-words text-lg font-medium leading-snug text-[#1C1917] group-hover:text-[#B85D19]">
                      {item.title}
                    </h3>
                  </div>
                  <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#1C1917] group-hover:text-[#B85D19]">
                    <span>Read brief</span>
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

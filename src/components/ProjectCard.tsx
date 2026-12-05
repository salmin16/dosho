import { Link } from '@tanstack/react-router'
import { Calendar, Clock, Lock, MapPin, Sparkles } from 'lucide-react'
import type { Project } from '../data/fixtures'
import { img } from '../lib/img'
import { useI18n } from '../i18n'
import { buildCounterpartyProfileId } from '../lib/counterpartyFollows'
import { VerifiedCounterpartyBadge } from './VerificationBadge'
import CounterpartyAlertButton from './CounterpartyAlertButton'
import CounterpartyAvatar from './CounterpartyAvatar'

/**
 * Resolves a cover photo URL for an opportunity or listed project:
 * uses an uploaded cover photo URL when present, otherwise selects
 * a local domain-matched editorial cover image.
 */
export function resolveOpportunityCoverUrl(input: {
  coverUrl?: string | null
  commodity?: string | null
  title?: string | null
}): string {
  const raw = (input.coverUrl || '').trim()
  if (raw && (/^https?:\/\//i.test(raw) || raw.startsWith('/'))) {
    return raw
  }
  const text = `${input.commodity || ''} ${input.title || ''}`.toLowerCase()
  if (/tanzanite|gemstone|ruby|emerald|sapphire/.test(text)) {
    return img('tanzanite', 640)
  }
  if (/copper|nickel|cobalt|zinc|iron/.test(text)) {
    return img('copper', 640)
  }
  if (/graphite|lithium|rare earth|coal|limestone|industrial/.test(text)) {
    return img('graphite', 640)
  }
  if (/gold/.test(text)) {
    return img('gold', 640)
  }
  return img('field', 640)
}

interface EditorialOpportunityCardProps {
  imageSrc: string
  title: string
  issuer: string
  avatarUrl?: string | null
  counterpartyId?: string | null
  counterpartyRole?: string | null
  modeLabel?: string | null
  priorityBadge?: string | null
  timelineLabel?: string | null
  isExpiringSoon?: boolean
  layout?: 'grid' | 'row'
  onClick?: () => void
  to?: '/opportunities/$projectId'
  params?: { projectId: string }
}

/**
 * Strictly redacted Procurement / Subcontract Tender preview card for Explorer & signed-out visitors.
 * Renders ZERO issuer name, ZERO counterpartyId/slug, ZERO district/GPS, and ZERO Follow control.
 */
export function AnonymizedTenderCard({
  title,
  region,
  deadline,
  priorityBadge,
  referenceCode,
  onClick,
}: {
  title: string
  region: string
  deadline?: string | null
  priorityBadge?: string | null
  referenceCode?: string | null
  onClick: () => void
}) {
  return (
    <article className="group flex w-full flex-col rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-[#B85D19]/60 hover:shadow-[0_12px_28px_-12px_rgba(24,24,27,0.12)]">
      <div className="flex flex-1 flex-col p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <VerifiedCounterpartyBadge size="xs" />
            {priorityBadge && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#B85D19]/35 bg-[#FDF6EE] px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-wider text-[#9A470E]">
                <Sparkles size={10} className="shrink-0 text-[#B85D19]" />
                {priorityBadge}
              </span>
            )}
          </div>
          <span className="inline-flex items-center gap-1 rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-wider text-[#57534E]">
            <Lock size={10} className="text-[#B85D19]" />
            Subcontract Tender
          </span>
        </div>

        <button
          type="button"
          onClick={onClick}
          className="mt-3.5 block flex-1 cursor-pointer text-left focus-visible:outline-none"
        >
          <h3 className="line-clamp-2 font-display text-lg font-medium leading-snug text-[#1C1917]">
            {title}
          </h3>
          <p className="mt-1.5 font-sans text-xs text-[#57534E]">
            Identity and full scope locked until Operator Pro upgrade
          </p>

          <div className="mt-3.5 space-y-1.5 border-t border-[#E6DFD3] pt-3 text-xs text-[#3F3F46]">
            <p className="flex items-center gap-1.5">
              <MapPin size={12} className="shrink-0 text-[#B85D19]" />
              <span className="font-medium text-[#1C1917]">{region}</span>
              <span className="text-[#57534E]">(Region only)</span>
            </p>
            {deadline && (
              <p className="flex items-center gap-1.5 tabular-nums text-[#57534E]">
                <Calendar size={12} className="shrink-0 text-[#B85D19]" />
                <span>Deadline {deadline}</span>
              </p>
            )}
            {referenceCode && (
              <p className="font-mono text-[10px] text-[#57534E]">{referenceCode}</p>
            )}
          </div>
        </button>
      </div>

      <button
        type="button"
        onClick={onClick}
        className="mt-auto flex w-full cursor-pointer items-center justify-between border-t border-[#E6DFD3] bg-[#F3EFE6]/60 px-5 py-3.5 text-left text-[12.5px] font-semibold text-[#B85D19] transition hover:bg-[#F3EFE6] focus-visible:outline-none"
      >
        <span>Upgrade to Reveal and Submit Bid</span>
        <span
          aria-hidden="true"
          className="inline-block transition-transform duration-300 group-hover:translate-x-1"
        >
          →
        </span>
      </button>
    </article>
  )
}

/**
 * Refined, uncluttered editorial Opportunity card:
 * - Clean 16:10 cover photo with zero overlaid badges or text
 * - Green Verified Counterparty pill + Follow Profile button
 * - Bold mixed/sentence-case opportunity title (line-clamp-2)
 * - Crisp uppercase tracked issuing entity directly below
 * - Hairline bottom footer with "View opportunity details →" in #B85D19
 */
export function EditorialOpportunityCard({
  imageSrc,
  title,
  issuer,
  avatarUrl,
  counterpartyId,
  counterpartyRole,
  modeLabel,
  priorityBadge,
  timelineLabel,
  isExpiringSoon = false,
  layout = 'grid',
  onClick,
  to,
  params,
}: EditorialOpportunityCardProps) {
  const resolvedCounterpartyId = buildCounterpartyProfileId({
    ownerId: counterpartyId,
    name: issuer,
  })

  const cardClasses = [
    'group relative w-full rounded-xl border border-[#E5DFD5] bg-[#FAF8F5] text-left',
    'transition-all duration-200 hover:-translate-y-0.5 hover:border-[#B85D19]/50 hover:shadow-[0_12px_28px_-12px_rgba(24,24,27,0.14)]',
    layout === 'row' ? 'grid sm:grid-cols-[260px_1fr]' : 'flex flex-col',
  ].join(' ')

  const imageBlock = (
    <div
      className={
        layout === 'row'
          ? 'aspect-[16/10] w-full overflow-hidden rounded-t-xl bg-[#EAE4DA] sm:aspect-auto sm:h-full sm:rounded-l-xl sm:rounded-tr-none'
          : 'aspect-[16/10] w-full overflow-hidden rounded-t-xl bg-[#EAE4DA]'
      }
    >
      <img
        src={imageSrc}
        alt={title}
        loading="lazy"
        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
      />
    </div>
  )

  const titleAndIssuer = (
    <>
      {modeLabel && (
        <p className="mb-1 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#B85D19]">
          {modeLabel}
        </p>
      )}
      <h3 className="line-clamp-2 text-[17px] font-bold leading-snug text-[#18181B]">
        {title}
      </h3>
      <div className="mt-2 flex items-center gap-2">
        {avatarUrl && (
          <CounterpartyAvatar src={avatarUrl} name={issuer} size="xs" />
        )}
        <p className="truncate text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6B665E]">
          {issuer}
        </p>
      </div>
      {(priorityBadge || timelineLabel) && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {priorityBadge && (
            <span className="inline-flex items-center gap-1 rounded-full border border-[#B85D19]/35 bg-[#FDF6EE] px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-wider text-[#9A470E]">
              <Sparkles size={10} className="shrink-0 text-[#B85D19]" />
              {priorityBadge}
            </span>
          )}
          {timelineLabel && (
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-semibold tabular-nums ${
                isExpiringSoon
                  ? 'border-[#B85D19]/50 bg-[#FDF1E6] text-[#9A470E]'
                  : 'border-[#DDD4C4] bg-[#F3EFE6] text-[#57534E]'
              }`}
            >
              <Clock size={10} className="shrink-0 text-[#B85D19]" />
              {timelineLabel}
            </span>
          )}
        </div>
      )}
    </>
  )

  const footerContent = (
    <>
      <span>View opportunity details</span>
      <span
        aria-hidden="true"
        className="inline-block transition-transform duration-300 group-hover:translate-x-1"
      >
        →
      </span>
    </>
  )

  return (
    <article className={cardClasses}>
      {to && params ? (
        <Link to={to} params={params} className="block focus-visible:outline-none">
          {imageBlock}
        </Link>
      ) : (
        <button
          type="button"
          onClick={onClick}
          className="block w-full cursor-pointer text-left focus-visible:outline-none"
        >
          {imageBlock}
        </button>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-1 flex-col px-5 pb-4 pt-4">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <VerifiedCounterpartyBadge size="xs" />
            <CounterpartyAlertButton
              counterpartyId={resolvedCounterpartyId}
              counterpartyName={issuer}
              counterpartyRole={counterpartyRole || 'Verified Counterparty'}
              counterpartyKind="opportunity_issuer"
              size="xs"
            />
          </div>

          {to && params ? (
            <Link
              to={to}
              params={params}
              className="block flex-1 focus-visible:outline-none"
            >
              {titleAndIssuer}
            </Link>
          ) : (
            <button
              type="button"
              onClick={onClick}
              className="block w-full flex-1 cursor-pointer text-left focus-visible:outline-none"
            >
              {titleAndIssuer}
            </button>
          )}
        </div>

        {to && params ? (
          <Link
            to={to}
            params={params}
            className="mt-auto flex items-center justify-between border-t border-[#EAE4DA] px-5 py-3.5 text-[13px] font-semibold text-[#B85D19] focus-visible:outline-none"
          >
            {footerContent}
          </Link>
        ) : (
          <button
            type="button"
            onClick={onClick}
            className="mt-auto flex w-full cursor-pointer items-center justify-between border-t border-[#EAE4DA] px-5 py-3.5 text-[13px] font-semibold text-[#B85D19] focus-visible:outline-none"
          >
            {footerContent}
          </button>
        )}
      </div>
    </article>
  )
}

export default function ProjectCard({
  project,
  layout = 'grid',
}: {
  project: Project
  saved?: boolean
  onToggleSave?: (id: string) => void
  layout?: 'grid' | 'row'
}) {
  const { localizeProject } = useI18n()
  const p = localizeProject(project)

  return (
    <EditorialOpportunityCard
      imageSrc={img(p.image, 640)}
      title={p.title}
      issuer={p.owner.name}
      counterpartyRole={p.owner.kind}
      layout={layout}
      to="/opportunities/$projectId"
      params={{ projectId: p.id }}
    />
  )
}

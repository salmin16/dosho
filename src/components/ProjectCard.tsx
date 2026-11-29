import { Link } from '@tanstack/react-router'
import type { Project } from '../data/fixtures'
import { img } from '../lib/img'
import { useI18n } from '../i18n'
import { VerifiedCounterpartyBadge } from './VerificationBadge'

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
  layout?: 'grid' | 'row'
  onClick?: () => void
  to?: '/opportunities/$projectId'
  params?: { projectId: string }
}

/**
 * Refined, uncluttered editorial Opportunity card:
 * - Clean 16:10 cover photo with zero overlaid badges or text
 * - Bold mixed/sentence-case opportunity title (line-clamp-2)
 * - Crisp uppercase tracked issuing entity directly below
 * - Hairline bottom footer with "View opportunity details →" in #B85D19
 */
export function EditorialOpportunityCard({
  imageSrc,
  title,
  issuer,
  layout = 'grid',
  onClick,
  to,
  params,
}: EditorialOpportunityCardProps) {
  const cardClasses = [
    'group w-full overflow-hidden rounded-xl border border-[#E5DFD5] bg-[#FAF8F5] text-left cursor-pointer',
    'transition-all duration-200 hover:-translate-y-0.5 hover:border-[#B85D19]/50 hover:shadow-[0_12px_28px_-12px_rgba(24,24,27,0.14)] active:scale-[0.99]',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B85D19]/50',
    layout === 'row' ? 'grid sm:grid-cols-[260px_1fr]' : 'flex flex-col',
  ].join(' ')

  const inner = (
    <>
      <div
        className={
          layout === 'row'
            ? 'aspect-[16/10] w-full overflow-hidden bg-[#EAE4DA] sm:aspect-auto sm:h-full'
            : 'aspect-[16/10] w-full overflow-hidden bg-[#EAE4DA]'
        }
      >
        <img
          src={imageSrc}
          alt={title}
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
        />
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-1 flex-col px-5 pb-4 pt-4">
          <div className="mb-2 flex items-center">
            <VerifiedCounterpartyBadge size="xs" />
          </div>
          <h3 className="line-clamp-2 text-[17px] font-bold leading-snug text-[#18181B]">
            {title}
          </h3>
          <p className="mt-1.5 truncate text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6B665E]">
            {issuer}
          </p>
        </div>

        <div className="mt-auto flex items-center justify-between border-t border-[#EAE4DA] px-5 py-3.5 text-[13px] font-semibold text-[#B85D19]">
          <span>View opportunity details</span>
          <span
            aria-hidden="true"
            className="inline-block transition-transform duration-300 group-hover:translate-x-1"
          >
            →
          </span>
        </div>
      </div>
    </>
  )

  if (to && params) {
    return (
      <Link to={to} params={params} className={cardClasses}>
        {inner}
      </Link>
    )
  }

  return (
    <button type="button" onClick={onClick} className={cardClasses}>
      {inner}
    </button>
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
      layout={layout}
      to="/opportunities/$projectId"
      params={{ projectId: p.id }}
    />
  )
}

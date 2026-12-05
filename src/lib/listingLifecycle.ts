/**
 * MineConnect Listing Lifecycle, Automatic Subscriber Tier Priority,
 * Flexible Deadlines (`Custom Closing Deadline` vs. `Ongoing / Open-Ended`),
 * and Deterministic Feed Ranking Utilities.
 *
 * Ranking Order (Deterministic across Opportunities, Services, and 31-Region GIS Map):
 *   1. Subscription Tier Priority (`Institutional / JV Desk` -> `Operator Pro` -> standard certified)
 *   2. Active timed deadlines closing soonest (`deadline_at ASC NULLS LAST`)
 *   3. Newest post date (`published_at DESC` / `created_at DESC`)
 */

export type ListingPublisherTier = 'institutional' | 'operator_pro' | 'explorer'
export type ListingTimelineMode = 'deadline' | 'ongoing'

export interface PrioritySortableListing {
  priority_rank?: number | null
  publisher_tier?: string | null
  is_featured?: boolean | null
  deadline_at?: string | null
  submission_deadline?: string | null
  deadline?: string | null
  published_at?: string | null
  created_at?: string | null
}

/**
 * Resolves the canonical numeric priority rank:
 *   1 = Institutional / JV Desk (top priority)
 *   2 = Operator Pro (priority)
 *   3 = Standard / certified tier
 */
export function resolveListingPriorityRank(item: PrioritySortableListing): 1 | 2 | 3 {
  if (typeof item.priority_rank === 'number') {
    if (item.priority_rank <= 1) return 1
    if (item.priority_rank === 2) return 2
    return 3
  }
  const tier = String(item.publisher_tier ?? '').trim().toLowerCase()
  if (tier === 'institutional' || tier === 'enterprise') return 1
  if (tier === 'operator_pro' || tier === 'pro') return 2
  if (item.is_featured) return 2
  return 3
}

export function resolveListingPublisherTier(
  item: PrioritySortableListing,
): ListingPublisherTier {
  const rank = resolveListingPriorityRank(item)
  if (rank === 1) return 'institutional'
  if (rank === 2) return 'operator_pro'
  return 'explorer'
}

export function isPrioritySubscriberListing(item: PrioritySortableListing): boolean {
  return resolveListingPriorityRank(item) <= 2
}

/**
 * Resolves the canonical ISO deadline timestamp (`deadline_at`), or `null` when
 * the listing is Ongoing / Open-Ended.
 */
export function resolveListingDeadlineIso(
  item: Pick<PrioritySortableListing, 'deadline_at' | 'submission_deadline' | 'deadline'>,
): string | null {
  const explicit =
    typeof item.deadline_at === 'string' && item.deadline_at.trim()
      ? item.deadline_at.trim()
      : typeof item.submission_deadline === 'string' && item.submission_deadline.trim()
        ? item.submission_deadline.trim()
        : null

  if (explicit) {
    const parsed = Date.parse(explicit)
    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toISOString()
    }
  }

  const rawLegacy = typeof item.deadline === 'string' ? item.deadline.trim() : ''
  if (!rawLegacy) return null
  const lower = rawLegacy.toLowerCase()
  if (lower === 'ongoing' || lower === 'open-ended' || lower === 'open' || lower === 'none') {
    return null
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(rawLegacy)) {
    const parsed = Date.parse(`${rawLegacy}T23:59:59Z`)
    return Number.isNaN(parsed) ? null : new Date(parsed).toISOString()
  }
  const parsed = Date.parse(rawLegacy)
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString()
}

export function isListingExpired(
  item: Pick<PrioritySortableListing, 'deadline_at' | 'submission_deadline' | 'deadline'>,
  nowMs = Date.now(),
): boolean {
  const iso = resolveListingDeadlineIso(item)
  if (!iso) return false
  const ms = Date.parse(iso)
  return !Number.isNaN(ms) && ms <= nowMs
}

export function getHoursUntilListingExpiry(
  item: Pick<PrioritySortableListing, 'deadline_at' | 'submission_deadline' | 'deadline'>,
  nowMs = Date.now(),
): number | null {
  const iso = resolveListingDeadlineIso(item)
  if (!iso) return null
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return null
  return (ms - nowMs) / 3_600_000
}

export function isListingExpiringSoon(
  item: Pick<PrioritySortableListing, 'deadline_at' | 'submission_deadline' | 'deadline'>,
  withinHours = 24,
  nowMs = Date.now(),
): boolean {
  const hours = getHoursUntilListingExpiry(item, nowMs)
  return hours !== null && hours > 0 && hours <= withinHours
}

/**
 * Deterministic comparator implementing MineConnect's feed ranking rules:
 *   1. Subscription Tier Priority (`Institutional / JV Desk` -> `Operator Pro` -> standard)
 *   2. Active timed deadlines closing soonest (`deadline_at ASC NULLS LAST`)
 *   3. Newest post date (`published_at DESC` / `created_at DESC`)
 */
export function compareListingsByPriorityAndDeadline(
  a: PrioritySortableListing,
  b: PrioritySortableListing,
): number {
  const rankDiff = resolveListingPriorityRank(a) - resolveListingPriorityRank(b)
  if (rankDiff !== 0) return rankDiff

  const aDeadlineIso = resolveListingDeadlineIso(a)
  const bDeadlineIso = resolveListingDeadlineIso(b)
  const aDeadlineMs = aDeadlineIso ? Date.parse(aDeadlineIso) : Number.POSITIVE_INFINITY
  const bDeadlineMs = bDeadlineIso ? Date.parse(bDeadlineIso) : Number.POSITIVE_INFINITY
  if (aDeadlineMs !== bDeadlineMs) {
    return aDeadlineMs - bDeadlineMs
  }

  const aPub = a.published_at || a.created_at || ''
  const bPub = b.published_at || b.created_at || ''
  return bPub.localeCompare(aPub)
}

export function getPriorityBadgeLabel(
  item: PrioritySortableListing,
  lang: string = 'en',
): string | null {
  const rank = resolveListingPriorityRank(item)
  if (rank === 1) {
    return lang === 'sw' ? 'Kipaumbele · Institutional' : 'Institutional Priority'
  }
  if (rank === 2) {
    return lang === 'sw' ? 'Kipaumbele · Operator Pro' : 'Operator Pro Priority'
  }
  return null
}

export function formatListingTimelineLabel(
  item: Pick<PrioritySortableListing, 'deadline_at' | 'submission_deadline' | 'deadline'>,
  lang: string = 'en',
): {
  isOngoing: boolean
  isExpiringSoon: boolean
  isExpired: boolean
  shortLabel: string
  fullLabel: string
} {
  const iso = resolveListingDeadlineIso(item)
  if (!iso) {
    return {
      isOngoing: true,
      isExpiringSoon: false,
      isExpired: false,
      shortLabel: lang === 'sw' ? 'Endelevu / Bila Mwisho' : 'Ongoing / Open-Ended',
      fullLabel:
        lang === 'sw'
          ? 'Endelevu / Bila Mwisho (Hakuna tarehe ya kuisha)'
          : 'Ongoing / Open-Ended (No automatic expiration)',
    }
  }

  const nowMs = Date.now()
  const ms = Date.parse(iso)
  const expired = ms <= nowMs
  const hoursLeft = (ms - nowMs) / 3_600_000
  const expiringSoon = !expired && hoursLeft <= 24

  const dateObj = new Date(ms)
  const formattedDate = dateObj.toLocaleString(lang === 'sw' ? 'sw-TZ' : 'en-GB', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })

  if (expired) {
    return {
      isOngoing: false,
      isExpiringSoon: false,
      isExpired: true,
      shortLabel: lang === 'sw' ? 'Muda Umeisha' : 'Expired',
      fullLabel: lang === 'sw' ? `Muda uliisha ${formattedDate}` : `Expired ${formattedDate}`,
    }
  }

  if (hoursLeft <= 24) {
    const hrs = Math.max(1, Math.ceil(hoursLeft))
    return {
      isOngoing: false,
      isExpiringSoon: true,
      isExpired: false,
      shortLabel:
        lang === 'sw'
          ? `Inaisha ndani ya saa ${hrs}`
          : `Closes in ${hrs}h`,
      fullLabel:
        lang === 'sw'
          ? `Mwisho ${formattedDate} (saa ${hrs} zimebaki)`
          : `Closes ${formattedDate} (${hrs}h remaining)`,
    }
  }

  const days = Math.ceil(hoursLeft / 24)
  return {
    isOngoing: false,
    isExpiringSoon: expiringSoon,
    isExpired: false,
    shortLabel:
      lang === 'sw'
        ? `Mwisho ${formattedDate}`
        : `Closes ${formattedDate}`,
    fullLabel:
      lang === 'sw'
        ? `Mwisho ${formattedDate} (siku ${days} zimebaki)`
        : `Closes ${formattedDate} (${days}d remaining)`,
  }
}

/**
 * Converts an ISO timestamp string to an HTML `<input type="datetime-local" />` value
 * in the user's local timezone (`YYYY-MM-DDTHH:mm`).
 */
export function toDateTimeLocalValue(iso?: string | null): string {
  if (!iso) return ''
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return ''
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/**
 * Parses an HTML `<input type="datetime-local" />` value (or `YYYY-MM-DD`) into an ISO UTC timestamp.
 */
export function fromDateTimeLocalValue(raw?: string | null): string | null {
  if (!raw || !raw.trim()) return null
  const trimmed = raw.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const parsed = Date.parse(`${trimmed}T23:59:59Z`)
    return Number.isNaN(parsed) ? null : new Date(parsed).toISOString()
  }
  const d = new Date(trimmed)
  if (Number.isNaN(d.getTime())) return null
  return d.toISOString()
}

export function buildDefaultDeadlineLocalValue(daysAhead = 30): string {
  const target = new Date(Date.now() + daysAhead * 86_400_000)
  target.setHours(17, 0, 0, 0)
  return toDateTimeLocalValue(target.toISOString())
}

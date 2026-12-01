import {
  PROJECTS,
  SERVICE_PROVIDERS,
  type Project,
  type ServiceProvider,
} from '../data/fixtures'
import { TANZANIA_REGION_LIST } from '../data/tanzaniaDistricts'
import { buildCounterpartyProfileId } from './counterpartyFollows'
import { formatOpportunityCategory } from './opportunityCategories'
import { formatServiceCategory } from './serviceCategories'
import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient'
import { waitForAuthReady } from './supabaseAuth'
import type { UserOpportunityRecord, UserServiceRecord } from '../types/database'

export interface PublicOperatingArea {
  region: string
  district?: string | null
}

export interface ProtectedCounterpartyContact {
  unlocked: boolean
  counterpartyName: string | null
  directEmail: string | null
  directPhone: string | null
}

export interface PublicCounterpartyProfile {
  source: 'database' | 'directory'
  counterpartyId: string
  slug: string
  displayName: string
  avatarUrl?: string | null
  applicantType: string
  applicantTypeLabel: string
  verificationStatus: 'verified'
  verifiedAt: string | null
  operatingAreas: PublicOperatingArea[]
  summary: string | null
  disciplines: string[]
  opportunities: UserOpportunityRecord[]
  services: UserServiceRecord[]
  curatedProjects: Project[]
  curatedServices: ServiceProvider[]
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function slugifyCounterpartyName(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
}

export function formatApplicantTypeLabel(raw?: string | null): string {
  const key = (raw || '').trim().toLowerCase()
  if (key === 'individual' || key.includes('specialist')) {
    return 'Individual / Specialist'
  }
  if (
    key === 'mine_operator' ||
    key.includes('operator') ||
    key.includes('licence') ||
    key.includes('license') ||
    key.includes('cooperative') ||
    key.includes('miner')
  ) {
    return 'Mine Operator / Licence Holder'
  }
  if (
    key === 'company' ||
    key === 'service_provider' ||
    key.includes('service') ||
    key.includes('provider') ||
    key.includes('association')
  ) {
    return 'Company / Service Provider / Association'
  }
  if (raw && raw.trim()) {
    return raw.trim()
  }
  return 'Company / Service Provider / Association'
}

export function buildPublicCounterpartyPath(slug: string): string {
  const clean = encodeURIComponent(slug.trim())
  return `/counterparty/${clean}`
}

export function buildPublicCounterpartyUrl(slug: string): string {
  const path = buildPublicCounterpartyPath(slug)
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}${path}`
  }
  return path
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fallback below
    }
  }
  if (typeof document !== 'undefined') {
    try {
      const textarea = document.createElement('textarea')
      textarea.value = text
      textarea.setAttribute('readonly', '')
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.select()
      const copied = document.execCommand('copy')
      document.body.removeChild(textarea)
      return copied
    } catch {
      return false
    }
  }
  return false
}

function parseLocationArea(
  structured: Record<string, unknown> | null | undefined,
  fallbackLocation?: string | null,
): PublicOperatingArea | null {
  const regionRaw =
    typeof structured?.region === 'string' && structured.region.trim()
      ? structured.region.trim()
      : null
  const districtRaw =
    typeof structured?.district === 'string' && structured.district.trim()
      ? structured.district.trim()
      : null

  if (regionRaw) {
    return { region: regionRaw, district: districtRaw }
  }

  const loc = (fallbackLocation || '').trim()
  if (!loc) return null

  const matchedRegion = TANZANIA_REGION_LIST.find((r) =>
    loc.toLowerCase().includes(r.toLowerCase()),
  )
  if (matchedRegion) {
    const parts = loc
      .split(/[,·-]/)
      .map((p) => p.trim())
      .filter(Boolean)
    const districtCandidate =
      parts.find(
        (p) =>
          p.toLowerCase() !== matchedRegion.toLowerCase() &&
          p.toLowerCase() !== 'tanzania',
      ) ?? null
    return { region: matchedRegion, district: districtCandidate }
  }

  if (/nationwide/i.test(loc)) {
    return { region: 'Nationwide (Tanzania)', district: null }
  }

  return { region: loc, district: null }
}

function dedupeOperatingAreas(areas: (PublicOperatingArea | null)[]): PublicOperatingArea[] {
  const seen = new Set<string>()
  const out: PublicOperatingArea[] = []
  for (const area of areas) {
    if (!area || !area.region.trim()) continue
    const region = area.region.trim()
    const district = area.district?.trim() || null
    const key = `${region.toLowerCase()}::${(district || '').toLowerCase()}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ region, district })
  }
  return out
}

function dedupeStrings(values: (string | null | undefined)[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of values) {
    const clean = (raw || '').trim()
    if (!clean) continue
    const key = clean.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(clean)
  }
  return out
}

function resolveCuratedVerifiedProfile(rawSlug: string): PublicCounterpartyProfile | null {
  const normalized = slugifyCounterpartyName(rawSlug.replace(/^profile:/i, ''))
  if (!normalized) return null

  // 1. Check verified curated projects (group by owner name)
  const matchingProjects = PROJECTS.filter(
    (p) =>
      p.verification.level >= 1 &&
      slugifyCounterpartyName(p.owner.name) === normalized,
  )

  // 2. Check verified curated service providers ONLY (never unverified providers)
  const matchingServices = SERVICE_PROVIDERS.filter(
    (sp) =>
      sp.verified === true &&
      (slugifyCounterpartyName(sp.name) === normalized ||
        slugifyCounterpartyName(sp.id) === normalized),
  )

  if (matchingProjects.length === 0 && matchingServices.length === 0) {
    return null
  }

  const primaryProject = matchingProjects[0] ?? null
  const primaryService = matchingServices[0] ?? null

  const displayName = primaryProject?.owner.name || primaryService?.name || 'Verified Counterparty'
  const slug = slugifyCounterpartyName(displayName)
  const counterpartyId = primaryService
    ? buildCounterpartyProfileId({ fallbackKey: primaryService.id, name: primaryService.name })
    : buildCounterpartyProfileId({ name: displayName })

  const applicantType = primaryProject
    ? 'mine_operator'
    : 'company'
  const applicantTypeLabel = primaryProject
    ? formatApplicantTypeLabel(primaryProject.owner.kind)
    : 'Company / Service Provider / Association'

  const areaCandidates: (PublicOperatingArea | null)[] = []
  for (const proj of matchingProjects) {
    areaCandidates.push({ region: proj.region, district: proj.district })
  }
  for (const sp of matchingServices) {
    areaCandidates.push({ region: sp.location, district: null })
    for (const reg of (sp.mobilizationRegions ?? []).slice(0, 5)) {
      areaCandidates.push({ region: reg, district: null })
    }
  }

  const disciplines = dedupeStrings([
    ...matchingProjects.flatMap((p) => [...p.minerals, p.type]),
    ...matchingServices.flatMap((sp) => [sp.category, ...sp.services]),
  ]).slice(0, 8)

  const summary =
    primaryService?.summary ||
    (primaryProject
      ? `Verified Tanzanian mining counterparty operating across ${primaryProject.district}, ${primaryProject.region} with active ${primaryProject.minerals.join(', ')} operations.`
      : null)

  return {
    source: 'directory',
    counterpartyId,
    slug,
    displayName,
    applicantType,
    applicantTypeLabel,
    verificationStatus: 'verified',
    verifiedAt: primaryProject?.verification.checkedOn ?? null,
    operatingAreas: dedupeOperatingAreas(areaCandidates).slice(0, 8),
    summary,
    disciplines,
    opportunities: [],
    services: [],
    curatedProjects: matchingProjects,
    curatedServices: matchingServices,
  }
}

function normalizePublicOpportunity(raw: unknown): UserOpportunityRecord | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.id !== 'string' || typeof r.title !== 'string') return null

  return {
    id: r.id,
    user_id: typeof r.user_id === 'string' ? r.user_id : '',
    title: r.title,
    organization: typeof r.organization === 'string' ? r.organization : 'Verified Counterparty',
    category: (typeof r.category === 'string'
      ? r.category
      : 'Tender') as UserOpportunityRecord['category'],
    location: typeof r.location === 'string' ? r.location : 'Tanzania',
    deadline: typeof r.deadline === 'string' ? r.deadline : '',
    compensation_usd: Number(r.compensation_usd) || 0,
    description: typeof r.description === 'string' ? r.description : '',
    requirements: Array.isArray(r.requirements)
      ? r.requirements.filter((x): x is string => typeof x === 'string')
      : [],
    structured_details:
      r.structured_details && typeof r.structured_details === 'object'
        ? (r.structured_details as Record<string, unknown>)
        : null,
    attachments: null, // Strictly never hydrated on public profile view
    reference_code: typeof r.reference_code === 'string' ? r.reference_code : '',
    status: (typeof r.status === 'string' ? r.status : 'active') as UserOpportunityRecord['status'],
    approved: Boolean(r.approved ?? true),
    created_at: typeof r.created_at === 'string' ? r.created_at : new Date().toISOString(),
    updated_at: typeof r.created_at === 'string' ? r.created_at : new Date().toISOString(),
  }
}

function normalizePublicService(raw: unknown): UserServiceRecord | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.id !== 'string' || typeof r.service_name !== 'string') return null

  return {
    id: r.id,
    user_id: typeof r.user_id === 'string' ? r.user_id : '',
    service_name: r.service_name,
    provider_organization:
      typeof r.provider_organization === 'string'
        ? r.provider_organization
        : 'Verified Counterparty',
    expertise_area: (typeof r.expertise_area === 'string'
      ? r.expertise_area
      : 'Geological & Exploration') as UserServiceRecord['expertise_area'],
    regional_coverage:
      typeof r.regional_coverage === 'string' ? r.regional_coverage : 'Tanzania',
    rate_or_pricing_model:
      typeof r.rate_or_pricing_model === 'string' ? r.rate_or_pricing_model : 'On request',
    estimated_rate_usd: Number(r.estimated_rate_usd) || 0,
    scope_description: typeof r.scope_description === 'string' ? r.scope_description : '',
    portfolio_links: '',
    certifications: typeof r.certifications === 'string' ? r.certifications : '',
    structured_details:
      r.structured_details && typeof r.structured_details === 'object'
        ? (r.structured_details as Record<string, unknown>)
        : null,
    attachments: null, // Strictly never hydrated on public profile view
    reference_code: typeof r.reference_code === 'string' ? r.reference_code : '',
    status: (typeof r.status === 'string' ? r.status : 'active') as UserServiceRecord['status'],
    approved: Boolean(r.approved ?? true),
    created_at: typeof r.created_at === 'string' ? r.created_at : new Date().toISOString(),
    updated_at: typeof r.created_at === 'string' ? r.created_at : new Date().toISOString(),
  }
}

/**
 * Fetches a verified counterparty's strictly public profile by slug (or UUID fallback).
 * Returns `null` if the profile does not exist or `verification_status !== 'verified'`.
 */
export async function fetchPublicCounterpartyProfile(
  rawSlug: string,
): Promise<PublicCounterpartyProfile | null> {
  const cleanLookup = (rawSlug || '').trim().toLowerCase()
  if (!cleanLookup || cleanLookup.length < 2 || cleanLookup.length > 120) {
    return null
  }

  if (isSupabaseConfigured()) {
    const supabase = getSupabaseClient()
    if (supabase) {
      const { data, error } = await supabase.rpc('get_public_counterparty_profile', {
        p_slug: cleanLookup,
      })

      if (!error && data && typeof data === 'object') {
        const rec = data as Record<string, unknown>
        if (rec.available === true && rec.verification_status === 'verified') {
          const opportunities = Array.isArray(rec.opportunities)
            ? rec.opportunities
                .map(normalizePublicOpportunity)
                .filter((x): x is UserOpportunityRecord => x !== null)
            : []
          const services = Array.isArray(rec.services)
            ? rec.services
                .map(normalizePublicService)
                .filter((x): x is UserServiceRecord => x !== null)
            : []

          const areaCandidates: (PublicOperatingArea | null)[] = []
          if (typeof rec.operating_region === 'string' && rec.operating_region.trim()) {
            areaCandidates.push({
              region: rec.operating_region.trim(),
              district:
                typeof rec.operating_district === 'string' && rec.operating_district.trim()
                  ? rec.operating_district.trim()
                  : null,
            })
          }
          for (const opp of opportunities) {
            areaCandidates.push(parseLocationArea(opp.structured_details, opp.location))
          }
          for (const srv of services) {
            areaCandidates.push(parseLocationArea(srv.structured_details, srv.regional_coverage))
          }

          const disciplines = dedupeStrings([
            ...opportunities.flatMap((o) => {
              const details = o.structured_details
              const commodity =
                details && typeof details.commodity === 'string' ? details.commodity : null
              return [formatOpportunityCategory(o), commodity]
            }),
            ...services.map((s) => formatServiceCategory(s)),
          ]).slice(0, 8)

          const displayName =
            typeof rec.display_name === 'string' && rec.display_name.trim()
              ? rec.display_name.trim()
              : 'Verified Counterparty'
          const slug =
            typeof rec.slug === 'string' && rec.slug.trim()
              ? rec.slug.trim()
              : slugifyCounterpartyName(displayName)
          const applicantType =
            typeof rec.applicant_type === 'string' && rec.applicant_type.trim()
              ? rec.applicant_type.trim()
              : 'company'

          return {
            source: 'database',
            counterpartyId:
              typeof rec.counterparty_id === 'string'
                ? rec.counterparty_id
                : buildCounterpartyProfileId({ name: displayName }),
            slug,
            displayName,
            avatarUrl:
              typeof rec.avatar_url === 'string' && rec.avatar_url.trim()
                ? rec.avatar_url.trim()
                : null,
            applicantType,
            applicantTypeLabel: formatApplicantTypeLabel(applicantType),
            verificationStatus: 'verified',
            verifiedAt: typeof rec.verified_at === 'string' ? rec.verified_at : null,
            operatingAreas: dedupeOperatingAreas(areaCandidates).slice(0, 8),
            summary:
              typeof rec.summary === 'string' && rec.summary.trim()
                ? rec.summary.trim()
                : null,
            disciplines,
            opportunities,
            services,
            curatedProjects: [],
            curatedServices: [],
          }
        }
      }
    }
  }

  // Fallback to curated verified pilot directory profiles (never unverified profiles)
  return resolveCuratedVerifiedProfile(cleanLookup)
}

/**
 * Ensures and fetches the signed-in user's own public profile slug if they are verified.
 */
export async function fetchMyPublicProfileSlug(): Promise<{
  verified: boolean
  slug: string | null
  displayName: string | null
}> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { verified: false, slug: null, displayName: null }
  }
  const supabase = getSupabaseClient()
  if (!supabase) {
    return { verified: false, slug: null, displayName: null }
  }

  const { data, error } = await supabase.rpc('ensure_my_public_profile_slug')
  if (!error && data && typeof data === 'object') {
    const rec = data as Record<string, unknown>
    return {
      verified: Boolean(rec.verified),
      slug: typeof rec.slug === 'string' && rec.slug.trim() ? rec.slug.trim() : null,
      displayName:
        typeof rec.display_name === 'string' && rec.display_name.trim()
          ? rec.display_name.trim()
          : null,
    }
  }

  // Graceful fallback if migration is propagating: read caller's own profile row
  const { data: ownRow } = await supabase
    .from('profiles')
    .select('slug, company_name, full_name, verification_status, verification_level, role')
    .eq('id', session.user.id)
    .maybeSingle()

  if (!ownRow) return { verified: false, slug: null, displayName: null }
  const isVerified =
    ownRow.verification_status === 'verified' ||
    ownRow.role === 'admin' ||
    ['L1', 'L2', 'L3', 'L4'].includes(String(ownRow.verification_level || '').toUpperCase())
  if (!isVerified) return { verified: false, slug: null, displayName: null }

  const displayName =
    (ownRow.company_name || '').trim() ||
    (ownRow.full_name || '').trim() ||
    session.user.fullName ||
    'Verified Counterparty'

  return {
    verified: true,
    slug: (ownRow.slug || '').trim() || session.user.id,
    displayName,
  }
}

// Lightweight in-memory slug cache for verified user IDs
const verifiedSlugCache = new Map<string, string>()

export async function resolveVerifiedCounterpartySlugs(
  userIds: string[],
): Promise<Record<string, string>> {
  const validIds = Array.from(
    new Set(userIds.map((id) => (id || '').trim()).filter((id) => UUID_REGEX.test(id))),
  )
  const result: Record<string, string> = {}
  const missing: string[] = []

  for (const id of validIds) {
    const cached = verifiedSlugCache.get(id)
    if (cached) {
      result[id] = cached
    } else {
      missing.push(id)
    }
  }

  if (missing.length === 0 || !isSupabaseConfigured()) {
    return result
  }

  const supabase = getSupabaseClient()
  if (!supabase) return result

  const { data, error } = await supabase.rpc('resolve_verified_counterparty_slugs', {
    p_user_ids: missing.slice(0, 100),
  })

  if (!error && Array.isArray(data)) {
    for (const row of data) {
      if (row && typeof row.user_id === 'string' && typeof row.slug === 'string' && row.slug) {
        verifiedSlugCache.set(row.user_id, row.slug)
        result[row.user_id] = row.slug
      }
    }
  }

  return result
}

/**
 * Fetches direct counterparty contact strictly for active paid subscribers
 * ('operator_pro' / 'institutional'), the profile owner, or admins.
 * Enforced server-side via `public.get_protected_counterparty_contact`.
 */
export async function fetchProtectedCounterpartyContact(
  counterpartyId: string,
): Promise<ProtectedCounterpartyContact | null> {
  const cleanId = (counterpartyId || '').trim()
  if (!UUID_REGEX.test(cleanId)) return null

  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) return null

  const supabase = getSupabaseClient()
  if (!supabase) return null

  const { data, error } = await supabase.rpc('get_protected_counterparty_contact', {
    p_counterparty_id: cleanId,
  })

  if (error || !data || typeof data !== 'object') {
    return null
  }

  const rec = data as Record<string, unknown>
  if (rec.unlocked !== true) {
    return null
  }

  return {
    unlocked: true,
    counterpartyName:
      typeof rec.counterparty_name === 'string' && rec.counterparty_name.trim()
        ? rec.counterparty_name.trim()
        : null,
    directEmail:
      typeof rec.direct_email === 'string' && rec.direct_email.trim()
        ? rec.direct_email.trim()
        : null,
    directPhone:
      typeof rec.direct_phone === 'string' && rec.direct_phone.trim()
        ? rec.direct_phone.trim()
        : null,
  }
}

/**
 * Resolves a clean `/counterparty/$slug` target param from a counterparty ID and display name.
 */
export function resolveCounterpartySlugParam(input: {
  counterpartyId?: string | null
  ownerId?: string | null
  name?: string | null
  slugMap?: Record<string, string>
}): string | null {
  const uid = (input.ownerId || input.counterpartyId || '').trim()
  if (uid && UUID_REGEX.test(uid)) {
    return input.slugMap?.[uid] || verifiedSlugCache.get(uid) || uid
  }
  if (uid && uid.startsWith('profile:')) {
    const token = slugifyCounterpartyName(uid.slice('profile:'.length))
    if (token) return token
  }
  const fromName = slugifyCounterpartyName(input.name || '')
  return fromName || null
}

import { TANZANIA_REGION_DISTRICTS } from '../data/tanzaniaDistricts'
import { sanitizeString } from './securityValidators'
import { SUBSCRIPTION_UPDATED_EVENT } from './subscriptions'
import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient'
import { waitForAuthReady } from './supabaseAuth'
import type {
  Json,
  ListingInquiryRecord,
  ListingInquiryStatus,
  ListingInquiryType,
  ProtectedDossierAttachment,
  ProtectedListingDossierRecord,
  ProtectedListingType,
  SavedAlertDirectoryType,
  SavedSearchAlertRecord,
} from '../types/database'

export const ENGAGEMENT_UPDATED_EVENT = 'mineconnect:engagement-updated'

function notifyEngagementUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(ENGAGEMENT_UPDATED_EVENT))
  }
}

function normalizeProtectedAttachments(raw: unknown): ProtectedDossierAttachment[] {
  if (!Array.isArray(raw)) return []
  const out: ProtectedDossierAttachment[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const fileName =
      typeof rec.fileName === 'string' && rec.fileName.trim()
        ? rec.fileName.trim()
        : typeof rec.label === 'string' && rec.label.trim()
          ? rec.label.trim()
          : 'Technical Attachment'
    out.push({
      slotKey: typeof rec.slotKey === 'string' ? rec.slotKey : undefined,
      label:
        typeof rec.label === 'string' && rec.label.trim()
          ? rec.label.trim()
          : fileName,
      fileName,
      mimeType: typeof rec.mimeType === 'string' ? rec.mimeType : undefined,
      size: typeof rec.size === 'number' ? rec.size : undefined,
      bucket: typeof rec.bucket === 'string' ? rec.bucket : undefined,
      path: typeof rec.path === 'string' && rec.path.trim() ? rec.path.trim() : null,
      signedUrl: null,
    })
  }
  return out
}

async function signProtectedAttachments(
  attachments: ProtectedDossierAttachment[],
): Promise<ProtectedDossierAttachment[]> {
  if (attachments.length === 0 || !isSupabaseConfigured()) return attachments
  const supabase = getSupabaseClient()
  if (!supabase) return attachments

  return Promise.all(
    attachments.map(async (att) => {
      if (!att.path) return att
      const buckets = att.bucket
        ? [att.bucket]
        : ['submission-attachments', 'verification-documents']
      for (const bucket of buckets) {
        const { data, error } = await supabase.storage
          .from(bucket)
          .createSignedUrl(att.path, 300)
        if (!error && data?.signedUrl) {
          return { ...att, bucket, signedUrl: data.signedUrl }
        }
      }
      return att
    }),
  )
}

/**
 * Fetches protected counterparty contact and confidential attachment metadata
 * from `public.listing_protected_dossiers`. Enforced server-side by Supabase RLS
 * so non-entitled callers receive zero rows.
 */
export async function fetchProtectedListingDossier(
  listingType: ProtectedListingType,
  listingId: string,
  fallbackAttachments: ProtectedDossierAttachment[] = [],
): Promise<{
  dossier: ProtectedListingDossierRecord | null
  attachments: ProtectedDossierAttachment[]
}> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { dossier: null, attachments: [] }
  }

  const supabase = getSupabaseClient()
  if (!supabase) {
    return { dossier: null, attachments: [] }
  }

  const { data, error } = await supabase
    .from('listing_protected_dossiers')
    .select('*')
    .eq('listing_type', listingType)
    .eq('listing_id', listingId)
    .maybeSingle()

  if (error || !data) {
    const signedFallback = await signProtectedAttachments(fallbackAttachments)
    return { dossier: null, attachments: signedFallback }
  }

  const rawAttachments = normalizeProtectedAttachments(data.attachments)
  const mergedRaw =
    rawAttachments.length > 0 ? rawAttachments : fallbackAttachments
  const signed = await signProtectedAttachments(mergedRaw)

  return {
    dossier: {
      id: data.id,
      listing_id: data.listing_id,
      listing_type: data.listing_type,
      owner_id: data.owner_id,
      counterparty_name: data.counterparty_name,
      counterparty_role: data.counterparty_role,
      direct_phone: data.direct_phone,
      direct_email: data.direct_email,
      company_registration: data.company_registration,
      local_content_ref: data.local_content_ref,
      licence_reference_full: data.licence_reference_full,
      attachments: signed,
      created_at: data.created_at,
      updated_at: data.updated_at,
    },
    attachments: signed,
  }
}

export async function upsertProtectedListingDossier(input: {
  listingId: string
  listingType: ProtectedListingType
  counterpartyName?: string | null
  counterpartyRole?: string | null
  directPhone?: string | null
  directEmail?: string | null
  companyRegistration?: string | null
  localContentRef?: string | null
  licenceReferenceFull?: string | null
  attachments?: ProtectedDossierAttachment[]
}): Promise<{ ok: boolean; error?: string }> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { ok: false, error: 'Authentication required.' }
  }
  const supabase = getSupabaseClient()
  if (!supabase) return { ok: false, error: 'Database unavailable.' }

  const payload = {
    listing_id: input.listingId,
    listing_type: input.listingType,
    owner_id: session.user.id,
    counterparty_name: input.counterpartyName
      ? sanitizeString(input.counterpartyName, 160)
      : null,
    counterparty_role: input.counterpartyRole
      ? sanitizeString(input.counterpartyRole, 120)
      : null,
    direct_phone: input.directPhone ? sanitizeString(input.directPhone, 40) : null,
    direct_email: input.directEmail ? sanitizeString(input.directEmail, 160) : null,
    company_registration: input.companyRegistration
      ? sanitizeString(input.companyRegistration, 120)
      : null,
    local_content_ref: input.localContentRef
      ? sanitizeString(input.localContentRef, 120)
      : null,
    licence_reference_full: input.licenceReferenceFull
      ? sanitizeString(input.licenceReferenceFull, 120)
      : null,
    attachments: (input.attachments ?? []) as unknown as Json,
    updated_at: new Date().toISOString(),
  }

  const { error } = await supabase
    .from('listing_protected_dossiers')
    .upsert(payload, { onConflict: 'listing_type,listing_id' })

  if (error) {
    return { ok: false, error: error.message }
  }
  return { ok: true }
}

/**
 * Submits a sanitized RFQ / Expression of Interest to `public.listing_inquiries`.
 * Strictly gated by Supabase RLS to active paid subscribers (`operator_pro` / `institutional`).
 */
export async function submitListingInquiry(input: {
  listingId: string
  listingType: ProtectedListingType
  listingTitle: string
  ownerId?: string | null
  inquiryType: ListingInquiryType
  subject: string
  message: string
}): Promise<{ inquiry?: ListingInquiryRecord; error?: string }> {
  const session = await waitForAuthReady()
  if (!session) {
    return { error: 'Please sign in to submit an RFQ or Expression of Interest.' }
  }
  if (!isSupabaseConfigured()) {
    return { error: 'Service connection is not configured.' }
  }

  const cleanSubject = sanitizeString(input.subject, 160)
  const cleanMessage = sanitizeString(input.message, 4000)

  if (cleanSubject.length < 3) {
    return { error: 'Please enter a concise subject (at least 3 characters).' }
  }
  if (cleanMessage.length < 10) {
    return { error: 'Please provide clear inquiry details (at least 10 characters).' }
  }

  const supabase = getSupabaseClient()
  if (!supabase) return { error: 'Database connection unavailable.' }

  const baseInsert = {
    listing_id: sanitizeString(input.listingId, 120),
    listing_type: input.listingType,
    listing_title: sanitizeString(input.listingTitle, 200),
    requester_id: session.user.id,
    requester_name: sanitizeString(session.user.fullName || session.user.email, 120),
    requester_email: sanitizeString(session.user.email, 160),
    owner_id: input.ownerId ?? null,
    inquiry_type: input.inquiryType,
    subject: cleanSubject,
    message: cleanMessage,
    status: 'New' as const,
  }

  let { data, error } = await supabase
    .from('listing_inquiries')
    .insert(baseInsert)
    .select('*')
    .single()

  // Graceful compatibility fallback if 'Tender Bid' check constraint migration is propagating
  if (
    error &&
    input.inquiryType === 'Tender Bid' &&
    (error.code === '23514' || /inquiry_type|check constraint/i.test(error.message ?? ''))
  ) {
    const fallbackRes = await supabase
      .from('listing_inquiries')
      .insert({ ...baseInsert, inquiry_type: 'RFQ' as const })
      .select('*')
      .single()
    data = fallbackRes.data
    error = fallbackRes.error
  }

  if (error || !data) {
    const rawMsg = error?.message || 'Unable to submit inquiry.'
    if (/row-level security|policy|permission/i.test(rawMsg)) {
      return {
        error:
          'Active Operator Pro or Institutional / JV Desk subscription required (within your monthly RFQ quota) to submit inquiries.',
      }
    }
    return { error: rawMsg }
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SUBSCRIPTION_UPDATED_EVENT))
  }
  notifyEngagementUpdated()

  return { inquiry: data as ListingInquiryRecord }
}

export async function fetchMyListingInquiries(): Promise<{
  incoming: ListingInquiryRecord[]
  sent: ListingInquiryRecord[]
}> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { incoming: [], sent: [] }
  }
  const supabase = getSupabaseClient()
  if (!supabase) return { incoming: [], sent: [] }

  const uid = session.user.id
  const { data, error } = await supabase
    .from('listing_inquiries')
    .select('*')
    .or(`owner_id.eq.${uid},requester_id.eq.${uid}`)
    .order('created_at', { ascending: false })
    .limit(100)

  if (error || !data) {
    return { incoming: [], sent: [] }
  }

  const rows = data as ListingInquiryRecord[]
  return {
    incoming: rows.filter((r) => r.owner_id === uid),
    sent: rows.filter((r) => r.requester_id === uid),
  }
}

export async function updateListingInquiryStatus(
  inquiryId: string,
  status: ListingInquiryStatus,
): Promise<{ inquiry?: ListingInquiryRecord; error?: string }> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { error: 'Authentication required.' }
  }
  const supabase = getSupabaseClient()
  if (!supabase) return { error: 'Database unavailable.' }

  const { data, error } = await supabase
    .from('listing_inquiries')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', inquiryId)
    .select('*')
    .single()

  if (error || !data) {
    return { error: error?.message || 'Unable to update inquiry status.' }
  }

  notifyEngagementUpdated()
  return { inquiry: data as ListingInquiryRecord }
}

export async function fetchMySavedSearchAlerts(): Promise<SavedSearchAlertRecord[]> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) return []
  const supabase = getSupabaseClient()
  if (!supabase) return []

  const { data, error } = await supabase
    .from('saved_search_alerts')
    .select('*')
    .eq('user_id', session.user.id)
    .order('created_at', { ascending: false })
    .limit(50)

  if (error || !data) return []
  return data as SavedSearchAlertRecord[]
}

export async function createSavedSearchAlert(input: {
  directoryType: SavedAlertDirectoryType
  label?: string | null
  commodity?: string | null
  category?: string | null
  region?: string | null
  district?: string | null
  instantAlertsEnabled: boolean
}): Promise<{ alert?: SavedSearchAlertRecord; error?: string }> {
  const session = await waitForAuthReady()
  if (!session) {
    return { error: 'Please sign in to save search alerts.' }
  }
  if (!isSupabaseConfigured()) {
    return { error: 'Service connection is not configured.' }
  }
  const supabase = getSupabaseClient()
  if (!supabase) return { error: 'Database unavailable.' }

  const cleanRegion =
    input.region && input.region !== 'ALL' && input.region !== 'NATIONWIDE'
      ? sanitizeString(input.region, 80)
      : input.region === 'NATIONWIDE'
        ? 'Nationwide'
        : null

  let cleanDistrict: string | null = null
  if (cleanRegion && cleanRegion !== 'Nationwide' && input.district && input.district !== 'ALL') {
    const validDistricts = TANZANIA_REGION_DISTRICTS[cleanRegion] ?? []
    const matched = validDistricts.find(
      (d) => d.toLowerCase() === input.district!.trim().toLowerCase(),
    )
    if (matched) {
      cleanDistrict = matched
    }
  }

  const cleanCommodity =
    input.commodity && input.commodity !== 'ALL'
      ? sanitizeString(input.commodity, 80)
      : null
  const cleanCategory =
    input.category && input.category !== 'ALL'
      ? sanitizeString(input.category, 80)
      : null

  const fallbackLabelParts = [
    cleanCommodity,
    cleanCategory,
    cleanDistrict ? `${cleanDistrict}, ${cleanRegion}` : cleanRegion,
  ].filter(Boolean)

  const cleanLabel = input.label?.trim()
    ? sanitizeString(input.label, 120)
    : fallbackLabelParts.length > 0
      ? fallbackLabelParts.join(' · ')
      : input.directoryType === 'opportunities'
        ? 'All Tanzania Opportunities'
        : 'All Tanzania Services'

  const { data, error } = await supabase
    .from('saved_search_alerts')
    .insert({
      user_id: session.user.id,
      directory_type: input.directoryType,
      label: cleanLabel,
      commodity: cleanCommodity,
      category: cleanCategory,
      region: cleanRegion,
      district: cleanDistrict,
      instant_alerts_enabled: Boolean(input.instantAlertsEnabled),
    })
    .select('*')
    .single()

  if (error || !data) {
    const rawMsg = error?.message || 'Unable to save search alert.'
    if (/row-level security|policy|permission/i.test(rawMsg)) {
      return {
        error:
          'Explorer accounts include 1 saved watchlist preview without instant alerts. Upgrade to Operator Pro or Institutional / JV Desk for unlimited alerts and instant notifications.',
      }
    }
    return { error: rawMsg }
  }

  notifyEngagementUpdated()
  return { alert: data as SavedSearchAlertRecord }
}

export async function toggleSavedSearchAlertInstant(
  alertId: string,
  enabled: boolean,
): Promise<{ alert?: SavedSearchAlertRecord; error?: string }> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { error: 'Authentication required.' }
  }
  const supabase = getSupabaseClient()
  if (!supabase) return { error: 'Database unavailable.' }

  const { data, error } = await supabase
    .from('saved_search_alerts')
    .update({ instant_alerts_enabled: enabled })
    .eq('id', alertId)
    .eq('user_id', session.user.id)
    .select('*')
    .single()

  if (error || !data) {
    const rawMsg = error?.message || 'Unable to update alert settings.'
    if (/row-level security|policy|permission/i.test(rawMsg)) {
      return {
        error:
          'Instant alerts require an active Operator Pro or Institutional / JV Desk subscription.',
      }
    }
    return { error: rawMsg }
  }

  notifyEngagementUpdated()
  return { alert: data as SavedSearchAlertRecord }
}

export async function deleteSavedSearchAlert(
  alertId: string,
): Promise<{ ok: boolean; error?: string }> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { ok: false, error: 'Authentication required.' }
  }
  const supabase = getSupabaseClient()
  if (!supabase) return { ok: false, error: 'Database unavailable.' }

  const { error } = await supabase
    .from('saved_search_alerts')
    .delete()
    .eq('id', alertId)
    .eq('user_id', session.user.id)

  if (error) return { ok: false, error: error.message }
  notifyEngagementUpdated()
  return { ok: true }
}

export async function ownerSetListingStatus(input: {
  listingType: 'opportunity' | 'service'
  listingId: string
  action: 'pause' | 'resume' | 'close'
}): Promise<{ ok: boolean; status?: string; approved?: boolean; error?: string }> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { ok: false, error: 'Authentication required.' }
  }
  const supabase = getSupabaseClient()
  if (!supabase) return { ok: false, error: 'Database unavailable.' }

  const { data, error } = await supabase.rpc('owner_set_listing_status', {
    p_listing_type: input.listingType,
    p_listing_id: input.listingId,
    p_action: input.action,
  })

  if (error) {
    return { ok: false, error: error.message }
  }

  const res = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
  if (!res.ok) {
    return {
      ok: false,
      error:
        typeof res.error === 'string'
          ? res.error
          : 'Unable to update listing status.',
    }
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SUBSCRIPTION_UPDATED_EVENT))
  }
  notifyEngagementUpdated()

  return {
    ok: true,
    status: typeof res.status === 'string' ? res.status : undefined,
    approved: typeof res.approved === 'boolean' ? res.approved : undefined,
  }
}

export async function ownerUpdateListingDetails(input: {
  listingType: 'opportunity' | 'service'
  listingId: string
  title: string
  description: string
  location: string
  deadlineAt?: string | null
  updateDeadline?: boolean
}): Promise<{ ok: boolean; error?: string }> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { ok: false, error: 'Authentication required.' }
  }
  const supabase = getSupabaseClient()
  if (!supabase) return { ok: false, error: 'Database unavailable.' }

  const cleanTitle = sanitizeString(input.title, 200)
  const cleanDescription = sanitizeString(input.description, 4000)
  const cleanLocation = sanitizeString(input.location, 160)

  if (cleanTitle.length < 3) {
    return { ok: false, error: 'Title must be at least 3 characters.' }
  }
  if (cleanDescription.length < 10) {
    return { ok: false, error: 'Description must be at least 10 characters.' }
  }
  if (input.updateDeadline && input.deadlineAt) {
    const ms = Date.parse(input.deadlineAt)
    if (Number.isNaN(ms) || ms <= Date.now()) {
      return {
        ok: false,
        error: 'Custom closing deadline must be in the future, or switch to Ongoing / Open-Ended.',
      }
    }
  }

  let { data, error } = await supabase.rpc('owner_update_listing_details', {
    p_listing_type: input.listingType,
    p_listing_id: input.listingId,
    p_title: cleanTitle,
    p_description: cleanDescription,
    p_location: cleanLocation,
    ...(input.updateDeadline
      ? {
          p_deadline_at: input.deadlineAt ?? null,
          p_update_deadline: true,
        }
      : {}),
  })

  // Graceful fallback if 7-arg RPC migration is still propagating
  if (error && /p_deadline_at|p_update_deadline|function.*does not exist|schema cache/i.test(error.message ?? '')) {
    const retry = await supabase.rpc('owner_update_listing_details', {
      p_listing_type: input.listingType,
      p_listing_id: input.listingId,
      p_title: cleanTitle,
      p_description: cleanDescription,
      p_location: cleanLocation,
    })
    data = retry.data
    error = retry.error
  }

  if (error) {
    return { ok: false, error: error.message }
  }

  const res = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
  if (!res.ok) {
    return {
      ok: false,
      error:
        typeof res.error === 'string'
          ? res.error
          : 'Unable to save listing changes.',
    }
  }

  notifyEngagementUpdated()
  return { ok: true }
}

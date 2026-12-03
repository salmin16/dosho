import { sanitizeString } from './securityValidators'
import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient'
import { waitForAuthReady } from './supabaseAuth'
import type {
  JvDataRoomCategory,
  JvDataRoomItemRecord,
  JvDataRoomRequestRecord,
  JvDataRoomRequestStatus,
  OpportunityDataRoomSummary,
} from '../types/database'

export const JV_DATA_ROOM_UPDATED_EVENT = 'mineconnect:jv-data-room-updated'
export const JV_DATA_ROOM_BUCKET = 'jv-data-room-files'
export const JV_DATA_ROOM_MAX_FILE_BYTES = 25 * 1024 * 1024 // 25 MB

export const JV_DATA_ROOM_CATEGORIES: readonly JvDataRoomCategory[] = [
  'JORC / Resource Report',
  'Assay & Lab Results',
  'Licence & Cadastre',
  'Financial Model / CapEx',
  'EIA / Compliance',
  'JV Term Sheet / NDA',
  'Technical Report',
] as const

export function formatJvDataRoomCategory(category: string): string {
  return category.replace(/\s*&\s*/g, ' and ')
}

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'image/png',
  'image/jpeg',
  'application/zip',
])

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuidString(value?: string | null): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim())
}

function notifyJvDataRoomUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(JV_DATA_ROOM_UPDATED_EVENT))
  }
}

function sanitizeFileNameForStorage(rawName: string): string {
  const clean = rawName
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 120)
  return clean || 'confidential_document.pdf'
}

export function formatFileSizeLabel(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/**
 * Fetches non-confidential Data Room summary (item count + categories ONLY).
 * Zero file names, zero storage paths, zero internal metadata.
 */
export async function fetchOpportunityDataRoomSummary(
  opportunityId: string,
): Promise<OpportunityDataRoomSummary> {
  if (!isUuidString(opportunityId) || !isSupabaseConfigured()) {
    return { has_data_room: false, item_count: 0, categories: [] }
  }
  const supabase = getSupabaseClient()
  if (!supabase) {
    return { has_data_room: false, item_count: 0, categories: [] }
  }

  const { data, error } = await supabase.rpc('get_opportunity_data_room_summary', {
    p_opportunity_id: opportunityId,
  })
  if (error || !data || typeof data !== 'object') {
    return { has_data_room: false, item_count: 0, categories: [] }
  }

  const raw = data as Record<string, unknown>
  return {
    has_data_room: Boolean(raw.has_data_room),
    item_count: Number(raw.item_count ?? 0),
    categories: Array.isArray(raw.categories)
      ? raw.categories.filter((c): c is string => typeof c === 'string')
      : [],
  }
}

/**
 * Fetches Data Room items and generates short-lived (5-minute) signed URLs
 * from the private `jv-data-room-files` bucket.
 * Enforced server-side by Supabase RLS + Storage RLS: only the listing owner,
 * an approved Institutional ('Data Room: Yes') requester, or an active admin
 * receives records and signed download URLs.
 */
export async function fetchOpportunityDataRoomItems(
  opportunityId: string,
): Promise<JvDataRoomItemRecord[]> {
  if (!isUuidString(opportunityId) || !isSupabaseConfigured()) return []
  const session = await waitForAuthReady()
  if (!session) return []
  const supabase = getSupabaseClient()
  if (!supabase) return []

  const { data, error } = await supabase
    .from('jv_data_room_items')
    .select('*')
    .eq('opportunity_id', opportunityId)
    .order('created_at', { ascending: false })

  if (error || !Array.isArray(data)) return []

  const items = data as JvDataRoomItemRecord[]
  return Promise.all(
    items.map(async (item) => {
      const bucket = item.storage_bucket || JV_DATA_ROOM_BUCKET
      const { data: signed, error: signErr } = await supabase.storage
        .from(bucket)
        .createSignedUrl(item.storage_path, 300)
      return {
        ...item,
        signedUrl: !signErr && signed?.signedUrl ? signed.signedUrl : null,
      }
    }),
  )
}

/**
 * Uploads a confidential document into the private `jv-data-room-files` bucket
 * and creates a `jv_data_room_items` metadata row.
 * Enforced server-side by RLS: verified Opportunity owner or admin only.
 */
export async function uploadOpportunityDataRoomItem(input: {
  opportunityId: string
  title: string
  category: JvDataRoomCategory
  summary?: string
  file: File
}): Promise<{ item: JvDataRoomItemRecord | null; error?: string }> {
  if (!isUuidString(input.opportunityId)) {
    return { item: null, error: 'Invalid opportunity identifier.' }
  }
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { item: null, error: 'Sign in required to upload Data Room files.' }
  }

  const cleanTitle = sanitizeString(input.title, 180)
  if (cleanTitle.length < 2) {
    return { item: null, error: 'Provide a document title of at least 2 characters.' }
  }

  if (input.file.size <= 0) {
    return { item: null, error: 'Selected file is empty.' }
  }
  if (input.file.size > JV_DATA_ROOM_MAX_FILE_BYTES) {
    return { item: null, error: 'File exceeds the 25 MB Data Room limit.' }
  }
  if (input.file.type && !ALLOWED_MIME_TYPES.has(input.file.type)) {
    return {
      item: null,
      error: 'Unsupported file type. Allowed formats: PDF, DOCX, XLSX, CSV, PNG, JPEG, or ZIP.',
    }
  }

  const supabase = getSupabaseClient()
  if (!supabase) return { item: null, error: 'Database unavailable.' }

  const uniquePrefix =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  const safeFileName = sanitizeFileNameForStorage(input.file.name)
  const storagePath = `${input.opportunityId}/${uniquePrefix}-${safeFileName}`

  const { error: uploadErr } = await supabase.storage
    .from(JV_DATA_ROOM_BUCKET)
    .upload(storagePath, input.file, {
      cacheControl: '3600',
      upsert: false,
      contentType: input.file.type || 'application/octet-stream',
    })

  if (uploadErr) {
    return {
      item: null,
      error:
        uploadErr.message ||
        'Upload blocked. Ensure your account is a Verified Counterparty and owns this Opportunity.',
    }
  }

  const cleanSummary = input.summary ? sanitizeString(input.summary, 500) : null
  const { data, error: insertErr } = await supabase
    .from('jv_data_room_items')
    .insert({
      opportunity_id: input.opportunityId,
      owner_id: session.user.id,
      title: cleanTitle,
      category: input.category,
      summary: cleanSummary || null,
      file_name: sanitizeString(input.file.name, 240),
      mime_type: input.file.type || null,
      file_size_bytes: input.file.size,
      storage_bucket: JV_DATA_ROOM_BUCKET,
      storage_path: storagePath,
    })
    .select('*')
    .single()

  if (insertErr || !data) {
    // Roll back orphaned storage object if metadata insert fails
    await supabase.storage.from(JV_DATA_ROOM_BUCKET).remove([storagePath])
    return {
      item: null,
      error:
        insertErr?.message ||
        'Could not register Data Room document. Verify ownership and account standing.',
    }
  }

  notifyJvDataRoomUpdated()
  return { item: data as JvDataRoomItemRecord }
}

export async function deleteOpportunityDataRoomItem(
  item: Pick<JvDataRoomItemRecord, 'id' | 'storage_bucket' | 'storage_path'>,
): Promise<{ ok: boolean; error?: string }> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { ok: false, error: 'Authentication required.' }
  }
  const supabase = getSupabaseClient()
  if (!supabase) return { ok: false, error: 'Database unavailable.' }

  const { error: dbErr } = await supabase
    .from('jv_data_room_items')
    .delete()
    .eq('id', item.id)

  if (dbErr) {
    return { ok: false, error: dbErr.message || 'Unable to delete document.' }
  }

  await supabase.storage
    .from(item.storage_bucket || JV_DATA_ROOM_BUCKET)
    .remove([item.storage_path])

  notifyJvDataRoomUpdated()
  return { ok: true }
}

/**
 * Fetches the current signed-in user's JV Data Room request for a single Opportunity.
 */
export async function fetchMyJvDataRoomRequestForOpportunity(
  opportunityId: string,
): Promise<JvDataRoomRequestRecord | null> {
  if (!isUuidString(opportunityId) || !isSupabaseConfigured()) return null
  const session = await waitForAuthReady()
  if (!session) return null
  const supabase = getSupabaseClient()
  if (!supabase) return null

  const { data, error } = await supabase
    .from('jv_data_room_requests')
    .select('*')
    .eq('opportunity_id', opportunityId)
    .eq('requester_id', session.user.id)
    .maybeSingle()

  if (error || !data) return null
  return data as JvDataRoomRequestRecord
}

/**
 * Submits (or re-submits after decline/revoke) a Structured JV Data Room access request.
 * Strictly gated behind `Data Room: Yes` (`can_access_data_room`) via `get_user_entitlements`
 * on client + PostgreSQL RLS + trigger guard.
 */
export async function submitJvDataRoomRequest(input: {
  opportunityId: string
  opportunityTitle: string
  ownerId: string
  purpose: string
  ndaAcknowledged: boolean
  requesterOrganization?: string | null
  existingRequestId?: string | null
}): Promise<{ request: JvDataRoomRequestRecord | null; error?: string }> {
  if (!isUuidString(input.opportunityId) || !isUuidString(input.ownerId)) {
    return { request: null, error: 'Invalid opportunity reference.' }
  }
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { request: null, error: 'Sign in with an Institutional / JV Desk account to request Data Room access.' }
  }
  if (session.user.id === input.ownerId) {
    return { request: null, error: 'You are the owner of this Opportunity.' }
  }
  if (!input.ndaAcknowledged) {
    return {
      request: null,
      error: 'Please acknowledge the confidentiality and NDA undertaking before submitting.',
    }
  }

  const cleanPurpose = sanitizeString(input.purpose, 1500)
  if (cleanPurpose.length < 10) {
    return {
      request: null,
      error: 'Please provide at least 10 characters describing your JV mandate or due-diligence scope.',
    }
  }

  const supabase = getSupabaseClient()
  if (!supabase) return { request: null, error: 'Database unavailable.' }

  // Live server-side check against dynamic Subscription Plans & Limits (`Data Room: Yes`)
  const { data: entData } = await supabase.rpc('get_user_entitlements', {
    uid: session.user.id,
  })
  if (entData && typeof entData === 'object') {
    const ent = entData as Record<string, unknown>
    const isAdminUser = session.user.role === 'admin'
    const allowed =
      isAdminUser ||
      (Boolean(ent.is_paid_active) && Boolean(ent.can_access_data_room))
    if (!allowed) {
      return {
        request: null,
        error:
          'Structured JV Data Room access requires an active Institutional / JV Desk subscription (Data Room: Yes).',
      }
    }
  }

  // If previously declined or revoked, re-submit cleanly back to 'pending'
  if (input.existingRequestId) {
    const { data, error } = await supabase
      .from('jv_data_room_requests')
      .update({
        purpose: cleanPurpose,
        nda_acknowledged: true,
        status: 'pending',
      })
      .eq('id', input.existingRequestId)
      .select('*')
      .single()

    if (error || !data) {
      return {
        request: null,
        error:
          error?.message ||
          'Unable to re-submit Data Room request. Verify your Institutional / JV Desk entitlement.',
      }
    }
    notifyJvDataRoomUpdated()
    return { request: data as JvDataRoomRequestRecord }
  }

  const { data, error } = await supabase
    .from('jv_data_room_requests')
    .insert({
      opportunity_id: input.opportunityId,
      opportunity_title: sanitizeString(input.opportunityTitle, 200),
      owner_id: input.ownerId,
      requester_id: session.user.id,
      requester_name: sanitizeString(
        session.user.fullName || session.user.email || 'Institutional Desk',
        160,
      ),
      requester_organization: input.requesterOrganization
        ? sanitizeString(input.requesterOrganization, 160)
        : null,
      requester_email: session.user.email || null,
      purpose: cleanPurpose,
      nda_acknowledged: true,
      status: 'pending',
    })
    .select('*')
    .single()

  if (error || !data) {
    return {
      request: null,
      error:
        error?.message ||
        'Could not submit JV Data Room access request. Active Institutional / JV Desk tier (Data Room: Yes) is required.',
    }
  }

  notifyJvDataRoomUpdated()
  return { request: data as JvDataRoomRequestRecord }
}

/**
 * Fetches incoming (owner) and outgoing (requester) JV Data Room access requests
 * for the signed-in user inside Workspace Dashboard -> RFQs & Alerts.
 */
export async function fetchMyJvDataRoomRequests(): Promise<{
  incoming: JvDataRoomRequestRecord[]
  outgoing: JvDataRoomRequestRecord[]
}> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { incoming: [], outgoing: [] }
  }
  const supabase = getSupabaseClient()
  if (!supabase) return { incoming: [], outgoing: [] }

  const [inRes, outRes] = await Promise.all([
    supabase
      .from('jv_data_room_requests')
      .select('*')
      .eq('owner_id', session.user.id)
      .order('created_at', { ascending: false })
      .limit(100),
    supabase
      .from('jv_data_room_requests')
      .select('*')
      .eq('requester_id', session.user.id)
      .order('created_at', { ascending: false })
      .limit(100),
  ])

  return {
    incoming: Array.isArray(inRes.data)
      ? (inRes.data as JvDataRoomRequestRecord[])
      : [],
    outgoing: Array.isArray(outRes.data)
      ? (outRes.data as JvDataRoomRequestRecord[])
      : [],
  }
}

/**
 * Owner / Admin decision on an incoming JV Data Room access request:
 * approve, decline, or revoke.
 */
export async function updateJvDataRoomRequestDecision(
  requestId: string,
  status: Extract<JvDataRoomRequestStatus, 'approved' | 'declined' | 'revoked'>,
  ownerDecisionNote?: string | null,
): Promise<{ request: JvDataRoomRequestRecord | null; error?: string }> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { request: null, error: 'Authentication required.' }
  }
  const supabase = getSupabaseClient()
  if (!supabase) return { request: null, error: 'Database unavailable.' }

  const cleanNote = ownerDecisionNote
    ? sanitizeString(ownerDecisionNote, 600)
    : null

  const { data, error } = await supabase
    .from('jv_data_room_requests')
    .update({
      status,
      owner_decision_note: cleanNote,
    })
    .eq('id', requestId)
    .select('*')
    .single()

  if (error || !data) {
    return {
      request: null,
      error: error?.message || 'Unable to update Data Room request decision.',
    }
  }

  notifyJvDataRoomUpdated()
  return { request: data as JvDataRoomRequestRecord }
}

/**
 * Admin Oversight Helper: fetches all JV Data Room access requests and per-opportunity
 * confidential document counts. Strictly enforced by Supabase RLS (platform admins only).
 */
export async function fetchAdminJvDataRoomOverview(): Promise<{
  requests: JvDataRoomRequestRecord[]
  itemCountByOpportunity: Record<string, number>
}> {
  const session = await waitForAuthReady()
  if (!session || session.user.role !== 'admin' || !isSupabaseConfigured()) {
    return { requests: [], itemCountByOpportunity: {} }
  }
  const supabase = getSupabaseClient()
  if (!supabase) return { requests: [], itemCountByOpportunity: {} }

  const [reqRes, itemsRes] = await Promise.all([
    supabase
      .from('jv_data_room_requests')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(150),
    supabase.from('jv_data_room_items').select('id, opportunity_id').limit(500),
  ])

  const counts: Record<string, number> = {}
  if (Array.isArray(itemsRes.data)) {
    for (const row of itemsRes.data as Array<{ opportunity_id?: string }>) {
      if (row.opportunity_id) {
        counts[row.opportunity_id] = (counts[row.opportunity_id] ?? 0) + 1
      }
    }
  }

  return {
    requests: Array.isArray(reqRes.data)
      ? (reqRes.data as JvDataRoomRequestRecord[])
      : [],
    itemCountByOpportunity: counts,
  }
}

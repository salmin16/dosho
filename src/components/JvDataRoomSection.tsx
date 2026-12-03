'use client'

import { memo, useCallback, useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  FolderLock,
  Loader2,
  Lock,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react'
import { useLanguageUi } from '../i18n'
import {
  deleteOpportunityDataRoomItem,
  fetchMyJvDataRoomRequestForOpportunity,
  fetchOpportunityDataRoomItems,
  fetchOpportunityDataRoomSummary,
  formatFileSizeLabel,
  isUuidString,
  formatJvDataRoomCategory,
  JV_DATA_ROOM_CATEGORIES,
  JV_DATA_ROOM_UPDATED_EVENT,
  submitJvDataRoomRequest,
  uploadOpportunityDataRoomItem,
} from '../lib/jvDataRoom'
import { useSubscription } from '../lib/subscriptions'
import { useAuthState } from '../lib/supabaseAuth'
import type {
  JvDataRoomCategory,
  JvDataRoomItemRecord,
  JvDataRoomRequestRecord,
  OpportunityDataRoomSummary,
} from '../types/database'

export interface JvDataRoomSectionProps {
  opportunityId: string
  opportunityTitle: string
  ownerId?: string | null
  /** Close parent modal if navigating to /pricing or /login */
  onNavigateAway?: () => void
}

function requestStatusBadgeClasses(status: JvDataRoomRequestRecord['status']): string {
  if (status === 'approved') {
    return 'border-[#B7D7C4] bg-[#E7F3EC] text-[#14532D]'
  }
  if (status === 'pending') {
    return 'border-[#E6C57A] bg-[#FEF3C7] text-[#78350F]'
  }
  return 'border-[#E5B4B4] bg-[#FEE2E2] text-[#7F1D1D]'
}

/**
 * Structured JV Data Room Panel (embedded in Opportunity dossiers).
 * - Strictly gated behind `Data Room: Yes` (`canAccessDataRoom` on active Institutional / JV Desk
 *   via `get_user_entitlement` & Supabase RLS).
 * - Explorer and Operator Pro users see ONLY a warm-parchment Institutional upgrade notice —
 *   never private file names, storage paths, or internal records.
 * - Isolated from background live market/FX ticks (`React.memo` + `useI18n()` only).
 */
const JvDataRoomSection = memo(function JvDataRoomSection({
  opportunityId,
  opportunityTitle,
  ownerId = null,
  onNavigateAway,
}: JvDataRoomSectionProps) {
  useLanguageUi()
  const { session, profile, isAdmin } = useAuthState()
  const { isPaidActive, canAccessDataRoom, accountState, entitlements } =
    useSubscription()

  const isDatabaseOpportunity = isUuidString(opportunityId)
  const isOwner = Boolean(
    session?.user.id && ownerId && session.user.id === ownerId,
  )
  const isVerifiedOwner =
    isOwner && (isAdmin || entitlements.verification_status === 'verified')
  const canManageItems = isDatabaseOpportunity && (isVerifiedOwner || isAdmin)
  const hasInstitutionalDataRoom =
    Boolean(session) && (isAdmin || (isPaidActive && canAccessDataRoom))

  const [summary, setSummary] = useState<OpportunityDataRoomSummary>({
    has_data_room: false,
    item_count: 0,
    categories: [],
  })
  const [myRequest, setMyRequest] = useState<JvDataRoomRequestRecord | null>(null)
  const [items, setItems] = useState<JvDataRoomItemRecord[]>([])
  const [loading, setLoading] = useState(false)

  // Requester form state (isolated from live FX ticks)
  const [purpose, setPurpose] = useState('')
  const [ndaAck, setNdaAck] = useState(false)
  const [submittingRequest, setSubmittingRequest] = useState(false)
  const [requestFeedback, setRequestFeedback] = useState<{
    type: 'ok' | 'err'
    text: string
  } | null>(null)

  // Owner upload form state (isolated from live FX ticks)
  const [showUploadForm, setShowUploadForm] = useState(false)
  const [docTitle, setDocTitle] = useState('')
  const [docCategory, setDocCategory] = useState<JvDataRoomCategory>(
    'JORC / Resource Report',
  )
  const [docSummary, setDocSummary] = useState('')
  const [docFile, setDocFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [ownerFeedback, setOwnerFeedback] = useState<{
    type: 'ok' | 'err'
    text: string
  } | null>(null)

  const loadDataRoomState = useCallback(async () => {
    if (!isDatabaseOpportunity) return
    setLoading(true)
    try {
      const sum = await fetchOpportunityDataRoomSummary(opportunityId)
      setSummary(sum)

      if (isOwner || isAdmin) {
        const ownerItems = await fetchOpportunityDataRoomItems(opportunityId)
        setItems(ownerItems)
        setMyRequest(null)
        return
      }

      if (!hasInstitutionalDataRoom) {
        setItems([])
        setMyRequest(null)
        return
      }

      const req = await fetchMyJvDataRoomRequestForOpportunity(opportunityId)
      setMyRequest(req)

      if (req && req.status === 'approved') {
        const approvedItems = await fetchOpportunityDataRoomItems(opportunityId)
        setItems(approvedItems)
      } else {
        setItems([])
      }
    } finally {
      setLoading(false)
    }
  }, [
    isDatabaseOpportunity,
    opportunityId,
    isOwner,
    isAdmin,
    hasInstitutionalDataRoom,
  ])

  useEffect(() => {
    void loadDataRoomState()
  }, [loadDataRoomState])

  useEffect(() => {
    const onUpdated = () => {
      void loadDataRoomState()
    }
    window.addEventListener(JV_DATA_ROOM_UPDATED_EVENT, onUpdated)
    return () => {
      window.removeEventListener(JV_DATA_ROOM_UPDATED_EVENT, onUpdated)
    }
  }, [loadDataRoomState])

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!ownerId || !isDatabaseOpportunity) return
    setRequestFeedback(null)
    setSubmittingRequest(true)
    try {
      const res = await submitJvDataRoomRequest({
        opportunityId,
        opportunityTitle,
        ownerId,
        purpose,
        ndaAcknowledged: ndaAck,
        requesterOrganization: profile?.company_name ?? null,
        existingRequestId:
          myRequest &&
          (myRequest.status === 'declined' || myRequest.status === 'revoked')
            ? myRequest.id
            : null,
      })
      if (res.error || !res.request) {
        setRequestFeedback({
          type: 'err',
          text: res.error || 'Could not submit Data Room access request.',
        })
        return
      }
      setMyRequest(res.request)
      setPurpose('')
      setNdaAck(false)
      setRequestFeedback({
        type: 'ok',
        text: 'JV Data Room access request submitted to the verified listing owner. You can track approval status in RFQs and Alerts.',
      })
    } finally {
      setSubmittingRequest(false)
    }
  }

  const handleUploadDocument = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!docFile) {
      setOwnerFeedback({
        type: 'err',
        text: 'Select a PDF, DOCX, XLSX, CSV, PNG, JPEG, or ZIP file to upload.',
      })
      return
    }
    setOwnerFeedback(null)
    setUploading(true)
    try {
      const res = await uploadOpportunityDataRoomItem({
        opportunityId,
        title: docTitle,
        category: docCategory,
        summary: docSummary,
        file: docFile,
      })
      if (res.error || !res.item) {
        setOwnerFeedback({
          type: 'err',
          text: res.error || 'Unable to upload Data Room document.',
        })
        return
      }
      setDocTitle('')
      setDocSummary('')
      setDocFile(null)
      setShowUploadForm(false)
      setOwnerFeedback({
        type: 'ok',
        text: 'Confidential document added to this Opportunity JV Data Room.',
      })
      await loadDataRoomState()
    } finally {
      setUploading(false)
    }
  }

  const handleDeleteDocument = async (item: JvDataRoomItemRecord) => {
    setDeletingId(item.id)
    setOwnerFeedback(null)
    try {
      const res = await deleteOpportunityDataRoomItem(item)
      if (!res.ok) {
        setOwnerFeedback({
          type: 'err',
          text: res.error || 'Could not remove document.',
        })
        return
      }
      setItems((prev) => prev.filter((x) => x.id !== item.id))
      setOwnerFeedback({
        type: 'ok',
        text: `"${item.title}" removed from the JV Data Room.`,
      })
    } finally {
      setDeletingId(null)
    }
  }

  const isDormant = accountState === 'dormant'

  return (
    <section className="rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6DFD3] pb-3.5">
        <div className="flex items-center gap-2">
          <FolderLock size={16} className="shrink-0 text-[#B85D19]" />
          <h4 className="font-display text-lg font-medium text-[#1C1917] sm:text-xl">
            Structured JV Data Room
          </h4>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {summary.item_count > 0 && (
            <span className="rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#1C1917] tabular-nums">
              {summary.item_count}{' '}
              {summary.item_count === 1 ? 'Confidential File' : 'Confidential Files'}
            </span>
          )}
          <span className="rounded-full border border-[#DDD4C4] bg-white px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#B85D19]">
            Institutional / JV Desk
          </span>
        </div>
      </div>

      {/* 1. NON-INSTITUTIONAL VIEW (Explorer / Operator Pro / Signed-Out — Data Room: No) */}
      {!isOwner && !hasInstitutionalDataRoom ? (
        <div className="mt-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="max-w-xl space-y-1.5">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-[#1C1917]">
              <Lock size={14} className="shrink-0 text-[#B85D19]" />
              <span>
                {isDormant
                  ? 'Renew Institutional / JV Desk to restore Data Room access'
                  : 'Structured JV Data Room access is part of Institutional / JV Desk'}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-[#3F3F46] sm:text-sm">
              Confidential technical reports (JORC/resource studies, assay results, CapEx models,
              and NDA packages) require an active{' '}
              <strong className="font-semibold text-[#1C1917]">
                Institutional / JV Desk
              </strong>{' '}
              plan (<strong className="font-semibold text-[#1C1917]">Data Room: Yes</strong>)
              and explicit approval from the verified listing owner.
            </p>
            {summary.categories.length > 0 && (
              <p className="pt-1 font-mono text-[10.5px] text-[#57534E]">
                Document categories on file: {summary.categories.join(' · ')}
              </p>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {!session && (
              <Link
                to="/login"
                onClick={onNavigateAway}
                className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-[#DDD4C4] bg-white px-4 py-2 text-xs font-semibold text-[#1C1917] transition hover:border-[#1C1917]"
              >
                Sign In
              </Link>
            )}
            <Link
              to="/pricing"
              search={{ plan: 'enterprise', checkout: '1' } as unknown as undefined}
              onClick={onNavigateAway}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[#B85D19] px-4 py-2 text-xs font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12]"
            >
              <span>Upgrade to Institutional / JV Desk</span>
              <ArrowRight size={14} />
            </Link>
          </div>
        </div>
      ) : !isDatabaseOpportunity ? (
        /* Curated showcase opportunity without live DB room */
        <div className="mt-4 rounded-xl border border-[#E6DFD3] bg-[#F3EFE6]/60 p-4 text-xs leading-relaxed text-[#3F3F46]">
          <p className="font-semibold text-[#1C1917]">
            Institutional / JV Desk Entitlement Active (Data Room: Yes)
          </p>
          <p className="mt-1">
            Use the structured Technical Due Diligence inquiry form above to initiate NDA
            onboarding with this operator&apos;s deal desk. Live member-published Opportunities
            with uploaded Data Room packages support one-click request and owner approval right
            here.
          </p>
        </div>
      ) : isOwner || isAdmin ? (
        /* 2. VERIFIED OWNER / ADMIN MANAGEMENT VIEW */
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs leading-relaxed text-[#3F3F46]">
              Manage confidential documents for this Opportunity. Only approved{' '}
              <strong className="font-semibold text-[#1C1917]">
                Institutional / JV Desk
              </strong>{' '}
              requesters can view or download these private files. Approve or revoke incoming
              requests in{' '}
              <Link
                to="/dashboard"
                onClick={onNavigateAway}
                className="font-semibold text-[#B85D19] underline"
              >
                Workspace → RFQs and Alerts
              </Link>
              .
            </p>
            {canManageItems && (
              <button
                type="button"
                onClick={() => {
                  setShowUploadForm((v) => !v)
                  setOwnerFeedback(null)
                }}
                className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-[#B85D19] px-3.5 py-1.5 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
              >
                <Plus size={14} />
                <span>{showUploadForm ? 'Cancel Upload' : 'Add Document'}</span>
              </button>
            )}
          </div>

          {!canManageItems && isOwner && (
            <div className="rounded-xl border border-[#E6C57A] bg-[#FEF3C7] p-3.5 text-xs text-[#78350F]">
              Complete one-time <strong className="font-semibold">Verified Counterparty</strong>{' '}
              standing to upload confidential files to this Opportunity&apos;s JV Data Room.
            </div>
          )}

          {ownerFeedback && (
            <div
              role={ownerFeedback.type === 'err' ? 'alert' : 'status'}
              className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${
                ownerFeedback.type === 'err'
                  ? 'border-[#E5B4B4] bg-[#FEE2E2] text-[#7F1D1D]'
                  : 'border-[#B7D7C4] bg-[#E7F3EC] text-[#14532D]'
              }`}
            >
              {ownerFeedback.type === 'err' ? (
                <AlertCircle size={14} className="mt-0.5 shrink-0" />
              ) : (
                <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
              )}
              <span>{ownerFeedback.text}</span>
            </div>
          )}

          {showUploadForm && canManageItems && (
            <form
              onSubmit={handleUploadDocument}
              className="space-y-3 rounded-xl border border-[#DDD4C4] bg-white p-4"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={`dr-title-${opportunityId}`}
                    className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]"
                  >
                    Document Title *
                  </label>
                  <input
                    id={`dr-title-${opportunityId}`}
                    type="text"
                    required
                    maxLength={180}
                    value={docTitle}
                    onChange={(e) => setDocTitle(e.target.value)}
                    placeholder="e.g. Q3 JORC Resource Estimate and Drill Logs"
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] px-3 py-2 text-xs text-[#1C1917] focus:border-[#B85D19] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`dr-cat-${opportunityId}`}
                    className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]"
                  >
                    Category *
                  </label>
                  <select
                    id={`dr-cat-${opportunityId}`}
                    value={docCategory}
                    onChange={(e) =>
                      setDocCategory(e.target.value as JvDataRoomCategory)
                    }
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] px-3 py-2 text-xs text-[#1C1917] focus:border-[#B85D19] focus:bg-white focus:outline-none"
                  >
                    {JV_DATA_ROOM_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {formatJvDataRoomCategory(cat)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor={`dr-summary-${opportunityId}`}
                  className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]"
                >
                  Brief Note (Optional)
                </label>
                <input
                  id={`dr-summary-${opportunityId}`}
                  type="text"
                  maxLength={500}
                  value={docSummary}
                  onChange={(e) => setDocSummary(e.target.value)}
                  placeholder="Scope, assay laboratory, or effective date"
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] px-3 py-2 text-xs text-[#1C1917] focus:border-[#B85D19] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor={`dr-file-${opportunityId}`}
                  className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]"
                >
                  Private File (PDF, DOCX, XLSX, CSV, PNG, JPEG, ZIP · Max 25 MB) *
                </label>
                <input
                  id={`dr-file-${opportunityId}`}
                  type="file"
                  required
                  accept=".pdf,.docx,.xlsx,.csv,.png,.jpg,.jpeg,.zip"
                  onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
                  className="mt-1 block w-full rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] px-3 py-2 text-xs text-[#1C1917] file:mr-3 file:rounded-lg file:border-0 file:bg-[#1C1917] file:px-3 file:py-1 file:text-xs file:font-semibold file:text-[#FAF8F5]"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={uploading}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#B85D19] px-4 py-2 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12] disabled:opacity-50"
                >
                  {uploading ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <Upload size={14} />
                  )}
                  <span>{uploading ? 'Uploading...' : 'Upload to Private Data Room'}</span>
                </button>
              </div>
            </form>
          )}

          {loading ? (
            <div className="flex items-center gap-2 py-4 text-xs text-[#57534E]">
              <Loader2 size={14} className="animate-spin text-[#B85D19]" />
              <span>Loading private Data Room files...</span>
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#DDD4C4] bg-[#F3EFE6]/60 p-4 text-center text-xs text-[#57534E]">
              No confidential documents uploaded yet. Click{' '}
              <strong className="text-[#1C1917]">Add Document</strong> to populate this
              Opportunity&apos;s private JV Data Room.
            </div>
          ) : (
            <ul className="space-y-2.5">
              {items.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-[#E6DFD3] bg-white p-3.5 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#B85D19]">
                        {formatJvDataRoomCategory(item.category)}
                      </span>
                      {item.file_size_bytes ? (
                        <span className="font-mono text-[10px] text-[#57534E] tabular-nums">
                          {formatFileSizeLabel(item.file_size_bytes)}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 flex items-center gap-1.5 font-sans text-sm font-semibold text-[#1C1917]">
                      <FileText size={14} className="shrink-0 text-[#B85D19]" />
                      <span className="truncate">{item.title}</span>
                    </p>
                    {item.summary && (
                      <p className="mt-0.5 text-xs text-[#57534E]">{item.summary}</p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {item.signedUrl && (
                      <a
                        href={item.signedUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#DDD4C4] bg-[#FAF8F5] px-3 py-1 text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19]"
                      >
                        <Download size={12} />
                        <span>Download</span>
                      </a>
                    )}
                    <button
                      type="button"
                      disabled={deletingId === item.id}
                      onClick={() => void handleDeleteDocument(item)}
                      aria-label={`Remove ${item.title}`}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#E5B4B4] bg-[#FEE2E2]/60 px-2.5 py-1 text-xs font-semibold text-[#7F1D1D] transition hover:bg-[#FEE2E2] disabled:opacity-50"
                    >
                      <Trash2 size={12} />
                      <span>Remove</span>
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        /* 3. ACTIVE INSTITUTIONAL REQUESTER VIEW (Data Room: Yes) */
        <div className="mt-4 space-y-4">
          {loading ? (
            <div className="flex items-center gap-2 py-4 text-xs text-[#57534E]">
              <Loader2 size={14} className="animate-spin text-[#B85D19]" />
              <span>Checking JV Data Room clearance...</span>
            </div>
          ) : myRequest?.status === 'approved' ? (
            /* APPROVED INSTITUTIONAL ACCESS — Signed Private Document Downloads */
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#B7D7C4] bg-[#E7F3EC] px-4 py-3 text-xs text-[#14532D]">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <ShieldCheck size={15} className="shrink-0" />
                  Owner Approved · Institutional JV Data Room Unlocked
                </span>
                {myRequest.decided_at && (
                  <span className="font-mono text-[10.5px] tabular-nums">
                    Approved {new Date(myRequest.decided_at).toLocaleDateString()}
                  </span>
                )}
              </div>

              {myRequest.owner_decision_note && (
                <p className="rounded-xl border border-[#E6DFD3] bg-white px-3.5 py-2.5 text-xs text-[#3F3F46]">
                  <strong className="font-semibold text-[#1C1917]">Owner Note: </strong>
                  {myRequest.owner_decision_note}
                </p>
              )}

              {items.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#DDD4C4] bg-[#F3EFE6]/60 p-4 text-xs text-[#57534E]">
                  Your JV Data Room access is approved. The verified owner has not uploaded
                  confidential files to this room yet — check back soon or message them via the
                  inquiry form above.
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {items.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-[#E6DFD3] bg-white p-3.5 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#B85D19]">
                            {formatJvDataRoomCategory(item.category)}
                          </span>
                          {item.file_size_bytes ? (
                            <span className="font-mono text-[10px] text-[#57534E] tabular-nums">
                              {formatFileSizeLabel(item.file_size_bytes)}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1 flex items-center gap-1.5 font-sans text-sm font-semibold text-[#1C1917]">
                          <FileText size={14} className="shrink-0 text-[#B85D19]" />
                          <span className="truncate">{item.title}</span>
                        </p>
                        {item.summary && (
                          <p className="mt-0.5 text-xs text-[#57534E]">{item.summary}</p>
                        )}
                      </div>
                      {item.signedUrl ? (
                        <a
                          href={item.signedUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#B85D19] px-3.5 py-1.5 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
                        >
                          <Download size={13} />
                          <span>Download Secure File</span>
                        </a>
                      ) : (
                        <span className="font-mono text-[10px] text-[#57534E]">
                          Link Expired · Refresh
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : myRequest?.status === 'pending' ? (
            /* PENDING OWNER APPROVAL — Zero file paths exposed */
            <div className="rounded-xl border border-[#E6C57A] bg-[#FEF3C7] p-4 text-xs text-[#78350F]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <Clock size={14} className="shrink-0" />
                  JV Data Room Access Request Pending Owner Review
                </span>
                <span className="font-mono text-[10px] tabular-nums">
                  Submitted {new Date(myRequest.created_at).toLocaleDateString()}
                </span>
              </div>
              <p className="mt-2 leading-relaxed">
                Your confidentiality undertaking and due-diligence mandate have been delivered to
                the verified listing owner. Once approved, confidential files will unlock here and
                inside <strong className="font-semibold">Workspace → RFQs and Alerts</strong>.
              </p>
            </div>
          ) : (
            /* REQUEST FORM (New or re-request after decline/revoke) */
            <form onSubmit={handleSubmitRequest} className="space-y-3.5">
              {myRequest &&
                (myRequest.status === 'declined' || myRequest.status === 'revoked') && (
                  <div
                    className={`rounded-xl border p-3.5 text-xs ${requestStatusBadgeClasses(myRequest.status)}`}
                  >
                    <p className="font-semibold capitalize">
                      Previous Data Room request was {myRequest.status}
                    </p>
                    {myRequest.owner_decision_note && (
                      <p className="mt-1">Owner note: {myRequest.owner_decision_note}</p>
                    )}
                    <p className="mt-1 opacity-90">
                      You may submit an updated JV mandate below if your scope has changed.
                    </p>
                  </div>
                )}

              <p className="text-xs leading-relaxed text-[#3F3F46]">
                Submit a structured access request to review this Opportunity&apos;s private JV
                Data Room. Confidential files remain encrypted and inaccessible until explicitly
                approved by the verified listing owner.
                {summary.categories.length > 0 && (
                  <span className="mt-1 block font-mono text-[10.5px] text-[#57534E]">
                    Available categories: {summary.categories.join(' · ')}
                  </span>
                )}
              </p>

              {requestFeedback && (
                <div
                  role={requestFeedback.type === 'err' ? 'alert' : 'status'}
                  className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${
                    requestFeedback.type === 'err'
                      ? 'border-[#E5B4B4] bg-[#FEE2E2] text-[#7F1D1D]'
                      : 'border-[#B7D7C4] bg-[#E7F3EC] text-[#14532D]'
                  }`}
                >
                  {requestFeedback.type === 'err' ? (
                    <AlertCircle size={14} className="mt-0.5 shrink-0" />
                  ) : (
                    <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
                  )}
                  <span>{requestFeedback.text}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor={`jv-dr-purpose-${opportunityId}`}
                  className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]"
                >
                  JV Mandate and Due-Diligence Scope *
                </label>
                <textarea
                  id={`jv-dr-purpose-${opportunityId}`}
                  required
                  rows={3}
                  minLength={10}
                  maxLength={1500}
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  placeholder="Describe your investment desk / JV mandate, technical reviewers, and target transaction structure..."
                  className="mt-1 w-full rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 text-xs leading-relaxed text-[#1C1917] placeholder:text-[#57534E]/75 focus:border-[#B85D19] focus:outline-none focus:ring-2 focus:ring-[#B85D19]/15 sm:text-sm"
                />
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#E6DFD3] bg-[#F3EFE6]/60 px-3.5 py-2.5 text-xs text-[#3F3F46]">
                <input
                  type="checkbox"
                  checked={ndaAck}
                  onChange={(e) => setNdaAck(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-[#DDD4C4] accent-[#B85D19]"
                />
                <span>
                  I acknowledge that all documents released via this Structured JV Data Room are
                  confidential and subject to non-disclosure and non-circumvention obligations.
                </span>
              </label>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#57534E]">
                  Owner Approval Required · Revocable Anytime
                </span>
                <button
                  type="submit"
                  disabled={submittingRequest || !ownerId}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#B85D19] px-5 py-2 text-xs font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12] disabled:opacity-50"
                >
                  {submittingRequest ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <FolderLock size={14} />
                  )}
                  <span>
                    {submittingRequest
                      ? 'Submitting Request...'
                      : 'Request JV Data Room Access'}
                  </span>
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </section>
  )
})

export default JvDataRoomSection

import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  BookOpen,
  Briefcase,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Coins,
  CreditCard,
  Crosshair,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  FolderLock,
  LayoutDashboard,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Star,
  Trash2,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react'
import {
  adminDeleteUserProfile,
  adminModerateEntity,
  adminPurgeContentItem,
  adminRunListingLifecycleMaintenance,
  adminUpdateComplaintStatus,
  adminUpdateUserProfile,
  adminVerifyUserProfile,
  fetchAdminComplianceComplaints,
  fetchAdminGovernanceData,
  fetchSignedAttachmentPreviews,
  fetchVerificationSubmissionPreview,
  useAuthState,
} from '../lib/supabaseAuth'
import { useLanguageUi } from '../i18n'
import { useCurrency } from '../lib/currency'
import CurrencySwitcher from '../components/CurrencySwitcher'
import LanguageSwitcher from '../components/LanguageSwitcher'
import PriceDisplay from '../components/PriceDisplay'
import { AdminGovernanceSkeleton } from '../components/Skeletons'
import OwnerDataRoomManagerModal from '../components/OwnerDataRoomManagerModal'
import { formatServiceCategory } from '../lib/serviceCategories'
import {
  APPLICANT_VERIFICATION_PROFILES,
  extractApplicantTypeFromNotes,
  normalizeAccountVerificationStatus,
} from '../lib/accountEntitlement'
import { AccountVerificationStatusPill } from '../components/OneTimeVerificationGate'
import { formatBytesCompact } from '../lib/verificationUpload'
import AdminSubscriptionsTab, {
  type AdminBillingPaymentRow,
  type AdminBillingSubRow,
} from '../components/AdminSubscriptionsTab'
import AdminKnowledgeTab from '../components/AdminKnowledgeTab'
import {
  adminOverrideUserPlan,
  fetchAdminBillingData,
  getPlanDisplayName,
  invalidateUserEntitlementCaches,
} from '../lib/subscriptions'
import {
  fetchAdminJvDataRoomOverview,
  JV_DATA_ROOM_UPDATED_EVENT,
  updateJvDataRoomRequestDecision,
} from '../lib/jvDataRoom'
import { useMarketPrices } from '../context/MarketDataContext'
import { formatOpportunityCategory } from '../lib/opportunityCategories'
import { parseAndValidateTanzaniaCoordinates } from '../lib/tanzaniaCoordinates'
import { mergeRecordsById } from '../lib/mergeRecords'
import {
  formatListingTimelineLabel,
  getHoursUntilListingExpiry,
  getPriorityBadgeLabel,
  isListingExpired,
  isPrioritySubscriberListing,
  resolveListingDeadlineIso,
} from '../lib/listingLifecycle'
import {
  adminSyncLiveMarketBenchmarks,
  adminUpdateMineralPrice,
} from '../data/mineralPrices'
import type {
  AdminAuditLogRecord,
  AdminAccountLedgerRow,
  ComplianceComplaintRecord,
  ComplianceComplaintStatus,
  JvDataRoomRequestRecord,
  JvDataRoomRequestStatus,
  MineralPriceRecord,
  QuoteRequestRecord,
  SubmissionAttachmentMetadata,
  SubmissionAttachmentPreview,
  SubscriptionPlanId,
  SubscriptionPlanRecord,
  UserListedProject,
  UserOpportunityRecord,
  UserProfile,
  UserRole,
  UserServiceRecord,
  UserStatus,
  VerificationSubmissionPreview,
  VerificationSubmissionSummary,
} from '../types/database'

export type MasterAdminSection =
  | 'overview'
  | 'approvals'
  | 'content'
  | 'users'
  | 'services'
  | 'opportunities'
  | 'quotes_audit'
  | 'complaints'
  | 'billing'
  | 'knowledge'
  | 'minerals'

function AdminOverviewRouteComponent() {
  return <MasterAdminDashboard initialSection="overview" />
}

export const Route = createFileRoute('/admin')({
  component: AdminOverviewRouteComponent,
})

function mapInitialTab(
  section: MasterAdminSection
): 'overview' | 'users' | 'services' | 'opportunities' | 'quotes_audit' | 'complaints' | 'billing' | 'minerals' {
  if (section === 'approvals') return 'opportunities'
  if (section === 'content') return 'services'
  if (
    section === 'overview' ||
    section === 'users' ||
    section === 'services' ||
    section === 'opportunities' ||
    section === 'quotes_audit' ||
    section === 'complaints' ||
    section === 'billing' ||
    section === 'minerals'
  ) {
    return section
  }
  return 'overview'
}

function normalizeDisplayStatus(status: string, approved?: boolean): 'pending' | 'approved' | 'rejected' | 'hidden' {
  const s = String(status || '').toLowerCase()
  if (s === 'rejected') return 'rejected'
  if (s === 'hidden' || s === 'archived' || s === 'closed') return 'hidden'
  if (s === 'approved' || s === 'active' || s === 'verified' || s === 'quoted' || approved) {
    return 'approved'
  }
  return 'pending'
}

function statusPillClasses(state: 'pending' | 'approved' | 'rejected' | 'hidden'): string {
  switch (state) {
    case 'approved':
      return 'border-moss/40 bg-moss-light text-moss'
    case 'pending':
      return 'border-gold/50 bg-gold/20 text-ochre'
    case 'rejected':
      return 'border-danger/40 bg-danger/15 text-danger'
    case 'hidden':
      return 'border-ink/20 bg-ink/10 text-stone'
  }
}

type AdminListingLifecycle = 'Live' | 'Paused' | 'Closed'

function resolveAdminListingLifecycle(
  rawStatus?: string | null,
  approved?: boolean,
): AdminListingLifecycle {
  const s = String(rawStatus ?? '').trim().toLowerCase()
  if (s === 'archived' || s === 'rejected' || s === 'closed') return 'Closed'
  if (s === 'hidden' || s === 'paused' || s === 'suspended') return 'Paused'
  if (approved || s === 'active' || s === 'approved') return 'Live'
  return 'Paused'
}

function adminLifecycleSelectClasses(state: AdminListingLifecycle): string {
  switch (state) {
    case 'Live':
      return 'border-[#B7D7C4] bg-[#E7F3EC] text-[#14532D]'
    case 'Paused':
      return 'border-[#E6C57A] bg-[#FEF3C7] text-[#78350F]'
    default:
      return 'border-[#D6CEC0] bg-[#EFEAE0] text-[#57534E]'
  }
}

function dataRoomRequestPillClasses(status: JvDataRoomRequestStatus): string {
  switch (status) {
    case 'approved':
      return 'border-[#B7D7C4] bg-[#E7F3EC] text-[#14532D]'
    case 'pending':
      return 'border-[#E6C57A] bg-[#FEF3C7] text-[#78350F]'
    default:
      return 'border-[#E5B4B4] bg-[#FEE2E2] text-[#7F1D1D]'
  }
}

function auditBadgeClasses(action: string): string {
  if (
    action.includes('DELETE') ||
    action.includes('PURGE') ||
    action.includes('REJECT') ||
    action.includes('SUSPEND') ||
    action.includes('REVOKE') ||
    action.includes('UNAUTHORIZED')
  ) {
    return 'border-danger/40 bg-danger/15 text-danger'
  }
  if (
    action.includes('APPROVE') ||
    action.includes('VERIFY') ||
    action.includes('SIGNUP') ||
    action.includes('FEATURE')
  ) {
    return 'border-moss/40 bg-moss-light text-moss'
  }
  return 'border-gold/50 bg-gold/20 text-ochre'
}

/**
 * Isolated memoized FX telemetry pill so live FX ticks never re-render
 * the Admin Dashboard tabs, filters, drawers, or reviewer text inputs.
 */
const AdminLiveFxPill = memo(function AdminLiveFxPill({
  dbLatencyMs,
}: {
  dbLatencyMs: number
}) {
  const { currency, rateForSelected } = useCurrency()
  return (
    <span className="inline-flex min-h-[26px] shrink-0 items-center gap-1.5 rounded-full bg-paper/10 px-3 py-1 font-mono text-[11px] text-paper/80 tabular-nums">
      DB Latency: {dbLatencyMs}ms · {currency} ({rateForSelected.toFixed(2)})
    </span>
  )
})

export function MasterAdminDashboard({
  initialSection = 'overview',
}: {
  initialSection?: MasterAdminSection
}) {
  const navigate = useNavigate()
  const {
    session,
    isAdmin,
    loading: authLoading,
    profileLoading,
    profileError,
  } = useAuthState()
  const { lang: language, ui } = useLanguageUi()

  const [authorized, setAuthorized] = useState(false)
  const [initialLoading, setInitialLoading] = useState(true)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const refreshInFlightRef = useRef(false)
  const hasLoadedOnceRef = useRef(false)
  const loadedUserIdRef = useRef<string | null>(null)
  const prevInitialSectionRef = useRef<MasterAdminSection>(initialSection)
  const currentUserId = session?.user.id ?? null
  const [activeTab, setActiveTab] = useState<
    | 'overview'
    | 'account_verification'
    | 'listings_reports'
    | 'users'
    | 'services'
    | 'opportunities'
    | 'quotes_audit'
    | 'complaints'
    | 'billing'
    | 'knowledge'
    | 'minerals'
  >(() => mapInitialTab(initialSection))
  const [accountQueueFilter, setAccountQueueFilter] = useState<
    'paid_pending' | 'pending_review' | 'verified' | 'rejected' | 'ALL'
  >('paid_pending')
  const [oversightSearch, setOversightSearch] = useState('')
  const [oversightKind, setOversightKind] = useState<'ALL' | 'OPPORTUNITY' | 'SERVICE'>('ALL')
  const [oversightState, setOversightState] = useState<'ALL' | AdminListingLifecycle>('ALL')

  const [users, setUsers] = useState<UserProfile[]>([])
  const [verificationSubmissions, setVerificationSubmissions] = useState<
    VerificationSubmissionSummary[]
  >([])
  const [expandedSubmissionId, setExpandedSubmissionId] = useState<string | null>(null)
  const [previewCache, setPreviewCache] = useState<
    Record<string, VerificationSubmissionPreview>
  >({})
  const [loadingPreviewId, setLoadingPreviewId] = useState<string | null>(null)
  const [expandedAttachmentItemId, setExpandedAttachmentItemId] = useState<string | null>(null)
  const [attachmentPreviewCache, setAttachmentPreviewCache] = useState<
    Record<string, SubmissionAttachmentPreview[]>
  >({})
  const [loadingAttachmentItemId, setLoadingAttachmentItemId] = useState<string | null>(null)
  const [standingDraftMap, setStandingDraftMap] = useState<
    Record<string, 'verified' | 'pending_review' | 'unverified'>
  >({})
  const [userPlanDraftMap, setUserPlanDraftMap] = useState<
    Record<string, SubscriptionPlanId>
  >({})
  const [adminDataRoomRequests, setAdminDataRoomRequests] = useState<
    JvDataRoomRequestRecord[]
  >([])
  const [adminDataRoomCounts, setAdminDataRoomCounts] = useState<
    Record<string, number>
  >({})
  const [dataRoomDecisionNotes, setDataRoomDecisionNotes] = useState<
    Record<string, string>
  >({})
  const [activeAdminDataRoomModal, setActiveAdminDataRoomModal] = useState<{
    opportunityId: string
    opportunityTitle: string
  } | null>(null)
  const [services, setServices] = useState<UserServiceRecord[]>([])
  const [opportunities, setOpportunities] = useState<UserOpportunityRecord[]>([])
  const [projects, setProjects] = useState<UserListedProject[]>([])
  const [quotes, setQuotes] = useState<QuoteRequestRecord[]>([])
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogRecord[]>([])
  const [dbLatencyMs, setDbLatencyMs] = useState(0)

  // Filters & inline action inputs
  const [userSearch, setUserSearch] = useState('')
  const [userVerifFilter, setUserVerifFilter] = useState<'ALL' | 'pending' | 'verified' | 'unverified' | 'rejected' | 'suspended'>('ALL')
  const [verifNotesMap, setVerifNotesMap] = useState<Record<string, string>>({})

  const [serviceSearch, setServiceSearch] = useState('')
  const [serviceStatusFilter, setServiceStatusFilter] = useState<'ALL' | 'pending' | 'approved' | 'rejected' | 'hidden'>('ALL')

  const [oppSearch, setOppSearch] = useState('')
  const [oppKindFilter, setOppKindFilter] = useState<'ALL' | 'OPPORTUNITY' | 'PROJECT'>('ALL')
  const [oppStatusFilter, setOppStatusFilter] = useState<'ALL' | 'pending' | 'approved' | 'rejected' | 'hidden'>('ALL')

  const [quoteStatusFilter, setQuoteStatusFilter] = useState<'ALL' | 'pending' | 'approved' | 'rejected' | 'hidden'>('ALL')
  const [reasonMap, setReasonMap] = useState<Record<string, string>>({})

  const [auditSearch, setAuditSearch] = useState('')
  const [auditActionFilter, setAuditActionFilter] = useState('ALL')

  const [busyId, setBusyId] = useState<string | null>(null)
  const [runningLifecycleSweep, setRunningLifecycleSweep] = useState(false)
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error'
    message: string
  } | null>(null)
  const [complaints, setComplaints] = useState<ComplianceComplaintRecord[]>([])
  const [complaintStatusFilter, setComplaintStatusFilter] = useState<'ALL' | ComplianceComplaintStatus>('ALL')
  const [complaintNotesMap, setComplaintNotesMap] = useState<Record<string, string>>({})
  const [complaintsWarning, setComplaintsWarning] = useState<string | null>(null)
  const [billingPlans, setBillingPlans] = useState<SubscriptionPlanRecord[]>([])
  const [billingPayments, setBillingPayments] = useState<AdminBillingPaymentRow[]>([])
  const [billingSubs, setBillingSubs] = useState<AdminBillingSubRow[]>([])
  const [billingLedger, setBillingLedger] = useState<AdminAccountLedgerRow[]>([])
  const [billingWarning, setBillingWarning] = useState<string | null>(null)

  useEffect(() => {
    if (prevInitialSectionRef.current !== initialSection) {
      prevInitialSectionRef.current = initialSection
      setActiveTab(mapInitialTab(initialSection))
    }
  }, [initialSection])

  // Memoized zero-CLS governance refresh: preserves existing UI state during background refreshes
  const loadGovernanceTelemetry = useCallback(async () => {
    if (refreshInFlightRef.current) return
    refreshInFlightRef.current = true
    if (!hasLoadedOnceRef.current) {
      setInitialLoading(true)
    } else {
      setIsRefreshing(true)
    }
    try {
      const [data, complaintsRes, billingRes, dataRoomRes] = await Promise.all([
        fetchAdminGovernanceData(),
        fetchAdminComplianceComplaints(),
        fetchAdminBillingData(),
        fetchAdminJvDataRoomOverview(),
      ])
      setAuthorized(Boolean(data?.authorized))
      setUsers((prev) => mergeRecordsById(prev, data?.users ?? []))
      setVerificationSubmissions((prev) =>
        mergeRecordsById(prev, data?.verificationSubmissions ?? []),
      )
      setServices((prev) => mergeRecordsById(prev, data?.servicesList ?? []))
      setOpportunities((prev) => mergeRecordsById(prev, data?.opportunitiesList ?? []))
      setProjects((prev) => mergeRecordsById(prev, data?.projectsList ?? []))
      setQuotes((prev) => mergeRecordsById(prev, data?.quotesList ?? []))
      setAuditLogs((prev) => mergeRecordsById(prev, data?.adminAuditLogs ?? []))
      setDbLatencyMs(data?.dbLatencyMs ?? 0)
      setComplaints((prev) => mergeRecordsById(prev, complaintsRes?.complaints ?? []))
      setComplaintsWarning(complaintsRes?.error ?? null)
      setBillingPlans((prev) => mergeRecordsById(prev, billingRes?.plans ?? []))
      setBillingPayments((prev) => mergeRecordsById(prev, billingRes?.payments ?? []))
      setBillingSubs((prev) => mergeRecordsById(prev, billingRes?.subscriptions ?? []))
      setAdminDataRoomRequests(dataRoomRes.requests)
      setAdminDataRoomCounts(dataRoomRes.itemCountByOpportunity)
      setBillingLedger((prev) => {
        const next = billingRes?.accountsLedger ?? []
        if (
          prev.length === next.length &&
          prev.every((row, idx) => JSON.stringify(row) === JSON.stringify(next[idx]))
        ) {
          return prev
        }
        return next
      })
      setBillingWarning(billingRes?.error ?? null)
      hasLoadedOnceRef.current = true
      if (data.dbError) {
        setFeedback({
          type: 'error',
          message: `Supabase query warning: ${data.dbError}`,
        })
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? `Failed to load Supabase governance data: ${err.message}`
            : 'Failed to load Supabase governance data.',
      })
    } finally {
      refreshInFlightRef.current = false
      setInitialLoading(false)
      setIsRefreshing(false)
    }
  }, [])

  useEffect(() => {
    if (authLoading || (profileLoading && !hasLoadedOnceRef.current)) return
    if (!currentUserId) {
      loadedUserIdRef.current = null
      hasLoadedOnceRef.current = false
      setAuthorized(false)
      setInitialLoading(false)
      return
    }
    if (!isAdmin) {
      loadedUserIdRef.current = null
      hasLoadedOnceRef.current = false
      setAuthorized(false)
      setInitialLoading(false)
      navigate({ to: '/dashboard' })
      return
    }
    if (loadedUserIdRef.current === currentUserId) {
      return
    }
    loadedUserIdRef.current = currentUserId
    void loadGovernanceTelemetry()
  }, [authLoading, profileLoading, currentUserId, isAdmin, navigate, loadGovernanceTelemetry])

  useEffect(() => {
    const onDataRoomUpdated = () => {
      void fetchAdminJvDataRoomOverview().then((res) => {
        setAdminDataRoomRequests(res.requests)
        setAdminDataRoomCounts(res.itemCountByOpportunity)
      })
    }
    window.addEventListener(JV_DATA_ROOM_UPDATED_EVENT, onDataRoomUpdated)
    return () => {
      window.removeEventListener(JV_DATA_ROOM_UPDATED_EVENT, onDataRoomUpdated)
    }
  }, [])

  const profileMap = useMemo(() => {
    const map = new Map<string, UserProfile>()
    users.forEach((u) => map.set(u.id, u))
    return map
  }, [users])

  // KPI metrics
  const kpis = useMemo(() => {
    const verifiedUsers = users.filter((u) => u.verification_status === 'verified').length
    const pendingVerifications = users.filter((u) => u.verification_status === 'pending').length
    const pendingServices = services.filter((s) => normalizeDisplayStatus(s.status, s.approved) === 'pending').length
    const pendingOpportunities = opportunities.filter((o) => normalizeDisplayStatus(o.status, o.approved) === 'pending').length
    const pendingProjects = projects.filter((p) => normalizeDisplayStatus(p.status, p.approved) === 'pending').length
    const pendingQuotes = quotes.filter((q) => normalizeDisplayStatus(q.status, q.approved) === 'pending').length
    return {
      totalUsers: users.length,
      verifiedUsers,
      pendingVerifications,
      pendingServices,
      pendingOpportunities,
      pendingProjects,
      pendingQuotes,
    }
  }, [users, services, opportunities, projects, quotes])

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase()
    return users.filter((u) => {
      if (userVerifFilter === 'suspended' && u.status !== 'suspended') return false
      if (
        userVerifFilter !== 'ALL' &&
        userVerifFilter !== 'suspended' &&
        (u.verification_status || 'unverified') !== userVerifFilter
      ) {
        return false
      }
      if (!q) return true
      return (
        u.email.toLowerCase().includes(q) ||
        (u.full_name || '').toLowerCase().includes(q) ||
        (u.company_name || '').toLowerCase().includes(q) ||
        u.id.toLowerCase().includes(q)
      )
    })
  }, [users, userSearch, userVerifFilter])

  const filteredServices = useMemo(() => {
    const q = serviceSearch.trim().toLowerCase()
    return services.filter((s) => {
      const norm = normalizeDisplayStatus(s.status, s.approved)
      if (serviceStatusFilter !== 'ALL' && norm !== serviceStatusFilter) return false
      if (!q) return true
      const owner = profileMap.get(s.user_id)
      return (
        s.service_name.toLowerCase().includes(q) ||
        s.provider_organization.toLowerCase().includes(q) ||
        s.expertise_area.toLowerCase().includes(q) ||
        formatServiceCategory(s).toLowerCase().includes(q) ||
        (owner?.email || '').toLowerCase().includes(q)
      )
    })
  }, [services, serviceSearch, serviceStatusFilter, profileMap])

  const handleToggleItemAttachments = async (
    itemKey: string,
    attachments: SubmissionAttachmentMetadata[],
  ) => {
    if (expandedAttachmentItemId === itemKey) {
      setExpandedAttachmentItemId(null)
      return
    }
    setExpandedAttachmentItemId(itemKey)
    if (attachmentPreviewCache[itemKey] || attachments.length === 0) return
    setLoadingAttachmentItemId(itemKey)
    try {
      const res = await fetchSignedAttachmentPreviews(attachments)
      setAttachmentPreviewCache((prev) => ({
        ...prev,
        [itemKey]: res.previews,
      }))
    } finally {
      setLoadingAttachmentItemId(null)
    }
  }

  const combinedOppAndProjects = useMemo(() => {
    const q = oppSearch.trim().toLowerCase()
    const rows = [
      ...opportunities.map((o) => {
        const details =
          o.structured_details && typeof o.structured_details === 'object'
            ? (o.structured_details as Record<string, unknown>)
            : null
        const isTender =
          o.opportunity_mode === 'procurement_tender' ||
          details?.opportunityMode === 'procurement_tender'
        return {
          kind: 'OPPORTUNITY' as const,
          id: o.id,
          user_id: o.user_id,
          title: o.title,
          subtitle: `${o.organization} · ${formatOpportunityCategory(o)} · ${o.location}`,
          description: o.description,
          valueUsd: o.compensation_usd,
          status: normalizeDisplayStatus(o.status, o.approved),
          lifecycleStatus: resolveAdminListingLifecycle(o.status, o.approved),
          isProcurementTender: isTender,
          submissionDeadline: o.submission_deadline ?? null,
          approved: Boolean(o.approved),
          isFeatured: Boolean(o.is_featured),
          rejectionReason: o.rejection_reason || o.moderation_notes || null,
          referenceCode: o.reference_code,
          createdAt: o.created_at,
          structuredDetails: details,
          attachments: (Array.isArray(o.attachments) ? o.attachments : []) as SubmissionAttachmentMetadata[],
        }
      }),
      ...projects.map((p) => ({
        kind: 'PROJECT' as const,
        id: p.id,
        user_id: p.user_id,
        title: p.title,
        subtitle: `${p.mineral} · ${p.region} · ${p.licence_type} (${p.licence_reference})`,
        description: p.summary,
        valueUsd: p.investment_usd,
        status: normalizeDisplayStatus(p.status, p.approved),
        lifecycleStatus: resolveAdminListingLifecycle(p.status, p.approved),
        isProcurementTender: false,
        submissionDeadline: null as string | null,
        approved: Boolean(p.approved),
        isFeatured: Boolean(p.is_featured),
        rejectionReason: p.rejection_reason || p.moderation_notes || null,
        referenceCode: p.licence_reference,
        createdAt: p.created_at,
        structuredDetails: null as Record<string, unknown> | null,
        attachments: [] as SubmissionAttachmentMetadata[],
      })),
    ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

    return rows.filter((row) => {
      if (oppKindFilter !== 'ALL' && row.kind !== oppKindFilter) return false
      if (oppStatusFilter !== 'ALL' && row.status !== oppStatusFilter) return false
      if (!q) return true
      const owner = profileMap.get(row.user_id)
      return (
        row.title.toLowerCase().includes(q) ||
        row.subtitle.toLowerCase().includes(q) ||
        row.description.toLowerCase().includes(q) ||
        (owner?.email || '').toLowerCase().includes(q)
      )
    })
  }, [opportunities, projects, oppSearch, oppKindFilter, oppStatusFilter, profileMap])

  const filteredQuotes = useMemo(() => {
    return quotes.filter((q) => {
      if (quoteStatusFilter === 'ALL') return true
      return normalizeDisplayStatus(q.status, q.approved) === quoteStatusFilter
    })
  }, [quotes, quoteStatusFilter])

  const distinctAuditActions = useMemo(() => {
    const s = new Set<string>()
    auditLogs.forEach((l) => s.add(l.action_type))
    return Array.from(s).sort()
  }, [auditLogs])

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase()
    return (auditLogs ?? []).filter((l) => {
      if (auditActionFilter !== 'ALL' && l.action_type !== auditActionFilter) return false
      if (!q) return true
      return (
        (l.action_type || '').toLowerCase().includes(q) ||
        (l.actor_email || '').toLowerCase().includes(q) ||
        (l.target_summary || '').toLowerCase().includes(q) ||
        (l.target_table || '').toLowerCase().includes(q)
      )
    })
  }, [auditLogs, auditSearch, auditActionFilter])

  const openComplaintsCount = useMemo(
    () =>
      (complaints ?? []).filter(
        (c) => c?.status === 'open' || c?.status === 'investigating'
      ).length,
    [complaints]
  )

  const filteredComplaints = useMemo(() => {
    const list = complaints ?? []
    if (complaintStatusFilter === 'ALL') return list
    return list.filter((c) => c?.status === complaintStatusFilter)
  }, [complaints, complaintStatusFilter])

  const latestSubmissionByUser = useMemo(() => {
    const map = new Map<string, VerificationSubmissionSummary>()
    for (const sub of verificationSubmissions) {
      if (!map.has(sub.user_id)) {
        map.set(sub.user_id, sub)
      }
    }
    return map
  }, [verificationSubmissions])

  const handleToggleSubmissionPreview = useCallback(
    async (submissionId: string) => {
      if (expandedSubmissionId === submissionId) {
        setExpandedSubmissionId(null)
        return
      }
      setExpandedSubmissionId(submissionId)
      if (previewCache[submissionId]) return

      setLoadingPreviewId(submissionId)
      try {
        const res = await fetchVerificationSubmissionPreview(submissionId)
        if (res.preview) {
          setPreviewCache((prev) => ({ ...prev, [submissionId]: res.preview! }))
        } else if (res.error) {
          setFeedback({ type: 'error', message: res.error })
        }
      } finally {
        setLoadingPreviewId(null)
      }
    },
    [expandedSubmissionId, previewCache],
  )

  // Action handlers with immediate entitlement invalidation & auto-pause enforcement
  const handleVerifyUser = async (
    u: UserProfile,
    decision: 'VERIFY' | 'REJECT' | 'REVOKE' | 'PENDING',
    submissionId?: string,
  ) => {
    const previousUsers = users
    const previousSubs = verificationSubmissions
    const nextStatus =
      decision === 'VERIFY'
        ? 'verified'
        : decision === 'PENDING'
          ? 'pending'
          : decision === 'REJECT'
            ? 'rejected'
            : 'unverified'
    const nextNote = verifNotesMap[u.id]?.trim() || u.verification_notes || null

    // Optimistic row update
    setUsers((prev) =>
      prev.map((row) =>
        row.id === u.id
          ? {
              ...row,
              verification_status: nextStatus,
              verification_notes: nextNote,
              verified_at: decision === 'VERIFY' ? new Date().toISOString() : null,
            }
          : row,
      ),
    )
    if (submissionId && decision !== 'PENDING') {
      setVerificationSubmissions((prev) =>
        prev.map((sub) =>
          sub.id === submissionId
            ? {
                ...sub,
                status: decision === 'VERIFY' ? 'approved' : 'rejected',
                reviewer_notes: nextNote,
                reviewed_at: new Date().toISOString(),
              }
            : sub,
        ),
      )
    }

    setBusyId(u.id)
    try {
      const res = await adminVerifyUserProfile({
        targetUserId: u.id,
        decision,
        verificationLevel: decision === 'VERIFY' ? 'L1' : 'L0',
        notes: verifNotesMap[u.id],
        submissionId,
      })
      if (res.error) {
        setUsers(previousUsers)
        setVerificationSubmissions(previousSubs)
        setFeedback({ type: 'error', message: res.error })
        return
      }
      if (res.user) {
        setUsers((prev) => prev.map((row) => (row.id === u.id ? res.user! : row)))
      }
      invalidateUserEntitlementCaches(u.id)
      const standingLabel =
        decision === 'VERIFY'
          ? 'Verified Counterparty'
          : decision === 'PENDING'
            ? 'Verification Under Review'
            : decision === 'REJECT'
              ? 'Clarification Requested (Unverified Account)'
              : 'Unverified Account'
      setFeedback({
        type: 'success',
        message:
          decision === 'VERIFY'
            ? `${u.email} updated → ${standingLabel}. Entitlements refreshed and audit event recorded.`
            : `${u.email} updated → ${standingLabel}. Active listings auto-paused and counterparty alerts suppressed.`,
      })
      void loadGovernanceTelemetry()
    } finally {
      setBusyId(null)
    }
  }

  const handleApplyUserStanding = async (
    u: UserProfile,
    nextStanding: 'verified' | 'pending_review' | 'unverified',
    submissionId?: string,
  ) => {
    const decision =
      nextStanding === 'verified'
        ? 'VERIFY'
        : nextStanding === 'pending_review'
          ? 'PENDING'
          : 'REVOKE'
    await handleVerifyUser(u, decision, submissionId)
  }

  const handleApplyUserPlan = async (
    u: UserProfile,
    nextPlanId: SubscriptionPlanId,
  ) => {
    setBusyId(`plan:${u.id}`)
    try {
      const res = await adminOverrideUserPlan({
        targetUserId: u.id,
        planId: nextPlanId,
        durationDays: 30,
      })
      if (!res.ok) {
        setFeedback({
          type: 'error',
          message: res.error || 'Could not update member subscription tier.',
        })
        return
      }
      invalidateUserEntitlementCaches(u.id)
      setFeedback({
        type: 'success',
        message:
          nextPlanId === 'free'
            ? `${u.email} moved to Explorer — active listings auto-paused and counterparty alerts suppressed.`
            : `${u.email} updated to ${getPlanDisplayName(nextPlanId)} (30 days). Entitlements refreshed immediately.`,
      })
      await loadGovernanceTelemetry()
    } finally {
      setBusyId(null)
    }
  }

  const handleAdminDataRoomDecision = async (
    requestId: string,
    decision: 'approved' | 'declined' | 'revoked',
  ) => {
    setBusyId(`dr:${requestId}`)
    try {
      const note = dataRoomDecisionNotes[requestId]?.trim() || null
      const res = await updateJvDataRoomRequestDecision(requestId, decision, note)
      if (res.error || !res.request) {
        setFeedback({
          type: 'error',
          message: res.error || 'Could not update JV Data Room access request.',
        })
        return
      }
      setAdminDataRoomRequests((prev) =>
        prev.map((r) => (r.id === requestId ? res.request! : r)),
      )
      setFeedback({
        type: 'success',
        message: `JV Data Room request marked as ${decision}.`,
      })
    } finally {
      setBusyId(null)
    }
  }

  const handleUpdateUser = async (
    targetUserId: string,
    updates: { role?: UserRole; status?: UserStatus }
  ) => {
    setBusyId(targetUserId)
    try {
      const res = await adminUpdateUserProfile({ targetUserId, ...updates })
      if (res.error) {
        setFeedback({ type: 'error', message: res.error })
        return
      }
      setFeedback({
        type: 'success',
        message: `Updated ${res.user?.email} (${
          updates.role ? `role → ${updates.role}` : `status → ${updates.status}`
        }).`,
      })
      await loadGovernanceTelemetry()
    } finally {
      setBusyId(null)
    }
  }

  const handleDeleteUser = async (u: UserProfile) => {
    if (!window.confirm(`Permanently remove profile ${u.email}?`)) return
    setBusyId(u.id)
    try {
      const res = await adminDeleteUserProfile(u.id)
      if (res.error) {
        setFeedback({ type: 'error', message: res.error })
        return
      }
      setFeedback({ type: 'success', message: `Deleted user profile ${u.email}.` })
      await loadGovernanceTelemetry()
    } finally {
      setBusyId(null)
    }
  }

  const handleModerate = async (params: {
    id: string
    type: 'SERVICE' | 'OPPORTUNITY' | 'PROJECT' | 'QUOTE'
    action: 'APPROVE' | 'REJECT' | 'HIDE' | 'CLOSE' | 'TOGGLE_FEATURED'
    title: string
    currentFeatured?: boolean
  }) => {
    setBusyId(params.id)
    try {
      const res = await adminModerateEntity({
        id: params.id,
        type: params.type,
        action: params.action,
        reason: reasonMap[params.id],
        title: params.title,
        currentFeatured: params.currentFeatured,
      })
      if (res.error) {
        setFeedback({ type: 'error', message: res.error })
        return
      }
      const actionLabel =
        params.action === 'APPROVE'
          ? 'Live'
          : params.action === 'HIDE'
            ? 'Paused'
            : params.action === 'CLOSE'
              ? 'Closed'
              : params.action
      setFeedback({
        type: 'success',
        message: `${params.type} "${params.title}" updated → ${actionLabel}. Audit log recorded.`,
      })
      await loadGovernanceTelemetry()
    } finally {
      setBusyId(null)
    }
  }

  const handlePurge = async (
    id: string,
    type: 'SERVICE' | 'OPPORTUNITY' | 'PROJECT' | 'QUOTE',
    title: string
  ) => {
    if (!window.confirm(`Permanently delete ${type} "${title}"?`)) return
    setBusyId(id)
    try {
      const res = await adminPurgeContentItem({ id, type, title })
      if (res.error) {
        setFeedback({ type: 'error', message: res.error })
        return
      }
      setFeedback({ type: 'success', message: `Deleted ${type} "${title}".` })
      await loadGovernanceTelemetry()
    } finally {
      setBusyId(null)
    }
  }

  const handleUpdateComplaint = async (
    c: ComplianceComplaintRecord,
    nextStatus: ComplianceComplaintStatus
  ) => {
    setBusyId(c.id)
    try {
      const res = await adminUpdateComplaintStatus({
        id: c.id,
        status: nextStatus,
        resolutionNotes: complaintNotesMap[c.id] ?? c.resolution_notes ?? undefined,
        summary: `${c.category} (${c.reference_code || c.reporter_email})`,
      })
      if (res.error) {
        setFeedback({ type: 'error', message: res.error })
        return
      }
      setFeedback({
        type: 'success',
        message: `Complaint status updated to ${nextStatus.toUpperCase()}.`,
      })
      await loadGovernanceTelemetry()
    } finally {
      setBusyId(null)
    }
  }

  if (!hasLoadedOnceRef.current && (authLoading || profileLoading || initialLoading)) {
    return <AdminGovernanceSkeleton />
  }

  if (!session) {
    return (
      <div className="min-h-[100dvh] bg-paper pb-24 pt-32 text-ink">
        <div className="mx-auto max-w-xl rounded-xl border border-danger/30 bg-paper-2 p-8 text-center">
          <ShieldAlert size={40} className="mx-auto text-danger" />
          <h1 className="mt-4 font-display text-2xl font-semibold">
            401 Unauthorized — Admin Sign-In Required
          </h1>
          <p className="mt-2 text-sm text-stone">
            Sign in with a verified MineConnect administrator account to open the Governance Command Center.
          </p>
          <Link
            to="/login"
            search={{ next: '/admin', reason: 'admin_auth_required' } as unknown as undefined}
            className="btn-primary mt-6 inline-flex"
          >
            Sign In as Administrator
          </Link>
        </div>
      </div>
    )
  }

  if (!authorized || !isAdmin) {
    return (
      <div className="min-h-[100dvh] bg-paper pb-24 pt-32 text-ink">
        <div className="mx-auto max-w-xl rounded-xl border border-danger/30 bg-paper-2 p-8 text-center">
          <ShieldAlert size={40} className="mx-auto text-danger" />
          <h1 className="mt-4 font-display text-2xl font-semibold">
            403 Forbidden — Administrative Clearance Required
          </h1>
          <p className="mt-2 text-sm text-stone">
            Your account does not have administrator clearance to access this governance console.
          </p>
          {profileError && (
            <p className="mt-3 rounded border border-danger/30 bg-danger/10 px-3 py-2 font-mono text-xs text-danger">
              Profile Error: {profileError}
            </p>
          )}
          <Link to="/dashboard" className="btn-primary mt-6 inline-flex">
            Return to Member Vault
          </Link>
        </div>
      </div>
    )
  }

  const tabs = [
    {
      id: 'overview' as const,
      label: ui('Overview and Telemetry', 'Muhtasari na Takwimu', 'Resumen y Telemetría'),
      icon: LayoutDashboard,
      badge: 0,
    },
    {
      id: 'account_verification' as const,
      label: ui('Account Verification', 'Uthibitishaji wa Akaunti', 'Verificación de Cuenta'),
      icon: UserCheck,
      badge: kpis.pendingVerifications,
    },
    {
      id: 'listings_reports' as const,
      label: ui('Listings and Reports', 'Matangazo na Ripoti', 'Anuncios y Reportes'),
      icon: ShieldAlert,
      badge: openComplaintsCount,
    },
    {
      id: 'users' as const,
      label: ui('Users and Directory', 'Watumiaji na Orodha', 'Usuarios y Directorio'),
      icon: Users,
      badge: 0,
    },
    {
      id: 'billing' as const,
      label: ui('Subscriptions and Billing', 'Usajili na Malipo', 'Suscripciones y Pagos'),
      icon: CreditCard,
      badge: billingPayments.filter((p) => p.status === 'pending_verification').length,
    },
    {
      id: 'quotes_audit' as const,
      label: ui('Quotes and Audit Trail', 'Nukuu na Kumbukumbu', 'Cotizaciones y Auditoría'),
      icon: Activity,
      badge: kpis.pendingQuotes,
    },
    {
      id: 'knowledge' as const,
      label: ui('Knowledge and News Desk', 'Dawati la Maarifa na Habari', 'Conocimiento y Noticias'),
      icon: BookOpen,
      badge: 0,
    },
    {
      id: 'minerals' as const,
      label: ui('Mineral Prices', 'Bei za Madini', 'Precios de Minerales'),
      icon: Coins,
      badge: 0,
    },
  ]

  return (
    <div
      data-language={language}
      className="min-h-[100dvh] overflow-x-hidden bg-[#F3EFE6] pb-24 pt-28 text-[#1C1917]"
    >
      <div className="mx-auto w-full max-w-[1920px] space-y-6 px-4 sm:px-6 lg:px-8 xl:px-10">
        {/* Executive Command Header (Fixed Min-Heights & Tabular-Nums for Zero CLS) */}
        <header className="rounded-xl border border-ink/15 bg-ink p-6 text-paper shadow-sm lg:p-8">
          <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex min-h-[26px] shrink-0 items-center gap-1.5 rounded-full bg-moss/30 px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-gold">
                  <ShieldCheck size={14} className="shrink-0" />
                  {ui(
                    'Verify-Once Governance Console',
                    'Kituo cha Usimamizi wa Uthibitishaji',
                    'Consola de Gobernanza',
                  )}
                </span>
                <AdminLiveFxPill dbLatencyMs={dbLatencyMs} />
              </div>
              <h1 className="mt-3 font-display text-3xl font-semibold">
                {ui(
                  'MineConnect Platform Governance and Oversight',
                  'Kituo cha Udhibiti na Uhakiki cha MineConnect',
                  'Centro de Gobernanza y Supervisión MineConnect'
                )}
              </h1>
              <p className="mt-1 text-sm text-paper/75">
                {ui('Signed in as', 'Umeingia kama', 'Conectado como')}{' '}
                <span className="font-mono text-gold">{session.user.email}</span> ·{' '}
                {ui(
                  'One-time account verification, post-publication listing safety, subscription plans, and audit logs.',
                  'Uthibitishaji wa akaunti mara moja, usalama wa matangazo, mipango ya usajili na kumbukumbu za ukaguzi.',
                  'Verificación única de cuenta, seguridad de anuncios, suscripciones y registros de auditoría.',
                )}
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2.5">
              <div className="min-h-[36px] shrink-0">
                <CurrencySwitcher dark />
              </div>
              <div className="min-h-[36px] shrink-0">
                <LanguageSwitcher dark />
              </div>
              <button
                type="button"
                disabled={isRefreshing}
                onClick={() => void loadGovernanceTelemetry()}
                className="inline-flex min-h-[36px] min-w-[152px] shrink-0 items-center justify-center gap-2 rounded-md border border-gold/40 bg-ochre/20 px-4 py-2 text-xs font-semibold uppercase tracking-wider text-gold transition-colors hover:bg-ochre/30 disabled:opacity-70"
              >
                <RefreshCw size={14} className={`shrink-0 ${isRefreshing ? 'animate-spin' : ''}`} />
                <span className="whitespace-nowrap">
                  {isRefreshing
                    ? ui('Syncing DB...', 'Inasawazisha...', 'Sincronizando...')
                    : ui('Refresh Live DB', 'Onyesha Upya DB', 'Actualizar DB')}
                </span>
              </button>
            </div>
          </div>

          {/* Governance Tabs — Natural Edge-Peeking Horizontal Scroll on Mobile + Unified Active Style */}
          <nav
            role="tablist"
            className="mt-6 flex flex-nowrap gap-2 overflow-x-auto border-t border-paper/10 pb-1 pt-5 sm:flex-wrap sm:overflow-visible sm:pb-0"
            aria-label="Admin sections"
          >
            {tabs.map((tab) => {
              const Icon = tab.icon
              const active = activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex min-h-[44px] sm:min-h-[38px] shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border px-3.5 py-2 text-xs transition-colors ${
                    active
                      ? 'border-gold bg-gold font-bold text-ink shadow-sm ring-1 ring-gold/60'
                      : 'border-paper/15 bg-paper/5 font-medium text-paper/80 hover:bg-paper/15 hover:text-paper'
                  }`}
                >
                  <Icon size={14} className="shrink-0" />
                  <span>{tab.label}</span>
                  {tab.badge > 0 && (
                    <span
                      className={`inline-flex min-w-[20px] shrink-0 items-center justify-center rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                        active ? 'bg-ink text-gold' : 'bg-ochre text-paper'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </header>

        {/* Feedback / Toast Banner */}
        {feedback && (
          <div
            role="status"
            className={`flex items-center justify-between gap-4 rounded-xl border px-4 py-3 text-xs font-medium ${
              feedback.type === 'success'
                ? 'border-moss/40 bg-moss-light text-moss'
                : 'border-danger/40 bg-danger/10 text-danger'
            }`}
          >
            <span>{feedback.message}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="font-mono text-[11px] underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* TAB 1: OVERVIEW & LIVE TELEMETRY */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
              {[
                { label: ui('Total Users', 'Jumla ya Watumiaji', 'Total Usuarios'), value: kpis.totalUsers, tab: 'users' as const, accent: 'text-ink' },
                { label: ui('Verified Users', 'Waliothibitishwa', 'Verificados'), value: kpis.verifiedUsers, tab: 'users' as const, accent: 'text-moss' },
                { label: ui('Pending Verifications', 'Zinasubiri Uhakiki', 'Verif. Pendientes'), value: kpis.pendingVerifications, tab: 'users' as const, accent: 'text-ochre' },
                { label: ui('Pending Services', 'Huduma Zinasubiri', 'Servicios Pend.'), value: kpis.pendingServices, tab: 'services' as const, accent: 'text-ochre' },
                {
                  label: ui('Pending Opps and Projects', 'Fursa Zinasubiri', 'Oport. Pendientes'),
                  value: kpis.pendingOpportunities + kpis.pendingProjects,
                  tab: 'opportunities' as const,
                  accent: 'text-ochre',
                },
                { label: ui('Pending Quotes', 'Nukuu Zinasubiri', 'Cotiz. Pendientes'), value: kpis.pendingQuotes, tab: 'quotes_audit' as const, accent: 'text-ochre' },
              ].map((card) => (
                <button
                  key={card.label}
                  type="button"
                  onClick={() => setActiveTab(card.tab)}
                  className="flex min-h-[104px] flex-col justify-between rounded-xl border border-ink/15 bg-[#FCFBF8] p-4 text-left shadow-xs transition-colors duration-150 hover:border-ochre/50"
                >
                  <div className="font-mono text-[10px] uppercase tracking-wider text-stone">
                    {card.label}
                  </div>
                  <div className={`mt-2 font-display text-3xl font-semibold tabular-nums ${card.accent}`}>
                    {card.value}
                  </div>
                </button>
              ))}
            </div>

            {/* Live 24/7 Account Certification and Active Deadline Monitor */}
            {(() => {
              const allTrackedListings = [
                ...opportunities.map((o) => ({
                  id: o.id,
                  kind: 'Opportunity' as const,
                  title: o.title,
                  issuer: o.organization,
                  referenceCode: o.reference_code,
                  deadlineIso: resolveListingDeadlineIso(o),
                  timeline: formatListingTimelineLabel(o),
                  hoursLeft: getHoursUntilListingExpiry(o),
                  expired: isListingExpired(o),
                  isPriority: isPrioritySubscriberListing(o),
                  priorityBadge: getPriorityBadgeLabel(o),
                  expiryNotifiedAt: o.expiry_notified_at ?? null,
                  live: normalizeDisplayStatus(o.status, o.approved) === 'approved',
                })),
                ...services.map((s) => ({
                  id: s.id,
                  kind: 'Service' as const,
                  title: s.service_name,
                  issuer: s.provider_organization,
                  referenceCode: s.reference_code,
                  deadlineIso: resolveListingDeadlineIso(s),
                  timeline: formatListingTimelineLabel(s),
                  hoursLeft: getHoursUntilListingExpiry(s),
                  expired: isListingExpired(s),
                  isPriority: isPrioritySubscriberListing(s),
                  priorityBadge: getPriorityBadgeLabel(s),
                  expiryNotifiedAt: s.expiry_notified_at ?? null,
                  live: normalizeDisplayStatus(s.status, s.approved) === 'approved',
                })),
              ]
              const liveTracked = allTrackedListings.filter((item) => item.live)
              const priorityLiveCount = liveTracked.filter((i) => i.isPriority && !i.expired).length
              const ongoingLiveCount = liveTracked.filter((i) => !i.deadlineIso).length
              const expiring24h = liveTracked.filter(
                (i) => i.hoursLeft !== null && i.hoursLeft > 0 && i.hoursLeft <= 24,
              )
              const overdueCount = allTrackedListings.filter((i) => i.expired).length
              const upcomingTimed = liveTracked
                .filter((i) => i.deadlineIso !== null)
                .sort((a, b) => (a.deadlineIso || '').localeCompare(b.deadlineIso || ''))
                .slice(0, 8)

              return (
                <section className="rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6 shadow-xs">
                  <div className="flex flex-col justify-between gap-4 border-b border-[#E6DFD3] pb-4 lg:flex-row lg:items-center">
                    <div className="min-w-0">
                      <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#B85D19]">
                        <Clock size={13} className="shrink-0" />
                        24/7 Account Certification and Active Deadline Monitor
                      </span>
                      <h2 className="mt-1 font-display text-2xl font-medium text-[#1C1917]">
                        Verify-Once Certification Queue and Auto-Expiry Telemetry
                      </h2>
                      <p className="mt-1 text-xs leading-relaxed text-[#57534E]">
                        Monitors one-time account certifications, automatic Institutional and Operator Pro priority listings, 24-hour pre-expiry extension alerts, and scheduled permanent removal of expired posts (`pg_cron` every 15 minutes).
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveTab('account_verification')}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-2 text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19]"
                      >
                        <UserCheck size={14} className="text-[#B85D19]" />
                        <span>Account Certifications ({kpis.pendingVerifications})</span>
                      </button>
                      <button
                        type="button"
                        disabled={runningLifecycleSweep}
                        onClick={async () => {
                          setRunningLifecycleSweep(true)
                          try {
                            const res = await adminRunListingLifecycleMaintenance()
                            if (!res.ok) {
                              setFeedback({
                                type: 'error',
                                message: res.error || 'Lifecycle maintenance sweep failed.',
                              })
                            } else {
                              setFeedback({
                                type: 'success',
                                message: `24/7 Deadline Sweep complete: ${res.opportunitiesNotified + res.servicesNotified} pre-expiry notice(s) dispatched, ${res.opportunitiesDeleted + res.servicesDeleted} expired listing(s) permanently removed.`,
                              })
                              await loadGovernanceTelemetry()
                            }
                          } finally {
                            setRunningLifecycleSweep(false)
                          }
                        }}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#B85D19] px-4 py-2 text-xs font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12] disabled:opacity-50"
                      >
                        <RefreshCw size={13} className={runningLifecycleSweep ? 'animate-spin' : ''} />
                        <span>
                          {runningLifecycleSweep
                            ? 'Running Maintenance Sweep...'
                            : 'Run Expiry Notices and Purge Now'}
                        </span>
                      </button>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                    {[
                      {
                        label: 'Pending Account Certs',
                        value: kpis.pendingVerifications,
                        accent: 'text-[#B85D19]',
                      },
                      {
                        label: 'Priority Subscriber Posts',
                        value: priorityLiveCount,
                        accent: 'text-[#14532D]',
                      },
                      {
                        label: 'Ongoing / Open-Ended',
                        value: ongoingLiveCount,
                        accent: 'text-[#1C1917]',
                      },
                      {
                        label: 'Expiring Within 24h',
                        value: expiring24h.length,
                        accent: expiring24h.length > 0 ? 'text-[#B85D19]' : 'text-[#57534E]',
                      },
                      {
                        label: 'Due for Auto-Deletion',
                        value: overdueCount,
                        accent: overdueCount > 0 ? 'text-danger' : 'text-[#14532D]',
                      },
                    ].map((stat) => (
                      <div
                        key={stat.label}
                        className="rounded-xl border border-[#DDD4C4] bg-white p-3.5"
                      >
                        <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]">
                          {stat.label}
                        </p>
                        <p className={`mt-1.5 font-display text-2xl font-semibold tabular-nums ${stat.accent}`}>
                          {stat.value}
                        </p>
                      </div>
                    ))}
                  </div>

                  {upcomingTimed.length > 0 && (
                    <div className="mt-4 overflow-x-auto rounded-xl border border-[#E6DFD3] bg-white">
                      <table className="w-full min-w-[640px] text-left text-xs">
                        <thead className="border-b border-[#E6DFD3] bg-[#F3EFE6]/70 font-mono text-[10px] uppercase tracking-wider text-[#57534E]">
                          <tr>
                            <th className="px-4 py-2.5">Listing</th>
                            <th className="px-4 py-2.5">Tier Priority</th>
                            <th className="px-4 py-2.5">Closing Deadline</th>
                            <th className="px-4 py-2.5">Pre-Expiry Alert</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EFEAE0]">
                          {upcomingTimed.map((item) => (
                            <tr key={`${item.kind}-${item.id}`} className="hover:bg-[#FAF8F5]">
                              <td className="px-4 py-2.5">
                                <span className="font-semibold text-[#1C1917]">{item.title}</span>
                                <span className="mt-0.5 block font-mono text-[10px] text-[#57534E]">
                                  {item.kind} · {item.issuer} · {item.referenceCode}
                                </span>
                              </td>
                              <td className="px-4 py-2.5">
                                {item.priorityBadge ? (
                                  <span className="inline-flex rounded-full border border-[#B85D19]/35 bg-[#FDF6EE] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#9A470E]">
                                    {item.priorityBadge}
                                  </span>
                                ) : (
                                  <span className="font-mono text-[10px] text-[#57534E]">Standard Certified</span>
                                )}
                              </td>
                              <td className="px-4 py-2.5 font-mono tabular-nums text-[#1C1917]">
                                {item.timeline.fullLabel}
                              </td>
                              <td className="px-4 py-2.5">
                                {item.expired ? (
                                  <span className="rounded-full border border-danger/40 bg-danger/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-danger">
                                    Queued for Deletion
                                  </span>
                                ) : item.expiryNotifiedAt ? (
                                  <span className="rounded-full border border-[#B7D7C4] bg-[#E7F3EC] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#14532D]">
                                    24h Notice Sent
                                  </span>
                                ) : (
                                  <span className="font-mono text-[10px] text-[#57534E]">
                                    Monitoring
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )
            })()}

            {/* Live Recent Platform Activity Feed */}
            <section className="rounded-2xl border border-ink/12 bg-white/80 p-6">
              <div className="flex items-center justify-between border-b border-ink/10 pb-4">
                <div>
                  <h2 className="font-display text-xl font-semibold">
                    Live Platform Activity Feed (`public.admin_audit_logs`)
                  </h2>
                  <p className="text-xs text-stone">
                    Real-time immutable stream of sign-ups, uploads, user verifications, and admin decisions.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('quotes_audit')}
                  className="font-mono text-xs font-semibold text-ochre hover:underline"
                >
                  Open Full Audit Ledger →
                </button>
              </div>

              {auditLogs.length === 0 ? (
                <p className="py-10 text-center text-sm text-stone">
                  No activity recorded yet. New sign-ups, submissions, and admin actions appear here immediately.
                </p>
              ) : (
                <div className="mt-4 divide-y divide-ink/8">
                  {auditLogs.slice(0, 12).map((log) => (
                    <div key={log.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${auditBadgeClasses(log.action_type)}`}>
                          {log.action_type}
                        </span>
                        <span className="font-semibold text-ink">{log.target_summary || log.target_table}</span>
                        <span className="font-mono text-[11px] text-stone">
                          by {log.actor_email || log.actor_id?.slice(0, 8) || 'system'}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-stone">
                        {new Date(log.created_at).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB: ONE-TIME ACCOUNT VERIFICATION ASSESSMENT QUEUE */}
        {activeTab === 'account_verification' && (() => {
          const planByUserId = new Map<string, { label: string; isPaid: boolean }>()
          for (const sub of billingSubs) {
            const isPaid =
              sub.status === 'active' &&
              (sub.plan_id === 'pro' || sub.plan_id === 'enterprise')
            planByUserId.set(sub.user_id, {
              label:
                sub.plan_id === 'enterprise'
                  ? 'Institutional / JV Desk'
                  : sub.plan_id === 'pro'
                    ? 'Operator Pro'
                    : 'Explorer',
              isPaid,
            })
          }
          for (const row of billingLedger) {
            if (!planByUserId.has(row.user_id)) {
              const isPaid =
                row.account_state === 'active' &&
                (row.plan_id === 'pro' || row.plan_id === 'enterprise')
              planByUserId.set(row.user_id, {
                label:
                  row.plan_id === 'enterprise'
                    ? 'Institutional / JV Desk'
                    : row.plan_id === 'pro'
                      ? 'Operator Pro'
                      : 'Explorer',
                isPaid,
              })
            }
          }

          const queueApplicants = users.filter((u) => {
            const normStatus = normalizeAccountVerificationStatus(
              u.verification_status,
              undefined,
              u.role === 'admin',
            )
            const planInfo = planByUserId.get(u.id) ?? { label: 'Explorer', isPaid: false }
            const hasSub = latestSubmissionByUser.has(u.id)
            if (accountQueueFilter === 'paid_pending') {
              return normStatus === 'pending_review' && planInfo.isPaid
            }
            if (accountQueueFilter === 'ALL') return hasSub || normStatus !== 'unverified'
            return normStatus === accountQueueFilter
          })

          return (
            <section className="space-y-5 rounded-2xl border border-[#E4DDD0] bg-[#FAF8F5] p-6">
              <div className="flex flex-col justify-between gap-4 border-b border-[#EAE4DA] pb-4 md:flex-row md:items-end">
                <div>
                  <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#B85D19]">
                    Verify-Once, Publish-Freely Assessment Desk
                  </span>
                  <h2 className="mt-1 font-display text-2xl font-medium text-[#1C1917] tabular-nums">
                    Account Verification Queue ({queueApplicants.length})
                  </h2>
                  <p className="mt-1 text-xs text-[#57534E]">
                    Prioritizes paid subscribers (Operator Pro and Institutional / JV Desk) awaiting one-time credibility verification to unlock immediate publishing.
                  </p>
                </div>

                <div
                  className="flex flex-wrap items-center gap-1.5"
                  role="group"
                  aria-label="Filter account verification queue"
                >
                  {(
                    [
                      ['paid_pending', 'Paid Pending Review'],
                      ['pending_review', 'All Pending'],
                      ['verified', 'Verified Counterparties'],
                      ['rejected', 'Clarification Requested'],
                      ['ALL', 'All Applicants'],
                    ] as const
                  ).map(([val, label]) => {
                    const active = accountQueueFilter === val
                    return (
                      <button
                        key={val}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setAccountQueueFilter(val)}
                        className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                          active
                            ? 'border-[#B85D19] bg-[#B85D19] text-[#FAF8F5]'
                            : 'border-[#DDD4C4] bg-white text-[#57534E] hover:border-[#B85D19] hover:text-[#1C1917]'
                        }`}
                      >
                        {label}
                      </button>
                    )
                  })}
                </div>
              </div>

              {queueApplicants.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#D6CEC0] bg-[#F3EFE6]/60 px-6 py-14 text-center">
                  <ShieldCheck size={28} className="mx-auto text-[#B85D19]" />
                  <p className="mt-2 font-display text-xl text-[#1C1917]">
                    No accounts in this verification view
                  </p>
                  <p className="mt-1 text-xs text-[#57534E]">
                    Switch filters above to inspect all pending requests, verified counterparties, or prior submissions.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {queueApplicants.map((u) => {
                    const latestSub = latestSubmissionByUser.get(u.id)
                    const normStatus = normalizeAccountVerificationStatus(
                      u.verification_status,
                      undefined,
                      u.role === 'admin',
                    )
                    const previewData = latestSub ? previewCache[latestSub.id] : undefined
                    const docSlotKeys = (latestSub?.documents ?? []).map((d) => d.slotKey)
                    const inferredApplicantType =
                      previewData?.notes
                        ? extractApplicantTypeFromNotes(previewData.notes).applicantType
                        : docSlotKeys.some((k) => k.startsWith('individual_'))
                          ? 'individual'
                          : docSlotKeys.some((k) => k.startsWith('operator_'))
                            ? 'mine_operator'
                            : 'company'
                    const cleanApplicantNotes = previewData?.notes
                      ? extractApplicantTypeFromNotes(previewData.notes).cleanNotes
                      : ''
                    const applicantProfile =
                      APPLICANT_VERIFICATION_PROFILES[inferredApplicantType]
                    const activePlanLabel = planByUserId.get(u.id)?.label || 'Explorer'
                    const isPreviewOpen =
                      Boolean(latestSub) && expandedSubmissionId === latestSub?.id
                    const docCount =
                      Array.isArray(latestSub?.documents) && latestSub.documents.length > 0
                        ? latestSub.documents.length
                        : latestSub?.document_name
                          ? 1
                          : 0

                    return (
                      <article
                        key={u.id}
                        className="rounded-xl border border-[#DDD4C4] bg-white p-5 shadow-2xs"
                      >
                        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
                          <div className="min-w-0 flex-1 space-y-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <AccountVerificationStatusPill status={normStatus} />
                              <span className="rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-[#1C1917]">
                                Plan: {activePlanLabel}
                              </span>
                              <span className="rounded-full border border-[#B85D19]/30 bg-[#FBF7F0] px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-[#B85D19]">
                                {applicantProfile.label}
                              </span>
                            </div>

                            <div>
                              <h3 className="font-display text-xl font-medium text-[#1C1917]">
                                {latestSub?.company_name || u.company_name || u.full_name || u.email}
                              </h3>
                              <p className="font-mono text-xs text-[#57534E]">
                                {u.full_name || 'Member'} · {u.email}
                                {(latestSub?.phone || u.phone) &&
                                  ` · ${latestSub?.phone || u.phone}`}
                              </p>
                            </div>

                            {latestSub?.licence_reference && (
                              <p className="font-mono text-xs text-[#1C1917]">
                                Registration / Licence Ref:{' '}
                                <strong className="text-[#B85D19]">
                                  {latestSub.licence_reference}
                                </strong>
                              </p>
                            )}

                            {cleanApplicantNotes && (
                              <p className="rounded-lg border border-[#EAE4DA] bg-[#FAF8F5] px-3 py-2 text-xs text-[#3F3F46]">
                                Applicant Note: {cleanApplicantNotes}
                              </p>
                            )}

                            {latestSub && (
                              <div className="pt-1">
                                <button
                                  type="button"
                                  onClick={() => void handleToggleSubmissionPreview(latestSub.id)}
                                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#DDD4C4] bg-[#FAF8F5] px-3 py-1.5 font-mono text-[11px] font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19]"
                                >
                                  <FileText size={13} />
                                  {isPreviewOpen
                                    ? 'Hide Uploaded Documents'
                                    : `Inspect Credibility Documents (${docCount})`}
                                </button>

                                {isPreviewOpen && (
                                  <div className="mt-3 rounded-xl border border-[#E4DDD0] bg-[#FAF8F5] p-3.5 text-xs">
                                    {loadingPreviewId === latestSub.id ? (
                                      <p className="font-mono text-[#57534E]">
                                        Generating signed document previews...
                                      </p>
                                    ) : previewData?.documents && previewData.documents.length > 0 ? (
                                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                                        {previewData.documents.map((doc, idx) => (
                                          <div
                                            key={`${doc.slotKey}-${idx}`}
                                            className="rounded-lg border border-[#DDD4C4] bg-white p-3"
                                          >
                                            <p className="font-semibold text-[#1C1917]">
                                              {doc.label}
                                            </p>
                                            <p className="mt-0.5 truncate font-mono text-[10.5px] text-[#57534E]">
                                              {doc.fileName}
                                            </p>
                                            {doc.signedUrl ? (
                                              <a
                                                href={doc.signedUrl}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="mt-2 inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#B85D19] hover:underline"
                                              >
                                                <ExternalLink size={12} /> Open Document
                                              </a>
                                            ) : (
                                              <span className="mt-2 block font-mono text-[10.5px] text-danger">
                                                Signed preview unavailable
                                              </span>
                                            )}
                                          </div>
                                        ))}
                                      </div>
                                    ) : previewData?.signedUrl ? (
                                      <a
                                        href={previewData.signedUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[#B85D19] hover:underline"
                                      >
                                        <ExternalLink size={13} /> Open{' '}
                                        {previewData.document_name || 'Uploaded Document'}
                                      </a>
                                    ) : (
                                      <p className="text-[#57534E]">
                                        No binary documents attached to this submission.
                                      </p>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Assessment Controls */}
                          <div className="flex w-full flex-col gap-2.5 lg:w-80 lg:shrink-0">
                            <input
                              type="text"
                              placeholder="Reviewer note or clarification request..."
                              value={verifNotesMap[u.id] ?? ''}
                              onChange={(e) =>
                                setVerifNotesMap((prev) => ({
                                  ...prev,
                                  [u.id]: e.target.value,
                                }))
                              }
                              className="min-h-[38px] w-full rounded-lg border border-[#DDD4C4] bg-[#FAF8F5] px-3 py-1.5 text-xs text-[#1C1917] placeholder-[#8C857B] focus:border-[#B85D19] focus:bg-white focus:outline-none"
                            />

                            <div className="flex flex-wrap gap-2">
                              {normStatus !== 'verified' ? (
                                <button
                                  type="button"
                                  disabled={busyId === u.id}
                                  onClick={() =>
                                    void handleVerifyUser(u, 'VERIFY', latestSub?.id)
                                  }
                                  className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#B85D19] px-3.5 py-2 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12] disabled:opacity-50"
                                >
                                  <CheckCircle2 size={14} />
                                  Approve Verified Counterparty
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busyId === u.id}
                                  onClick={() =>
                                    void handleVerifyUser(u, 'REVOKE', latestSub?.id)
                                  }
                                  className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#E5B4B4] bg-[#FEE2E2] px-3.5 py-2 text-xs font-semibold text-[#7F1D1D] transition hover:bg-[#FECACA] disabled:opacity-50"
                                >
                                  <ShieldOff size={14} />
                                  Revoke and Auto-Pause
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={busyId === u.id}
                                onClick={() =>
                                  void handleVerifyUser(u, 'REJECT', latestSub?.id)
                                }
                                className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#E5B4B4] bg-[#FEE2E2]/70 px-3.5 py-2 text-xs font-semibold text-[#7F1D1D] transition hover:bg-[#FEE2E2] disabled:opacity-50"
                              >
                                <XCircle size={14} />
                                Request Clarification
                              </button>
                            </div>
                          </div>
                        </div>
                      </article>
                    )
                  })}
                </div>
              )}
            </section>
          )
        })()}

        {/* TAB: POST-PUBLICATION LISTINGS & REPORTS OVERSIGHT */}
        {activeTab === 'listings_reports' && (() => {
          const planMetaByUser = new Map<
            string,
            { planName: string; maxListings: number }
          >()
          for (const sub of billingSubs) {
            const isPaid =
              sub.status === 'active' &&
              (sub.plan_id === 'pro' || sub.plan_id === 'enterprise')
            planMetaByUser.set(sub.user_id, {
              planName:
                isPaid && sub.plan_id === 'enterprise'
                  ? 'Institutional / JV Desk'
                  : isPaid && sub.plan_id === 'pro'
                    ? 'Operator Pro'
                    : 'Explorer',
              maxListings:
                isPaid && sub.plan_id === 'enterprise'
                  ? -1
                  : isPaid && sub.plan_id === 'pro'
                    ? 3
                    : 0,
            })
          }
          for (const row of billingLedger) {
            if (!planMetaByUser.has(row.user_id)) {
              const isPaid =
                row.account_state === 'active' &&
                (row.plan_id === 'pro' || row.plan_id === 'enterprise')
              planMetaByUser.set(row.user_id, {
                planName:
                  isPaid && row.plan_id === 'enterprise'
                    ? 'Institutional / JV Desk'
                    : isPaid && row.plan_id === 'pro'
                      ? 'Operator Pro'
                      : 'Explorer',
                maxListings:
                  isPaid && row.plan_id === 'enterprise'
                    ? -1
                    : isPaid && row.plan_id === 'pro'
                      ? 3
                      : 0,
              })
            }
          }

          const activeCountByUser = new Map<string, number>()
          for (const o of opportunities) {
            if (normalizeDisplayStatus(o.status, o.approved) === 'approved') {
              activeCountByUser.set(o.user_id, (activeCountByUser.get(o.user_id) ?? 0) + 1)
            }
          }
          for (const s of services) {
            if (normalizeDisplayStatus(s.status, s.approved) === 'approved') {
              activeCountByUser.set(s.user_id, (activeCountByUser.get(s.user_id) ?? 0) + 1)
            }
          }

          type OversightItem = {
            id: string
            kind: 'OPPORTUNITY' | 'SERVICE'
            userId: string
            title: string
            issuer: string
            categoryLabel: string
            referenceCode: string
            locationLabel: string
            gisPrecision: 'Exact GPS' | 'District-level'
            lifecycle: AdminListingLifecycle
            isProcurementTender: boolean
            submissionDeadline: string | null
            createdAt: string
          }

          const allItems: OversightItem[] = [
            ...opportunities.map((o) => {
              const details =
                o.structured_details && typeof o.structured_details === 'object'
                  ? (o.structured_details as Record<string, unknown>)
                  : null
              const hasNumericGps =
                typeof details?.latitude === 'number' &&
                typeof details?.longitude === 'number'
              const hasParsedGps =
                typeof details?.coordinates === 'string' &&
                parseAndValidateTanzaniaCoordinates(details.coordinates).ok
              const isTender =
                o.opportunity_mode === 'procurement_tender' ||
                details?.opportunityMode === 'procurement_tender'
              return {
                id: o.id,
                kind: 'OPPORTUNITY' as const,
                userId: o.user_id,
                title: o.title,
                issuer: o.organization,
                categoryLabel: formatOpportunityCategory(o),
                referenceCode: o.reference_code,
                locationLabel: o.location,
                gisPrecision:
                  hasNumericGps || hasParsedGps
                    ? ('Exact GPS' as const)
                    : ('District-level' as const),
                lifecycle: resolveAdminListingLifecycle(o.status, o.approved),
                isProcurementTender: isTender,
                submissionDeadline: o.submission_deadline ?? null,
                createdAt: o.created_at,
              }
            }),
            ...services.map((s) => {
              return {
                id: s.id,
                kind: 'SERVICE' as const,
                userId: s.user_id,
                title: s.service_name,
                issuer: s.provider_organization,
                categoryLabel: formatServiceCategory(s),
                referenceCode: s.reference_code,
                locationLabel: s.regional_coverage,
                gisPrecision: 'District-level' as const,
                lifecycle: resolveAdminListingLifecycle(s.status, s.approved),
                isProcurementTender: false,
                submissionDeadline: null,
                createdAt: s.created_at,
              }
            }),
          ].sort((a, b) => b.createdAt.localeCompare(a.createdAt))

          const q = oversightSearch.trim().toLowerCase()
          const filteredOversight = allItems.filter((item) => {
            if (oversightKind !== 'ALL' && item.kind !== oversightKind) return false
            if (oversightState !== 'ALL' && item.lifecycle !== oversightState) return false
            if (!q) return true
            const owner = profileMap.get(item.userId)
            return (
              item.title.toLowerCase().includes(q) ||
              item.issuer.toLowerCase().includes(q) ||
              item.categoryLabel.toLowerCase().includes(q) ||
              item.locationLabel.toLowerCase().includes(q) ||
              item.referenceCode.toLowerCase().includes(q) ||
              (owner?.email || '').toLowerCase().includes(q)
            )
          })

          return (
            <div className="space-y-6">
              {/* Post-Publication Live Listings Oversight */}
              <section className="space-y-5 rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6">
                <div className="flex flex-col justify-between gap-4 border-b border-[#E6DFD3] pb-4 lg:flex-row lg:items-end">
                  <div>
                    <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#B85D19]">
                      Post-Publication Governance and Safety
                    </span>
                    <h2 className="mt-1 font-display text-2xl font-medium text-[#1C1917] tabular-nums">
                      Listings, Reverse Tenders and JV Data Room Oversight ({filteredOversight.length})
                    </h2>
                    <p className="mt-1 text-xs text-[#57534E]">
                      Monitor Asset / JV / Offtake listings and Procurement / Subcontract Tenders, set Live / Paused / Closed states, inspect Institutional JV Data Room files, or revoke verification to auto-pause immediately.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-full sm:w-56">
                      <Search
                        size={14}
                        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#57534E]"
                      />
                      <input
                        type="search"
                        value={oversightSearch}
                        onChange={(e) => setOversightSearch(e.target.value)}
                        placeholder="Search title, issuer, ref, region..."
                        className="h-9 w-full rounded-lg border border-[#DDD4C4] bg-white pl-8 pr-3 text-xs text-[#1C1917] outline-none focus:border-[#B85D19]"
                      />
                    </div>
                    <select
                      aria-label="Filter oversight by listing type"
                      value={oversightKind}
                      onChange={(e) =>
                        setOversightKind(e.target.value as 'ALL' | 'OPPORTUNITY' | 'SERVICE')
                      }
                      className="h-9 rounded-lg border border-[#DDD4C4] bg-white px-2.5 text-xs text-[#1C1917]"
                    >
                      <option value="ALL">Opportunities and Services</option>
                      <option value="OPPORTUNITY">Opportunities Only</option>
                      <option value="SERVICE">Services Only</option>
                    </select>
                    <select
                      aria-label="Filter oversight by listing state"
                      value={oversightState}
                      onChange={(e) =>
                        setOversightState(e.target.value as 'ALL' | AdminListingLifecycle)
                      }
                      className="h-9 rounded-lg border border-[#DDD4C4] bg-white px-2.5 text-xs text-[#1C1917]"
                    >
                      <option value="ALL">All States</option>
                      <option value="Live">Live</option>
                      <option value="Paused">Paused</option>
                      <option value="Closed">Closed</option>
                    </select>
                  </div>
                </div>

                {filteredOversight.length === 0 ? (
                  <p className="py-12 text-center text-sm text-[#57534E]">
                    No published opportunities or services match this filter.
                  </p>
                ) : (
                  <div className="space-y-3.5">
                    {filteredOversight.map((item) => {
                      const owner = profileMap.get(item.userId)
                      const issuerStatus = normalizeAccountVerificationStatus(
                        owner?.verification_status,
                        undefined,
                        owner?.role === 'admin',
                      )
                      const planMeta = planMetaByUser.get(item.userId) ?? {
                        planName: 'Explorer',
                        maxListings: 0,
                      }
                      const usedCount = activeCountByUser.get(item.userId) ?? 0
                      const quotaLabel =
                        planMeta.maxListings < 0
                          ? `${planMeta.planName} · ${usedCount} / Unlimited`
                          : `${planMeta.planName} · ${usedCount} / ${planMeta.maxListings} active`
                      const isExpiredTender = Boolean(
                        item.isProcurementTender &&
                          item.submissionDeadline &&
                          Date.parse(item.submissionDeadline) <= Date.now(),
                      )
                      const dataRoomCount =
                        item.kind === 'OPPORTUNITY'
                          ? (adminDataRoomCounts[item.id] ?? 0)
                          : 0

                      return (
                        <article
                          key={`${item.kind}-${item.id}`}
                          className="rounded-xl border border-[#DDD4C4] bg-white p-5 shadow-2xs"
                        >
                          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
                            <div className="min-w-0 flex-1 space-y-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${adminLifecycleSelectClasses(item.lifecycle)}`}
                                >
                                  {item.lifecycle}
                                </span>
                                {item.kind === 'OPPORTUNITY' && (
                                  <span
                                    className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                                      item.isProcurementTender
                                        ? 'border-[#B85D19]/40 bg-[#FDF6EE] text-[#9A470E]'
                                        : 'border-[#DDD4C4] bg-[#F3EFE6] text-[#1C1917]'
                                    }`}
                                  >
                                    {item.isProcurementTender
                                      ? 'Procurement / Subcontract Tender'
                                      : 'Asset / JV / Offtake'}
                                  </span>
                                )}
                                <span className="rounded bg-[#1C1917] px-2 py-0.5 font-mono text-[10px] font-semibold text-gold">
                                  {item.kind} · {item.referenceCode}
                                </span>
                                <span className="font-mono text-[11px] font-semibold text-[#B85D19]">
                                  {item.categoryLabel}
                                </span>
                                <AccountVerificationStatusPill status={issuerStatus} />
                              </div>

                              <h3 className="font-display text-lg font-medium text-[#1C1917]">
                                {item.title}
                              </h3>

                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-[#57534E] tabular-nums">
                                <span>
                                  Issuer: <strong className="text-[#1C1917]">{item.issuer}</strong>
                                  {owner?.email ? ` (${owner.email})` : ''}
                                </span>
                                <span>· {quotaLabel}</span>
                                {item.isProcurementTender && item.submissionDeadline && (
                                  <span
                                    className={`inline-flex items-center gap-1 font-semibold ${
                                      isExpiredTender ? 'text-[#7F1D1D]' : 'text-[#B85D19]'
                                    }`}
                                  >
                                    <Calendar size={11} />
                                    Deadline: {new Date(item.submissionDeadline).toLocaleString()}
                                    {isExpiredTender ? ' (Expired)' : ''}
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                <span className="inline-flex items-center gap-1 rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-2.5 py-0.5 font-mono text-[10.5px] text-[#1C1917]">
                                  {item.locationLabel}
                                </span>
                                <span
                                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[10.5px] font-semibold ${
                                    item.gisPrecision === 'Exact GPS'
                                      ? 'border-[#B7D7C4] bg-[#E7F3EC] text-[#14532D]'
                                      : 'border-[#B85D19]/30 bg-[#FBF7F0] text-[#B85D19]'
                                  }`}
                                >
                                  <Crosshair size={11} />
                                  {item.gisPrecision}
                                </span>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
                              <label htmlFor={`admin-lifecycle-${item.id}`} className="sr-only">
                                Status for {item.title}
                              </label>
                              <select
                                id={`admin-lifecycle-${item.id}`}
                                disabled={busyId === item.id}
                                value={item.lifecycle}
                                onChange={(e) => {
                                  const next = e.target.value as AdminListingLifecycle
                                  if (next === item.lifecycle) return
                                  const action =
                                    next === 'Live'
                                      ? 'APPROVE'
                                      : next === 'Closed'
                                        ? 'CLOSE'
                                        : 'HIDE'
                                  void handleModerate({
                                    id: item.id,
                                    type: item.kind,
                                    action,
                                    title: item.title,
                                  })
                                }}
                                className={`min-h-[38px] cursor-pointer rounded-xl border px-3 py-1.5 font-sans text-xs font-semibold outline-none transition disabled:opacity-50 ${adminLifecycleSelectClasses(item.lifecycle)}`}
                              >
                                <option value="Live">Live</option>
                                <option value="Paused">Paused</option>
                                <option value="Closed">Closed</option>
                              </select>

                              {item.kind === 'OPPORTUNITY' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setActiveAdminDataRoomModal({
                                      opportunityId: item.id,
                                      opportunityTitle: item.title,
                                    })
                                  }
                                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] px-3 py-1.5 text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19]"
                                >
                                  <FolderLock size={13} className="text-[#B85D19]" />
                                  <span>
                                    JV Data Room{dataRoomCount > 0 ? ` (${dataRoomCount})` : ''}
                                  </span>
                                </button>
                              )}

                              {owner && issuerStatus === 'verified' && owner.role !== 'admin' && (
                                <button
                                  type="button"
                                  disabled={busyId === owner.id}
                                  onClick={() => void handleVerifyUser(owner, 'REVOKE')}
                                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#E5B4B4] bg-[#FEE2E2] px-3 py-1.5 text-xs font-semibold text-[#7F1D1D] transition hover:bg-[#FECACA] disabled:opacity-50"
                                >
                                  <ShieldOff size={13} /> Revoke Verification
                                </button>
                              )}
                            </div>
                          </div>
                        </article>
                      )
                    })}
                  </div>
                )}
              </section>

              {/* Institutional JV Data Room Access & Attachments Oversight */}
              <section className="space-y-4 rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E6DFD3] pb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <FolderLock size={17} className="text-[#B85D19]" />
                      <h2 className="font-display text-2xl font-medium text-[#1C1917] tabular-nums">
                        Institutional JV Data Room Oversight ({adminDataRoomRequests.length})
                      </h2>
                    </div>
                    <p className="mt-0.5 text-xs text-[#57534E]">
                      Admin-only review of confidential JV Data Room requests and private attachments (zero private KYC documents exposed publicly).
                    </p>
                  </div>
                </div>

                {adminDataRoomRequests.length === 0 ? (
                  <p className="py-8 text-center text-sm text-[#57534E]">
                    No Institutional JV Data Room access requests submitted yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {adminDataRoomRequests.map((req) => {
                      const reqOwner = profileMap.get(req.owner_id)
                      const isBusy = busyId === `dr:${req.id}`
                      const noteValue =
                        req.id in dataRoomDecisionNotes
                          ? dataRoomDecisionNotes[req.id]
                          : (req.owner_decision_note ?? '')
                      return (
                        <article
                          key={req.id}
                          className="rounded-xl border border-[#DDD4C4] bg-white p-4"
                        >
                          <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
                            <div className="min-w-0 flex-1 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${dataRoomRequestPillClasses(req.status)}`}
                                >
                                  {req.status}
                                </span>
                                {req.nda_acknowledged && (
                                  <span className="rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#1C1917]">
                                    NDA Acknowledged
                                  </span>
                                )}
                                <span className="font-mono text-[10.5px] text-[#57534E] tabular-nums">
                                  {new Date(req.created_at).toLocaleDateString()}
                                </span>
                              </div>
                              <h3 className="font-display text-base font-medium text-[#1C1917]">
                                {req.opportunity_title}
                              </h3>
                              <p className="font-mono text-[11px] text-[#57534E]">
                                Requester: <strong className="text-[#1C1917]">{req.requester_name}</strong>
                                {req.requester_organization ? ` · ${req.requester_organization}` : ''}
                                {reqOwner?.email ? ` · Owner: ${reqOwner.email}` : ''}
                              </p>
                              <p className="rounded-lg border border-[#EFEAE0] bg-[#FAF8F5] px-3 py-2 text-xs text-[#3F3F46]">
                                {req.purpose}
                              </p>
                            </div>

                            <div className="flex w-full flex-col gap-2 lg:w-80 lg:shrink-0">
                              <input
                                type="text"
                                maxLength={600}
                                value={noteValue}
                                onChange={(e) =>
                                  setDataRoomDecisionNotes((prev) => ({
                                    ...prev,
                                    [req.id]: e.target.value,
                                  }))
                                }
                                placeholder="Decision note (optional)..."
                                className="min-h-[36px] rounded-lg border border-[#DDD4C4] bg-[#FAF8F5] px-3 py-1.5 text-xs text-[#1C1917] focus:border-[#B85D19] focus:bg-white focus:outline-none"
                              />
                              <div className="flex flex-wrap items-center gap-1.5">
                                {req.status !== 'approved' && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleAdminDataRoomDecision(req.id, 'approved')
                                    }
                                    className="min-h-[34px] rounded-lg bg-[#14532D] px-3 py-1 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#166534] disabled:opacity-50"
                                  >
                                    Approve
                                  </button>
                                )}
                                {req.status === 'pending' && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleAdminDataRoomDecision(req.id, 'declined')
                                    }
                                    className="min-h-[34px] rounded-lg border border-[#E5B4B4] bg-[#FEE2E2] px-3 py-1 text-xs font-semibold text-[#7F1D1D] transition hover:bg-[#FECACA] disabled:opacity-50"
                                  >
                                    Decline
                                  </button>
                                )}
                                {req.status === 'approved' && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleAdminDataRoomDecision(req.id, 'revoked')
                                    }
                                    className="min-h-[34px] rounded-lg border border-[#E5B4B4] bg-[#FEE2E2] px-3 py-1 text-xs font-semibold text-[#7F1D1D] transition hover:bg-[#FECACA] disabled:opacity-50"
                                  >
                                    Revoke Access
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setActiveAdminDataRoomModal({
                                      opportunityId: req.opportunity_id,
                                      opportunityTitle: req.opportunity_title,
                                    })
                                  }
                                  className="min-h-[34px] rounded-lg border border-[#DDD4C4] bg-white px-3 py-1 text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19]"
                                >
                                  Inspect Files
                                </button>
                              </div>
                            </div>
                          </div>
                        </article>
                      )
                    })}
                  </div>
                )}
              </section>

              {/* User-Submitted Reports & Flagged Listings */}
              <section className="space-y-4 rounded-2xl border border-[#E4DDD0] bg-[#FAF8F5] p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE4DA] pb-4">
                  <div>
                    <h2 className="font-display text-2xl font-medium text-[#1C1917] tabular-nums">
                      User-Submitted Reports ({filteredComplaints.length})
                    </h2>
                    <p className="mt-0.5 text-xs text-[#57534E]">
                      Flagged listings, misrepresented credentials, and compliance escalations.
                    </p>
                  </div>
                  <select
                    aria-label="Filter compliance reports by status"
                    value={complaintStatusFilter}
                    onChange={(e) =>
                      setComplaintStatusFilter(
                        e.target.value as 'ALL' | ComplianceComplaintStatus,
                      )
                    }
                    className="h-9 rounded-lg border border-[#DDD4C4] bg-white px-2.5 text-xs text-[#1C1917]"
                  >
                    <option value="ALL">All Reports</option>
                    <option value="open">Open</option>
                    <option value="investigating">Investigating</option>
                    <option value="resolved">Resolved</option>
                    <option value="dismissed">Dismissed</option>
                  </select>
                </div>

                {filteredComplaints.length === 0 ? (
                  <p className="py-8 text-center text-sm text-[#57534E]">
                    No user-submitted reports match this filter.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {filteredComplaints.map((c) => (
                      <article
                        key={c.id}
                        className="rounded-xl border border-[#DDD4C4] bg-white p-4"
                      >
                        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              {c.reference_code && (
                                <span className="rounded bg-[#1C1917] px-2 py-0.5 font-mono text-[10px] font-semibold text-gold">
                                  {c.reference_code}
                                </span>
                              )}
                              <span className="rounded-full border border-[#B85D19]/30 bg-[#FBF7F0] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#B85D19]">
                                {c.status}
                              </span>
                            </div>
                            <h3 className="font-display text-base font-medium text-[#1C1917]">
                              {c.category}
                            </h3>
                            <p className="text-xs leading-relaxed text-[#44403C]">
                              {c.description}
                            </p>
                            <p className="font-mono text-[10.5px] text-[#57534E]">
                              Reporter: {c.reporter_email} ·{' '}
                              {new Date(c.created_at).toLocaleDateString()}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 lg:shrink-0">
                            {(['investigating', 'resolved', 'dismissed'] as const).map(
                              (nextSt) => (
                                <button
                                  key={nextSt}
                                  type="button"
                                  disabled={busyId === c.id || c.status === nextSt}
                                  onClick={() => void handleUpdateComplaint(c, nextSt)}
                                  className="rounded-lg border border-[#DDD4C4] bg-[#FAF8F5] px-2.5 py-1.5 font-mono text-[10.5px] font-semibold capitalize text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19] disabled:opacity-45"
                                >
                                  {nextSt}
                                </button>
                              ),
                            )}
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )
        })()}

        {/* TAB 2: USERS & ACCOUNT STANDING (Universal Badges + Direct Plan & Standing Apply) */}
        {activeTab === 'users' && (() => {
          const userPlanById = new Map<string, SubscriptionPlanId>()
          for (const sub of billingSubs) {
            if (sub.status === 'active' && (sub.plan_id === 'pro' || sub.plan_id === 'enterprise')) {
              userPlanById.set(sub.user_id, sub.plan_id)
            }
          }
          for (const row of billingLedger) {
            if (!userPlanById.has(row.user_id) && row.account_state === 'active') {
              const p = row.plan_id as SubscriptionPlanId
              if (p === 'pro' || p === 'enterprise') {
                userPlanById.set(row.user_id, p)
              }
            }
          }

          return (
          <section className="space-y-5 rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6">
            <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
              <div>
                <h2 className="font-display text-2xl font-medium text-[#1C1917] tabular-nums">
                  Users and Account Standing ({filteredUsers.length} / {users.length})
                </h2>
                <p className="mt-0.5 text-xs text-[#57534E]">
                  Manage one-time Verified Counterparty standing and subscription tiers. Setting a user to Unverified Account or Explorer immediately auto-pauses their active listings and suppresses alerts.
                </p>
              </div>

              <div className="grid w-full gap-2.5 sm:flex sm:w-auto sm:shrink-0 sm:flex-wrap sm:items-end">
                <div className="min-w-0">
                  <label htmlFor="admin-user-search" className="label !mb-1 !text-[10px]">
                    Search Members
                  </label>
                  <div className="relative">
                    <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#57534E]" />
                    <input
                      id="admin-user-search"
                      type="search"
                      inputMode="search"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="name@company.co.tz"
                      className="field !min-h-[44px] sm:!min-h-[36px] !py-1.5 !pl-8 !text-base sm:!text-xs"
                    />
                  </div>
                </div>
                <div className="min-w-0">
                  <label htmlFor="admin-user-filter" className="label !mb-1 !text-[10px]">
                    Account Standing Filter
                  </label>
                  <select
                    id="admin-user-filter"
                    value={userVerifFilter}
                    onChange={(e) => setUserVerifFilter(e.target.value as typeof userVerifFilter)}
                    className="field !min-h-[44px] sm:!min-h-[36px] !w-full sm:!w-auto shrink-0 !py-1.5 !text-base sm:!text-xs"
                  >
                    <option value="ALL">All Users</option>
                    <option value="verified">Verified Counterparty</option>
                    <option value="pending">Verification Under Review</option>
                    <option value="unverified">Unverified Account</option>
                    <option value="rejected">Clarification Needed</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              {filteredUsers.map((u) => {
                const isSelf = u.id === session.user.id
                const normStatus = normalizeAccountVerificationStatus(
                  u.verification_status,
                  undefined,
                  u.role === 'admin',
                )
                const currentStandingKey: 'verified' | 'pending_review' | 'unverified' =
                  normStatus === 'verified'
                    ? 'verified'
                    : normStatus === 'pending_review'
                      ? 'pending_review'
                      : 'unverified'
                const draftStanding = standingDraftMap[u.id] ?? currentStandingKey
                const currentPlanId: SubscriptionPlanId =
                  u.role === 'admin'
                    ? 'enterprise'
                    : (userPlanById.get(u.id) ?? 'free')
                const draftPlanId = userPlanDraftMap[u.id] ?? currentPlanId
                const latestSub = latestSubmissionByUser.get(u.id)
                const isExpanded =
                  Boolean(latestSub) && expandedSubmissionId === latestSub?.id
                const loadedPreview = latestSub ? previewCache[latestSub.id] : undefined

                return (
                  <div
                    key={u.id}
                    className="rounded-xl border border-[#DDD4C4] bg-white p-4 transition-colors hover:border-[#B85D19]/50"
                  >
                    <div className="flex flex-col justify-between gap-4 xl:flex-row xl:items-start">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-display text-lg font-medium text-[#1C1917]">
                            {u.full_name || 'Unnamed Member'}
                          </span>
                          <AccountVerificationStatusPill status={normStatus} />
                          <span className="shrink-0 rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#1C1917]">
                            {getPlanDisplayName(currentPlanId)}
                          </span>
                          <span className={`shrink-0 rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase ${u.role === 'admin' ? 'border-gold/60 bg-[#1C1917] text-gold' : 'border-[#DDD4C4] bg-white text-[#57534E]'}`}>
                            {u.role}
                          </span>
                          {u.status === 'suspended' && (
                            <span className="shrink-0 rounded-full border border-[#E5B4B4] bg-[#FEE2E2] px-2 py-0.5 font-mono text-[10px] uppercase text-[#7F1D1D]">
                              Suspended
                            </span>
                          )}
                        </div>
                        <p className="font-mono text-xs text-[#57534E] tabular-nums">
                          {u.email}
                          {u.company_name ? ` · ${u.company_name}` : ''}
                          {u.phone ? ` · ${u.phone}` : ''}
                          {` · Joined ${new Date(u.created_at).toLocaleDateString()}`}
                        </p>
                        {u.verification_notes && (
                          <p className="text-xs text-[#3F3F46]">
                            Reviewer Note: <span className="italic">{u.verification_notes}</span>
                          </p>
                        )}

                        {/* Lightweight Verification Submission Summary + Lazy Private Preview Expander */}
                        {latestSub && (
                          <div className="mt-2 rounded-lg border border-[#E6DFD3] bg-[#FAF8F5] px-3 py-2 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
                                <span className="text-[#3F3F46]">
                                  {latestSub.company_name}
                                  {latestSub.licence_reference ? ` · Ref: ${latestSub.licence_reference}` : ''}
                                </span>
                                {Array.isArray(latestSub.documents) && latestSub.documents.length > 0 ? (
                                  <span className="rounded-full border border-[#B7D7C4] bg-[#E7F3EC] px-2 py-0.5 text-[10px] font-semibold text-[#14532D]">
                                    {latestSub.documents.length}{' '}
                                    {latestSub.documents.length === 1 ? 'document' : 'documents'}
                                  </span>
                                ) : latestSub.document_name ? (
                                  <span className="text-[#57534E]">
                                    · {latestSub.document_name}
                                    {latestSub.document_size_bytes
                                      ? ` (${formatBytesCompact(latestSub.document_size_bytes)})`
                                      : ''}
                                  </span>
                                ) : null}
                              </div>
                              <button
                                type="button"
                                onClick={() => void handleToggleSubmissionPreview(latestSub.id)}
                                className="inline-flex min-h-[28px] shrink-0 items-center gap-1 rounded-lg border border-[#DDD4C4] bg-white px-2.5 py-1 font-mono text-[10px] font-semibold text-[#1C1917] transition-colors hover:border-[#B85D19] hover:text-[#B85D19]"
                              >
                                <Eye size={12} />
                                {isExpanded ? 'Hide Details' : 'Inspect Submission'}
                                {isExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                              </button>
                            </div>

                            {isExpanded && (
                              <div className="mt-2.5 border-t border-[#E6DFD3] pt-2.5">
                                {loadingPreviewId === latestSub.id ? (
                                  <p className="font-mono text-[11px] text-[#57534E]">
                                    Loading submission details and signed document previews...
                                  </p>
                                ) : loadedPreview ? (
                                  <div className="space-y-3">
                                    {loadedPreview.notes && (
                                      <p className="text-xs text-[#3F3F46]">
                                        <strong>Applicant Notes:</strong>{' '}
                                        {extractApplicantTypeFromNotes(loadedPreview.notes).cleanNotes ||
                                          loadedPreview.notes}
                                      </p>
                                    )}
                                    {loadedPreview.documents && loadedPreview.documents.length > 0 ? (
                                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                        {loadedPreview.documents.map((doc) => (
                                          <div
                                            key={`${loadedPreview.id}-${doc.slotKey}-${doc.fileName}`}
                                            className="rounded-lg border border-[#DDD4C4] bg-white p-2.5"
                                          >
                                            <div className="flex items-start justify-between gap-2">
                                              <div className="min-w-0">
                                                <p className="text-[11.5px] font-semibold text-[#1C1917]">
                                                  {doc.label}
                                                </p>
                                                <p className="mt-0.5 truncate font-mono text-[10px] text-[#57534E] tabular-nums">
                                                  {doc.fileName}
                                                  {doc.size > 0
                                                    ? ` · ${formatBytesCompact(doc.size)}`
                                                    : ''}
                                                </p>
                                              </div>
                                              {doc.required !== undefined && (
                                                <span className="shrink-0 rounded border border-[#DDD4C4] bg-[#FAF8F5] px-1.5 py-0.5 font-mono text-[9px] uppercase text-[#57534E]">
                                                  {doc.required ? 'Required' : 'Optional'}
                                                </span>
                                              )}
                                            </div>
                                            {doc.signedUrl ? (
                                              <div className="mt-2 space-y-2">
                                                {doc.mimeType?.startsWith('image/') && (
                                                  <a
                                                    href={doc.signedUrl}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    className="block max-w-xs overflow-hidden rounded-md border border-[#DDD4C4]"
                                                  >
                                                    <img
                                                      src={doc.signedUrl}
                                                      alt={doc.label}
                                                      loading="lazy"
                                                      className="max-h-36 w-full bg-white object-contain"
                                                    />
                                                  </a>
                                                )}
                                                <a
                                                  href={doc.signedUrl}
                                                  target="_blank"
                                                  rel="noreferrer"
                                                  className="inline-flex items-center gap-1.5 rounded-md border border-[#B85D19]/35 bg-[#FDF6EE] px-2.5 py-1 font-mono text-[10.5px] font-semibold text-[#B85D19] hover:bg-[#B85D19] hover:text-[#FAF8F5]"
                                                >
                                                  <ExternalLink size={11} />
                                                  Open Document (Signed 5m Link)
                                                </a>
                                              </div>
                                            ) : (
                                              <p className="mt-1.5 font-mono text-[10.5px] text-[#57534E]">
                                                {doc.warning || 'Signed preview unavailable.'}
                                              </p>
                                            )}
                                          </div>
                                        ))}
                                      </div>
                                    ) : loadedPreview.signedUrl ? (
                                      loadedPreview.document_mime?.startsWith('image/') ? (
                                        <a
                                          href={loadedPreview.signedUrl}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="block max-w-xs overflow-hidden rounded-lg border border-[#DDD4C4]"
                                        >
                                          <img
                                            src={loadedPreview.signedUrl}
                                            alt={loadedPreview.document_name || 'Verification document'}
                                            loading="lazy"
                                            className="max-h-48 w-full object-contain bg-[#FAF8F5]"
                                          />
                                        </a>
                                      ) : (
                                        <a
                                          href={loadedPreview.signedUrl}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="inline-flex items-center gap-1.5 rounded-md border border-[#B85D19]/35 bg-[#FDF6EE] px-3 py-1.5 font-mono text-[11px] font-semibold text-[#B85D19] hover:bg-[#B85D19] hover:text-[#FAF8F5]"
                                        >
                                          <ExternalLink size={12} />
                                          Open {loadedPreview.document_name || 'Document'} (Signed 5m Link)
                                        </a>
                                      )
                                    ) : (
                                      <p className="font-mono text-[11px] text-[#57534E]">
                                        {loadedPreview.warning || 'No attached document files for this submission.'}
                                      </p>
                                    )}
                                  </div>
                                ) : (
                                  <p className="font-mono text-[11px] text-[#57534E]">
                                    Could not load submission preview.
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex shrink-0 flex-wrap items-end gap-2">
                        <div>
                          <label htmlFor={`verif-standing-${u.id}`} className="label !mb-1 !text-[9.5px]">
                            Verification Standing
                          </label>
                          <select
                            id={`verif-standing-${u.id}`}
                            value={draftStanding}
                            onChange={(e) =>
                              setStandingDraftMap((prev) => ({
                                ...prev,
                                [u.id]: e.target.value as 'verified' | 'pending_review' | 'unverified',
                              }))
                            }
                            className="field !min-h-[38px] !w-auto shrink-0 !py-1 !text-xs"
                          >
                            <option value="verified">Verified Counterparty</option>
                            <option value="pending_review">Verification Under Review</option>
                            <option value="unverified">Unverified Account</option>
                          </select>
                        </div>
                        <div>
                          <label htmlFor={`verif-note-${u.id}`} className="label !mb-1 !text-[9.5px]">
                            Reviewer Note
                          </label>
                          <input
                            id={`verif-note-${u.id}`}
                            type="text"
                            value={verifNotesMap[u.id] ?? ''}
                            onChange={(e) =>
                              setVerifNotesMap((prev) => ({ ...prev, [u.id]: e.target.value }))
                            }
                            placeholder="e.g. BRELA verified"
                            className="field !min-h-[38px] !w-40 !py-1 !text-xs"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={busyId === u.id}
                          onClick={() =>
                            void handleApplyUserStanding(u, draftStanding, latestSub?.id)
                          }
                          className="inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-xl bg-[#B85D19] px-3.5 py-1.5 text-xs font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12] disabled:opacity-50"
                        >
                          {busyId === u.id ? '...' : 'Apply'}
                        </button>

                        {!isSelf && (
                          <>
                            <div>
                              <label htmlFor={`user-plan-${u.id}`} className="label !mb-1 !text-[9.5px]">
                                Subscription Plan
                              </label>
                              <div className="flex items-center gap-1.5">
                                <select
                                  id={`user-plan-${u.id}`}
                                  value={draftPlanId}
                                  onChange={(e) =>
                                    setUserPlanDraftMap((prev) => ({
                                      ...prev,
                                      [u.id]: e.target.value as SubscriptionPlanId,
                                    }))
                                  }
                                  className="field !min-h-[38px] !w-auto shrink-0 !py-1 !text-xs"
                                >
                                  <option value="free">Explorer</option>
                                  <option value="pro">Operator Pro</option>
                                  <option value="enterprise">Institutional / JV Desk</option>
                                </select>
                                <button
                                  type="button"
                                  disabled={busyId === `plan:${u.id}`}
                                  onClick={() => void handleApplyUserPlan(u, draftPlanId)}
                                  className="inline-flex min-h-[38px] shrink-0 items-center rounded-xl border border-[#1C1917] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C1917] transition hover:bg-[#1C1917] hover:text-[#FAF8F5] disabled:opacity-50"
                                >
                                  {busyId === `plan:${u.id}` ? '...' : 'Apply'}
                                </button>
                              </div>
                            </div>

                            <button
                              type="button"
                              disabled={busyId === u.id}
                              onClick={() =>
                                void handleUpdateUser(u.id, {
                                  role: u.role === 'admin' ? 'user' : 'admin',
                                })
                              }
                              className="min-h-[38px] shrink-0 rounded-xl border border-[#DDD4C4] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19]"
                            >
                              {u.role === 'admin' ? 'Demote' : 'Make Admin'}
                            </button>
                            <button
                              type="button"
                              disabled={busyId === u.id}
                              onClick={() =>
                                void handleUpdateUser(u.id, {
                                  status: u.status === 'suspended' ? 'active' : 'suspended',
                                })
                              }
                              className="min-h-[38px] shrink-0 rounded-xl border border-[#E6C57A] bg-[#FEF3C7] px-2.5 py-1.5 text-xs font-semibold text-[#78350F] transition hover:bg-[#FDE68A]"
                            >
                              {u.status === 'suspended' ? 'Activate' : 'Suspend'}
                            </button>
                            <button
                              type="button"
                              disabled={busyId === u.id}
                              onClick={() => void handleDeleteUser(u)}
                              className="min-h-[38px] shrink-0 rounded-xl border border-[#E5B4B4] bg-[#FEE2E2]/60 p-2 text-[#7F1D1D] transition hover:bg-[#FEE2E2]"
                              title="Delete profile"
                            >
                              <Trash2 size={14} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
          )
        })()}

        {/* TAB 3: SERVICES MODERATION & VISIBILITY CONTROL */}
        {activeTab === 'services' && (
          <section className="rounded-2xl border border-ink/12 bg-white/85 p-6 space-y-5">
            <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
              <div>
                <h2 className="font-display text-2xl font-semibold">
                  Services Moderation and Public Visibility ({filteredServices.length})
                </h2>
                <p className="text-xs text-stone">
                  Only <strong>Approved</strong> services appear publicly on `/services`. Toggle Featured or Hide anytime.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="search"
                  value={serviceSearch}
                  onChange={(e) => setServiceSearch(e.target.value)}
                  placeholder="Search services..."
                  className="field !w-56 !py-1.5 !text-xs"
                />
                <select
                  value={serviceStatusFilter}
                  onChange={(e) => setServiceStatusFilter(e.target.value as typeof serviceStatusFilter)}
                  className="field !w-auto !py-1.5 !text-xs"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="pending">Pending</option>
                  <option value="approved">Approved</option>
                  <option value="rejected">Rejected</option>
                  <option value="hidden">Hidden</option>
                </select>
              </div>
            </div>

            {filteredServices.length === 0 ? (
              <p className="py-12 text-center text-sm text-stone">No service submissions match this filter.</p>
            ) : (
              <div className="space-y-4">
                {filteredServices.map((s) => {
                  const owner = profileMap.get(s.user_id)
                  const norm = normalizeDisplayStatus(s.status, s.approved)
                  const srvAttachments: SubmissionAttachmentMetadata[] = Array.isArray(s.attachments)
                    ? s.attachments
                    : []
                  const srvDetails = (s.structured_details ?? null) as Record<string, unknown> | null
                  const srvAttKey = `service:${s.id}`
                  const isSrvAttOpen = expandedAttachmentItemId === srvAttKey
                  const srvPreviews = attachmentPreviewCache[srvAttKey]
                  return (
                    <article key={s.id} className="rounded-xl border border-ink/12 bg-paper/60 p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${statusPillClasses(norm)}`}>
                              {norm}
                            </span>
                            {s.is_featured && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-gold/25 px-2 py-0.5 font-mono text-[10px] font-semibold text-ochre">
                                <Star size={11} className="fill-gold text-gold" /> Featured
                              </span>
                            )}
                            <span className="rounded bg-ink px-2 py-0.5 font-mono text-[10px] text-gold">
                              {s.reference_code}
                            </span>
                            <span className="font-mono text-[11px] text-ochre">
                              {formatServiceCategory(s)}
                            </span>
                            {srvAttachments.length > 0 && (
                              <span className="rounded border border-moss/35 bg-moss-light px-2 py-0.5 font-mono text-[10px] font-semibold text-moss">
                                {srvAttachments.length}{' '}
                                {srvAttachments.length === 1 ? 'attachment' : 'attachments'}
                              </span>
                            )}
                          </div>
                          <h3 className="mt-2 font-display text-lg font-semibold">{s.service_name}</h3>
                          <p className="text-xs text-stone">
                            Provider: <strong>{s.provider_organization}</strong> · Rate: {s.rate_or_pricing_model} (<PriceDisplay amountInUSD={s.estimated_rate_usd} />)
                            {typeof srvDetails?.leadTime === 'string' && srvDetails.leadTime
                              ? ` · Lead Time: ${srvDetails.leadTime}`
                              : ''}
                          </p>
                          <p className="mt-1 font-mono text-[11px] text-stone">
                            Submitted by: {owner?.full_name || 'Member'} ({owner?.email || s.user_id.slice(0, 8)})
                            {owner?.verification_status === 'verified' && (
                              <span className="ml-1.5 inline-flex items-center gap-0.5 text-moss font-semibold">
                                · ✓ Verified User
                              </span>
                            )}
                            {s.regional_coverage ? ` · Coverage: ${s.regional_coverage}` : ''}
                          </p>
                          {s.certifications && (
                            <p className="mt-1 font-mono text-[11px] text-moss">
                              Accreditations: {s.certifications}
                            </p>
                          )}
                          {typeof srvDetails?.equipmentStandards === 'string' && srvDetails.equipmentStandards && (
                            <p className="mt-1 text-[11px] text-ink/75">
                              <strong>Equipment / Lab Standards:</strong> {srvDetails.equipmentStandards}
                            </p>
                          )}
                          <p className="mt-2 text-xs text-ink/80">{s.scope_description}</p>

                          {srvAttachments.length > 0 && (
                            <div className="mt-2.5 rounded-lg border border-ink/10 bg-white/80 p-2.5 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-mono text-[11px] font-semibold text-ink">
                                  Submitted Credentials and Attachments ({srvAttachments.length})
                                </span>
                                <button
                                  type="button"
                                  onClick={() => void handleToggleItemAttachments(srvAttKey, srvAttachments)}
                                  className="inline-flex min-h-[30px] items-center gap-1 rounded border border-ink/15 bg-paper px-2.5 py-1 font-mono text-[10px] font-semibold text-ink hover:border-ochre hover:text-ochre"
                                >
                                  <Eye size={12} />
                                  {isSrvAttOpen ? 'Hide Files' : 'Inspect Files'}
                                  {isSrvAttOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                                </button>
                              </div>
                              {isSrvAttOpen && (
                                <div className="mt-2.5 border-t border-ink/10 pt-2.5">
                                  {loadingAttachmentItemId === srvAttKey ? (
                                    <p className="font-mono text-[11px] text-stone">
                                      Loading signed attachment previews...
                                    </p>
                                  ) : (
                                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                      {(srvPreviews ?? srvAttachments.map((a) => ({ ...a, signedUrl: null }))).map((doc) => (
                                        <div
                                          key={`${srvAttKey}-${doc.slotKey}-${doc.fileName}`}
                                          className="rounded-md border border-ink/12 bg-paper/75 p-2.5"
                                        >
                                          <p className="text-[11px] font-semibold text-ink">{doc.label}</p>
                                          <p className="truncate font-mono text-[10px] text-stone tabular-nums">
                                            {doc.fileName}
                                            {doc.size > 0 ? ` · ${formatBytesCompact(doc.size)}` : ''}
                                          </p>
                                          {doc.signedUrl ? (
                                            <a
                                              href={doc.signedUrl}
                                              target="_blank"
                                              rel="noreferrer"
                                              className="mt-1.5 inline-flex items-center gap-1 rounded border border-ochre/40 bg-ochre/10 px-2 py-1 font-mono text-[10px] font-semibold text-ochre hover:bg-ochre/20"
                                            >
                                              <ExternalLink size={11} />
                                              Open File (Signed 5m Link)
                                            </a>
                                          ) : (
                                            <p className="mt-1 font-mono text-[10px] text-stone">
                                              {doc.warning || 'Preview unavailable.'}
                                            </p>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          )}

                          {(s.rejection_reason || s.moderation_notes) && (
                            <p className="mt-2 rounded border border-ink/10 bg-white px-2.5 py-1 text-[11px] text-stone">
                              Note: {s.rejection_reason || s.moderation_notes}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={reasonMap[s.id] ?? ''}
                            onChange={(e) => setReasonMap((p) => ({ ...p, [s.id]: e.target.value }))}
                            placeholder="Reason / note..."
                            className="field !w-44 !py-1 !text-xs"
                          />
                          <button
                            type="button"
                            disabled={busyId === s.id}
                            onClick={() =>
                              void handleModerate({
                                id: s.id,
                                type: 'SERVICE',
                                action: 'APPROVE',
                                title: s.service_name,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-md bg-moss px-3 py-1.5 text-xs font-semibold text-paper hover:opacity-90"
                          >
                            <CheckCircle2 size={13} /> Approve and Publish
                          </button>
                          <button
                            type="button"
                            disabled={busyId === s.id}
                            onClick={() =>
                              void handleModerate({
                                id: s.id,
                                type: 'SERVICE',
                                action: 'REJECT',
                                title: s.service_name,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-danger/40 bg-danger/10 px-3 py-1.5 text-xs font-semibold text-danger hover:bg-danger/20"
                          >
                            <XCircle size={13} /> Reject
                          </button>
                          <button
                            type="button"
                            disabled={busyId === s.id}
                            onClick={() =>
                              void handleModerate({
                                id: s.id,
                                type: 'SERVICE',
                                action: 'HIDE',
                                title: s.service_name,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-ink/20 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone hover:text-ink"
                          >
                            <EyeOff size={13} /> Suspend Listing
                          </button>
                          <button
                            type="button"
                            disabled={busyId === s.id}
                            onClick={() =>
                              void handleModerate({
                                id: s.id,
                                type: 'SERVICE',
                                action: 'TOGGLE_FEATURED',
                                title: s.service_name,
                                currentFeatured: Boolean(s.is_featured),
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-gold/60 bg-gold/15 px-2.5 py-1.5 text-xs font-semibold text-ochre"
                          >
                            <Star size={13} /> {s.is_featured ? 'Unfeature' : 'Feature'}
                          </button>
                          <button
                            type="button"
                            disabled={busyId === s.id}
                            onClick={() => void handlePurge(s.id, 'SERVICE', s.service_name)}
                            className="rounded-md border border-danger/30 p-1.5 text-danger hover:bg-danger/10"
                            title="Delete service"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 4: OPPORTUNITIES & PROJECTS TRACKING */}
        {activeTab === 'opportunities' && (
          <section className="rounded-2xl border border-ink/12 bg-white/85 p-6 space-y-5">
            <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
              <div>
                <h2 className="font-display text-2xl font-semibold">
                  Opportunities and Project Listings ({combinedOppAndProjects.length})
                </h2>
                <p className="text-xs text-stone">
                  Approve to publish immediately on `/opportunities`, reject with reason, or hide from public view.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  type="search"
                  value={oppSearch}
                  onChange={(e) => setOppSearch(e.target.value)}
                  placeholder="Search title, mineral, submitter..."
                  className="field !w-52 !py-1.5 !text-xs"
                />
                <select
                  value={oppKindFilter}
                  onChange={(e) => setOppKindFilter(e.target.value as typeof oppKindFilter)}
                  className="field !w-auto !py-1.5 !text-xs"
                >
                  <option value="ALL">Opportunities and Projects</option>
                  <option value="OPPORTUNITY">Opportunities Only</option>
                  <option value="PROJECT">Projects Only</option>
                </select>
                <select
                  value={oppStatusFilter}
                  onChange={(e) => setOppStatusFilter(e.target.value as typeof oppStatusFilter)}
                  className="field !w-auto !py-1.5 !text-xs"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="pending">Pending</option>
                  <option value="approved">Approved</option>
                  <option value="rejected">Rejected</option>
                  <option value="hidden">Hidden</option>
                </select>
              </div>
            </div>

            {combinedOppAndProjects.length === 0 ? (
              <p className="py-12 text-center text-sm text-stone">No opportunities or projects match this filter.</p>
            ) : (
              <div className="space-y-4">
                {combinedOppAndProjects.map((item) => {
                  const owner = profileMap.get(item.user_id)
                  const oppAttKey = `${item.kind}:${item.id}`
                  const isOppAttOpen = expandedAttachmentItemId === oppAttKey
                  const oppPreviews = attachmentPreviewCache[oppAttKey]
                  const oppDetails = item.structuredDetails
                  return (
                    <article key={`${item.kind}-${item.id}`} className="rounded-xl border border-ink/12 bg-paper/60 p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="max-w-2xl min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded bg-[#1C1917] px-2 py-0.5 font-mono text-[10px] font-semibold text-gold">
                              {item.kind}
                            </span>
                            {item.kind === 'OPPORTUNITY' && (
                              <span
                                className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                                  item.isProcurementTender
                                    ? 'border-[#B85D19]/40 bg-[#FDF6EE] text-[#9A470E]'
                                    : 'border-[#DDD4C4] bg-[#F3EFE6] text-[#1C1917]'
                                }`}
                              >
                                {item.isProcurementTender
                                  ? 'Procurement / Subcontract Tender'
                                  : 'Asset / JV / Offtake'}
                              </span>
                            )}
                            <span className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${adminLifecycleSelectClasses(item.lifecycleStatus)}`}>
                              {item.lifecycleStatus}
                            </span>
                            {item.isProcurementTender && item.submissionDeadline && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-[#DDD4C4] bg-white px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#B85D19]">
                                <Calendar size={10} />
                                Deadline {new Date(item.submissionDeadline).toLocaleDateString()}
                              </span>
                            )}
                            {item.isFeatured && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-gold/25 px-2 py-0.5 font-mono text-[10px] font-semibold text-ochre">
                                <Star size={11} className="fill-gold text-gold" /> Featured
                              </span>
                            )}
                            {item.attachments.length > 0 && (
                              <span className="rounded border border-moss/35 bg-moss-light px-2 py-0.5 font-mono text-[10px] font-semibold text-moss">
                                {item.attachments.length}{' '}
                                {item.attachments.length === 1 ? 'attachment' : 'attachments'}
                              </span>
                            )}
                            <span className="font-mono text-[11px] text-stone">
                              {new Date(item.createdAt).toLocaleString()}
                            </span>
                          </div>
                          <h3 className="mt-2 font-display text-lg font-semibold">{item.title}</h3>
                          <p className="text-xs text-ochre">{item.subtitle}</p>
                          {oppDetails && (
                            <p className="mt-1 font-mono text-[11px] text-ink/80">
                              {typeof oppDetails.primaryCommodity === 'string' && (
                                <span>Commodity: <strong>{oppDetails.primaryCommodity}</strong></span>
                              )}
                              {typeof oppDetails.mineralRightType === 'string' && (
                                <span> · Right: <strong>{oppDetails.mineralRightType}</strong></span>
                              )}
                              {typeof oppDetails.licenceReference === 'string' && oppDetails.licenceReference && (
                                <span> ({oppDetails.licenceReference})</span>
                              )}
                              {typeof oppDetails.dealStructure === 'string' && (
                                <span> · Terms: {oppDetails.dealStructure}</span>
                              )}
                            </p>
                          )}
                          <p className="mt-1 font-mono text-[11px] text-stone">
                            Submitted by: {owner?.full_name || 'Member'} ({owner?.email || item.user_id.slice(0, 8)})
                            {owner?.verification_status === 'verified' && (
                              <span className="ml-1.5 font-semibold text-moss">· ✓ Verified User</span>
                            )}
                            {item.valueUsd > 0 && (
                              <> · Est. Value: <PriceDisplay amountInUSD={item.valueUsd} /></>
                            )}
                          </p>
                          <p className="mt-2 text-xs text-ink/80">{item.description}</p>

                          {item.attachments.length > 0 && (
                            <div className="mt-2.5 rounded-lg border border-ink/10 bg-white/80 p-2.5 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-mono text-[11px] font-semibold text-ink">
                                  Submitted Attachments ({item.attachments.length})
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleToggleItemAttachments(oppAttKey, item.attachments)
                                  }
                                  className="inline-flex min-h-[30px] items-center gap-1 rounded border border-ink/15 bg-paper px-2.5 py-1 font-mono text-[10px] font-semibold text-ink hover:border-ochre hover:text-ochre"
                                >
                                  <Eye size={12} />
                                  {isOppAttOpen ? 'Hide Files' : 'Inspect Files'}
                                  {isOppAttOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                                </button>
                              </div>
                              {isOppAttOpen && (
                                <div className="mt-2.5 border-t border-ink/10 pt-2.5">
                                  {loadingAttachmentItemId === oppAttKey ? (
                                    <p className="font-mono text-[11px] text-stone">
                                      Loading signed attachment previews...
                                    </p>
                                  ) : (
                                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                      {(oppPreviews ?? item.attachments.map((a) => ({ ...a, signedUrl: null }))).map((doc) => (
                                        <div
                                          key={`${oppAttKey}-${doc.slotKey}-${doc.fileName}`}
                                          className="rounded-md border border-ink/12 bg-paper/75 p-2.5"
                                        >
                                          <p className="text-[11px] font-semibold text-ink">{doc.label}</p>
                                          <p className="truncate font-mono text-[10px] text-stone tabular-nums">
                                            {doc.fileName}
                                            {doc.size > 0 ? ` · ${formatBytesCompact(doc.size)}` : ''}
                                          </p>
                                          {doc.signedUrl ? (
                                            <a
                                              href={doc.signedUrl}
                                              target="_blank"
                                              rel="noreferrer"
                                              className="mt-1.5 inline-flex items-center gap-1 rounded border border-ochre/40 bg-ochre/10 px-2 py-1 font-mono text-[10px] font-semibold text-ochre hover:bg-ochre/20"
                                            >
                                              <ExternalLink size={11} />
                                              Open File (Signed 5m Link)
                                            </a>
                                          ) : (
                                            <p className="mt-1 font-mono text-[10px] text-stone">
                                              {doc.warning || 'Preview unavailable.'}
                                            </p>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          )}

                          {item.rejectionReason && (
                            <p className="mt-2 rounded border border-ink/10 bg-white px-2.5 py-1 text-[11px] text-stone">
                              Note: {item.rejectionReason}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={reasonMap[item.id] ?? ''}
                            onChange={(e) => setReasonMap((p) => ({ ...p, [item.id]: e.target.value }))}
                            placeholder="Rejection reason / note..."
                            className="field !w-44 !py-1 !text-xs"
                          />
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() =>
                              void handleModerate({
                                id: item.id,
                                type: item.kind,
                                action: 'APPROVE',
                                title: item.title,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-md bg-moss px-3 py-1.5 text-xs font-semibold text-paper hover:opacity-90"
                          >
                            <CheckCircle2 size={13} /> Approve
                          </button>
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() =>
                              void handleModerate({
                                id: item.id,
                                type: item.kind,
                                action: 'REJECT',
                                title: item.title,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-danger/40 bg-danger/10 px-3 py-1.5 text-xs font-semibold text-danger hover:bg-danger/20"
                          >
                            <XCircle size={13} /> Reject
                          </button>
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() =>
                              void handleModerate({
                                id: item.id,
                                type: item.kind,
                                action: 'HIDE',
                                title: item.title,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-ink/20 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone hover:text-ink"
                          >
                            <EyeOff size={13} /> Suspend Listing
                          </button>
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() =>
                              void handleModerate({
                                id: item.id,
                                type: item.kind,
                                action: 'TOGGLE_FEATURED',
                                title: item.title,
                                currentFeatured: item.isFeatured,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-gold/60 bg-gold/15 px-2.5 py-1.5 text-xs font-semibold text-ochre"
                          >
                            <Star size={13} /> {item.isFeatured ? 'Unfeature' : 'Feature'}
                          </button>
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => void handlePurge(item.id, item.kind, item.title)}
                            className="rounded-md border border-danger/30 p-1.5 text-danger hover:bg-danger/10"
                            title="Delete item"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 5: QUOTES & IMMUTABLE SYSTEM ACTIVITY AUDIT LOG */}
        {activeTab === 'quotes_audit' && (
          <div className="space-y-6">
            {/* Quote Requests Moderation */}
            <section className="rounded-2xl border border-ink/12 bg-white/85 p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-2xl font-semibold">
                    Service Quote Requests ({filteredQuotes.length})
                  </h2>
                  <p className="text-xs text-stone">Review, approve, reject, or close member quote requests (`public.quotes`).</p>
                </div>
                <select
                  value={quoteStatusFilter}
                  onChange={(e) => setQuoteStatusFilter(e.target.value as typeof quoteStatusFilter)}
                  className="field !w-auto !py-1.5 !text-xs"
                >
                  <option value="ALL">All Quotes</option>
                  <option value="pending">Pending</option>
                  <option value="approved">Approved / Quoted</option>
                  <option value="rejected">Rejected</option>
                  <option value="hidden">Closed</option>
                </select>
              </div>

              {filteredQuotes.length === 0 ? (
                <p className="py-8 text-center text-sm text-stone">No quote requests found.</p>
              ) : (
                <div className="space-y-3">
                  {filteredQuotes.map((q) => {
                    const owner = profileMap.get(q.user_id)
                    const norm = normalizeDisplayStatus(q.status, q.approved)
                    return (
                      <div key={q.id} className="rounded-xl border border-ink/12 bg-paper/60 p-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${statusPillClasses(norm)}`}>
                                {norm}
                              </span>
                              <span className="font-mono text-xs font-semibold text-ochre">
                                Provider: {q.provider_name}
                              </span>
                              <span className="font-mono text-[11px] text-stone">
                                Budget: <PriceDisplay amountInUSD={q.estimated_budget_usd} />
                              </span>
                            </div>
                            <h3 className="mt-1.5 font-display text-base font-semibold">{q.service_requested}</h3>
                            <p className="font-mono text-[11px] text-stone">
                              Requested by {owner?.full_name || 'Member'} ({owner?.email || q.user_id.slice(0, 8)}) · {new Date(q.created_at).toLocaleString()}
                            </p>
                            <p className="mt-1.5 text-xs text-ink/80">{q.scope_notes}</p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={reasonMap[q.id] ?? ''}
                              onChange={(e) => setReasonMap((p) => ({ ...p, [q.id]: e.target.value }))}
                              placeholder="Note / reason..."
                              className="field !w-40 !py-1 !text-xs"
                            />
                            <button
                              type="button"
                              disabled={busyId === q.id}
                              onClick={() =>
                                void handleModerate({
                                  id: q.id,
                                  type: 'QUOTE',
                                  action: 'APPROVE',
                                  title: q.service_requested,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-md bg-moss px-2.5 py-1.5 text-xs font-semibold text-paper"
                            >
                              <CheckCircle2 size={13} /> Approve
                            </button>
                            <button
                              type="button"
                              disabled={busyId === q.id}
                              onClick={() =>
                                void handleModerate({
                                  id: q.id,
                                  type: 'QUOTE',
                                  action: 'REJECT',
                                  title: q.service_requested,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-danger/40 bg-danger/10 px-2.5 py-1.5 text-xs font-semibold text-danger"
                            >
                              <XCircle size={13} /> Reject
                            </button>
                            <button
                              type="button"
                              disabled={busyId === q.id}
                              onClick={() => void handlePurge(q.id, 'QUOTE', q.service_requested)}
                              className="rounded-md border border-danger/30 p-1.5 text-danger hover:bg-danger/10"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </section>

            {/* Immutable Activity & Governance Audit Trail */}
            <section className="rounded-2xl border border-ink/12 bg-white/85 p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-2xl font-semibold">
                    Immutable System Activity and Audit Trail ({filteredAuditLogs.length})
                  </h2>
                  <p className="text-xs text-stone">
                    Append-only PostgreSQL security ledger (`public.admin_audit_logs`). UPDATE and DELETE are blocked for all roles.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="search"
                    value={auditSearch}
                    onChange={(e) => setAuditSearch(e.target.value)}
                    placeholder="Filter actor, action, target..."
                    className="field !w-52 !py-1.5 !text-xs"
                  />
                  <select
                    value={auditActionFilter}
                    onChange={(e) => setAuditActionFilter(e.target.value)}
                    className="field !w-auto !py-1.5 !text-xs"
                  >
                    <option value="ALL">All Actions</option>
                    {distinctAuditActions.map((a) => (
                      <option key={a} value={a}>{a}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-ink/10">
                <table className="w-full min-w-[720px] text-left text-xs">
                  <thead className="border-b border-ink/10 bg-paper-2 font-mono text-[10px] uppercase tracking-wider text-stone">
                    <tr>
                      <th className="px-4 py-3">Timestamp</th>
                      <th className="px-4 py-3">Action</th>
                      <th className="px-4 py-3">Actor</th>
                      <th className="px-4 py-3">Table</th>
                      <th className="px-4 py-3">Target Summary</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink/8">
                    {filteredAuditLogs.slice(0, 100).map((log) => (
                      <tr key={log.id} className="hover:bg-paper/50">
                        <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-stone">
                          {new Date(log.created_at).toLocaleString()}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${auditBadgeClasses(log.action_type)}`}>
                            {log.action_type}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px]">
                          {log.actor_email || log.actor_id?.slice(0, 8) || 'system'}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-stone">
                          {log.target_table}
                        </td>
                        <td className="px-4 py-2.5 font-medium text-ink">
                          {log.target_summary || log.target_id || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* TAB 6: COMPLAINTS & COMPLIANCE DESK */}
        {activeTab === 'complaints' && (
          <section className="rounded-xl border border-ink/12 bg-white p-6 shadow-xs space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl font-semibold text-ink">
                  Complaints and Compliance Desk ({filteredComplaints.length})
                </h2>
                <p className="text-xs text-stone">
                  Review and resolve reported licence discrepancies, prohibited claims, fee circumvention, and privacy complaints.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(['ALL', 'open', 'investigating', 'resolved', 'dismissed'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setComplaintStatusFilter(st)}
                    className={`rounded-md border px-3 py-1.5 font-mono text-[11px] uppercase transition ${
                      complaintStatusFilter === st
                        ? 'border-ink bg-ink text-gold'
                        : 'border-ink/15 bg-paper text-stone hover:text-ink'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            {complaintsWarning && (
              <div className="rounded-lg border border-ochre/35 bg-ochre/10 px-4 py-3 text-xs text-ink">
                {complaintsWarning}
              </div>
            )}

            {filteredComplaints.length === 0 ? (
              <div className="rounded-xl border border-dashed border-ink/15 bg-paper/50 p-10 text-center text-sm text-stone">
                No compliance complaints matching this filter.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredComplaints.map((c) => {
                  const statusTone =
                    c.status === 'resolved'
                      ? 'border-moss/40 bg-moss-light text-moss'
                      : c.status === 'investigating'
                        ? 'border-gold/50 bg-gold/20 text-ochre'
                        : c.status === 'dismissed'
                          ? 'border-ink/20 bg-ink/10 text-stone'
                          : 'border-danger/40 bg-danger/10 text-danger'

                  return (
                    <article
                      key={c.id}
                      className="rounded-xl border border-ink/12 bg-paper/50 p-5 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${statusTone}`}>
                              {c.status}
                            </span>
                            <span className="rounded bg-ink px-2 py-0.5 font-mono text-[10px] text-gold">
                              {c.category}
                            </span>
                            {c.reference_code && (
                              <span className="font-mono text-xs font-semibold text-ochre">
                                Ref: {c.reference_code}
                              </span>
                            )}
                          </div>
                          <p className="mt-2 text-xs text-stone">
                            Reporter: <strong className="font-mono text-ink">{c.reporter_email}</strong> · Submitted{' '}
                            {new Date(c.created_at).toLocaleString()}
                          </p>
                        </div>
                      </div>

                      <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink-3">
                        {c.description}
                      </p>

                      <div className="flex flex-col gap-3 border-t border-ink/10 pt-3 sm:flex-row sm:items-center sm:justify-between">
                        <input
                          type="text"
                          value={complaintNotesMap[c.id] ?? c.resolution_notes ?? ''}
                          onChange={(e) =>
                            setComplaintNotesMap((prev) => ({
                              ...prev,
                              [c.id]: e.target.value,
                            }))
                          }
                          placeholder="Add internal compliance / resolution notes..."
                          className="field !min-h-[38px] !py-1.5 !text-xs sm:max-w-md"
                        />
                        <div className="flex flex-wrap gap-1.5">
                          {(['open', 'investigating', 'resolved', 'dismissed'] as const).map((nextSt) => (
                            <button
                              key={nextSt}
                              type="button"
                              disabled={busyId === c.id || c.status === nextSt}
                              onClick={() => void handleUpdateComplaint(c, nextSt)}
                              className={`rounded-md border px-2.5 py-1.5 font-mono text-[10px] font-semibold uppercase transition disabled:opacity-45 ${
                                nextSt === 'resolved'
                                  ? 'border-moss/40 bg-moss-light text-moss hover:bg-moss hover:text-paper'
                                  : nextSt === 'investigating'
                                    ? 'border-gold/50 bg-gold/20 text-ochre hover:bg-gold hover:text-ink'
                                    : nextSt === 'dismissed'
                                      ? 'border-ink/20 bg-white text-stone hover:border-ink'
                                      : 'border-danger/35 bg-danger/10 text-danger hover:bg-danger hover:text-paper'
                              }`}
                            >
                              {nextSt}
                            </button>
                          ))}
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 7: SUBSCRIPTIONS & BILLING GOVERNANCE */}
        {activeTab === 'billing' && (
          <AdminSubscriptionsTab
            plans={billingPlans}
            payments={billingPayments}
            subscriptions={billingSubs}
            accountsLedger={billingLedger}
            warning={billingWarning}
            onRefresh={loadGovernanceTelemetry}
            onFeedback={setFeedback}
          />
        )}

        {/* TAB 8: KNOWLEDGE & NEWS DESK PUBLISHER */}
        {activeTab === 'knowledge' && (
          <AdminKnowledgeTab onFeedback={setFeedback} />
        )}

        {/* TAB 9: MINERAL PRICES BENCHMARK GOVERNANCE (Isolated via MarketDataContext) */}
        {activeTab === 'minerals' && (
          <AdminMineralsTab onFeedback={setFeedback} />
        )}

        {/* Quick Icon Legend / Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#57534E]">
          <span className="inline-flex items-center gap-1.5">
            <Briefcase size={13} /> All moderation changes are enforced server-side and recorded in the immutable audit trail.
          </span>
          <span className="inline-flex items-center gap-1.5 font-mono">
            <FileText size={13} /> Live Supabase Sync Active
          </span>
        </div>
      </div>

      {activeAdminDataRoomModal && (
        <OwnerDataRoomManagerModal
          opportunityId={activeAdminDataRoomModal.opportunityId}
          opportunityTitle={activeAdminDataRoomModal.opportunityTitle}
          mode="owner"
          canUpload={true}
          onClose={() => setActiveAdminDataRoomModal(null)}
        />
      )}
    </div>
  )
}


const AdminMineralsTab = memo(function AdminMineralsTab({
  onFeedback,
}: {
  onFeedback: (fb: { type: 'success' | 'error'; message: string }) => void
}) {
  const mineralBenchmarks = useMarketPrices()
  const [editingMineral, setEditingMineral] = useState<MineralPriceRecord | null>(null)
  const [editWorldPrice, setEditWorldPrice] = useState('')
  const [editLocalPrice, setEditLocalPrice] = useState('')
  const [editBuyingPrice, setEditBuyingPrice] = useState('')
  const [editTrendPct, setEditTrendPct] = useState('')

  const handleSaveMineralEdit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingMineral) return
    const res = await adminUpdateMineralPrice({
      id: editingMineral.id,
      world_market_price_usd: Number(editWorldPrice),
      local_market_price_usd: Number(editLocalPrice),
      buying_centre_price_usd: Number(editBuyingPrice),
      trend_percentage: Number(editTrendPct) || 0,
    })
    if (res.error) {
      onFeedback({ type: 'error', message: res.error })
      return
    }
    setEditingMineral(null)
    onFeedback({ type: 'success', message: `Updated ${editingMineral.mineral_name} benchmarks.` })
  }

  const handleSyncMinerals = async () => {
    const res = await adminSyncLiveMarketBenchmarks()
    if (res.error) {
      onFeedback({ type: 'error', message: res.error })
      return
    }
    onFeedback({ type: 'success', message: `Synchronized ${res.records.length} mineral benchmarks.` })
  }

  return (
    <section className="space-y-5 rounded-2xl border border-ink/12 bg-white/85 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold">
            Indicative Mineral Price Benchmarks (`public.mineral_prices`)
          </h2>
          <p className="text-xs text-stone">Manage LBMA/LME and Tume ya Madini statutory pricing tiers.</p>
        </div>
        <button
          type="button"
          onClick={() => void handleSyncMinerals()}
          className="btn-primary !py-2 !px-4 text-xs"
        >
          <RefreshCw size={13} /> Sync Live Market Benchmarks
        </button>
      </div>

      {editingMineral && (
        <form onSubmit={handleSaveMineralEdit} className="grid gap-3 rounded-xl border border-ochre/40 bg-paper p-4 sm:grid-cols-5 sm:items-end">
          <div className="sm:col-span-5 font-display text-base font-semibold">
            Editing {editingMineral.mineral_name} ({editingMineral.symbol})
          </div>
          <div>
            <label htmlFor="mineral-edit-world" className="label !mb-1 !text-[10px]">
              World Spot (USD)
            </label>
            <input id="mineral-edit-world" type="number" inputMode="decimal" step="any" value={editWorldPrice} onChange={(e) => setEditWorldPrice(e.target.value)} placeholder="e.g. 2650" className="field !min-h-[44px] sm:!min-h-[36px] !text-base sm:!text-xs tabular-nums" />
          </div>
          <div>
            <label htmlFor="mineral-edit-local" className="label !mb-1 !text-[10px]">
              Soko la Madini (USD)
            </label>
            <input id="mineral-edit-local" type="number" inputMode="decimal" step="any" value={editLocalPrice} onChange={(e) => setEditLocalPrice(e.target.value)} placeholder="e.g. 2465" className="field !min-h-[44px] sm:!min-h-[36px] !text-base sm:!text-xs tabular-nums" />
          </div>
          <div>
            <label htmlFor="mineral-edit-buying" className="label !mb-1 !text-[10px]">
              Buying Centre (USD)
            </label>
            <input id="mineral-edit-buying" type="number" inputMode="decimal" step="any" value={editBuyingPrice} onChange={(e) => setEditBuyingPrice(e.target.value)} placeholder="e.g. 2320" className="field !min-h-[44px] sm:!min-h-[36px] !text-base sm:!text-xs tabular-nums" />
          </div>
          <div>
            <label htmlFor="mineral-edit-trend" className="label !mb-1 !text-[10px]">
              24h Trend (%)
            </label>
            <input id="mineral-edit-trend" type="number" inputMode="decimal" step="any" value={editTrendPct} onChange={(e) => setEditTrendPct(e.target.value)} placeholder="e.g. 1.25" className="field !min-h-[44px] sm:!min-h-[36px] !text-base sm:!text-xs tabular-nums" />
          </div>
          <div className="flex gap-2">
            <button type="submit" className="btn-primary !min-h-[44px] sm:!min-h-[36px] !py-1.5 !px-3 text-xs">Save</button>
            <button type="button" onClick={() => setEditingMineral(null)} className="min-h-[44px] sm:!min-h-[36px] rounded border border-ink/20 px-3 text-xs font-medium">Cancel</button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
        {mineralBenchmarks.map((m) => (
          <div key={m.id} className="rounded-xl border border-ink/12 bg-paper/60 p-4">
            <div className="flex items-center justify-between">
              <span className="font-display font-semibold">{m.mineral_name}</span>
              <span className="rounded bg-ink px-2 py-0.5 font-mono text-[10px] text-gold">{m.symbol}</span>
            </div>
            <div className="mt-2 space-y-1 font-mono text-xs text-stone tabular-nums">
              <div>World: <strong className="text-ink">${m.world_market_price_usd}</strong></div>
              <div>Soko la Madini: <strong className="text-ink">${m.local_market_price_usd}</strong></div>
              <div>Buying Centre: <strong className="text-ink">${m.buying_centre_price_usd}</strong></div>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingMineral(m)
                setEditWorldPrice(String(m.world_market_price_usd))
                setEditLocalPrice(String(m.local_market_price_usd))
                setEditBuyingPrice(String(m.buying_centre_price_usd))
                setEditTrendPct(String(m.trend_percentage))
              }}
              className="mt-3 rounded border border-ink/20 bg-white px-2.5 py-1 text-xs font-semibold text-ochre hover:border-ochre"
            >
              Edit Rates
            </button>
          </div>
        ))}
      </div>
    </section>
  )
})

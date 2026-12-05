import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowRight,
  Bell,
  Briefcase,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  Copy,
  Crosshair,
  Edit3,
  ExternalLink,
  FolderLock,
  Inbox,
  Lock,
  LogOut,
  MapPin,
  Send,
  Sparkles,
  UserCheck,
  UserCircle2,
  Wrench,
  X,
} from 'lucide-react'
import {
  fetchGroundedUserData,
  fetchMyLatestVerificationSubmission,
  signOutUser,
  useAuthState,
  type MyLatestVerificationSubmission,
} from '../lib/supabaseAuth'
import { useLanguageUi } from '../i18n'
import { DashboardWorkspaceSkeleton } from '../components/Skeletons'
import { AccountVerificationStatusPill } from '../components/OneTimeVerificationGate'
import CounterpartyAlertButton from '../components/CounterpartyAlertButton'
import CounterpartyAvatar from '../components/CounterpartyAvatar'
import ExecutiveDossierExportButton from '../components/ExecutiveDossierExportButton'
import OwnerDataRoomManagerModal from '../components/OwnerDataRoomManagerModal'
import ProfileAvatarUploader from '../components/ProfileAvatarUploader'
import { VerifiedCounterpartyBadge } from '../components/VerificationBadge'
import {
  AVATAR_UPDATED_EVENT,
  resolveVerifiedCounterpartyAvatars,
} from '../lib/avatarUpload'
import {
  getSubscriptionTierLabel,
  resolveAccountPublishingGate,
} from '../lib/accountEntitlement'
import { useSubscription } from '../lib/subscriptions'
import {
  ENGAGEMENT_UPDATED_EVENT,
  fetchMyListingInquiries,
  ownerSetListingStatus,
  ownerUpdateListingDetails,
  updateListingInquiryStatus,
} from '../lib/listingEngagement'
import {
  fetchMyJvDataRoomRequests,
  JV_DATA_ROOM_UPDATED_EVENT,
  updateJvDataRoomRequestDecision,
} from '../lib/jvDataRoom'
import {
  FOLLOWS_UPDATED_EVENT,
  fetchMyUserNotifications,
  markUserNotificationRead,
  saveFollowedCounterpartyNote,
  useFollowedCounterparties,
} from '../lib/counterpartyFollows'
import { formatOpportunityCategory } from '../lib/opportunityCategories'
import {
  buildPublicCounterpartyUrl,
  copyTextToClipboard,
  fetchMyPublicProfileSlug,
  resolveCounterpartySlugParam,
  resolveVerifiedCounterpartySlugs,
} from '../lib/publicCounterparty'
import { formatServiceCategory } from '../lib/serviceCategories'
import { parseAndValidateTanzaniaCoordinates } from '../lib/tanzaniaCoordinates'
import { mergeRecordsById, mergeSingleRecord } from '../lib/mergeRecords'
import {
  buildDefaultDeadlineLocalValue,
  formatListingTimelineLabel,
  fromDateTimeLocalValue,
  getPriorityBadgeLabel,
  resolveListingDeadlineIso,
  toDateTimeLocalValue,
  type ListingTimelineMode,
} from '../lib/listingLifecycle'
import type {
  JvDataRoomRequestRecord,
  JvDataRoomRequestStatus,
  ListingInquiryRecord,
  ListingInquiryStatus,
  UserNotificationRecord,
  UserOpportunityRecord,
  UserProfile,
  UserServiceRecord,
} from '../types/database'

export const Route = createFileRoute('/dashboard')({
  validateSearch: (
    s: Record<string, unknown>,
  ): {
    tab?: WorkspaceTab
    edit?: string
    editType?: 'opportunity' | 'service'
  } => ({
    tab:
      s.tab === 'listings' ||
      s.tab === 'rfqs_alerts' ||
      s.tab === 'followed' ||
      s.tab === 'account'
        ? s.tab
        : undefined,
    edit: typeof s.edit === 'string' && s.edit.trim() ? s.edit.trim() : undefined,
    editType:
      s.editType === 'opportunity' || s.editType === 'service'
        ? s.editType
        : undefined,
  }),
  head: () => ({ meta: [{ title: 'Workspace Dashboard — MineConnect' }] }),
  component: DashboardRouteComponent,
})

type WorkspaceTab = 'listings' | 'rfqs_alerts' | 'followed' | 'account'
type ListingDisplayStatus = 'Live' | 'Paused' | 'Closed'

interface UnifiedListingRow {
  id: string
  type: 'opportunity' | 'service'
  isProcurementTender?: boolean
  title: string
  description: string
  referenceCode: string
  categoryLabel: string
  commodityLabel: string | null
  regionLabel: string
  districtLabel: string | null
  rawLocation: string
  precision: 'Exact GPS' | 'District-level'
  status: ListingDisplayStatus
  inquiryCount: number
  createdAt: string
  deadlineAt: string | null
  priorityBadge: string | null
  timelineShortLabel: string
  isExpiringSoon: boolean
  expiryNotifiedAt: string | null
}

const INQUIRY_STATUSES: readonly ListingInquiryStatus[] = [
  'New',
  'Responded',
  'Archived',
]

function resolveListingStatus(
  rawStatus?: string | null,
  approved?: boolean,
): ListingDisplayStatus {
  const s = String(rawStatus ?? '').trim().toLowerCase()
  if (s === 'archived' || s === 'rejected' || s === 'closed') return 'Closed'
  if (s === 'hidden' || s === 'paused' || s === 'suspended') return 'Paused'
  if (approved || s === 'active' || s === 'approved') return 'Live'
  return 'Paused'
}

function listingStatusBadgeClasses(status: ListingDisplayStatus): string {
  switch (status) {
    case 'Live':
      return 'border-[#B7D7C4] bg-[#E7F3EC] text-[#14532D]'
    case 'Paused':
      return 'border-[#E6C57A] bg-[#FEF3C7] text-[#78350F]'
    default:
      return 'border-[#D6CEC0] bg-[#EFEAE0] text-[#57534E]'
  }
}

function inquiryStatusPillClasses(status: ListingInquiryStatus): string {
  switch (status) {
    case 'Responded':
      return 'border-[#B7D7C4] bg-[#E7F3EC] text-[#14532D]'
    case 'Archived':
      return 'border-[#DDD4C4] bg-[#F3EFE6] text-[#57534E]'
    default:
      return 'border-[#E6C57A] bg-[#FEF3C7] text-[#78350F]'
  }
}

function dataRoomStatusPillClasses(status: JvDataRoomRequestStatus): string {
  switch (status) {
    case 'approved':
      return 'border-[#B7D7C4] bg-[#E7F3EC] text-[#14532D]'
    case 'pending':
      return 'border-[#E6C57A] bg-[#FEF3C7] text-[#78350F]'
    default:
      return 'border-[#E5B4B4] bg-[#FEE2E2] text-[#7F1D1D]'
  }
}

function formatCounterpartyKindLabel(kind?: string | null): string {
  switch ((kind || '').toLowerCase()) {
    case 'opportunity_issuer':
      return 'Mine Operator / Licence Holder'
    case 'service_provider':
      return 'Company / Service Provider'
    case 'individual':
      return 'Individual / Specialist'
    default:
      return 'Verified Counterparty'
  }
}

function parseLocationAndPrecision(
  structuredDetails: unknown,
  fallbackLocation: string,
): {
  regionLabel: string
  districtLabel: string | null
  precision: 'Exact GPS' | 'District-level'
} {
  const details =
    structuredDetails && typeof structuredDetails === 'object'
      ? (structuredDetails as Record<string, unknown>)
      : null

  const parts = fallbackLocation
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)

  const regionFromDetails =
    typeof details?.region === 'string' && details.region.trim()
      ? details.region.trim()
      : parts.length > 1
        ? parts[parts.length - 1]
        : parts[0] || 'Tanzania'

  const districtFromDetails =
    typeof details?.district === 'string' && details.district.trim()
      ? details.district.trim()
      : parts.length > 1
        ? parts[0]
        : null

  let hasExactGps = false
  if (
    typeof details?.latitude === 'number' &&
    typeof details?.longitude === 'number'
  ) {
    hasExactGps = parseAndValidateTanzaniaCoordinates(
      `${details.latitude}, ${details.longitude}`,
    ).ok
  } else if (
    typeof details?.coordinates === 'string' &&
    details.coordinates.trim()
  ) {
    hasExactGps = parseAndValidateTanzaniaCoordinates(details.coordinates).ok
  }

  return {
    regionLabel: regionFromDetails,
    districtLabel:
      districtFromDetails &&
      districtFromDetails.toLowerCase() !== regionFromDetails.toLowerCase()
        ? districtFromDetails
        : null,
    precision: hasExactGps ? 'Exact GPS' : 'District-level',
  }
}

export function DashboardRouteComponent() {
  const navigate = useNavigate()
  const searchParams = Route.useSearch()
  const { lang, ui, formatDate, dateLocale } = useLanguageUi()
  const { session, profile: authProfile, isAdmin, loading: authLoading } = useAuthState()
  const {
    planId,
    isPaidActive,
    canAccessDataRoom,
    entitlements,
    refreshSubscription,
  } = useSubscription()
  const { follows } = useFollowedCounterparties()

  const [activeTab, setActiveTab] = useState<WorkspaceTab>(
    () => searchParams.tab ?? 'listings',
  )
  const [listingFilter, setListingFilter] = useState<'all' | 'opportunity' | 'service'>(
    'all',
  )

  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [avatarOverride, setAvatarOverride] = useState<string | null | undefined>(
    undefined,
  )
  const [latestVerificationSubmission, setLatestVerificationSubmission] =
    useState<MyLatestVerificationSubmission | null>(null)
  const [userOpportunities, setUserOpportunities] = useState<UserOpportunityRecord[]>([])
  const [userServices, setUserServices] = useState<UserServiceRecord[]>([])
  const [incomingInquiries, setIncomingInquiries] = useState<ListingInquiryRecord[]>([])
  const [sentInquiries, setSentInquiries] = useState<ListingInquiryRecord[]>([])
  const [notifications, setNotifications] = useState<UserNotificationRecord[]>([])
  const [initialDataLoading, setInitialDataLoading] = useState(true)

  // Interactive isolated state (edit modal, inquiry drawer, action feedback)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [actionBanner, setActionBanner] = useState<{
    type: 'ok' | 'err'
    text: string
  } | null>(null)
  const [editingListing, setEditingListing] = useState<UnifiedListingRow | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editLocation, setEditLocation] = useState('')
  const [editTimelineMode, setEditTimelineMode] = useState<ListingTimelineMode>('ongoing')
  const [editDeadlineLocal, setEditDeadlineLocal] = useState('')
  const [savingEdit, setSavingEdit] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)
  const deepLinkedEditRef = useRef<string | null>(null)
  const [inspectingInquiry, setInspectingInquiry] =
    useState<ListingInquiryRecord | null>(null)
  const [myPublicSlug, setMyPublicSlug] = useState<string | null>(null)
  const [copiedProfileLink, setCopiedProfileLink] = useState(false)
  const [followedSlugMap, setFollowedSlugMap] = useState<Record<string, string>>({})
  const [followedAvatarMap, setFollowedAvatarMap] = useState<Record<string, string>>({})
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({})
  const [savingNoteId, setSavingNoteId] = useState<string | null>(null)
  const [savedNoteId, setSavedNoteId] = useState<string | null>(null)
  const [incomingDataRoomRequests, setIncomingDataRoomRequests] = useState<
    JvDataRoomRequestRecord[]
  >([])
  const [outgoingDataRoomRequests, setOutgoingDataRoomRequests] = useState<
    JvDataRoomRequestRecord[]
  >([])
  const [dataRoomNoteDrafts, setDataRoomNoteDrafts] = useState<
    Record<string, string>
  >({})
  const [activeDataRoomModal, setActiveDataRoomModal] = useState<{
    opportunityId: string
    opportunityTitle: string
    mode: 'owner' | 'requester'
  } | null>(null)

  const currentUserId = session?.user.id ?? null
  const loadedUserIdRef = useRef<string | null>(null)
  const hasLoadedOnceRef = useRef(false)

  const loadWorkspaceData = useCallback(async () => {
    try {
      const [grounded, latestVerif, inquiriesRes, notifRows, slugRes, dataRoomRes] =
        await Promise.all([
          fetchGroundedUserData(),
          fetchMyLatestVerificationSubmission(),
          fetchMyListingInquiries(),
          fetchMyUserNotifications(),
          fetchMyPublicProfileSlug(),
          fetchMyJvDataRoomRequests(),
        ])
      setProfile((prev) => mergeSingleRecord(prev, grounded.profile))
      if (grounded.profile) {
        setAvatarOverride(undefined)
      }
      setLatestVerificationSubmission(latestVerif)
      setUserOpportunities((prev) =>
        mergeRecordsById(prev, grounded.userOpportunities),
      )
      setUserServices((prev) => mergeRecordsById(prev, grounded.userServices))
      setIncomingInquiries(inquiriesRes.incoming)
      setSentInquiries(inquiriesRes.sent)
      setNotifications(notifRows)
      setIncomingDataRoomRequests(dataRoomRes.incoming)
      setOutgoingDataRoomRequests(dataRoomRes.outgoing)
      if (slugRes.verified && slugRes.slug) {
        setMyPublicSlug(slugRes.slug)
      } else {
        setMyPublicSlug(null)
      }
      hasLoadedOnceRef.current = true
    } finally {
      setInitialDataLoading(false)
    }
  }, [])

  const applyAvatarUpdate = useCallback(
    (nextUrl: string | null) => {
      setAvatarOverride(nextUrl)
      setProfile((prev) => {
        const base = prev ?? authProfile
        if (base) {
          return {
            ...base,
            avatar_url: nextUrl,
            updated_at: new Date().toISOString(),
          }
        }
        return prev
      })
    },
    [authProfile],
  )

  const displayedAvatarUrl =
    avatarOverride !== undefined
      ? avatarOverride
      : (profile?.avatar_url ?? authProfile?.avatar_url ?? null)

  useEffect(() => {
    if (authLoading) return
    if (!currentUserId) {
      loadedUserIdRef.current = null
      hasLoadedOnceRef.current = false
      setAvatarOverride(undefined)
      void navigate({ to: '/login' })
      return
    }
    if (loadedUserIdRef.current === currentUserId) return
    loadedUserIdRef.current = currentUserId
    setAvatarOverride(undefined)
    void loadWorkspaceData()
  }, [authLoading, currentUserId, navigate, loadWorkspaceData])

  useEffect(() => {
    if (!currentUserId) return
    const onRefresh = () => {
      void loadWorkspaceData()
    }
    const onAvatarUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent<{ avatarUrl?: string | null }>).detail
      if (detail && 'avatarUrl' in detail) {
        applyAvatarUpdate(detail.avatarUrl ?? null)
      }
    }
    window.addEventListener(ENGAGEMENT_UPDATED_EVENT, onRefresh)
    window.addEventListener(FOLLOWS_UPDATED_EVENT, onRefresh)
    window.addEventListener(JV_DATA_ROOM_UPDATED_EVENT, onRefresh)
    window.addEventListener(AVATAR_UPDATED_EVENT, onAvatarUpdated)
    return () => {
      window.removeEventListener(ENGAGEMENT_UPDATED_EVENT, onRefresh)
      window.removeEventListener(FOLLOWS_UPDATED_EVENT, onRefresh)
      window.removeEventListener(JV_DATA_ROOM_UPDATED_EVENT, onRefresh)
      window.removeEventListener(AVATAR_UPDATED_EVENT, onAvatarUpdated)
    }
  }, [currentUserId, loadWorkspaceData, applyAvatarUpdate])

  useEffect(() => {
    if (!copiedProfileLink) return
    const t = window.setTimeout(() => setCopiedProfileLink(false), 2500)
    return () => window.clearTimeout(t)
  }, [copiedProfileLink])

  useEffect(() => {
    if (follows.length === 0) return
    const ids = follows.map((f) => f.counterparty_id)
    let active = true
    void Promise.all([
      resolveVerifiedCounterpartySlugs(ids),
      resolveVerifiedCounterpartyAvatars(ids),
    ]).then(([resolvedSlugs, resolvedAvatars]) => {
      if (!active) return
      if (Object.keys(resolvedSlugs).length > 0) {
        setFollowedSlugMap((prev) => ({ ...prev, ...resolvedSlugs }))
      }
      if (Object.keys(resolvedAvatars).length > 0) {
        setFollowedAvatarMap((prev) => ({ ...prev, ...resolvedAvatars }))
      }
    })
    return () => {
      active = false
    }
  }, [follows])

  useEffect(() => {
    if (!savedNoteId) return
    const t = window.setTimeout(() => setSavedNoteId(null), 2500)
    return () => window.clearTimeout(t)
  }, [savedNoteId])

  const verificationGate = useMemo(
    () =>
      resolveAccountPublishingGate({
        planId,
        isPaidActive,
        isAdmin,
        profile,
        activeListingsCount: entitlements.active_listings_count,
        maxActiveListings: entitlements.max_active_listings,
      }),
    [
      planId,
      isPaidActive,
      isAdmin,
      profile,
      entitlements.active_listings_count,
      entitlements.max_active_listings,
    ],
  )

  const canMaintainLiveListings =
    isAdmin ||
    (verificationGate.verification_status === 'verified' &&
      isPaidActive &&
      (verificationGate.subscription_tier === 'operator_pro' ||
        verificationGate.subscription_tier === 'institutional'))

  const inquiryCountsByListingId = useMemo(() => {
    const map = new Map<string, number>()
    for (const inq of incomingInquiries) {
      map.set(inq.listing_id, (map.get(inq.listing_id) ?? 0) + 1)
    }
    return map
  }, [incomingInquiries])

  const unifiedListings = useMemo<UnifiedListingRow[]>(() => {
    const normalizeEffectiveStatus = (
      rawStatus?: string | null,
      approved?: boolean,
    ): ListingDisplayStatus => {
      const resolved = resolveListingStatus(rawStatus, approved)
      if (resolved === 'Live' && !canMaintainLiveListings) {
        return 'Paused'
      }
      return resolved
    }

    const oppRows: UnifiedListingRow[] = userOpportunities.map((opp) => {
      const details =
        opp.structured_details && typeof opp.structured_details === 'object'
          ? (opp.structured_details as Record<string, unknown>)
          : null
      const commodity =
        typeof details?.primaryCommodity === 'string' && details.primaryCommodity.trim()
          ? details.primaryCommodity.trim()
          : typeof details?.commodity === 'string' && details.commodity.trim()
            ? details.commodity.trim()
            : null
      const isProcurementTender =
        opp.opportunity_mode === 'procurement_tender' ||
        details?.opportunityMode === 'procurement_tender'
      const deadlineRaw = opp.submission_deadline || opp.deadline || ''
      const deadlineMs = deadlineRaw
        ? Date.parse(
            /^\d{4}-\d{2}-\d{2}$/.test(deadlineRaw)
              ? `${deadlineRaw}T23:59:59Z`
              : deadlineRaw,
          )
        : Number.NaN
      const isExpiredTender =
        isProcurementTender && !Number.isNaN(deadlineMs) && deadlineMs <= Date.now()
      const loc = parseLocationAndPrecision(opp.structured_details, opp.location)
      const deadlineIso = resolveListingDeadlineIso(opp)
      const timelineInfo = formatListingTimelineLabel(opp, lang)
      return {
        id: opp.id,
        type: 'opportunity',
        isProcurementTender,
        title: opp.title,
        description: opp.description,
        referenceCode: opp.reference_code,
        categoryLabel: formatOpportunityCategory(opp),
        commodityLabel: commodity,
        regionLabel: loc.regionLabel,
        districtLabel: loc.districtLabel,
        rawLocation: opp.location,
        precision: loc.precision,
        status: isExpiredTender || timelineInfo.isExpired
          ? 'Closed'
          : normalizeEffectiveStatus(opp.status, opp.approved),
        inquiryCount: inquiryCountsByListingId.get(opp.id) ?? 0,
        createdAt: opp.created_at,
        deadlineAt: deadlineIso,
        priorityBadge: getPriorityBadgeLabel(opp, lang),
        timelineShortLabel: timelineInfo.shortLabel,
        isExpiringSoon: timelineInfo.isExpiringSoon,
        expiryNotifiedAt: opp.expiry_notified_at ?? null,
      }
    })

    const srvRows: UnifiedListingRow[] = userServices.map((srv) => {
      const loc = parseLocationAndPrecision(
        srv.structured_details,
        srv.regional_coverage,
      )
      const deadlineIso = resolveListingDeadlineIso(srv)
      const timelineInfo = formatListingTimelineLabel(srv, lang)
      return {
        id: srv.id,
        type: 'service',
        title: srv.service_name,
        description: srv.scope_description,
        referenceCode: srv.reference_code,
        categoryLabel: formatServiceCategory(srv),
        commodityLabel: null,
        regionLabel: loc.regionLabel,
        districtLabel: loc.districtLabel,
        rawLocation: srv.regional_coverage,
        precision: loc.precision,
        status: timelineInfo.isExpired
          ? 'Closed'
          : normalizeEffectiveStatus(srv.status, srv.approved),
        inquiryCount: inquiryCountsByListingId.get(srv.id) ?? 0,
        createdAt: srv.created_at,
        deadlineAt: deadlineIso,
        priorityBadge: getPriorityBadgeLabel(srv, lang),
        timelineShortLabel: timelineInfo.shortLabel,
        isExpiringSoon: timelineInfo.isExpiringSoon,
        expiryNotifiedAt: srv.expiry_notified_at ?? null,
      }
    })

    return [...oppRows, ...srvRows].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    )
  }, [
    userOpportunities,
    userServices,
    inquiryCountsByListingId,
    canMaintainLiveListings,
    lang,
  ])

  const openEditModal = useCallback((row: UnifiedListingRow) => {
    setEditingListing(row)
    setEditTitle(row.title)
    setEditDescription(row.description)
    setEditLocation(row.rawLocation)
    if (row.deadlineAt) {
      setEditTimelineMode('deadline')
      setEditDeadlineLocal(toDateTimeLocalValue(row.deadlineAt))
    } else {
      setEditTimelineMode('ongoing')
      setEditDeadlineLocal(buildDefaultDeadlineLocalValue(30))
    }
    setEditError(null)
  }, [])

  // Deep-link support from pre-expiry email & in-app extension notices (`/dashboard?tab=listings&edit=<id>&editType=opportunity|service`)
  useEffect(() => {
    if (!searchParams.edit || unifiedListings.length === 0) return
    const key = `${searchParams.editType ?? 'any'}:${searchParams.edit}`
    if (deepLinkedEditRef.current === key) return
    const match = unifiedListings.find(
      (item) =>
        item.id === searchParams.edit &&
        (!searchParams.editType || item.type === searchParams.editType),
    )
    if (match) {
      deepLinkedEditRef.current = key
      setActiveTab('listings')
      openEditModal(match)
    }
  }, [searchParams.edit, searchParams.editType, unifiedListings, openEditModal])

  const filteredListings = useMemo(() => {
    if (listingFilter === 'all') return unifiedListings
    return unifiedListings.filter((item) => item.type === listingFilter)
  }, [unifiedListings, listingFilter])

  const liveListingsCount = useMemo(
    () => unifiedListings.filter((item) => item.status === 'Live').length,
    [unifiedListings],
  )

  if (
    (authLoading && !hasLoadedOnceRef.current) ||
    (currentUserId && initialDataLoading && !hasLoadedOnceRef.current && !profile)
  ) {
    return <DashboardWorkspaceSkeleton />
  }

  if (!session) {
    return null
  }

  const tierLabel = getSubscriptionTierLabel(verificationGate.subscription_tier)
  const newIncomingCount = incomingInquiries.filter((i) => i.status === 'New').length
  const pendingDataRoomCount = incomingDataRoomRequests.filter(
    (r) => r.status === 'pending',
  ).length
  const unreadNotifications = notifications.filter((n) => !n.is_read)
  const rfqAlertBadgeCount =
    newIncomingCount + unreadNotifications.length + pendingDataRoomCount
  const hasInstitutionalDataRoom =
    isAdmin || (isPaidActive && canAccessDataRoom)
  const verificationClarificationNote =
    latestVerificationSubmission?.reviewer_notes ||
    (verificationGate.verification_status === 'rejected'
      ? profile?.verification_notes || null
      : null)

  const handleSignOut = async () => {
    await signOutUser()
    void navigate({ to: '/login' })
  }

  const handleListingStatusChange = async (
    row: UnifiedListingRow,
    nextStatus: ListingDisplayStatus,
  ) => {
    if (nextStatus === row.status) return
    setActionBanner(null)
    const action: 'pause' | 'resume' | 'close' =
      nextStatus === 'Live'
        ? 'resume'
        : nextStatus === 'Closed'
          ? 'close'
          : 'pause'

    if (action === 'resume' && !isAdmin) {
      if (verificationGate.subscription_tier === 'explorer' || !isPaidActive) {
        setActionBanner({
          type: 'err',
          text: 'An active Operator Pro or Institutional / JV Desk plan is required to set listings Live.',
        })
        return
      }
      if (verificationGate.verification_status !== 'verified') {
        setActionBanner({
          type: 'err',
          text: 'Complete one-time account verification before setting listings Live.',
        })
        return
      }
      if (
        verificationGate.maxActiveListings >= 0 &&
        liveListingsCount >= verificationGate.maxActiveListings
      ) {
        setActionBanner({
          type: 'err',
          text: `Active listing limit reached (${liveListingsCount} / ${verificationGate.maxActiveListings} Live on Operator Pro). Pause or close another listing, or upgrade to Institutional / JV Desk.`,
        })
        return
      }
    }

    setBusyId(row.id)
    try {
      const res = await ownerSetListingStatus({
        listingType: row.type,
        listingId: row.id,
        action,
      })
      if (!res.ok) {
        setActionBanner({
          type: 'err',
          text: res.error || 'Unable to update listing status.',
        })
        return
      }
      setActionBanner({
        type: 'ok',
        text:
          action === 'pause'
            ? `"${row.title}" is now Paused and hidden from public directories.`
            : action === 'close'
              ? `"${row.title}" has been Closed and removed from active quotas.`
              : `"${row.title}" is now Live in public directories.`,
      })
      await Promise.all([loadWorkspaceData(), refreshSubscription()])
    } finally {
      setBusyId(null)
    }
  }

  const handleSavePrivateNote = async (followId: string, currentSavedNote?: string | null) => {
    setActionBanner(null)
    const draft =
      followId in noteDrafts ? noteDrafts[followId] : (currentSavedNote ?? '')
    setSavingNoteId(followId)
    try {
      const res = await saveFollowedCounterpartyNote(followId, draft)
      if (res.error) {
        setActionBanner({ type: 'err', text: res.error })
        return
      }
      setSavedNoteId(followId)
    } finally {
      setSavingNoteId(null)
    }
  }

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingListing) return
    setEditError(null)
    let nextDeadlineIso: string | null = null
    if (editTimelineMode === 'deadline') {
      nextDeadlineIso = fromDateTimeLocalValue(editDeadlineLocal)
      if (!nextDeadlineIso || Date.parse(nextDeadlineIso) <= Date.now()) {
        setEditError(
          ui(
            'Choose a future closing date and time, or switch to Ongoing / Open-Ended.',
            'Chagua tarehe na saa ijayo ya mwisho, au chagua Endelevu / Bila Mwisho.',
            'Elija una fecha y hora futura, o cambie a Continuo / Sin Fecha Límite.',
          ),
        )
        return
      }
    }
    setSavingEdit(true)
    try {
      const res = await ownerUpdateListingDetails({
        listingType: editingListing.type,
        listingId: editingListing.id,
        title: editTitle,
        description: editDescription,
        location: editLocation,
        deadlineAt: nextDeadlineIso,
        updateDeadline: true,
      })
      if (!res.ok) {
        setEditError(res.error || 'Unable to save changes.')
        return
      }
      setActionBanner({
        type: 'ok',
        text: `Updated "${editTitle.trim()}".`,
      })
      setEditingListing(null)
      await loadWorkspaceData()
    } finally {
      setSavingEdit(false)
    }
  }

  const handleInquiryStatusChange = async (
    inquiryId: string,
    nextStatus: ListingInquiryStatus,
  ) => {
    setActionBanner(null)
    setBusyId(inquiryId)
    try {
      const res = await updateListingInquiryStatus(inquiryId, nextStatus)
      if (res.error) {
        setActionBanner({ type: 'err', text: res.error })
        return
      }
      setIncomingInquiries((prev) =>
        prev.map((item) =>
          item.id === inquiryId ? { ...item, status: nextStatus } : item,
        ),
      )
      setInspectingInquiry((prev) =>
        prev && prev.id === inquiryId ? { ...prev, status: nextStatus } : prev,
      )
      setActionBanner({
        type: 'ok',
        text: `Inquiry marked as "${nextStatus}".`,
      })
    } finally {
      setBusyId(null)
    }
  }

  const handleMarkNotificationRead = async (notificationId: string) => {
    setBusyId(notificationId)
    try {
      const res = await markUserNotificationRead(notificationId)
      if (res.ok) {
        setNotifications((prev) =>
          prev.map((n) => (n.id === notificationId ? { ...n, is_read: true } : n)),
        )
      }
    } finally {
      setBusyId(null)
    }
  }

  const handleDataRoomDecision = async (
    requestId: string,
    decision: 'approved' | 'declined' | 'revoked',
  ) => {
    setActionBanner(null)
    setBusyId(requestId)
    try {
      const note = dataRoomNoteDrafts[requestId] ?? ''
      const res = await updateJvDataRoomRequestDecision(
        requestId,
        decision,
        note.trim() || null,
      )
      if (res.error || !res.request) {
        setActionBanner({
          type: 'err',
          text: res.error || 'Could not update JV Data Room access decision.',
        })
        return
      }
      setIncomingDataRoomRequests((prev) =>
        prev.map((r) => (r.id === requestId ? res.request! : r)),
      )
      setActionBanner({
        type: 'ok',
        text:
          decision === 'approved'
            ? 'JV Data Room access approved. The Institutional requester can now download confidential files for this Opportunity.'
            : decision === 'revoked'
              ? 'JV Data Room access revoked immediately.'
              : 'JV Data Room request declined.',
      })
    } finally {
      setBusyId(null)
    }
  }

  const localizeInquiryStatus = (st: ListingInquiryStatus) =>
    st === 'Responded'
      ? ui('Responded', 'Imeshajibiwa', 'Respondido')
      : st === 'Archived'
        ? ui('Archived', 'Imehifadhiwa', 'Archivado')
        : ui('New', 'Mpya', 'Nuevo')

  const localizeDataRoomStatus = (st: JvDataRoomRequestStatus) =>
    st === 'approved'
      ? ui('Approved', 'Imeidhinishwa', 'Aprobado')
      : st === 'pending'
        ? ui('Pending', 'Inasubiri', 'Pendiente')
        : st === 'revoked'
          ? ui('Revoked', 'Imefutwa', 'Revocado')
          : ui('Declined', 'Imekataliwa', 'Rechazado')

  const tabs: Array<{
    id: WorkspaceTab
    label: string
    icon: typeof Briefcase
    badge?: string
  }> = [
    {
      id: 'listings',
      label: ui('My Listings', 'Matangazo Yangu', 'Mis Anuncios'),
      icon: Briefcase,
      badge: String(unifiedListings.length),
    },
    {
      id: 'rfqs_alerts',
      label: ui('RFQs and Alerts', 'Maombi na Arifa', 'RFQs y Alertas'),
      icon: Inbox,
      badge:
        rfqAlertBadgeCount > 0
          ? `${rfqAlertBadgeCount} ${ui('new', 'mpya', 'nuevos')}`
          : undefined,
    },
    {
      id: 'followed',
      label: ui('Followed Counterparties', 'Washirika Unaowafuata', 'Contrapartes Seguidas'),
      icon: UserCheck,
      badge: String(follows.length),
    },
    {
      id: 'account',
      label: ui('Account and Plan', 'Akaunti na Mpango', 'Cuenta y Plan'),
      icon: UserCircle2,
    },
  ]

  return (
    <div
      data-language={lang}
      className="min-h-[100dvh] overflow-x-hidden bg-[#F3EFE6] pb-20 pt-[88px] text-[#1C1917] sm:pt-24"
    >
      <div className="mx-auto w-full max-w-[1920px] px-4 sm:px-6 lg:px-8 xl:px-10">
        {/* Clean Editorial Workspace Header */}
        <header className="flex flex-col justify-between gap-4 border-b border-[#E4DDD0] pb-6 sm:flex-row sm:items-end">
          <div className="flex min-w-0 items-center gap-4">
            <CounterpartyAvatar
              src={displayedAvatarUrl}
              name={profile?.company_name || profile?.full_name || session.user.fullName}
              size="lg"
            />
            <div className="min-w-0">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#B85D19]">
                {ui('Workspace Dashboard', 'Dashibodi ya Kazi', 'Panel de Trabajo')}
              </p>
              <h1 className="mt-1 truncate font-display text-3xl font-light text-[#1C1917] sm:text-4xl">
                {profile?.full_name || session.user.fullName}
              </h1>
              <p className="mt-0.5 truncate font-sans text-sm text-[#57534E]">
                {session.user.email}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] px-4 py-2 text-xs font-semibold text-[#1C1917] transition hover:border-[#1C1917] hover:bg-white"
            >
              <LogOut size={14} />
              <span>{ui('Sign Out', 'Toka', 'Cerrar Sesión')}</span>
            </button>
          </div>
        </header>

        {/* Clean 4-Tab Navigation Bar */}
        <nav
          role="tablist"
          aria-label="User Dashboard Sections"
          className="mt-6 flex items-center gap-2 overflow-x-auto pb-1"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon
            const isActive = activeTab === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  setActiveTab(tab.id)
                  setActionBanner(null)
                }}
                className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition sm:text-sm ${
                  isActive
                    ? 'border-[#B85D19] bg-[#B85D19] text-[#FAF8F5] shadow-2xs'
                    : 'border-[#DDD4C4] bg-[#FAF8F5] text-[#1C1917] hover:border-[#B85D19]/60 hover:text-[#B85D19]'
                }`}
              >
                <Icon size={15} />
                <span>{tab.label}</span>
                {tab.badge && (
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                      isActive
                        ? 'bg-white/20 text-[#FAF8F5]'
                        : 'bg-[#F3EFE6] text-[#57534E]'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            )
          })}
        </nav>

        {/* Action Feedback Banner */}
        {actionBanner && (
          <div
            role={actionBanner.type === 'err' ? 'alert' : 'status'}
            className={`mt-5 flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-xs sm:text-sm ${
              actionBanner.type === 'err'
                ? 'border-[#E5B4B4] bg-[#FEE2E2] text-[#7F1D1D]'
                : 'border-[#B7D7C4] bg-[#E7F3EC] text-[#14532D]'
            }`}
          >
            <div className="flex items-start gap-2">
              {actionBanner.type === 'err' ? (
                <AlertCircle size={16} className="mt-0.5 shrink-0" />
              ) : (
                <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
              )}
              <span>{actionBanner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionBanner(null)}
              aria-label="Dismiss notification"
              className="shrink-0 rounded p-0.5 opacity-70 hover:opacity-100"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* TAB 1 — MY LISTINGS */}
        {activeTab === 'listings' && (
          <section className="mt-6 rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-5 sm:p-7">
            <div className="flex flex-col justify-between gap-4 border-b border-[#E6DFD3] pb-5 lg:flex-row lg:items-center">
              <div>
                <h2 className="font-display text-2xl font-medium text-[#1C1917] sm:text-3xl">
                  {ui('My Listings', 'Matangazo Yangu', 'Mis Anuncios')}
                </h2>
                <p className="mt-1 font-sans text-sm text-[#57534E]">
                  {ui(
                    'Manage your published Mining Opportunities and Technical Services, pause or resume availability, and monitor incoming inquiry volume.',
                    'Simamia Fursa za Madini na Huduma za Kiufundi ulizochapisha, sitisha au rejesha upatikanaji na fuatilia maombi yanayoingia.',
                    'Gestione sus Oportunidades Mineras y Servicios Técnicos publicados, pause o reanude disponibilidad y siga sus consultas.',
                  )}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <ExecutiveDossierExportButton
                  profileSlug={myPublicSlug}
                  variant="button"
                />
                <Link
                  to="/dashboard/opportunities"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#B85D19] px-4 py-2.5 text-xs font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12] sm:text-sm"
                >
                  <Compass size={15} />
                  <span>{ui('Publish Opportunity', 'Chapisha Fursa', 'Publicar Oportunidad')}</span>
                </Link>
                <Link
                  to="/dashboard/services"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#1C1917] bg-white px-4 py-2.5 text-xs font-semibold text-[#1C1917] transition hover:bg-[#1C1917] hover:text-[#FAF8F5] sm:text-sm"
                >
                  <Wrench size={15} />
                  <span>{ui('Publish Service', 'Chapisha Huduma', 'Publicar Servicio')}</span>
                </Link>
              </div>
            </div>

            {/* Entitlement / Auto-Pause Notice when relevant */}
            {!canMaintainLiveListings && unifiedListings.length > 0 && (
              <div className="mt-5 flex flex-col justify-between gap-3 rounded-xl border border-[#E6C57A] bg-[#FEF3C7] p-4 sm:flex-row sm:items-center">
                <div className="flex items-start gap-2.5">
                  <AlertCircle size={15} className="mt-0.5 shrink-0 text-[#78350F]" />
                  <p className="text-xs leading-relaxed text-[#78350F] sm:text-sm">
                    {ui(
                      'Your listings are automatically Paused (hidden from public Opportunities, Services, and GIS Map discovery) and outgoing counterparty alerts are suppressed until both Verified Counterparty standing and an active paid subscription are restored.',
                      'Matangazo yako yamesitishwa kiotomatiki (yamefichwa kwa umma) hadi hali ya Mshirika Aliyethibitishwa na usajili hai wa malipo virejeshwe.',
                      'Sus anuncios están pausados automáticamente hasta restaurar el estado de Contraparte Verificada y una suscripción activa.',
                    )}
                  </p>
                </div>
                <Link
                  to={
                    verificationGate.verification_status !== 'verified'
                      ? '/verification'
                      : '/pricing'
                  }
                  className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-[#B85D19] px-4 py-2 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
                >
                  <span>
                    {verificationGate.verification_status !== 'verified'
                      ? ui('Check Verification', 'Kagua Uthibitishaji', 'Revisar Verificación')
                      : ui('Restore Plan', 'Rejesha Mpango', 'Restaurar Plan')}
                  </span>
                  <ArrowRight size={13} />
                </Link>
              </div>
            )}

            {verificationGate.subscription_tier === 'explorer' && unifiedListings.length === 0 && (
              <div className="mt-5 flex flex-col justify-between gap-3 rounded-xl border border-[#DDD4C4] bg-[#F3EFE6] p-4 sm:flex-row sm:items-center">
                <div className="flex items-start gap-2.5">
                  <Lock size={15} className="mt-0.5 shrink-0 text-[#B85D19]" />
                  <p className="text-xs leading-relaxed text-[#3F3F46] sm:text-sm">
                    {ui(
                      'Explorer accounts are view-only (0 active listings). Activate Operator Pro (up to 3 active listings) or Institutional / JV Desk (unlimited) to publish directly.',
                      'Akaunti za Explorer ni za kutazama pekee (matangazo 0 hai). Washa Operator Pro (hadi matangazo 3 hai) au Institutional / JV Desk (bila kikomo) ili kuchapisha moja kwa moja.',
                      'Las cuentas Explorer son de solo lectura (0 anuncios). Active Operator Pro (hasta 3) o Institutional / JV Desk (ilimitados) para publicar.',
                    )}
                  </p>
                </div>
                <Link
                  to="/pricing"
                  className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-[#B85D19] px-4 py-2 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
                >
                  <span>{ui('Upgrade Plan', 'Boresha Mpango', 'Mejorar Plan')}</span>
                  <ArrowRight size={13} />
                </Link>
              </div>
            )}

            {/* Type Filter Strip */}
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    ['all', `${ui('All', 'Zote', 'Todos')} (${unifiedListings.length})`],
                    ['opportunity', `${ui('Opportunities', 'Fursa', 'Oportunidades')} (${userOpportunities.length})`],
                    ['service', `${ui('Services', 'Huduma', 'Servicios')} (${userServices.length})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setListingFilter(key)}
                    className={`min-h-[36px] rounded-full border px-3.5 py-1 text-xs font-semibold transition ${
                      listingFilter === key
                        ? 'border-[#1C1917] bg-[#1C1917] text-[#FAF8F5]'
                        : 'border-[#DDD4C4] bg-white text-[#57534E] hover:border-[#B85D19] hover:text-[#1C1917]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {verificationGate.subscription_tier === 'operator_pro' && (
                <span className="font-sans text-xs font-medium text-[#57534E] tabular-nums">
                  {ui(
                    `${liveListingsCount} of 3 active listing slots used on Operator Pro`,
                    `Nafasi ${liveListingsCount} kati ya 3 za matangazo hai zimetumika kwenye Operator Pro`,
                    `${liveListingsCount} de 3 espacios activos usados en Operator Pro`,
                  )}
                </span>
              )}
            </div>

            {/* Listings List */}
            {filteredListings.length === 0 ? (
              <div className="mt-6 rounded-2xl border border-dashed border-[#DDD4C4] bg-[#F3EFE6]/60 px-6 py-12 text-center">
                <h3 className="font-display text-2xl font-light text-[#1C1917]">
                  {ui('No listings published yet', 'Bado hujachapisha tangazo lolote', 'Aún no hay anuncios publicados')}
                </h3>
                <p className="mx-auto mt-2 max-w-md text-sm text-[#57534E]">
                  {ui(
                    "Use the guided Opportunity or Technical Service wizards above to publish verified listings onto MineConnect's marketplace and regional GIS map.",
                    'Tumia fomu za Fursa au Huduma za Kiufundi hapo juu kuchapisha matangazo yaliyothibitishwa kwenye soko na ramani ya GIS ya MineConnect.',
                    'Utilice los botones superiores de Oportunidad o Servicio Técnico para publicar anuncios verificados en MineConnect y el mapa GIS.',
                  )}
                </p>
              </div>
            ) : (
              <div className="mt-5 divide-y divide-[#E6DFD3] rounded-xl border border-[#E6DFD3] bg-white">
                {filteredListings.map((row) => {
                  const isBusy = busyId === row.id
                  return (
                    <article
                      key={`${row.type}-${row.id}`}
                      className="flex flex-col justify-between gap-4 p-4 sm:p-5 lg:flex-row lg:items-center"
                    >
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#1C1917]">
                            {row.type === 'opportunity'
                              ? row.isProcurementTender
                                ? ui('Subcontract Tender', 'Zabuni ya Ukandarasi', 'Licitación')
                                : ui('Opportunity', 'Fursa', 'Oportunidad')
                              : ui('Service', 'Huduma', 'Servicio')}
                          </span>
                          <span className="font-sans text-xs font-medium text-[#B85D19]">
                            {row.categoryLabel}
                            {row.commodityLabel ? ` · ${row.commodityLabel}` : ''}
                          </span>
                          <span className="font-mono text-[10.5px] text-[#57534E]">
                            {row.referenceCode}
                          </span>
                          {row.priorityBadge && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#B85D19]/35 bg-[#FDF6EE] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#9A470E]">
                              <Sparkles size={10} className="shrink-0 text-[#B85D19]" />
                              {row.priorityBadge}
                            </span>
                          )}
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                              row.isExpiringSoon
                                ? 'border-[#B85D19]/50 bg-[#FDF1E6] text-[#9A470E]'
                                : 'border-[#DDD4C4] bg-[#F3EFE6] text-[#57534E]'
                            }`}
                          >
                            <Clock size={10} className="shrink-0 text-[#B85D19]" />
                            {row.timelineShortLabel}
                          </span>
                        </div>

                        <h3 className="font-display text-xl font-medium leading-snug text-[#1C1917]">
                          {row.title}
                        </h3>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#57534E]">
                          <span className="inline-flex items-center gap-1">
                            <MapPin size={13} className="shrink-0 text-[#B85D19]" />
                            <strong className="font-medium text-[#1C1917]">
                              {row.regionLabel}
                            </strong>
                            {row.districtLabel ? ` · ${row.districtLabel}` : ''}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                              row.precision === 'Exact GPS'
                                ? 'border-[#B7D7C4] bg-[#E7F3EC] text-[#14532D]'
                                : 'border-[#DDD4C4] bg-[#F3EFE6] text-[#57534E]'
                            }`}
                          >
                            <Crosshair size={10} />
                            {row.precision === 'Exact GPS'
                              ? ui('Exact GPS', 'GPS Sahihi', 'GPS Exacto')
                              : ui('District-level', 'Ngazi ya Wilaya', 'Nivel Distrital')}
                          </span>
                          <button
                            type="button"
                            onClick={() => setActiveTab('rfqs_alerts')}
                            className="inline-flex items-center gap-1 font-medium text-[#3F3F46] hover:text-[#B85D19] hover:underline tabular-nums"
                          >
                            <Inbox size={12} className="text-[#B85D19]" />
                            <span>
                              {row.inquiryCount}{' '}
                              {row.inquiryCount === 1
                                ? ui('inquiry', 'ombi', 'consulta')
                                : ui('inquiries', 'maombi', 'consultas')}
                            </span>
                          </button>
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <label htmlFor={`listing-status-${row.id}`} className="sr-only">
                          Status for {row.title}
                        </label>
                        <select
                          id={`listing-status-${row.id}`}
                          disabled={isBusy}
                          value={row.status}
                          onChange={(e) =>
                            void handleListingStatusChange(
                              row,
                              e.target.value as ListingDisplayStatus,
                            )
                          }
                          className={`min-h-[38px] cursor-pointer rounded-xl border px-3 py-1.5 font-sans text-xs font-semibold outline-none transition focus:ring-2 focus:ring-[#B85D19]/25 disabled:cursor-not-allowed disabled:opacity-50 ${listingStatusBadgeClasses(row.status)}`}
                        >
                          <option value="Live">{ui('Live', 'Hai', 'Activo')}</option>
                          <option value="Paused">{ui('Paused', 'Imesitishwa', 'Pausado')}</option>
                          <option value="Closed">{ui('Closed', 'Imefungwa', 'Cerrado')}</option>
                        </select>
                        {row.type === 'opportunity' && (
                          <button
                            type="button"
                            onClick={() =>
                              setActiveDataRoomModal({
                                opportunityId: row.id,
                                opportunityTitle: row.title,
                                mode: 'owner',
                              })
                            }
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] px-3.5 py-1.5 text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19]"
                          >
                            <FolderLock size={13} className="text-[#B85D19]" />
                            <span>{ui('Data Room', 'Chumba cha Nyaraka', 'Sala de Datos')}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditModal(row)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1C1917] transition hover:border-[#1C1917] hover:bg-[#F3EFE6]"
                        >
                          <Edit3 size={13} />
                          <span>{ui('Edit', 'Hariri', 'Editar')}</span>
                        </button>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 2 — RFQs & ALERTS */}
        {activeTab === 'rfqs_alerts' && (
          <section className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-12">
            {/* Incoming RFQs & Expressions of Interest */}
            <div className="rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-5 sm:p-7 xl:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6DFD3] pb-4">
                <div>
                  <h2 className="font-display text-2xl font-medium text-[#1C1917]">
                    {ui('Incoming RFQs and Inquiries', 'Maombi na Maswali Yanayoingia', 'RFQs y Consultas Entrantes')}
                  </h2>
                  <p className="mt-1 text-xs text-[#57534E] sm:text-sm">
                    {ui(
                      'Review incoming buyer and partner inquiries and update their status.',
                      'Kagua maombi ya wanunuzi na washirika na usasishe hali yake.',
                      'Revise las consultas entrantes de compradores y socios y actualice su estado.',
                    )}
                  </p>
                </div>
                {newIncomingCount > 0 && (
                  <span className="rounded-full border border-[#E6C57A] bg-[#FEF3C7] px-3 py-1 font-mono text-[10.5px] font-semibold text-[#78350F] tabular-nums">
                    {newIncomingCount} {ui('new', 'mpya', 'nuevos')}
                  </span>
                )}
              </div>

              {incomingInquiries.length === 0 ? (
                <div className="mt-5 rounded-xl border border-dashed border-[#DDD4C4] bg-[#F3EFE6]/60 px-5 py-10 text-center">
                  <p className="text-sm font-medium text-[#1C1917]">
                    {ui('No incoming inquiries yet', 'Hakuna maombi yaliyoingia bado', 'Aún no hay consultas entrantes')}
                  </p>
                  <p className="mt-1 text-xs text-[#57534E]">
                    {ui(
                      'RFQs and Expressions of Interest sent to your published opportunities and services will appear here.',
                      'Maombi ya nukuu na nia ya ushirikiano yaliyotumwa kwenye fursa na huduma zako yataonekana hapa.',
                      'Los RFQs y expresiones de interés enviados a sus anuncios aparecerán aquí.',
                    )}
                  </p>
                </div>
              ) : (
                <div className="mt-5 space-y-3">
                  {incomingInquiries.map((inq) => (
                    <article
                      key={inq.id}
                      className="rounded-xl border border-[#E6DFD3] bg-white p-4"
                    >
                      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${inquiryStatusPillClasses(inq.status)}`}
                            >
                              {localizeInquiryStatus(inq.status)}
                            </span>
                            <span className="rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#1C1917]">
                              {inq.inquiry_type}
                            </span>
                            <span className="font-mono text-[10.5px] text-[#57534E] tabular-nums">
                              {new Date(inq.created_at).toLocaleString(dateLocale)}
                            </span>
                          </div>

                          <h3 className="mt-2 font-display text-lg font-medium text-[#1C1917]">
                            {inq.subject}
                          </h3>
                          {inq.listing_title && (
                            <p className="mt-0.5 text-xs text-[#57534E]">
                              {ui('Listing:', 'Tangazo:', 'Anuncio:')}{' '}
                              <strong className="font-medium text-[#1C1917]">
                                {inq.listing_title}
                              </strong>
                            </p>
                          )}
                          <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-[#3F3F46]">
                            {inq.message}
                          </p>
                          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#57534E]">
                            <span>
                              {ui('From:', 'Kutoka:', 'De:')}{' '}
                              <strong className="text-[#1C1917]">
                                {inq.requester_name || ui('Verified Member', 'Mwanachama Aliyethibitishwa', 'Miembro Verificado')}
                              </strong>
                            </span>
                            {inq.requester_email && (
                              <a
                                href={`mailto:${inq.requester_email}?subject=${encodeURIComponent(`Re: ${inq.subject}`)}`}
                                className="font-medium text-[#B85D19] hover:underline"
                              >
                                {inq.requester_email}
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => setInspectingInquiry(inq)}
                              className="font-semibold text-[#1C1917] underline hover:text-[#B85D19]"
                            >
                              {ui('Read full message', 'Soma ujumbe kamili', 'Leer mensaje completo')}
                            </button>
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-wrap gap-1.5 sm:flex-col sm:items-end">
                          {INQUIRY_STATUSES.map((st) => {
                            const active = inq.status === st
                            return (
                              <button
                                key={st}
                                type="button"
                                disabled={busyId === inq.id || active}
                                onClick={() => void handleInquiryStatusChange(inq.id, st)}
                                className={`min-h-[32px] rounded-lg border px-2.5 py-1 font-mono text-[10px] font-semibold transition ${
                                  active
                                    ? 'border-[#B85D19] bg-[#B85D19] text-[#FAF8F5]'
                                    : 'border-[#DDD4C4] bg-[#FAF8F5] text-[#1C1917] hover:border-[#B85D19] hover:text-[#B85D19]'
                                }`}
                              >
                                {localizeInquiryStatus(st)}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}

              {/* Sent Inquiries Sub-Section */}
              {sentInquiries.length > 0 && (
                <div className="mt-6 border-t border-[#E6DFD3] pt-5">
                  <div className="flex items-center gap-2">
                    <Send size={14} className="text-[#B85D19]" />
                    <h3 className="font-display text-lg font-medium text-[#1C1917]">
                      {ui('Sent Inquiries', 'Maombi Uliyotuma', 'Consultas Enviadas')} ({sentInquiries.length})
                    </h3>
                  </div>
                  <div className="mt-3 space-y-2.5">
                    {sentInquiries.map((inq) => (
                      <div
                        key={inq.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E6DFD3] bg-[#F3EFE6]/60 px-4 py-3 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold text-[#1C1917]">
                            {inq.subject}
                          </p>
                          <p className="mt-0.5 truncate text-[#57534E]">
                            {inq.inquiry_type}
                            {inq.listing_title ? ` · ${inq.listing_title}` : ''}
                          </p>
                        </div>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${inquiryStatusPillClasses(inq.status)}`}
                        >
                          {localizeInquiryStatus(inq.status)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Workspace Alerts from Followed Counterparties (`user_notifications`) */}
            <div className="rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-5 sm:p-7 xl:col-span-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6DFD3] pb-4">
                <div>
                  <h2 className="font-display text-2xl font-medium text-[#1C1917]">
                    {ui('Followed Counterparty Alerts', 'Arifa za Washirika Unaowafuata', 'Alertas de Contrapartes Seguidas')}
                  </h2>
                  <p className="mt-1 text-xs text-[#57534E] sm:text-sm">
                    {ui(
                      'New Opportunities and Services published by verified profiles with Alerts On.',
                      'Fursa na Huduma mpya zilizochapishwa na washirika waliothibitishwa wenye Arifa Zimewashwa.',
                      'Nuevas Oportunidades y Servicios publicados por perfiles verificados con Alertas Activas.',
                    )}
                  </p>
                </div>
                {unreadNotifications.length > 0 && (
                  <span className="rounded-full border border-[#B85D19]/40 bg-[#FDF6EE] px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-[#9A470E] tabular-nums">
                    {unreadNotifications.length} {ui('unread', 'hazijasomwa', 'sin leer')}
                  </span>
                )}
              </div>

              {notifications.length === 0 ? (
                <div className="mt-5 rounded-xl border border-dashed border-[#DDD4C4] bg-[#F3EFE6]/60 px-5 py-10 text-center">
                  <Bell size={20} className="mx-auto text-[#B85D19]" />
                  <p className="mt-2 text-sm font-medium text-[#1C1917]">
                    {ui('No workspace alerts yet', 'Hakuna arifa bado', 'Aún no hay alertas')}
                  </p>
                  <p className="mt-1 text-xs text-[#57534E]">
                    {ui(
                      'Follow Verified Counterparties with Alerts On to be notified here whenever they publish new listings.',
                      'Fuata Washirika Waliothibitishwa ukiwa na Arifa Zimewashwa ili kupata taarifa hapa wanapochapisha matangazo mapya.',
                      'Siga a Contrapartes Verificadas con Alertas Activas para recibir avisos aquí cuando publiquen.',
                    )}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('followed')}
                    className="mt-4 inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#DDD4C4] bg-white px-4 py-1.5 text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19]"
                  >
                    <span>{ui('View Followed Counterparties', 'Tazama Washirika Unaowafuata', 'Ver Contrapartes Seguidas')}</span>
                    <ArrowRight size={13} />
                  </button>
                </div>
              ) : (
                <ul className="mt-5 space-y-2.5">
                  {notifications.map((notif) => {
                    const isExpiryWarning = notif.notification_type === 'expiry_warning'
                    const matchingRow = isExpiryWarning
                      ? unifiedListings.find(
                          (item) =>
                            item.id === notif.listing_id &&
                            item.type === notif.listing_type,
                        )
                      : undefined
                    return (
                      <li
                        key={notif.id}
                        className={`rounded-xl border p-4 text-xs ${
                          isExpiryWarning
                            ? 'border-[#B85D19]/60 bg-[#FDF6EE]'
                            : notif.is_read
                              ? 'border-[#E6DFD3] bg-[#F3EFE6]/50'
                              : 'border-[#B85D19]/35 bg-white'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            {!notif.is_read && (
                              <span
                                className="h-2 w-2 shrink-0 rounded-full bg-[#B85D19]"
                                aria-label="Unread alert"
                              />
                            )}
                            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#B85D19]">
                              {isExpiryWarning
                                ? ui(
                                    'Pre-Expiry Extension Notice',
                                    'Tahadhari ya Kuisha Muda',
                                    'Aviso de Vencimiento Próximo',
                                  )
                                : notif.listing_type === 'service'
                                  ? ui('New Service', 'Huduma Mpya', 'Nuevo Servicio')
                                  : ui('New Opportunity', 'Fursa Mpya', 'Nueva Oportunidad')}
                            </span>
                          </div>
                          <span className="font-mono text-[10px] text-[#57534E] tabular-nums">
                            {formatDate(notif.created_at)}
                          </span>
                        </div>

                        <p className="mt-1.5 font-display text-base font-medium text-[#1C1917]">
                          {notif.title}
                        </p>
                        {isExpiryWarning && notif.message ? (
                          <p className="mt-1 leading-relaxed text-[#44403C]">
                            {notif.message}
                          </p>
                        ) : (
                          <p className="mt-0.5 text-xs text-[#57534E]">
                            {ui('Published by', 'Imechapishwa na', 'Publicado por')}{' '}
                            <strong className="font-medium text-[#1C1917]">
                              {notif.counterparty_name || ui('Verified Counterparty', 'Mshirika Aliyethibitishwa', 'Contraparte Verificada')}
                            </strong>
                          </p>
                        )}

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#EFEAE0] pt-2.5">
                          {isExpiryWarning ? (
                            <button
                              type="button"
                              onClick={() => {
                                setActiveTab('listings')
                                if (matchingRow) {
                                  openEditModal(matchingRow)
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#B85D19] px-3 py-1.5 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
                            >
                              <Edit3 size={12} />
                              <span>
                                {ui(
                                  'Extend Deadline / Edit Listing',
                                  'Ongeza Muda / Hariri Tangazo',
                                  'Extender Plazo / Editar',
                                )}
                              </span>
                            </button>
                          ) : (
                            <Link
                              to={
                                notif.listing_type === 'service'
                                  ? '/services'
                                  : '/opportunities'
                              }
                              search={
                                notif.listing_type === 'opportunity'
                                  ? { q: notif.title }
                                  : undefined
                              }
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[#B85D19] hover:underline"
                            >
                              <span>{ui('View Listing', 'Tazama Tangazo', 'Ver Anuncio')}</span>
                              <ArrowRight size={12} />
                            </Link>
                          )}
                          {!notif.is_read && (
                            <button
                              type="button"
                              disabled={busyId === notif.id}
                              onClick={() => void handleMarkNotificationRead(notif.id)}
                              className="rounded-lg border border-[#DDD4C4] bg-[#FAF8F5] px-2.5 py-1 text-[11px] font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19] disabled:opacity-50"
                            >
                              {ui('Mark as read', 'Weka imesomwa', 'Marcar leído')}
                            </button>
                          )}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>

            {/* Structured JV Data Room Access Requests (Owner Approval + Institutional Requester View) */}
            <div className="rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-5 sm:p-7 xl:col-span-12">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E6DFD3] pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <FolderLock size={16} className="text-[#B85D19]" />
                    <h2 className="font-display text-2xl font-medium text-[#1C1917]">
                      {ui('Structured JV Data Room Access', 'Ruhusa ya Chumba cha Nyaraka (JV Data Room)', 'Acceso a Sala de Datos JV')}
                    </h2>
                  </div>
                  <p className="mt-1 text-xs text-[#57534E] sm:text-sm">
                    {ui(
                      'Approve, decline, or revoke confidential Data Room requests on your Opportunities, and access approved Institutional / JV Desk document rooms.',
                      'Idhinisha, kataa au futa maombi ya Chumba cha Nyaraka za Siri kwenye Fursa zako, na fungua vyumba vilivyoidhinishwa.',
                      'Apruebe, rechace o revoque solicitudes confidenciales de Sala de Datos en sus Oportunidades.',
                    )}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {pendingDataRoomCount > 0 && (
                    <span className="rounded-full border border-[#E6C57A] bg-[#FEF3C7] px-3 py-1 font-mono text-[10.5px] font-semibold text-[#78350F] tabular-nums">
                      {pendingDataRoomCount} {ui('pending approval', 'inasubiri idhini', 'pendientes')}
                    </span>
                  )}
                  <span className="rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-3 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#B85D19]">
                    {ui('Data Room:', 'Chumba cha Nyaraka:', 'Sala de Datos:')}{' '}
                    {hasInstitutionalDataRoom
                      ? ui('Yes', 'Ndiyo', 'Sí')
                      : ui('Institutional Only', 'Taasisi Pekee', 'Solo Institucional')}
                  </span>
                </div>
              </div>

              <div className="mt-5 grid grid-cols-1 gap-6 xl:grid-cols-12">
                {/* Incoming Requests for Listing Owner */}
                <div className="xl:col-span-7">
                  <h3 className="font-display text-lg font-medium text-[#1C1917]">
                    {ui('Incoming Access Requests', 'Maombi ya Ruhusa Yanayoingia', 'Solicitudes de Acceso Entrantes')} ({incomingDataRoomRequests.length})
                  </h3>
                  <p className="mt-0.5 text-xs text-[#57534E]">
                    {ui(
                      'Verified Opportunity owners control exactly who can view confidential JV Data Room files.',
                      'Wamiliki wa Fursa waliothibitishwa hudhibiti nani anayeweza kuona nyaraka za siri za JV Data Room.',
                      'Los titulares verificados controlan exactamente quién puede ver los documentos confidenciales.',
                    )}
                  </p>

                  {incomingDataRoomRequests.length === 0 ? (
                    <div className="mt-3 rounded-xl border border-dashed border-[#DDD4C4] bg-[#F3EFE6]/60 px-5 py-8 text-center">
                      <p className="text-sm font-medium text-[#1C1917]">
                        {ui('No incoming JV Data Room requests yet', 'Hakuna maombi ya Chumba cha Nyaraka bado', 'Aún no hay solicitudes de Sala de Datos')}
                      </p>
                      <p className="mt-1 text-xs text-[#57534E]">
                        {ui(
                          'When Institutional / JV Desk members request confidential technical documents on your Opportunities, you can approve, decline, or revoke access here.',
                          'Wanachama wa Institutional / JV Desk wanapoomba nyaraka za kiufundi kwenye Fursa zako, unaweza kuidhinisha au kukataa hapa.',
                          'Cuando miembros Institucionales soliciten documentos técnicos en sus Oportunidades, podrá gestionarlos aquí.',
                        )}
                      </p>
                    </div>
                  ) : (
                    <div className="mt-3 space-y-3">
                      {incomingDataRoomRequests.map((req) => {
                        const isBusy = busyId === req.id
                        const noteValue =
                          req.id in dataRoomNoteDrafts
                            ? dataRoomNoteDrafts[req.id]
                            : (req.owner_decision_note ?? '')
                        return (
                          <article
                            key={req.id}
                            className="rounded-xl border border-[#E6DFD3] bg-white p-4"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${dataRoomStatusPillClasses(req.status)}`}
                                >
                                  {localizeDataRoomStatus(req.status)}
                                </span>
                                {req.nda_acknowledged && (
                                  <span className="rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#1C1917]">
                                    {ui('NDA Acknowledged', 'NDA Imekubaliwa', 'NDA Aceptado')}
                                  </span>
                                )}
                              </div>
                              <span className="font-mono text-[10px] text-[#57534E] tabular-nums">
                                {formatDate(req.created_at)}
                              </span>
                            </div>

                            <h4 className="mt-2 font-display text-lg font-medium text-[#1C1917]">
                              {req.opportunity_title}
                            </h4>
                            <p className="mt-0.5 text-xs text-[#57534E]">
                              {ui('Requester:', 'Mwombaji:', 'Solicitante:')}{' '}
                              <strong className="font-semibold text-[#1C1917]">
                                {req.requester_name}
                              </strong>
                              {req.requester_organization
                                ? ` · ${req.requester_organization}`
                                : ''}
                              {req.requester_email ? ` · ${req.requester_email}` : ''}
                            </p>
                            <p className="mt-2 rounded-lg border border-[#EFEAE0] bg-[#FAF8F5] px-3 py-2 text-xs leading-relaxed text-[#3F3F46]">
                              {req.purpose}
                            </p>

                            <div className="mt-3 flex flex-col gap-2.5 sm:flex-row sm:items-center">
                              <input
                                type="text"
                                maxLength={600}
                                value={noteValue}
                                onChange={(e) =>
                                  setDataRoomNoteDrafts((prev) => ({
                                    ...prev,
                                    [req.id]: e.target.value,
                                  }))
                                }
                                placeholder={ui(
                                  'Optional decision note for requester...',
                                  'Maelezo ya hiari kwa mwombaji...',
                                  'Nota opcional para el solicitante...',
                                )}
                                className="min-h-[36px] flex-1 rounded-lg border border-[#DDD4C4] bg-[#FAF8F5] px-3 py-1.5 text-xs text-[#1C1917] placeholder:text-[#57534E]/75 focus:border-[#B85D19] focus:bg-white focus:outline-none"
                              />
                              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                                {req.status !== 'approved' && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleDataRoomDecision(req.id, 'approved')
                                    }
                                    className="min-h-[36px] rounded-lg bg-[#14532D] px-3 py-1.5 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#166534] disabled:opacity-50"
                                  >
                                    {ui('Approve', 'Idhinisha', 'Aprobar')}
                                  </button>
                                )}
                                {req.status === 'pending' && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleDataRoomDecision(req.id, 'declined')
                                    }
                                    className="min-h-[36px] rounded-lg border border-[#E5B4B4] bg-[#FEE2E2] px-3 py-1.5 text-xs font-semibold text-[#7F1D1D] transition hover:bg-[#FECACA] disabled:opacity-50"
                                  >
                                    {ui('Decline', 'Kataa', 'Rechazar')}
                                  </button>
                                )}
                                {req.status === 'approved' && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void handleDataRoomDecision(req.id, 'revoked')
                                    }
                                    className="min-h-[36px] rounded-lg border border-[#E5B4B4] bg-[#FEE2E2] px-3 py-1.5 text-xs font-semibold text-[#7F1D1D] transition hover:bg-[#FECACA] disabled:opacity-50"
                                  >
                                    {ui('Revoke Access', 'Futa Ruhusa', 'Revocar Acceso')}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setActiveDataRoomModal({
                                      opportunityId: req.opportunity_id,
                                      opportunityTitle: req.opportunity_title,
                                      mode: 'owner',
                                    })
                                  }
                                  className="min-h-[36px] rounded-lg border border-[#DDD4C4] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19]"
                                >
                                  {ui('Manage Files', 'Simamia Faili', 'Gestionar Archivos')}
                                </button>
                              </div>
                            </div>
                          </article>
                        )
                      })}
                    </div>
                  )}
                </div>

                {/* Outgoing Requests & Approved Data Room Access (Institutional Requester View) */}
                <div className="xl:col-span-5">
                  <h3 className="font-display text-lg font-medium text-[#1C1917]">
                    {ui('My Requested Data Rooms', 'Vyumba vya Nyaraka Nilivyoomba', 'Salas de Datos Solicitadas')} ({outgoingDataRoomRequests.length})
                  </h3>
                  <p className="mt-0.5 text-xs text-[#57534E]">
                    {ui(
                      'Track your Institutional JV Data Room requests and download approved confidential documents.',
                      'Fuatilia maombi yako ya Chumba cha Nyaraka na upakue faili za siri zilizoidhinishwa.',
                      'Siga sus solicitudes de Sala de Datos y descargue los documentos aprobados.',
                    )}
                  </p>

                  {!hasInstitutionalDataRoom && outgoingDataRoomRequests.length === 0 ? (
                    <div className="mt-3 rounded-xl border border-[#DDD4C4] bg-[#F3EFE6] p-4">
                      <div className="flex items-start gap-2.5">
                        <Lock size={15} className="mt-0.5 shrink-0 text-[#B85D19]" />
                        <div className="text-xs leading-relaxed text-[#3F3F46]">
                          <p className="font-semibold text-[#1C1917]">
                            {ui('Institutional / JV Desk Required', 'Mpango wa Institutional / JV Desk Unahitajika', 'Se Requiere Plan Institutional / JV Desk')}
                          </p>
                          <p className="mt-1">
                            {ui(
                              'Explorer and Operator Pro plans do not include confidential JV Data Room access. Upgrade to Institutional / JV Desk to request and review owner-approved technical Data Rooms.',
                              'Mipango ya Explorer na Operator Pro haijumuishi Chumba cha Nyaraka za Siri. Boresha hadi Institutional / JV Desk ili kuomba na kukagua nyaraka za kiufundi.',
                              'Explorer y Operator Pro no incluyen Sala de Datos confidencial. Mejore a Institutional / JV Desk para acceder.',
                            )}
                          </p>
                          <Link
                            to="/pricing"
                            search={{ plan: 'enterprise', checkout: '1' } as unknown as undefined}
                            className="mt-3 inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#B85D19] px-3.5 py-1.5 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
                          >
                            <span>{ui('Upgrade to Institutional / JV Desk', 'Boresha hadi Institutional / JV Desk', 'Mejorar a Institutional / JV Desk')}</span>
                            <ArrowRight size={13} />
                          </Link>
                        </div>
                      </div>
                    </div>
                  ) : outgoingDataRoomRequests.length === 0 ? (
                    <div className="mt-3 rounded-xl border border-dashed border-[#DDD4C4] bg-[#F3EFE6]/60 px-5 py-8 text-center">
                      <p className="text-sm font-medium text-[#1C1917]">
                        {ui('No Data Room requests submitted yet', 'Bado hujatuma ombi la Chumba cha Nyaraka', 'Aún no ha enviado solicitudes')}
                      </p>
                      <p className="mt-1 text-xs text-[#57534E]">
                        {ui(
                          'Open any verified Opportunity dossier and submit a Structured JV Data Room request to track owner approval here.',
                          'Fungua taarifa ya Fursa iliyothibitishwa na utume ombi la Chumba cha Nyaraka ili kufuatilia idhini hapa.',
                          'Abra cualquier Oportunidad verificada y envíe una solicitud de Sala de Datos para seguir su aprobación aquí.',
                        )}
                      </p>
                      <Link
                        to="/opportunities"
                        className="mt-3 inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19]"
                      >
                        <span>{ui('Explore Opportunities', 'Gundua Fursa', 'Explorar Oportunidades')}</span>
                        <ArrowRight size={12} />
                      </Link>
                    </div>
                  ) : (
                    <div className="mt-3 space-y-3">
                      {outgoingDataRoomRequests.map((req) => {
                        const canOpenApproved =
                          req.status === 'approved' && hasInstitutionalDataRoom
                        return (
                          <article
                            key={req.id}
                            className="rounded-xl border border-[#E6DFD3] bg-white p-4"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span
                                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${dataRoomStatusPillClasses(req.status)}`}
                              >
                                {localizeDataRoomStatus(req.status)}
                              </span>
                              <span className="font-mono text-[10px] text-[#57534E] tabular-nums">
                                {formatDate(req.created_at)}
                              </span>
                            </div>

                            <h4 className="mt-2 font-display text-base font-medium text-[#1C1917]">
                              {req.opportunity_title}
                            </h4>
                            {req.owner_decision_note && (
                              <p className="mt-1 text-xs text-[#57534E]">
                                {ui('Owner note:', 'Maelezo ya mmiliki:', 'Nota del titular:')} {req.owner_decision_note}
                              </p>
                            )}

                            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#EFEAE0] pt-2.5">
                              {canOpenApproved ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setActiveDataRoomModal({
                                      opportunityId: req.opportunity_id,
                                      opportunityTitle: req.opportunity_title,
                                      mode: 'requester',
                                    })
                                  }
                                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#B85D19] px-3.5 py-1.5 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
                                >
                                  <FolderLock size={13} />
                                  <span>{ui('Open Data Room Documents', 'Fungua Nyaraka za Chumba', 'Abrir Documentos')}</span>
                                </button>
                              ) : req.status === 'approved' && !hasInstitutionalDataRoom ? (
                                <Link
                                  to="/pricing"
                                  search={{ plan: 'enterprise', checkout: '1' } as unknown as undefined}
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#B85D19] hover:underline"
                                >
                                  <span>{ui('Renew Institutional / JV Desk to Access Files', 'Huisha Institutional / JV Desk kufungua faili', 'Renueve Institutional / JV Desk para acceder')}</span>
                                  <ArrowRight size={12} />
                                </Link>
                              ) : (
                                <span className="font-sans text-[11px] text-[#57534E]">
                                  {req.status === 'pending'
                                    ? ui('Awaiting listing owner approval', 'Inasubiri idhini ya mmiliki', 'Esperando aprobación del titular')
                                    : ui('Access not active', 'Ruhusa haipo hai', 'Acceso inactivo')}
                                </span>
                              )}
                            </div>
                          </article>
                        )
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* TAB 3 — FOLLOWED COUNTERPARTIES */}
        {activeTab === 'followed' && (
          <section className="mt-6 rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-5 sm:p-7">
            <div className="flex flex-col justify-between gap-3 border-b border-[#E6DFD3] pb-5 sm:flex-row sm:items-end">
              <div>
                <h2 className="font-display text-2xl font-medium text-[#1C1917] sm:text-3xl">
                  {ui('Followed Counterparties', 'Washirika Unaowafuata', 'Contrapartes Seguidas')}
                </h2>
                <p className="mt-1 text-sm text-[#57534E]">
                  {ui(
                    'Manage Verified Counterparty profiles in your watchlist and control alert delivery from one place.',
                    'Simamia washirika waliothibitishwa unaowafuatilia na udhibiti arifa kutoka sehemu moja.',
                    'Gestione los perfiles verificados que sigue y controle sus alertas desde un solo lugar.',
                  )}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link
                  to="/opportunities"
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19]"
                >
                  <span>{ui('Explore Opportunities', 'Gundua Fursa', 'Explorar Oportunidades')}</span>
                  <ArrowRight size={12} />
                </Link>
                <Link
                  to="/services"
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19]"
                >
                  <span>{ui('Explore Services', 'Gundua Huduma', 'Explorar Servicios')}</span>
                  <ArrowRight size={12} />
                </Link>
              </div>
            </div>

            {verificationGate.subscription_tier === 'explorer' && (
              <div className="mt-5 flex flex-col justify-between gap-3 rounded-xl border border-[#DDD4C4] bg-[#F3EFE6] p-4 sm:flex-row sm:items-center">
                <div className="flex items-start gap-2.5">
                  <Lock size={15} className="mt-0.5 shrink-0 text-[#B85D19]" />
                  <p className="text-xs leading-relaxed text-[#3F3F46] sm:text-sm">
                    {ui(
                      'Explorer includes 1 followed counterparty preview without instant alerts. Upgrade to Operator Pro or Institutional / JV Desk for unlimited follows and active workspace alerts.',
                      'Explorer inajumuisha mshirika 1 wa majaribio bila arifa. Boresha hadi Operator Pro au Institutional / JV Desk kwa ufuatiliaji usio na kikomo na arifa hai.',
                      'Explorer incluye 1 seguimiento sin alertas instantáneas. Mejore a Operator Pro o Institutional / JV Desk para seguimientos ilimitados.',
                    )}
                  </p>
                </div>
                <Link
                  to="/pricing"
                  search={{ plan: 'pro', checkout: '1' } as unknown as undefined}
                  className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-[#B85D19] px-4 py-2 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
                >
                  <span>{ui('Upgrade Plan', 'Boresha Mpango', 'Mejorar Plan')}</span>
                  <ArrowRight size={13} />
                </Link>
              </div>
            )}

            {follows.length === 0 ? (
              <div className="mt-6 rounded-2xl border border-dashed border-[#DDD4C4] bg-[#F3EFE6]/60 px-6 py-12 text-center">
                <h3 className="font-display text-2xl font-light text-[#1C1917]">
                  {ui('No followed counterparties yet', 'Bado hujafuata mshirika yeyote', 'Aún no sigue contrapartes')}
                </h3>
                <p className="mx-auto mt-2 max-w-md text-sm text-[#57534E]">
                  {ui(
                    'Click Follow · Alerts On on any Opportunity card, Service card, Map inspector, or Listing Detail Modal to track new verified listings here.',
                    'Bofya Fuata · Arifa Washa kwenye kadi yoyote ya Fursa, Huduma au Ramani ili kufuatilia matangazo mapya hapa.',
                    'Haga clic en Seguir · Alertas en cualquier tarjeta de Oportunidad, Servicio o Mapa para seguir nuevos anuncios.',
                  )}
                </p>
              </div>
            ) : (
              <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {follows.map((follow) => {
                  const targetSlug = resolveCounterpartySlugParam({
                    counterpartyId: follow.counterparty_id,
                    name: follow.counterparty_name,
                    slugMap: followedSlugMap,
                  })
                  const canEditPrivateNotes =
                    isAdmin ||
                    (isPaidActive &&
                      (verificationGate.subscription_tier === 'operator_pro' ||
                        verificationGate.subscription_tier === 'institutional'))
                  const noteValue =
                    follow.id in noteDrafts
                      ? noteDrafts[follow.id]
                      : (follow.private_note ?? '')
                  const noteDirty = noteValue !== (follow.private_note ?? '')
                  const isSavingNote = savingNoteId === follow.id
                  const isSavedNote = savedNoteId === follow.id

                  return (
                    <article
                      key={follow.id}
                      className="flex flex-col justify-between rounded-xl border border-[#DDD4C4] bg-white p-5"
                    >
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <VerifiedCounterpartyBadge size="xs" />
                          <CounterpartyAlertButton
                            counterpartyId={follow.counterparty_id}
                            counterpartyName={follow.counterparty_name}
                            counterpartyRole={follow.counterparty_role}
                            counterpartyKind={follow.counterparty_kind}
                            size="xs"
                          />
                        </div>

                        <div className="mt-3 flex items-center gap-3">
                          <CounterpartyAvatar
                            src={followedAvatarMap[follow.counterparty_id] ?? null}
                            name={follow.counterparty_name}
                            size="sm"
                          />
                          <div className="min-w-0 flex-1">
                            <h3 className="truncate font-display text-xl font-medium text-[#1C1917]">
                              {targetSlug ? (
                                <Link
                                  to="/counterparty/$slug"
                                  params={{ slug: targetSlug }}
                                  className="transition hover:text-[#B85D19] hover:underline"
                                >
                                  {follow.counterparty_name}
                                </Link>
                              ) : (
                                follow.counterparty_name
                              )}
                            </h3>
                            <p className="mt-0.5 truncate font-sans text-xs text-[#57534E]">
                              {follow.counterparty_role ||
                                formatCounterpartyKindLabel(follow.counterparty_kind)}
                            </p>
                          </div>
                        </div>
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                          <p className="font-sans text-[11px] text-[#57534E] tabular-nums">
                            {ui('Followed', 'Umeanza kufuata', 'Seguido')} {formatDate(follow.created_at)}
                          </p>
                          {targetSlug && (
                            <Link
                              to="/counterparty/$slug"
                              params={{ slug: targetSlug }}
                              className="inline-flex items-center gap-1 font-sans text-xs font-semibold text-[#B85D19] hover:underline"
                            >
                              <span>{ui('View Profile', 'Tazama Wasifu', 'Ver Perfil')}</span>
                              <ArrowRight size={12} />
                            </Link>
                          )}
                        </div>
                      </div>

                      {canEditPrivateNotes && (
                        <div className="mt-4 border-t border-[#E6DFD3] pt-3.5">
                          <label
                            htmlFor={`counterparty-note-${follow.id}`}
                            className="block font-sans text-[11px] font-semibold text-[#57534E]"
                          >
                            {ui('Private Note', 'Dokezo la Siri', 'Nota Privada')}
                          </label>
                          <textarea
                            id={`counterparty-note-${follow.id}`}
                            rows={2}
                            maxLength={1000}
                            value={noteValue}
                            onChange={(e) =>
                              setNoteDrafts((prev) => ({
                                ...prev,
                                [follow.id]: e.target.value,
                              }))
                            }
                            placeholder={ui(
                              'Add private deal notes (only visible to you)...',
                              'Ongeza maelezo binafsi (yanaonekana kwako pekee)...',
                              'Agregue notas privadas (solo visibles para usted)...',
                            )}
                            className="mt-1.5 w-full resize-none rounded-lg border border-[#DDD4C4] bg-[#FAF8F5] px-3 py-2 font-sans text-xs leading-relaxed text-[#1C1917] placeholder:text-[#57534E]/75 focus:border-[#B85D19] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#B85D19]/15"
                          />
                          <div className="mt-2 flex items-center justify-between gap-2">
                            <span className="font-sans text-[10.5px] text-[#57534E]">
                              {isSavedNote
                                ? ui('Note saved', 'Dokezo limehifadhiwa', 'Nota guardada')
                                : ui('Private to your account', 'Siri kwa akaunti yako', 'Privado en su cuenta')}
                            </span>
                            <button
                              type="button"
                              disabled={isSavingNote || !noteDirty}
                              onClick={() =>
                                void handleSavePrivateNote(follow.id, follow.private_note)
                              }
                              className="min-h-[32px] rounded-lg bg-[#B85D19] px-3 py-1 font-sans text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12] disabled:cursor-not-allowed disabled:opacity-45"
                            >
                              {isSavingNote
                                ? ui('Saving...', 'Inahifadhi...', 'Guardando...')
                                : ui('Save Note', 'Hifadhi Dokezo', 'Guardar Nota')}
                            </button>
                          </div>
                        </div>
                      )}
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 4 — ACCOUNT & PLAN */}
        {activeTab === 'account' && (
          <section className="mt-6 rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6 sm:p-8">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[#E6DFD3] pb-4">
              <AccountVerificationStatusPill
                status={verificationGate.verification_status}
              />
              <p className="font-sans text-sm font-semibold text-[#1C1917]">
                {tierLabel}
              </p>
            </div>

            <div className="mt-5 flex flex-col justify-between gap-6 lg:flex-row lg:items-start">
              <div className="max-w-2xl space-y-4">
                <div>
                  <h2 className="font-display text-2xl font-medium text-[#1C1917] sm:text-3xl">
                    {verificationGate.verification_status === 'verified'
                      ? ui(
                          'Account verified for direct publishing',
                          'Akaunti imethibitishwa kwa uchapishaji wa moja kwa moja',
                          'Cuenta verificada para publicación directa',
                        )
                      : verificationGate.verification_status === 'pending_review'
                        ? ui(
                            'One-time verification under review',
                            'Uthibitishaji wa mara moja unakaguliwa',
                            'Verificación única en revisión',
                          )
                        : verificationGate.verification_status === 'rejected'
                          ? ui(
                              'Verification clarification needed',
                              'Ufafanuzi wa uthibitishaji unahitajika',
                              'Se requiere aclaración de verificación',
                            )
                          : ui(
                              'Account standing and subscription',
                              'Hali ya akaunti na usajili',
                              'Estado de cuenta y suscripción',
                            )}
                  </h2>
                  <p className="mt-2 font-sans text-sm leading-relaxed text-[#3F3F46] lg:text-[15px]">
                    {verificationGate.verification_status === 'verified'
                      ? ui(
                          'Your one-time credibility review is complete. You can publish mining opportunities and services directly with no per-listing approval queue.',
                          'Uhakiki wako wa mara moja umekamilika. Sasa unaweza kuchapisha fursa na huduma za madini moja kwa moja bila kusubiri foleni.',
                          'Su revisión única está completa. Puede publicar oportunidades y servicios mineros directamente sin cola.',
                        )
                      : verificationGate.verification_status === 'pending_review'
                        ? ui(
                            'Your one-time credibility submission is currently being reviewed by the compliance desk. Once approved, your opportunities and services publish immediately.',
                            'Uwasilishaji wako wa uthibitishaji unakaguliwa na dawati la uzingatiaji. Ukishaidhinishwa, matangazo yako yatachapishwa mara moja.',
                            'Su solicitud está siendo revisada por cumplimiento. Una vez aprobada, sus anuncios se publicarán de inmediato.',
                          )
                        : verificationGate.verification_status === 'rejected'
                          ? ui(
                              'Our compliance desk requested clarification on your verification details. Review the note below and update your submission.',
                              'Dawati letu la uzingatiaji limeomba ufafanuzi kwenye taarifa zako. Soma maelezo hapa chini na usasishe uwasilishaji wako.',
                              'Nuestro equipo solicitó aclaraciones sobre su verificación. Revise la nota inferior y actualice su envío.',
                            )
                          : verificationGate.subscription_tier === 'explorer'
                            ? ui(
                                'Explorer accounts include full Knowledge Desk access and public listing previews. Upgrade to Operator Pro or Institutional / JV Desk to unlock full Markets, GIS Map, and direct publishing.',
                                'Akaunti za Explorer zinajumuisha Dawati kamili la Maarifa na muhtasari wa fursa za umma. Boresha hadi Operator Pro au Institutional / JV Desk kufungua Masoko, Ramani ya GIS na uchapishaji.',
                                'Las cuentas Explorer incluyen Conocimiento y vistas públicas. Mejore a Operator Pro o Institutional / JV Desk para Mercados, Mapa GIS y publicación directa.',
                              )
                            : ui(
                                'Your paid subscription is active. Complete one-time credibility verification once to unlock direct publishing across Opportunities and Technical Services.',
                                'Usajili wako wa malipo uko hai. Kamilisha uthibitishaji wa mara moja ili kufungua uchapishaji wa moja kwa moja wa Fursa na Huduma.',
                                'Su suscripción está activa. Complete la verificación única para desbloquear publicación directa.',
                              )}
                  </p>
                </div>

                {verificationClarificationNote && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-[#E5B4B4] bg-[#FEE2E2] p-3.5 text-xs text-[#7F1D1D]"
                  >
                    <AlertCircle size={15} className="mt-0.5 shrink-0" />
                    <div>
                      <span className="font-semibold">
                        {ui('Administrator Clarification Note: ', 'Maelezo ya Msimamizi: ', 'Nota del Administrador: ')}
                      </span>
                      <span>{verificationClarificationNote}</span>
                    </div>
                  </div>
                )}

                <ProfileAvatarUploader
                  avatarUrl={displayedAvatarUrl}
                  displayName={
                    profile?.company_name || profile?.full_name || session.user.fullName
                  }
                  onUpdated={applyAvatarUpdate}
                />

                <dl className="grid grid-cols-1 gap-4 border-t border-[#E6DFD3] pt-4 text-sm sm:grid-cols-3">
                  <div>
                    <dt className="text-xs font-medium text-[#57534E]">
                      {ui('Account Holder', 'Mmiliki wa Akaunti', 'Titular de la Cuenta')}
                    </dt>
                    <dd className="mt-0.5 font-sans font-semibold text-[#1C1917]">
                      {profile?.full_name || session.user.fullName}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-[#57534E]">
                      {ui('Email', 'Barua Pepe', 'Correo')}
                    </dt>
                    <dd className="mt-0.5 truncate font-sans font-medium text-[#1C1917]">
                      {session.user.email}
                    </dd>
                  </div>
                  {profile?.company_name && (
                    <div>
                      <dt className="text-xs font-medium text-[#57534E]">
                        {ui('Organization', 'Shirika / Kampuni', 'Organización')}
                      </dt>
                      <dd className="mt-0.5 truncate font-sans font-semibold text-[#1C1917]">
                        {profile.company_name}
                      </dd>
                    </div>
                  )}
                </dl>

                {verificationGate.verification_status === 'verified' && myPublicSlug && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E6DFD3] bg-white px-4 py-3">
                    <div className="min-w-0">
                      <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#B85D19]">
                        {ui('Public Counterparty Profile', 'Wasifu wa Umma wa Mshirika', 'Perfil Público')}
                      </p>
                      <p className="mt-0.5 truncate font-mono text-xs text-[#3F3F46]">
                        /counterparty/{myPublicSlug}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await copyTextToClipboard(
                            buildPublicCounterpartyUrl(myPublicSlug),
                          )
                          if (ok) setCopiedProfileLink(true)
                        }}
                        className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1.5 font-sans text-xs font-semibold transition ${
                          copiedProfileLink
                            ? 'border-[#B7D7C4] bg-[#E7F3EC] text-[#14532D]'
                            : 'border-[#DDD4C4] bg-[#FAF8F5] text-[#1C1917] hover:border-[#B85D19] hover:text-[#B85D19]'
                        }`}
                      >
                        {copiedProfileLink ? <Check size={13} /> : <Copy size={13} />}
                        <span>
                          {copiedProfileLink
                            ? ui('Copied', 'Imenakiliwa', 'Copiado')
                            : ui('Copy Profile Link', 'Nakili Kiungo', 'Copiar Enlace')}
                        </span>
                      </button>
                      <ExecutiveDossierExportButton
                        profileSlug={myPublicSlug}
                        size="sm"
                      />
                      <Link
                        to="/counterparty/$slug"
                        params={{ slug: myPublicSlug }}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#DDD4C4] bg-white px-3 py-1.5 font-sans text-xs font-semibold text-[#1C1917] transition hover:border-[#1C1917]"
                      >
                        <span>{ui('View Profile', 'Tazama Wasifu', 'Ver Perfil')}</span>
                        <ExternalLink size={12} />
                      </Link>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex shrink-0 flex-col gap-2.5 sm:flex-row lg:flex-col">
                <Link
                  to="/pricing"
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#B85D19] px-5 py-2.5 text-sm font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12]"
                >
                  <span>{ui('Manage / Renew Plan', 'Simamia / Huisha Mpango', 'Gestionar / Renovar Plan')}</span>
                  <ArrowRight size={15} />
                </Link>
                {verificationGate.verification_status !== 'verified' && (
                  <Link
                    to="/verification"
                    className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#1C1917] bg-white px-5 py-2.5 text-sm font-semibold text-[#1C1917] transition hover:bg-[#1C1917] hover:text-[#FAF8F5]"
                  >
                    <span>
                      {verificationGate.verification_status === 'pending_review'
                        ? ui('View Verification Status', 'Tazama Hali ya Uthibitishaji', 'Ver Estado de Verificación')
                        : ui('Complete Verification', 'Kamilisha Uthibitishaji', 'Completar Verificación')}
                    </span>
                  </Link>
                )}
                {!(verificationGate.verification_status === 'verified' && myPublicSlug) && (
                  <ExecutiveDossierExportButton
                    profileSlug={myPublicSlug}
                    variant="button"
                    className="min-h-[46px] w-full sm:w-auto lg:w-full"
                  />
                )}
              </div>
            </div>
          </section>
        )}
      </div>

      {/* Edit Listing Modal (Isolated from background FX ticks) */}
      {editingListing && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Edit ${editingListing.title}`}
          className="fixed inset-0 z-[75] flex items-end justify-center p-0 sm:items-center sm:p-4"
        >
          <div
            className="absolute inset-0 bg-[#1C1917]/60 backdrop-blur-xs"
            onClick={() => setEditingListing(null)}
          />
          <form
            onSubmit={handleSaveEdit}
            className="relative z-10 w-full max-w-xl rounded-t-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6 text-[#1C1917] shadow-2xl sm:rounded-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#E6DFD3] pb-4">
              <div>
                <p className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#B85D19]">
                  {editingListing.type === 'opportunity'
                    ? ui('Edit Opportunity', 'Hariri Fursa', 'Editar Oportunidad')
                    : ui('Edit Service', 'Hariri Huduma', 'Editar Servicio')}{' '}
                  · {editingListing.referenceCode}
                </p>
                <h3 className="mt-1 font-display text-2xl font-medium text-[#1C1917]">
                  {ui('Update Listing Details', 'Sasisha Taarifa za Tangazo', 'Actualizar Anuncio')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingListing(null)}
                aria-label={ui('Close edit dialog', 'Funga dirisha', 'Cerrar')}
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#DDD4C4] bg-white text-[#57534E] hover:border-[#1C1917] hover:text-[#1C1917]"
              >
                <X size={16} />
              </button>
            </div>

            {editError && (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2 rounded-xl border border-[#E5B4B4] bg-[#FEE2E2] p-3 text-xs text-[#7F1D1D]"
              >
                <AlertCircle size={15} className="mt-0.5 shrink-0" />
                <span>{editError}</span>
              </div>
            )}

            <div className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="edit-listing-title"
                  className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]"
                >
                  {ui('Listing Title *', 'Kichwa cha Tangazo *', 'Título del Anuncio *')}
                </label>
                <input
                  id="edit-listing-title"
                  type="text"
                  required
                  maxLength={200}
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-2 text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none focus:ring-2 focus:ring-[#B85D19]/20"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-listing-location"
                  className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]"
                >
                  {ui('Region / Coverage Location *', 'Mkoa / Eneo *', 'Región / Ubicación *')}
                </label>
                <input
                  id="edit-listing-location"
                  type="text"
                  required
                  maxLength={160}
                  value={editLocation}
                  onChange={(e) => setEditLocation(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-2 text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none focus:ring-2 focus:ring-[#B85D19]/20"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-listing-description"
                  className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]"
                >
                  {ui('Scope and Technical Summary *', 'Maelezo na Muhtasari wa Kiufundi *', 'Alcance y Resumen Técnico *')}
                </label>
                <textarea
                  id="edit-listing-description"
                  rows={4}
                  required
                  maxLength={4000}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-2.5 text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none focus:ring-2 focus:ring-[#B85D19]/20"
                />
              </div>

              {/* Flexible Timeline Extension / Switch to Ongoing */}
              <div className="rounded-xl border border-[#DDD4C4] bg-[#F3EFE6]/70 p-4">
                <span className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]">
                  {ui('Listing Timeline and Auto-Expiry', 'Muda wa Tangazo na Kuisha Kiotomatiki', 'Plazo del Anuncio')}
                </span>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    aria-pressed={editTimelineMode === 'deadline'}
                    onClick={() => {
                      setEditTimelineMode('deadline')
                      if (!editDeadlineLocal) {
                        setEditDeadlineLocal(buildDefaultDeadlineLocalValue(30))
                      }
                    }}
                    className={`rounded-lg border px-3 py-2 text-left text-xs font-semibold transition ${
                      editTimelineMode === 'deadline'
                        ? 'border-[#B85D19] bg-white text-[#9A470E]'
                        : 'border-[#DDD4C4] bg-[#FAF8F5] text-[#57534E] hover:border-[#B85D19]/60'
                    }`}
                  >
                    {ui('Custom Closing Deadline', 'Tarehe Maalum ya Mwisho', 'Fecha Límite Personalizada')}
                  </button>
                  <button
                    type="button"
                    aria-pressed={editTimelineMode === 'ongoing'}
                    onClick={() => setEditTimelineMode('ongoing')}
                    className={`rounded-lg border px-3 py-2 text-left text-xs font-semibold transition ${
                      editTimelineMode === 'ongoing'
                        ? 'border-[#B85D19] bg-white text-[#9A470E]'
                        : 'border-[#DDD4C4] bg-[#FAF8F5] text-[#57534E] hover:border-[#B85D19]/60'
                    }`}
                  >
                    {ui('Ongoing / Open-Ended', 'Endelevu / Bila Mwisho', 'Continuo / Sin Fecha Límite')}
                  </button>
                </div>

                {editTimelineMode === 'deadline' ? (
                  <div className="mt-3">
                    <label
                      htmlFor="edit-listing-deadline"
                      className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]"
                    >
                      {ui('Closing Date and Time *', 'Tarehe na Saa ya Mwisho *', 'Fecha y Hora de Cierre *')}
                    </label>
                    <input
                      id="edit-listing-deadline"
                      type="datetime-local"
                      required
                      value={editDeadlineLocal}
                      onChange={(e) => setEditDeadlineLocal(e.target.value)}
                      className="mt-1 min-h-[42px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 font-mono text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none focus:ring-2 focus:ring-[#B85D19]/20"
                    />
                    <p className="mt-1 text-[11px] leading-relaxed text-[#57534E]">
                      {ui(
                        'Extending the deadline resets pre-expiry notices and prevents automatic removal.',
                        'Kuongeza muda kutarejesha arifa za kabla ya kuisha na kuzuia tangazo kufutwa kiotomatiki.',
                        'Extender el plazo evita la eliminación automática del anuncio.',
                      )}
                    </p>
                  </div>
                ) : (
                  <p className="mt-2.5 text-[11px] leading-relaxed text-[#57534E]">
                    {ui(
                      'Ongoing / Open-Ended listings stay active continuously without automatic expiration.',
                      'Matangazo ya Endelevu / Bila Mwisho hubaki hai bila kufutwa kiotomatiki.',
                      'Los anuncios Continuos permanecen activos sin vencimiento automático.',
                    )}
                  </p>
                )}
              </div>
            </div>

            <div className="mt-6 flex flex-wrap justify-end gap-2.5 border-t border-[#E6DFD3] pt-4">
              <button
                type="button"
                onClick={() => setEditingListing(null)}
                className="min-h-[42px] rounded-xl border border-[#DDD4C4] bg-white px-4 py-2 text-xs font-semibold text-[#1C1917] hover:border-[#1C1917]"
              >
                {ui('Cancel', 'Ghairi', 'Cancelar')}
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="min-h-[42px] rounded-xl bg-[#B85D19] px-5 py-2 text-xs font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12] disabled:opacity-50"
              >
                {savingEdit
                  ? ui('Saving Changes...', 'Inahifadhi...', 'Guardando...')
                  : ui('Save Changes', 'Hifadhi Mabadiliko', 'Guardar Cambios')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Full Inquiry Inspection Drawer / Modal (Isolated from live FX ticks) */}
      {inspectingInquiry && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={inspectingInquiry.subject}
          className="fixed inset-0 z-[75] flex items-end justify-center p-0 sm:items-center sm:p-4"
        >
          <div
            className="absolute inset-0 bg-[#1C1917]/60 backdrop-blur-xs"
            onClick={() => setInspectingInquiry(null)}
          />
          <div className="relative z-10 w-full max-w-xl rounded-t-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6 text-[#1C1917] shadow-2xl sm:rounded-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-[#E6DFD3] pb-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${inquiryStatusPillClasses(inspectingInquiry.status)}`}
                  >
                    {localizeInquiryStatus(inspectingInquiry.status)}
                  </span>
                  <span className="rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#1C1917]">
                    {inspectingInquiry.inquiry_type}
                  </span>
                </div>
                <h3 className="mt-2 font-display text-2xl font-medium text-[#1C1917]">
                  {inspectingInquiry.subject}
                </h3>
                <p className="mt-0.5 text-xs text-[#57534E]">
                  {ui('From', 'Kutoka', 'De')}{' '}
                  <strong className="text-[#1C1917]">
                    {inspectingInquiry.requester_name || ui('Verified Member', 'Mwanachama Aliyethibitishwa', 'Miembro Verificado')}
                  </strong>
                  {inspectingInquiry.requester_email
                    ? ` · ${inspectingInquiry.requester_email}`
                    : ''}{' '}
                  · {new Date(inspectingInquiry.created_at).toLocaleString(dateLocale)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectingInquiry(null)}
                aria-label={ui('Close inquiry drawer', 'Funga dirisha', 'Cerrar')}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#DDD4C4] bg-white text-[#57534E] hover:border-[#1C1917] hover:text-[#1C1917]"
              >
                <X size={16} />
              </button>
            </div>

            {inspectingInquiry.listing_title && (
              <p className="mt-4 text-xs text-[#57534E]">
                {ui('Regarding:', 'Kuhusu:', 'Referente a:')}{' '}
                <strong className="font-semibold text-[#1C1917]">
                  {inspectingInquiry.listing_title}
                </strong>
              </p>
            )}

            <div className="mt-3 rounded-xl border border-[#E6DFD3] bg-white p-4">
              <p className="whitespace-pre-line text-sm leading-relaxed text-[#3F3F46]">
                {inspectingInquiry.message}
              </p>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#E6DFD3] pt-4">
              <div className="flex flex-wrap gap-1.5">
                {INQUIRY_STATUSES.map((st) => {
                  const active = inspectingInquiry.status === st
                  return (
                    <button
                      key={st}
                      type="button"
                      disabled={busyId === inspectingInquiry.id || active}
                      onClick={() =>
                        void handleInquiryStatusChange(inspectingInquiry.id, st)
                      }
                      className={`min-h-[36px] rounded-lg border px-3 py-1 font-mono text-[10.5px] font-semibold transition ${
                        active
                          ? 'border-[#B85D19] bg-[#B85D19] text-[#FAF8F5]'
                          : 'border-[#DDD4C4] bg-white text-[#1C1917] hover:border-[#B85D19] hover:text-[#B85D19]'
                      }`}
                    >
                      {localizeInquiryStatus(st)}
                    </button>
                  )
                })}
              </div>

              {inspectingInquiry.requester_email && (
                <a
                  href={`mailto:${inspectingInquiry.requester_email}?subject=${encodeURIComponent(`Re: ${inspectingInquiry.subject}`)}`}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#B85D19] px-4 py-2 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
                >
                  <span>{ui('Reply via Email', 'Jibu kwa Barua Pepe', 'Responder por Correo')}</span>
                  <ArrowRight size={13} />
                </a>
              )}
            </div>
          </div>
        </div>
      )}
      {activeDataRoomModal && (
        <OwnerDataRoomManagerModal
          opportunityId={activeDataRoomModal.opportunityId}
          opportunityTitle={activeDataRoomModal.opportunityTitle}
          mode={activeDataRoomModal.mode}
          canUpload={
            activeDataRoomModal.mode === 'owner' &&
            (isAdmin || verificationGate.verification_status === 'verified')
          }
          onClose={() => setActiveDataRoomModal(null)}
        />
      )}
    </div>
  )
}

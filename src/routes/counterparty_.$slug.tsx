import { useEffect, useMemo, useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  Lock,
  Mail,
  MapPin,
  Phone,
  Send,
  ShieldOff,
  Unlock,
  Wrench,
} from 'lucide-react'
import CounterpartyAlertButton from '../components/CounterpartyAlertButton'
import CounterpartyAvatar from '../components/CounterpartyAvatar'
import ExecutiveDossierExportButton from '../components/ExecutiveDossierExportButton'
import TenementDossierGate from '../components/TenementDossierGate'
import {
  VerificationLimitsNotice,
  VerifiedCounterpartyBadge,
} from '../components/VerificationBadge'
import { useI18n } from '../i18n'
import { AVATAR_UPDATED_EVENT } from '../lib/avatarUpload'
import {
  buildLiveOpportunityDossier,
  buildLiveServiceDossier,
  buildProjectDossier,
  buildServiceProviderDossier,
  type CounterpartyDossierData,
} from '../lib/counterpartyDossier'
import { submitListingInquiry } from '../lib/listingEngagement'
import { formatOpportunityCategory } from '../lib/opportunityCategories'
import {
  buildPublicCounterpartyUrl,
  copyTextToClipboard,
  fetchProtectedCounterpartyContact,
  fetchPublicCounterpartyProfile,
  type ProtectedCounterpartyContact,
  type PublicCounterpartyProfile,
} from '../lib/publicCounterparty'
import { formatServiceCategory } from '../lib/serviceCategories'
import { useSubscription } from '../lib/subscriptions'
import { useAuthState } from '../lib/supabaseAuth'
import type { ListingInquiryType, ProtectedListingType } from '../types/database'

export const Route = createFileRoute('/counterparty_/$slug')({
  head: () => ({
    meta: [{ title: 'Verified Counterparty Dossier — MineConnect' }],
  }),
  component: PublicCounterpartyProfilePage,
})

type ActiveListingTab = 'all' | 'opportunities' | 'services'

const QUICK_INQUIRY_TYPES: readonly ListingInquiryType[] = [
  'RFQ',
  'Expression of Interest',
  'Direct Contact',
]

function PublicCounterpartyProfilePage() {
  const { slug } = Route.useParams()
  const { lang } = useI18n()
  const ui = (en: string, sw: string, es: string) =>
    lang === 'sw' ? sw : lang === 'es' ? es : en

  const { session, profile: authProfile, isAdmin } = useAuthState()
  const {
    plan,
    subscriptionTier,
    accountState,
    isPaidActive,
    canAccessDataRoom,
    refreshSubscription,
  } = useSubscription()

  const [profile, setProfile] = useState<PublicCounterpartyProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [copied, setCopied] = useState(false)
  const [listingTab, setListingTab] = useState<ActiveListingTab>('all')
  const [activeDossier, setActiveDossier] = useState<CounterpartyDossierData | null>(null)

  // Protected direct contact (loaded ONLY when subscription-entitled)
  const [protectedContact, setProtectedContact] =
    useState<ProtectedCounterpartyContact | null>(null)
  const [loadingContact, setLoadingContact] = useState(false)

  // Quick RFQ inline state (isolated from background live market/FX ticks)
  const [inquiryType, setInquiryType] = useState<ListingInquiryType>('RFQ')
  const [rfqSubject, setRfqSubject] = useState('')
  const [rfqMessage, setRfqMessage] = useState('')
  const [submittingRfq, setSubmittingRfq] = useState(false)
  const [rfqError, setRfqError] = useState<string | null>(null)
  const [rfqConfirmation, setRfqConfirmation] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    setLoading(true)
    setListingTab('all')
    setActiveDossier(null)
    setProtectedContact(null)
    setRfqError(null)
    setRfqConfirmation(null)
    setRfqMessage('')

    void fetchPublicCounterpartyProfile(slug)
      .then((resolved) => {
        if (!active) return
        setProfile(resolved)
        if (resolved) {
          setRfqSubject(`Direct Inquiry — ${resolved.displayName}`)
          if (typeof document !== 'undefined') {
            document.title = `${resolved.displayName} — Verified Counterparty · MineConnect`
          }
          if (
            resolved.slug &&
            resolved.slug.toLowerCase() !== slug.trim().toLowerCase() &&
            typeof window !== 'undefined' &&
            window.history?.replaceState
          ) {
            window.history.replaceState(
              window.history.state,
              '',
              `/counterparty/${encodeURIComponent(resolved.slug)}`,
            )
          }
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [slug])

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 2500)
    return () => window.clearTimeout(timer)
  }, [copied])

  useEffect(() => {
    const uid = session?.user.id
    if (!uid || typeof window === 'undefined') return
    const onAvatarUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent<{ avatarUrl?: string | null }>).detail
      if (!detail || !('avatarUrl' in detail)) return
      setProfile((prev) =>
        prev && prev.source === 'database' && prev.counterpartyId === uid
          ? { ...prev, avatarUrl: detail.avatarUrl ?? null }
          : prev,
      )
    }
    window.addEventListener(AVATAR_UPDATED_EVENT, onAvatarUpdated)
    return () => window.removeEventListener(AVATAR_UPDATED_EVENT, onAvatarUpdated)
  }, [session?.user.id])

  useEffect(() => {
    const uid = session?.user.id
    if (!uid || !authProfile || authProfile.id !== uid) return
    setProfile((prev) =>
      prev &&
      prev.source === 'database' &&
      prev.counterpartyId === uid &&
      prev.avatarUrl !== (authProfile.avatar_url ?? null)
        ? { ...prev, avatarUrl: authProfile.avatar_url ?? null }
        : prev,
    )
  }, [session?.user.id, authProfile])

  const isOwner = Boolean(
    session?.user.id &&
      profile?.source === 'database' &&
      session.user.id === profile.counterpartyId,
  )

  const hasUnlockedContact =
    Boolean(session) &&
    (isAdmin ||
      isOwner ||
      canAccessDataRoom ||
      (isPaidActive &&
        (subscriptionTier === 'operator_pro' || subscriptionTier === 'institutional')))

  const isDormant = accountState === 'dormant'

  // Fetch server-side protected contact ONLY when entitled (zero leak for Explorer / signed-out)
  useEffect(() => {
    if (!profile || !hasUnlockedContact) {
      setProtectedContact(null)
      setLoadingContact(false)
      return
    }

    if (profile.source !== 'database') {
      setProtectedContact(null)
      setLoadingContact(false)
      return
    }

    let active = true
    setLoadingContact(true)
    void fetchProtectedCounterpartyContact(profile.counterpartyId)
      .then((contact) => {
        if (active) setProtectedContact(contact)
      })
      .finally(() => {
        if (active) setLoadingContact(false)
      })

    return () => {
      active = false
    }
  }, [profile, hasUnlockedContact])

  const totalOpportunities = useMemo(
    () =>
      (profile?.opportunities.length ?? 0) + (profile?.curatedProjects.length ?? 0),
    [profile],
  )
  const totalServices = useMemo(
    () =>
      (profile?.services.length ?? 0) + (profile?.curatedServices.length ?? 0),
    [profile],
  )
  const totalActiveListings = totalOpportunities + totalServices

  const footprintSummary = useMemo(() => {
    if (!profile || profile.operatingAreas.length === 0) {
      return 'Tanzania Operations'
    }
    const labels = profile.operatingAreas.map((a) =>
      a.district ? `${a.district}, ${a.region}` : a.region,
    )
    if (labels.length <= 2) return labels.join(' · ')
    return `${labels.slice(0, 2).join(' · ')} +${labels.length - 2} more`
  }, [profile])

  const focusSummary = useMemo(() => {
    if (!profile || profile.disciplines.length === 0) {
      return profile?.applicantTypeLabel ?? 'Mining Operations'
    }
    if (profile.disciplines.length <= 3) return profile.disciplines.join(' · ')
    return `${profile.disciplines.slice(0, 3).join(' · ')} +${profile.disciplines.length - 3}`
  }, [profile])

  // Resolve unlocked contact details strictly inside the entitled branch (never computed when locked)
  const resolvedUnlockedContact = useMemo(() => {
    if (!hasUnlockedContact || !profile) return null
    if (profile.source === 'database') {
      return {
        email: protectedContact?.directEmail ?? null,
        phone: protectedContact?.directPhone ?? null,
      }
    }
    // Curated verified directory counterparty fallback (computed strictly when unlocked)
    if (profile.curatedProjects[0]) {
      const d = buildProjectDossier(profile.curatedProjects[0])
      return { email: d.directEmail, phone: d.directPhone }
    }
    if (profile.curatedServices[0]) {
      const d = buildServiceProviderDossier(profile.curatedServices[0])
      return { email: d.directEmail, phone: d.directPhone }
    }
    return { email: null, phone: null }
  }, [hasUnlockedContact, profile, protectedContact])

  const handleCopyProfileLink = async () => {
    if (!profile) return
    const url = buildPublicCounterpartyUrl(profile.slug)
    const ok = await copyTextToClipboard(url)
    if (ok) {
      setCopied(true)
    }
  }

  const handleSubmitQuickRfq = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!profile || !hasUnlockedContact) return

    setRfqError(null)
    setRfqConfirmation(null)

    if (rfqSubject.trim().length < 3) {
      setRfqError('Please enter a subject of at least 3 characters.')
      return
    }
    if (rfqMessage.trim().length < 10) {
      setRfqError('Please provide clear scope or inquiry details (at least 10 characters).')
      return
    }

    const primaryListingType: ProtectedListingType =
      totalServices > 0 && totalOpportunities === 0
        ? 'service'
        : profile.curatedProjects.length > 0 && profile.opportunities.length === 0
          ? 'project'
          : 'opportunity'

    const primaryListingId =
      profile.opportunities[0]?.id ??
      profile.services[0]?.id ??
      profile.curatedProjects[0]?.id ??
      profile.curatedServices[0]?.id ??
      profile.counterpartyId

    setSubmittingRfq(true)
    try {
      const res = await submitListingInquiry({
        listingId: primaryListingId,
        listingType: primaryListingType,
        listingTitle: `Direct Profile Inquiry · ${profile.displayName}`,
        ownerId: profile.source === 'database' ? profile.counterpartyId : null,
        inquiryType,
        subject: rfqSubject.trim(),
        message: rfqMessage.trim(),
      })

      if (res.error) {
        setRfqError(res.error)
        return
      }

      setRfqConfirmation(
        `${inquiryType} logged and routed to ${profile.displayName}. Track updates in your Workspace Dashboard.`,
      )
      setRfqMessage('')
      void refreshSubscription()
    } finally {
      setSubmittingRfq(false)
    }
  }

  if (loading) {
    return (
      <div className="min-h-[100dvh] bg-[#F3EFE6] pt-[72px] text-[#1C1917]">
        <div className="mx-auto w-full max-w-[1920px] px-4 py-10 sm:px-6 lg:px-8 xl:px-10">
          <div className="rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-8 sm:p-10">
            <div className="h-4 w-44 animate-pulse rounded bg-[#E6DFD3]" />
            <div className="mt-4 h-10 w-96 max-w-full animate-pulse rounded bg-[#E6DFD3]" />
            <div className="mt-3 h-4 w-2/3 animate-pulse rounded bg-[#EFEAE0]" />
          </div>
          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-24 animate-pulse rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5]"
              />
            ))}
          </div>
        </div>
      </div>
    )
  }

  if (!profile) {
    return (
      <div className="min-h-[100dvh] bg-[#F3EFE6] pt-[72px] text-[#1C1917]">
        <div className="mx-auto w-full max-w-[1920px] px-4 py-16 sm:px-6 lg:px-8 lg:py-24 xl:px-10">
          <section className="mx-auto max-w-2xl rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-8 text-center sm:p-12">
            <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-xl border border-[#DDD4C4] bg-[#F3EFE6] text-[#B85D19]">
              <ShieldOff size={22} />
            </span>
            <h1 className="mt-5 font-display text-3xl font-light text-[#1C1917] sm:text-4xl">
              {ui(
                'Public profile unavailable',
                'Wasifu wa Umma Haupatikani',
                'Perfil público no disponible',
              )}
            </h1>
            <p className="mx-auto mt-3 max-w-lg font-sans text-sm leading-relaxed text-[#3F3F46] lg:text-[15px]">
              {ui(
                'This counterparty profile is not publicly listed. Only approved Verified Counterparty accounts have public dossiers on MineConnect.',
                'Wasifu huu haupatikani kwa umma. Akaunti zilizoidhinishwa kuwa Verified Counterparty pekee ndizo zenye wasifu wa umma kwenye MineConnect.',
                'Este perfil de contraparte no está listado públicamente. Solo las cuentas verificadas aprobadas tienen expedientes públicos en MineConnect.',
              )}
            </p>
            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <Link
                to="/opportunities"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#B85D19] px-5 py-2.5 text-sm font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
              >
                <Compass size={15} />
                <span>{ui('Explore Opportunities', 'Chunguza Fursa', 'Explorar Oportunidades')}</span>
              </Link>
              <Link
                to="/services"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#1C1917] bg-white px-5 py-2.5 text-sm font-semibold text-[#1C1917] transition hover:bg-[#1C1917] hover:text-[#FAF8F5]"
              >
                <Wrench size={15} />
                <span>{ui('Explore Services', 'Chunguza Huduma', 'Explorar Servicios')}</span>
              </Link>
            </div>
          </section>
        </div>
      </div>
    )
  }

  const showOpportunities = listingTab === 'all' || listingTab === 'opportunities'
  const showServices = listingTab === 'all' || listingTab === 'services'

  const filteredCount =
    listingTab === 'all'
      ? totalActiveListings
      : listingTab === 'opportunities'
        ? totalOpportunities
        : totalServices

  const overviewNarrative =
    profile.summary ||
    `${profile.displayName} is an approved Verified Counterparty (${profile.applicantTypeLabel}) active across ${footprintSummary}, focusing on ${focusSummary}.`

  return (
    <div
      data-language={lang}
      className="min-h-[100dvh] bg-[#F3EFE6] pb-20 pt-[72px] text-[#1C1917]"
    >
      <div className="mx-auto w-full max-w-[1920px] px-4 py-8 sm:px-6 lg:px-8 lg:py-10 xl:px-10">
        {/* Subtle Editorial Breadcrumb */}
        <nav
          aria-label="Breadcrumb"
          className="mb-5 flex flex-wrap items-center gap-3 font-sans text-xs font-medium text-[#57534E]"
        >
          <Link
            to="/opportunities"
            className="inline-flex items-center gap-1.5 text-[#1C1917] transition hover:text-[#B85D19]"
          >
            <ArrowLeft size={14} />
            <span>{ui('Opportunities', 'Fursa za Madini', 'Oportunidades')}</span>
          </Link>
          <span aria-hidden="true" className="text-[#D6CEC0]">
            /
          </span>
          <Link to="/services" className="transition hover:text-[#B85D19]">
            {ui('Technical Services', 'Huduma za Kiufundi', 'Servicios Técnicos')}
          </Link>
          <span aria-hidden="true" className="text-[#D6CEC0]">
            /
          </span>
          <span className="truncate text-[#57534E]">{profile.displayName}</span>
        </nav>

        {/* 1. COUNTERPARTY MASTHEAD CARD */}
        <section className="rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6 sm:p-8 lg:p-10">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-start">
            <div className="flex min-w-0 max-w-4xl items-start gap-4 sm:gap-5">
              <CounterpartyAvatar
                src={profile.avatarUrl}
                name={profile.displayName}
                size="lg"
                className="mt-0.5"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <VerifiedCounterpartyBadge size="sm" />
                  <p className="font-sans text-sm font-medium text-[#3F3F46]">
                    {profile.applicantTypeLabel}
                  </p>
                </div>

                <h1 className="mt-3 font-display text-3xl font-light leading-[1.06] tracking-tight text-[#1C1917] sm:text-4xl lg:text-5xl">
                  {profile.displayName}
                </h1>

                <p className="mt-3 flex flex-wrap items-center gap-1.5 font-sans text-sm text-[#57534E]">
                  <MapPin size={15} className="shrink-0 text-[#B85D19]" />
                  <span>{footprintSummary}</span>
                </p>
              </div>
            </div>

            {/* Top-Right Action Group: Copy Profile Link + Multifunction CounterpartyAlertButton */}
            <div className="flex shrink-0 flex-wrap items-center gap-2.5 lg:justify-end">
              <button
                type="button"
                onClick={() => void handleCopyProfileLink()}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-4 py-1.5 font-sans text-xs font-semibold transition ${
                  copied
                    ? 'border-[#B7D7C4] bg-[#E7F3EC] text-[#14532D]'
                    : 'border-[#DDD4C4] bg-white text-[#1C1917] hover:border-[#B85D19] hover:text-[#B85D19]'
                }`}
              >
                {copied ? (
                  <>
                    <Check size={13} className="shrink-0" />
                    <span>{ui('Link Copied', 'Kiungo Kimenakiliwa', 'Enlace Copiado')}</span>
                  </>
                ) : (
                  <>
                    <Copy size={13} className="shrink-0 text-[#B85D19]" />
                    <span>
                      {ui('Copy Profile Link', 'Nakili Kiungo cha Wasifu', 'Copiar Enlace')}
                    </span>
                  </>
                )}
              </button>

              <ExecutiveDossierExportButton profile={profile} size="md" />

              <CounterpartyAlertButton
                counterpartyId={profile.counterpartyId}
                counterpartyName={profile.displayName}
                counterpartyRole={profile.applicantTypeLabel}
                counterpartyKind={profile.applicantType}
                size="md"
                alignMenu="right"
              />
            </div>
          </div>
        </section>

        {/* 3-CELL KEY FACTS STRIP (Crisp 1px #E6DFD3 Dividers) */}
        <section
          aria-label="Counterparty key facts"
          className="mt-4 rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5]"
        >
          <dl className="grid grid-cols-1 divide-y divide-[#E6DFD3] md:grid-cols-3 md:divide-x md:divide-y-0">
            <div className="px-6 py-5 sm:px-7">
              <dt className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#B85D19]">
                {ui('Operational Footprint', 'Maeneo ya Uendeshaji', 'Huella Operativa')}
              </dt>
              <dd className="mt-2 font-sans text-sm font-semibold leading-snug text-[#1C1917] sm:text-[15px]">
                {footprintSummary}
              </dd>
              <p className="mt-1 font-sans text-xs text-[#57534E]">
                {profile.operatingAreas.length > 0
                  ? `${profile.operatingAreas.length} active Tanzanian ${
                      profile.operatingAreas.length === 1 ? 'area' : 'areas'
                    } recorded`
                  : 'Tanzania jurisdiction'}
              </p>
            </div>

            <div className="px-6 py-5 sm:px-7">
              <dt className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#B85D19]">
                {ui(
                  'Primary Focus / Commodities',
                  'Sekta Kuu / Madini',
                  'Enfoque Principal / Minerales',
                )}
              </dt>
              <dd className="mt-2 font-sans text-sm font-semibold leading-snug text-[#1C1917] sm:text-[15px]">
                {focusSummary}
              </dd>
              <p className="mt-1 font-sans text-xs text-[#57534E]">
                {profile.applicantTypeLabel}
              </p>
            </div>

            <div className="px-6 py-5 sm:px-7">
              <dt className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#B85D19]">
                {ui('Active Offerings', 'Matangazo Hai', 'Ofertas Activas')}
              </dt>
              <dd className="mt-1.5 flex items-baseline gap-2.5 tabular-nums">
                <span className="font-display text-3xl font-light leading-none text-[#1C1917]">
                  {totalActiveListings}
                </span>
                <span className="font-sans text-xs font-medium text-[#57534E]">
                  {totalOpportunities}{' '}
                  {totalOpportunities === 1 ? 'Opportunity' : 'Opportunities'} ·{' '}
                  {totalServices} {totalServices === 1 ? 'Service' : 'Services'}
                </span>
              </dd>
            </div>
          </dl>
        </section>

        {/* 2. TWO-COLUMN EXECUTIVE DOSSIER BODY (~35% Left / ~65% Right on Desktop) */}
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,35fr)_minmax(0,65fr)] lg:items-start">
          {/* LEFT COLUMN (~35%): Operational Overview + Subscription-Gated Direct Contact & RFQ */}
          <aside className="space-y-6">
            {/* Operational Overview Card */}
            <section className="rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6">
              <p className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#B85D19]">
                {ui('Counterparty Scope', 'Wigo wa Mshirika', 'Alcance Operativo')}
              </p>
              <h2 className="mt-1.5 font-display text-2xl font-medium text-[#1C1917]">
                {ui('Operational Overview', 'Muhtasari wa Shughuli', 'Resumen Operativo')}
              </h2>

              <p className="mt-3 font-sans text-sm leading-relaxed text-[#3F3F46] lg:text-[15px]">
                {overviewNarrative}
              </p>

              {profile.operatingAreas.length > 0 && (
                <div className="mt-5 border-t border-[#E6DFD3] pt-4">
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#57534E]">
                    {ui('Regions (Mkoa) & Districts (Wilaya)', 'Mikoa na Wilaya', 'Regiones y Distritos')}
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {profile.operatingAreas.map((area) => (
                      <span
                        key={`${area.region}-${area.district ?? ''}`}
                        className="inline-flex items-center gap-1 rounded-full border border-[#DDD4C4] bg-white px-2.5 py-1 font-sans text-xs font-medium text-[#1C1917]"
                      >
                        <MapPin size={11} className="shrink-0 text-[#B85D19]" />
                        <span>
                          {area.district ? `${area.district}, ${area.region}` : area.region}
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {profile.disciplines.length > 0 && (
                <div className="mt-5 border-t border-[#E6DFD3] pt-4">
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#57534E]">
                    {ui('Capabilities & Commodities', 'Uwezo na Madini', 'Capacidades y Minerales')}
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {profile.disciplines.map((disc) => (
                      <span
                        key={disc}
                        className="rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-2.5 py-1 font-sans text-xs font-medium text-[#1C1917]"
                      >
                        {disc}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-5 border-t border-[#E6DFD3] pt-4">
                <VerificationLimitsNotice compact />
              </div>
            </section>

            {/* Subscription-Gated Direct Contact & RFQ Card */}
            <section className="rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6DFD3] pb-3.5">
                <div className="flex items-center gap-2">
                  {hasUnlockedContact ? (
                    <Building2 size={16} className="shrink-0 text-[#B85D19]" />
                  ) : (
                    <Lock size={16} className="shrink-0 text-[#B85D19]" />
                  )}
                  <h2 className="font-display text-2xl font-medium text-[#1C1917]">
                    {ui('Direct Contact & RFQ', 'Mawasiliano na RFQ', 'Contacto Directo y RFQ')}
                  </h2>
                </div>
                {hasUnlockedContact && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#B7D7C4] bg-[#E7F3EC] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#14532D]">
                    <Unlock size={10} />
                    {isOwner ? 'Your Profile' : `${plan.name}`}
                  </span>
                )}
              </div>

              {!hasUnlockedContact ? (
                /* LOCKED STATE — ZERO raw phone or email strings in DOM */
                <div className="mt-4 space-y-4">
                  <p className="font-sans text-sm leading-relaxed text-[#3F3F46]">
                    {isDormant
                      ? 'Renew your subscription to restore direct counterparty contact details and structured RFQ dispatch.'
                      : 'Direct counterparty contact lines and structured RFQ submissions are reserved for active Operator Pro and Institutional / JV Desk members.'}
                  </p>

                  <ul className="space-y-2 rounded-xl border border-[#E6DFD3] bg-white p-3.5 font-sans text-xs text-[#3F3F46]">
                    <li className="flex items-start gap-2">
                      <Check size={13} className="mt-0.5 shrink-0 text-[#B85D19]" />
                      <span>Direct verified counterparty email &amp; operations desk line</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Check size={13} className="mt-0.5 shrink-0 text-[#B85D19]" />
                      <span>Structured RFQ &amp; Expression of Interest logging</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Check size={13} className="mt-0.5 shrink-0 text-[#B85D19]" />
                      <span>Real-time workspace alerts when this counterparty publishes</span>
                    </li>
                  </ul>

                  <div className="flex flex-col gap-2.5 pt-1">
                    <Link
                      to="/pricing"
                      search={{ plan: 'pro', checkout: '1' } as unknown as undefined}
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#B85D19] px-4 py-2.5 text-sm font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12]"
                    >
                      <span>
                        {isDormant
                          ? 'Renew Plan to Unlock'
                          : 'Upgrade to Unlock Contact & RFQ'}
                      </span>
                      <ArrowRight size={15} />
                    </Link>

                    {!session && (
                      <Link
                        to="/login"
                        className="inline-flex min-h-[42px] w-full items-center justify-center rounded-xl border border-[#DDD4C4] bg-white px-4 py-2 text-xs font-semibold text-[#1C1917] transition hover:border-[#1C1917]"
                      >
                        Sign In to Existing Paid Account
                      </Link>
                    )}
                  </div>
                </div>
              ) : (
                /* UNLOCKED STATE — Active Operator Pro / Institutional / Admin / Owner */
                <div className="mt-4 space-y-5">
                  <div className="space-y-2.5 rounded-xl border border-[#E6DFD3] bg-white p-4">
                    <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#57534E]">
                      Verified Counterparty Desk
                    </p>
                    {loadingContact ? (
                      <p className="font-sans text-xs text-[#57534E]">
                        Loading protected contact details...
                      </p>
                    ) : (
                      <div className="space-y-2 text-sm">
                        {resolvedUnlockedContact?.email ? (
                          <a
                            href={`mailto:${resolvedUnlockedContact.email}`}
                            className="flex items-center gap-2 font-sans font-medium text-[#1C1917] transition hover:text-[#B85D19]"
                          >
                            <Mail size={14} className="shrink-0 text-[#B85D19]" />
                            <span className="truncate">{resolvedUnlockedContact.email}</span>
                          </a>
                        ) : null}
                        {resolvedUnlockedContact?.phone ? (
                          <a
                            href={`tel:${resolvedUnlockedContact.phone.replace(/\s+/g, '')}`}
                            className="flex items-center gap-2 font-sans font-medium text-[#1C1917] transition hover:text-[#B85D19] tabular-nums"
                          >
                            <Phone size={14} className="shrink-0 text-[#B85D19]" />
                            <span>{resolvedUnlockedContact.phone}</span>
                          </a>
                        ) : null}
                        {!resolvedUnlockedContact?.email && !resolvedUnlockedContact?.phone && (
                          <p className="font-sans text-xs text-[#57534E]">
                            Use the structured RFQ form below to reach {profile.displayName}{' '}
                            directly inside MineConnect.
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {isOwner ? (
                    <p className="rounded-xl border border-[#E6DFD3] bg-[#F3EFE6] px-3.5 py-2.5 font-sans text-xs leading-relaxed text-[#57534E]">
                      You are viewing your own Verified Counterparty dossier. Active Operator
                      Pro and Institutional / JV Desk members can view your desk contact and
                      send structured RFQs directly to your Workspace Dashboard.
                    </p>
                  ) : (
                    <form onSubmit={handleSubmitQuickRfq} className="space-y-3.5" noValidate>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#1C1917]">
                          Quick RFQ / Direct Inquiry
                        </p>
                      </div>

                      {rfqError && (
                        <div
                          role="alert"
                          className="flex items-start gap-2 rounded-xl border border-[#E5B4B4] bg-[#FEE2E2] p-3 text-xs text-[#7F1D1D]"
                        >
                          <AlertCircle size={14} className="mt-0.5 shrink-0" />
                          <span>{rfqError}</span>
                        </div>
                      )}

                      {rfqConfirmation && (
                        <div
                          role="status"
                          className="flex items-start gap-2 rounded-xl border border-[#B7D7C4] bg-[#E7F3EC] p-3 text-xs text-[#14532D]"
                        >
                          <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
                          <span>{rfqConfirmation}</span>
                        </div>
                      )}

                      <div>
                        <label
                          htmlFor="counterparty-rfq-type"
                          className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]"
                        >
                          Inquiry Type
                        </label>
                        <select
                          id="counterparty-rfq-type"
                          value={inquiryType}
                          onChange={(e) =>
                            setInquiryType(e.target.value as ListingInquiryType)
                          }
                          className="mt-1 min-h-[42px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none focus:ring-2 focus:ring-[#B85D19]/20"
                        >
                          {QUICK_INQUIRY_TYPES.map((typeOption) => (
                            <option key={typeOption} value={typeOption}>
                              {typeOption}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="counterparty-rfq-subject"
                          className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]"
                        >
                          Subject *
                        </label>
                        <input
                          id="counterparty-rfq-subject"
                          type="text"
                          required
                          maxLength={160}
                          value={rfqSubject}
                          onChange={(e) => setRfqSubject(e.target.value)}
                          placeholder="e.g., Drilling campaign RFQ or JV partnership inquiry"
                          className="mt-1 min-h-[42px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none focus:ring-2 focus:ring-[#B85D19]/20"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="counterparty-rfq-message"
                          className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]"
                        >
                          Scope &amp; Requirements *
                        </label>
                        <textarea
                          id="counterparty-rfq-message"
                          rows={4}
                          required
                          maxLength={4000}
                          value={rfqMessage}
                          onChange={(e) => setRfqMessage(e.target.value)}
                          placeholder="Outline project location, timeline, mineral/technical scope, and preferred engagement structure..."
                          className="mt-1 w-full rounded-xl border border-[#DDD4C4] bg-white px-3 py-2.5 text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none focus:ring-2 focus:ring-[#B85D19]/20"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={submittingRfq}
                        className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#B85D19] px-4 py-2.5 text-sm font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12] disabled:opacity-50"
                      >
                        <Send size={14} />
                        <span>{submittingRfq ? 'Sending Inquiry...' : 'Send Direct RFQ'}</span>
                      </button>
                    </form>
                  )}
                </div>
              )}
            </section>
          </aside>

          {/* RIGHT COLUMN (~65%): Active Listings with Clean Filter Pills */}
          <main className="rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6 sm:p-8">
            <div className="flex flex-col justify-between gap-4 border-b border-[#E6DFD3] pb-5 sm:flex-row sm:items-end">
              <div>
                <p className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#B85D19]">
                  {ui('Live Marketplace Offerings', 'Matangazo Hai Sokoni', 'Ofertas Activas')}
                </p>
                <h2 className="mt-1.5 font-display text-2xl font-light text-[#1C1917] sm:text-3xl">
                  {ui(
                    'Active Opportunities & Services',
                    'Fursa na Huduma Zinazoendelea',
                    'Oportunidades y Servicios Activos',
                  )}
                </h2>
              </div>

              <div
                role="tablist"
                aria-label="Filter active offerings"
                className="flex flex-wrap items-center gap-2"
              >
                {(
                  [
                    ['all', `All Active (${totalActiveListings})`],
                    ['opportunities', `Opportunities (${totalOpportunities})`],
                    ['services', `Services (${totalServices})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={listingTab === key}
                    onClick={() => setListingTab(key)}
                    className={`min-h-[36px] rounded-full border px-3.5 py-1 font-sans text-xs font-semibold transition ${
                      listingTab === key
                        ? 'border-[#1C1917] bg-[#1C1917] text-[#FAF8F5]'
                        : 'border-[#DDD4C4] bg-white text-[#57534E] hover:border-[#B85D19] hover:text-[#1C1917]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {filteredCount === 0 ? (
              <div className="mt-6 rounded-xl border border-dashed border-[#DDD4C4] bg-[#F3EFE6]/60 px-6 py-12 text-center">
                <h3 className="font-display text-2xl font-light text-[#1C1917]">
                  {listingTab === 'opportunities'
                    ? 'No active opportunities right now'
                    : listingTab === 'services'
                      ? 'No active technical services right now'
                      : 'No active public offerings right now'}
                </h3>
                <p className="mx-auto mt-2 max-w-md font-sans text-sm text-[#57534E]">
                  Keep <strong className="text-[#1C1917]">Alerts On</strong> in the masthead
                  above to receive immediate workspace alerts when {profile.displayName}{' '}
                  publishes new listings.
                </p>
              </div>
            ) : (
              <div className="mt-6 space-y-4">
                {/* Active Live Opportunities */}
                {showOpportunities &&
                  profile.opportunities.map((opp) => {
                    const details = opp.structured_details
                    const regionLabel =
                      details && typeof details.region === 'string' && details.region.trim()
                        ? details.district &&
                          typeof details.district === 'string' &&
                          details.district.trim()
                          ? `${details.district.trim()}, ${details.region.trim()}`
                          : details.region.trim()
                        : opp.location

                    return (
                      <article
                        key={`opp-${opp.id}`}
                        className="rounded-xl border border-[#DDD4C4] bg-white p-5 transition hover:border-[#B85D19]/60 sm:p-6"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#1C1917]">
                              Opportunity
                            </span>
                            <span className="font-sans font-semibold text-[#B85D19]">
                              {formatOpportunityCategory(opp)}
                            </span>
                          </div>
                          {opp.reference_code && (
                            <span className="font-mono text-[10.5px] text-[#57534E]">
                              {opp.reference_code}
                            </span>
                          )}
                        </div>

                        <h3 className="mt-3 font-display text-xl font-medium leading-snug text-[#1C1917] sm:text-2xl">
                          {opp.title}
                        </h3>

                        <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#57534E]">
                          <span className="inline-flex items-center gap-1">
                            <MapPin size={12} className="shrink-0 text-[#B85D19]" />
                            <span>{regionLabel}</span>
                          </span>
                          {opp.deadline && (
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Calendar size={12} className="shrink-0 text-[#B85D19]" />
                              <span>Deadline {opp.deadline}</span>
                            </span>
                          )}
                        </div>

                        <p className="mt-3 line-clamp-3 font-sans text-sm leading-relaxed text-[#3F3F46]">
                          {opp.description}
                        </p>

                        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#EFEAE0] pt-3.5">
                          <button
                            type="button"
                            onClick={() => setActiveDossier(buildLiveOpportunityDossier(opp))}
                            className="inline-flex items-center gap-1.5 font-sans text-xs font-semibold text-[#B85D19] transition hover:text-[#9E4D12]"
                          >
                            <span>Inspect Listing &amp; Dossier</span>
                            <ArrowRight size={13} />
                          </button>
                        </div>
                      </article>
                    )
                  })}

                {/* Curated Verified Directory Opportunities */}
                {showOpportunities &&
                  profile.curatedProjects.map((proj) => (
                    <article
                      key={`proj-${proj.id}`}
                      className="rounded-xl border border-[#DDD4C4] bg-white p-5 transition hover:border-[#B85D19]/60 sm:p-6"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#1C1917]">
                            Opportunity
                          </span>
                          <span className="font-sans font-semibold text-[#B85D19]">
                            {proj.minerals.join(' · ')}
                          </span>
                        </div>
                        <span className="font-mono text-[10.5px] text-[#57534E]">
                          {proj.id}
                        </span>
                      </div>

                      <h3 className="mt-3 font-display text-xl font-medium leading-snug text-[#1C1917] sm:text-2xl">
                        {proj.title}
                      </h3>

                      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#57534E]">
                        <span className="inline-flex items-center gap-1">
                          <MapPin size={12} className="shrink-0 text-[#B85D19]" />
                          <span>
                            {proj.district}, {proj.region}
                          </span>
                        </span>
                        <span className="font-mono text-[10.5px] uppercase text-[#57534E]">
                          {proj.licence.type} · {proj.stage}
                        </span>
                      </div>

                      <p className="mt-3 line-clamp-3 font-sans text-sm leading-relaxed text-[#3F3F46]">
                        {proj.summary}
                      </p>

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#EFEAE0] pt-3.5">
                        <button
                          type="button"
                          onClick={() => setActiveDossier(buildProjectDossier(proj))}
                          className="inline-flex items-center gap-1.5 font-sans text-xs font-semibold text-[#B85D19] transition hover:text-[#9E4D12]"
                        >
                          <span>Inspect Listing &amp; Dossier</span>
                          <ArrowRight size={13} />
                        </button>
                        <Link
                          to="/opportunities/$projectId"
                          params={{ projectId: proj.id }}
                          className="font-sans text-xs font-medium text-[#57534E] transition hover:text-[#1C1917] hover:underline"
                        >
                          Full Project Page
                        </Link>
                      </div>
                    </article>
                  ))}

                {/* Active Live Technical Services */}
                {showServices &&
                  profile.services.map((srv) => (
                    <article
                      key={`srv-${srv.id}`}
                      className="rounded-xl border border-[#DDD4C4] bg-white p-5 transition hover:border-[#B85D19]/60 sm:p-6"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#1C1917]">
                            Service
                          </span>
                          <span className="font-sans font-semibold text-[#B85D19]">
                            {formatServiceCategory(srv)}
                          </span>
                        </div>
                        {srv.reference_code && (
                          <span className="font-mono text-[10.5px] text-[#57534E]">
                            {srv.reference_code}
                          </span>
                        )}
                      </div>

                      <h3 className="mt-3 font-display text-xl font-medium leading-snug text-[#1C1917] sm:text-2xl">
                        {srv.service_name}
                      </h3>

                      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#57534E]">
                        <span className="inline-flex items-center gap-1">
                          <MapPin size={12} className="shrink-0 text-[#B85D19]" />
                          <span>{srv.regional_coverage}</span>
                        </span>
                        {srv.rate_or_pricing_model && (
                          <span className="font-sans text-xs text-[#57534E]">
                            {srv.rate_or_pricing_model}
                          </span>
                        )}
                      </div>

                      <p className="mt-3 line-clamp-3 font-sans text-sm leading-relaxed text-[#3F3F46]">
                        {srv.scope_description}
                      </p>

                      <div className="mt-4 border-t border-[#EFEAE0] pt-3.5">
                        <button
                          type="button"
                          onClick={() => setActiveDossier(buildLiveServiceDossier(srv))}
                          className="inline-flex items-center gap-1.5 font-sans text-xs font-semibold text-[#B85D19] transition hover:text-[#9E4D12]"
                        >
                          <span>Inspect Service &amp; Dossier</span>
                          <ArrowRight size={13} />
                        </button>
                      </div>
                    </article>
                  ))}

                {/* Curated Verified Directory Technical Services */}
                {showServices &&
                  profile.curatedServices.map((sp) => (
                    <article
                      key={`csp-${sp.id}`}
                      className="rounded-xl border border-[#DDD4C4] bg-white p-5 transition hover:border-[#B85D19]/60 sm:p-6"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#1C1917]">
                            Service
                          </span>
                          <span className="font-sans font-semibold text-[#B85D19]">
                            {sp.category}
                          </span>
                        </div>
                        <span className="font-mono text-[10.5px] uppercase text-[#57534E]">
                          {sp.id}
                        </span>
                      </div>

                      <h3 className="mt-3 font-display text-xl font-medium leading-snug text-[#1C1917] sm:text-2xl">
                        {sp.name}
                      </h3>

                      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#57534E]">
                        <span className="inline-flex items-center gap-1">
                          <MapPin size={12} className="shrink-0 text-[#B85D19]" />
                          <span>
                            {sp.location}
                            {sp.nationwide ? ' · Nationwide' : ''}
                          </span>
                        </span>
                      </div>

                      <p className="mt-3 line-clamp-3 font-sans text-sm leading-relaxed text-[#3F3F46]">
                        {sp.summary}
                      </p>

                      {sp.services.length > 0 && (
                        <p className="mt-2.5 font-sans text-xs text-[#57534E]">
                          {sp.services.join(' · ')}
                        </p>
                      )}

                      <div className="mt-4 border-t border-[#EFEAE0] pt-3.5">
                        <button
                          type="button"
                          onClick={() => setActiveDossier(buildServiceProviderDossier(sp))}
                          className="inline-flex items-center gap-1.5 font-sans text-xs font-semibold text-[#B85D19] transition hover:text-[#9E4D12]"
                        >
                          <span>Inspect Service &amp; Dossier</span>
                          <ArrowRight size={13} />
                        </button>
                      </div>
                    </article>
                  ))}
              </div>
            )}
          </main>
        </div>
      </div>

      {/* Standard Subscription-Gated Listing Detail Modal */}
      {activeDossier && (
        <TenementDossierGate
          dossier={activeDossier}
          variant="modal"
          onClose={() => setActiveDossier(null)}
        />
      )}
    </div>
  )
}

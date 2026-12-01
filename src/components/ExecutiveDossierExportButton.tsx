'use client'

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  Calendar,
  FileDown,
  Loader2,
  Lock,
  MapPin,
  Printer,
  ShieldCheck,
  X,
} from 'lucide-react'
import { useI18n } from '../i18n'
import { AVATAR_UPDATED_EVENT } from '../lib/avatarUpload'
import { formatOpportunityCategory } from '../lib/opportunityCategories'
import {
  buildPublicCounterpartyUrl,
  fetchPublicCounterpartyProfile,
  type PublicCounterpartyProfile,
} from '../lib/publicCounterparty'
import { formatServiceCategory } from '../lib/serviceCategories'
import { useSubscription } from '../lib/subscriptions'
import { useAuthState } from '../lib/supabaseAuth'
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabaseClient'
import {
  VerificationLimitsNotice,
  VerifiedCounterpartyBadge,
} from './VerificationBadge'
import CounterpartyAvatar from './CounterpartyAvatar'

export interface ExecutiveDossierExportButtonProps {
  /** Pre-loaded public counterparty profile (used on /counterparty/[slug]) */
  profile?: PublicCounterpartyProfile | null
  /** Slug to lazily load strictly public profile data (used on Workspace Dashboard) */
  profileSlug?: string | null
  size?: 'sm' | 'md'
  /** 'pill' for masthead action groups; 'button' for Workspace Dashboard action rows */
  variant?: 'pill' | 'button'
  className?: string
}

function isLivePublicOpportunity(
  opp: PublicCounterpartyProfile['opportunities'][number],
): boolean {
  const status = String(opp.status ?? 'active').toLowerCase()
  if (status !== 'active' && status !== 'approved') return false
  if (
    opp.opportunity_mode === 'procurement_tender' &&
    opp.submission_deadline
  ) {
    const deadlineMs = Date.parse(opp.submission_deadline)
    if (Number.isFinite(deadlineMs) && deadlineMs <= Date.now()) {
      return false
    }
  }
  return true
}

function isLivePublicService(
  srv: PublicCounterpartyProfile['services'][number],
): boolean {
  const status = String(srv.status ?? 'active').toLowerCase()
  return status === 'active' || status === 'approved'
}

/**
 * Entitlement-Gated Executive Capability & Dossier Export Control.
 * - Active paid tiers with `Exports: Yes` via `get_user_entitlement` and dynamic
 *   `Subscription Plans & Limits` ('operator_pro', 'institutional', or admin):
 *   Opens a portal-mounted print / Save-as-PDF Executive Capability Sheet containing ONLY
 *   public verified counterparty identity, "Verified Counterparty" badge, applicant category,
 *   operating Region (Mkoa) / District (Wilaya) coverage, core commodities/specialties, and
 *   live Opportunities / Services (never private KYC, IDs, internal admin notes, or private contacts).
 * - 'explorer' (Exports: No), dormant plans, or unauthenticated visitors:
 *   Displays a clean warm-parchment upgrade prompt to Operator Pro or Institutional / JV Desk.
 * - Strictly isolated from background live market/FX ticks (`useI18n()` only).
 */
const ExecutiveDossierExportButton = memo(function ExecutiveDossierExportButton({
  profile: externalProfile = null,
  profileSlug = null,
  size = 'md',
  variant = 'pill',
  className = '',
}: ExecutiveDossierExportButtonProps) {
  const { lang } = useI18n()
  const ui = (en: string, sw: string, es: string) =>
    lang === 'sw' ? sw : lang === 'es' ? es : en

  const { session, profile: authProfile, isAdmin } = useAuthState()
  const { isPaidActive, canExportMarkets, accountState } = useSubscription()

  const [mode, setMode] = useState<'closed' | 'upgrade' | 'unverified' | 'preview'>(
    'closed',
  )
  const [resolvedProfile, setResolvedProfile] =
    useState<PublicCounterpartyProfile | null>(externalProfile)
  const [loadingProfile, setLoadingProfile] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [verifyingAccess, setVerifyingAccess] = useState(false)
  const prevTitleRef = useRef<string | null>(null)

  useEffect(() => {
    if (externalProfile) {
      setResolvedProfile(externalProfile)
    }
  }, [externalProfile])

  useEffect(() => {
    const uid = session?.user.id
    if (!uid || typeof window === 'undefined') return
    const onAvatarUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent<{ avatarUrl?: string | null }>).detail
      if (!detail || !('avatarUrl' in detail)) return
      setResolvedProfile((prev) =>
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
    setResolvedProfile((prev) =>
      prev &&
      prev.source === 'database' &&
      prev.counterpartyId === uid &&
      prev.avatarUrl !== (authProfile.avatar_url ?? null)
        ? { ...prev, avatarUrl: authProfile.avatar_url ?? null }
        : prev,
    )
  }, [session?.user.id, authProfile])

  useEffect(() => {
    if (mode === 'closed') return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMode('closed')
    }
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [mode])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const handleBeforePrint = () => {
      if (mode === 'preview' && resolvedProfile) {
        document.body.classList.add('mc-printing-dossier')
        if (prevTitleRef.current === null) {
          prevTitleRef.current = document.title
        }
        document.title = `${resolvedProfile.displayName} — MineConnect Executive Capability Dossier`
      }
    }
    const handleAfterPrint = () => {
      document.body.classList.remove('mc-printing-dossier')
      if (prevTitleRef.current !== null) {
        document.title = prevTitleRef.current
        prevTitleRef.current = null
      }
    }
    window.addEventListener('beforeprint', handleBeforePrint)
    window.addEventListener('afterprint', handleAfterPrint)
    return () => {
      window.removeEventListener('beforeprint', handleBeforePrint)
      window.removeEventListener('afterprint', handleAfterPrint)
      document.body.classList.remove('mc-printing-dossier')
      if (prevTitleRef.current !== null) {
        document.title = prevTitleRef.current
        prevTitleRef.current = null
      }
    }
  }, [mode, resolvedProfile])

  const clientEntitledToExport =
    Boolean(session) && (isAdmin || (isPaidActive && canExportMarkets))

  /**
   * Server-side check against `get_user_entitlement(uid)` (dynamic Subscription Plans & Limits)
   * with fallback to `get_user_entitlements(uid)`.
   */
  const verifyServerExportEntitlement = useCallback(async (): Promise<boolean> => {
    if (!session) return false
    if (isAdmin) return true
    if (!isSupabaseConfigured()) return isPaidActive && canExportMarkets

    const supabase = getSupabaseClient()
    if (!supabase) return isPaidActive && canExportMarkets

    try {
      const { data, error } = await supabase.rpc('get_user_entitlements', {
        uid: session.user.id,
      })
      if (!error && data && typeof data === 'object') {
        const ent = data as Record<string, unknown>
        return Boolean(ent.is_paid_active) && Boolean(ent.can_export_markets)
      }
    } catch {
      // Fall back to hydrated entitlement state if RPC is temporarily unreachable
    }
    return isPaidActive && canExportMarkets
  }, [session, isAdmin, isPaidActive, canExportMarkets])

  const handleTriggerExport = async () => {
    setLoadError(null)

    if (!session) {
      setMode('upgrade')
      return
    }

    if (!clientEntitledToExport) {
      // Confirm with live server entitlement in case an admin just upgraded the account
      setVerifyingAccess(true)
      const serverAllowed = await verifyServerExportEntitlement()
      setVerifyingAccess(false)
      if (!serverAllowed) {
        setMode('upgrade')
        return
      }
    } else {
      setVerifyingAccess(true)
      const serverAllowed = await verifyServerExportEntitlement()
      setVerifyingAccess(false)
      if (!serverAllowed) {
        setMode('upgrade')
        return
      }
    }

    if (externalProfile) {
      setResolvedProfile(externalProfile)
      setMode('preview')
      return
    }

    if (!profileSlug) {
      setMode('unverified')
      return
    }

    setMode('preview')
    setLoadingProfile(true)
    try {
      const fetched = await fetchPublicCounterpartyProfile(profileSlug)
      if (!fetched) {
        setResolvedProfile(null)
        setMode('unverified')
      } else {
        setResolvedProfile(fetched)
      }
    } catch {
      setResolvedProfile(null)
      setLoadError('Unable to load public counterparty dossier at this time.')
    } finally {
      setLoadingProfile(false)
    }
  }

  const handlePrintPdf = () => {
    if (typeof window === 'undefined' || !resolvedProfile) return
    document.body.classList.add('mc-printing-dossier')
    if (prevTitleRef.current === null) {
      prevTitleRef.current = document.title
    }
    document.title = `${resolvedProfile.displayName} — MineConnect Executive Capability Dossier`
    window.setTimeout(() => {
      window.print()
    }, 60)
  }

  const exportDateLabel = useMemo(
    () =>
      new Date().toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
    [],
  )

  const liveOpportunities = useMemo(
    () => (resolvedProfile?.opportunities ?? []).filter(isLivePublicOpportunity),
    [resolvedProfile],
  )
  const liveServices = useMemo(
    () => (resolvedProfile?.services ?? []).filter(isLivePublicService),
    [resolvedProfile],
  )

  const totalOpportunities =
    liveOpportunities.length + (resolvedProfile?.curatedProjects.length ?? 0)
  const totalServices =
    liveServices.length + (resolvedProfile?.curatedServices.length ?? 0)
  const totalActiveListings = totalOpportunities + totalServices

  const footprintSummary = useMemo(() => {
    if (!resolvedProfile || resolvedProfile.operatingAreas.length === 0) {
      return 'Tanzania Operations'
    }
    return resolvedProfile.operatingAreas
      .map((a) => (a.district ? `${a.district}, ${a.region}` : a.region))
      .join(' · ')
  }, [resolvedProfile])

  const focusSummary = useMemo(() => {
    if (!resolvedProfile || resolvedProfile.disciplines.length === 0) {
      return resolvedProfile?.applicantTypeLabel ?? 'Mining Operations'
    }
    return resolvedProfile.disciplines.join(' · ')
  }, [resolvedProfile])

  const btnShapeClasses =
    variant === 'button'
      ? 'min-h-[44px] rounded-xl px-4 py-2.5 text-xs sm:text-sm gap-2'
      : size === 'sm'
        ? 'min-h-[36px] rounded-lg px-3 py-1.5 text-xs gap-1.5'
        : 'min-h-[38px] rounded-full px-4 py-1.5 text-xs gap-1.5'

  const isDormant = accountState === 'dormant'

  const modalContent =
    mode === 'upgrade' ? (
      <div
        id="mc-executive-dossier-portal"
        role="dialog"
        aria-modal="true"
        aria-label="Upgrade to Export Executive Capability Dossier"
        onClick={() => setMode('closed')}
        className="mc-no-print fixed inset-0 z-[90] flex items-end justify-center p-0 sm:items-center sm:p-4"
      >
        <div className="absolute inset-0 bg-[#1C1917]/60 backdrop-blur-xs" />
        <div
          onClick={(e) => e.stopPropagation()}
          className="relative z-10 w-full max-w-md rounded-t-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6 text-left text-[#1C1917] shadow-2xl sm:rounded-2xl"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#DDD4C4] bg-[#F3EFE6] text-[#B85D19]">
                <Lock size={18} />
              </span>
              <div>
                <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#B85D19]">
                  Exports Included on Paid Plans
                </p>
                <h3 className="mt-0.5 font-display text-xl font-medium text-[#1C1917]">
                  Export Executive Capability Dossier
                </h3>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMode('closed')}
              aria-label="Close upgrade dialog"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#DDD4C4] bg-white text-[#57534E] transition hover:border-[#1C1917] hover:text-[#1C1917]"
            >
              <X size={15} />
            </button>
          </div>

          <p className="mt-3.5 font-sans text-sm leading-relaxed text-[#3F3F46]">
            {isDormant
              ? 'Your paid plan is currently dormant. Renew Operator Pro or Institutional / JV Desk to re-enable print & Save-as-PDF Executive Capability Dossier exports.'
              : 'Executive Capability & Dossier exports (print & Save-as-PDF briefs) are enabled for active Operator Pro and Institutional / JV Desk accounts (Exports: Yes).'}
          </p>

          <div className="mt-4 rounded-xl border border-[#E6DFD3] bg-[#F3EFE6]/70 px-3.5 py-2.5 text-xs text-[#3F3F46]">
            Includes Verified Counterparty standing, operating Region (Mkoa) &amp; District
            (Wilaya) coverage, core commodities/specialties, and live Opportunities &amp;
            Services.
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5 border-t border-[#E6DFD3] pt-4">
            {!session && (
              <Link
                to="/login"
                onClick={() => setMode('closed')}
                className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-[#DDD4C4] bg-white px-4 py-2 text-xs font-semibold text-[#1C1917] transition hover:border-[#1C1917]"
              >
                Sign In
              </Link>
            )}
            <Link
              to="/pricing"
              search={{ plan: 'pro', checkout: '1' } as unknown as undefined}
              onClick={() => setMode('closed')}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#B85D19] px-5 py-2 text-xs font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12]"
            >
              <span>
                {isDormant
                  ? 'Renew Plan'
                  : 'Upgrade to Operator Pro or Institutional'}
              </span>
              <ArrowRight size={14} />
            </Link>
          </div>
        </div>
      </div>
    ) : mode === 'unverified' ? (
      <div
        id="mc-executive-dossier-portal"
        role="dialog"
        aria-modal="true"
        aria-label="Verified Counterparty Required for Dossier Export"
        onClick={() => setMode('closed')}
        className="mc-no-print fixed inset-0 z-[90] flex items-end justify-center p-0 sm:items-center sm:p-4"
      >
        <div className="absolute inset-0 bg-[#1C1917]/60 backdrop-blur-xs" />
        <div
          onClick={(e) => e.stopPropagation()}
          className="relative z-10 w-full max-w-md rounded-t-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6 text-left text-[#1C1917] shadow-2xl sm:rounded-2xl"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#B7D7C4] bg-[#E7F3EC] text-[#14532D]">
                <ShieldCheck size={18} />
              </span>
              <div>
                <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#B85D19]">
                  Verified Counterparty Profile Required
                </p>
                <h3 className="mt-0.5 font-display text-xl font-medium text-[#1C1917]">
                  Complete One-Time Verification
                </h3>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMode('closed')}
              aria-label="Close verification notice"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#DDD4C4] bg-white text-[#57534E] transition hover:border-[#1C1917] hover:text-[#1C1917]"
            >
              <X size={15} />
            </button>
          </div>

          <p className="mt-3.5 font-sans text-sm leading-relaxed text-[#3F3F46]">
            Your plan includes Executive Capability Dossier exports, and dossiers are issued
            exclusively for approved <strong className="text-[#1C1917]">Verified Counterparty</strong>{' '}
            profiles. Complete one-time credibility verification to activate your public
            profile and exportable executive brief.
          </p>

          <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5 border-t border-[#E6DFD3] pt-4">
            <button
              type="button"
              onClick={() => setMode('closed')}
              className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-[#DDD4C4] bg-white px-4 py-2 text-xs font-semibold text-[#1C1917] transition hover:border-[#1C1917]"
            >
              Close
            </button>
            <Link
              to="/verification"
              onClick={() => setMode('closed')}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#B85D19] px-5 py-2 text-xs font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12]"
            >
              <span>Complete Verification</span>
              <ArrowRight size={14} />
            </Link>
          </div>
        </div>
      </div>
    ) : mode === 'preview' ? (
      <div
        id="mc-executive-dossier-portal"
        role="dialog"
        aria-modal="true"
        aria-label="Executive Capability Dossier Export"
        onClick={() => setMode('closed')}
        className="fixed inset-0 z-[90] flex items-center justify-center p-2 sm:p-6"
      >
        <div className="mc-no-print absolute inset-0 bg-[#1C1917]/65 backdrop-blur-xs" />

        <div
          id="mc-executive-dossier-modal-shell"
          onClick={(e) => e.stopPropagation()}
          className="relative z-10 flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#DDD4C4] bg-[#F3EFE6] text-[#1C1917] shadow-2xl"
        >
          {/* Non-Printing Modal Action Bar */}
          <div className="mc-no-print flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD4C4] bg-[#FAF8F5] px-5 py-4 sm:px-6">
            <div>
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#B85D19]">
                Executive Capability &amp; Dossier Export
              </p>
              <p className="mt-0.5 font-sans text-xs text-[#57534E]">
                Print or Save as PDF — contains public verified profile details only.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={loadingProfile || !resolvedProfile}
                onClick={handlePrintPdf}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#B85D19] px-4 py-2 font-sans text-xs font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12] disabled:opacity-50"
              >
                <Printer size={14} />
                <span>Print / Save as PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setMode('closed')}
                aria-label="Close export preview"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#DDD4C4] bg-white text-[#57534E] transition hover:border-[#1C1917] hover:text-[#1C1917]"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {/* Scrollable Preview Container wrapping Printable Executive Sheet */}
          <div
            id="mc-executive-dossier-scroll"
            className="flex-1 overflow-y-auto p-4 sm:p-6"
          >
            {loadingProfile ? (
              <div className="flex items-center justify-center gap-2.5 rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] py-16 text-sm text-[#57534E]">
                <Loader2 size={18} className="animate-spin text-[#B85D19]" />
                <span>Preparing Executive Capability Dossier...</span>
              </div>
            ) : loadError || !resolvedProfile ? (
              <div className="rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-8 text-center">
                <p className="font-sans text-sm text-[#3F3F46]">
                  {loadError || 'Unable to prepare dossier for this profile.'}
                </p>
              </div>
            ) : (
              <article
                id="mc-executive-dossier-sheet"
                className="mx-auto rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6 text-[#1C1917] sm:p-9"
              >
                {/* Print Sheet Masthead */}
                <header className="mc-print-avoid-break border-b border-[#DDD4C4] pb-6">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#57534E]">
                    <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.16em] text-[#B85D19]">
                      MineConnect · Executive Capability Dossier
                    </span>
                    <span className="font-mono text-[10.5px] tabular-nums">
                      Issued {exportDateLabel}
                    </span>
                  </div>

                  <div className="mt-4 flex items-start gap-4">
                    <CounterpartyAvatar
                      src={resolvedProfile.avatarUrl}
                      name={resolvedProfile.displayName}
                      size="lg"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                        <VerifiedCounterpartyBadge size="sm" />
                        <span className="font-sans text-sm font-medium text-[#3F3F46]">
                          {resolvedProfile.applicantTypeLabel}
                        </span>
                      </div>

                      <h1 className="mt-2 font-display text-3xl font-light leading-tight text-[#1C1917] sm:text-4xl">
                        {resolvedProfile.displayName}
                      </h1>

                      <p className="mt-1.5 font-mono text-[11px] text-[#57534E]">
                        Public Verification Profile:{' '}
                        <span className="text-[#1C1917]">
                          {buildPublicCounterpartyUrl(resolvedProfile.slug)}
                        </span>
                      </p>
                    </div>
                  </div>
                </header>

                {/* 3-Cell Key Facts Strip */}
                <section className="mc-print-avoid-break mt-6 rounded-xl border border-[#DDD4C4] bg-white">
                  <dl className="grid grid-cols-1 divide-y divide-[#E6DFD3] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                    <div className="p-4">
                      <dt className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#B85D19]">
                        Region (Mkoa) / District (Wilaya)
                      </dt>
                      <dd className="mt-1.5 font-sans text-xs font-semibold leading-snug text-[#1C1917]">
                        {footprintSummary}
                      </dd>
                    </div>
                    <div className="p-4">
                      <dt className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#B85D19]">
                        Commodities &amp; Specialties
                      </dt>
                      <dd className="mt-1.5 font-sans text-xs font-semibold leading-snug text-[#1C1917]">
                        {focusSummary}
                      </dd>
                    </div>
                    <div className="p-4">
                      <dt className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#B85D19]">
                        Live Public Offerings
                      </dt>
                      <dd className="mt-1.5 font-sans text-xs font-semibold text-[#1C1917] tabular-nums">
                        {totalActiveListings} Live ({totalOpportunities}{' '}
                        {totalOpportunities === 1 ? 'Opportunity' : 'Opportunities'} ·{' '}
                        {totalServices} {totalServices === 1 ? 'Service' : 'Services'})
                      </dd>
                    </div>
                  </dl>
                </section>

                {/* Operational Overview */}
                <section className="mc-print-avoid-break mt-6">
                  <h2 className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#B85D19]">
                    Operational Overview
                  </h2>
                  <p className="mt-2 font-sans text-sm leading-relaxed text-[#3F3F46]">
                    {resolvedProfile.summary ||
                      `${resolvedProfile.displayName} is an approved Verified Counterparty (${resolvedProfile.applicantTypeLabel}) operating across ${footprintSummary}, with core focus in ${focusSummary}.`}
                  </p>
                </section>

                {/* Live Public Opportunities */}
                {totalOpportunities > 0 && (
                  <section className="mt-7 border-t border-[#E6DFD3] pt-6">
                    <h2 className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#B85D19]">
                      Live Opportunities ({totalOpportunities})
                    </h2>
                    <div className="mt-3 space-y-3">
                      {liveOpportunities.map((opp) => {
                        const details = opp.structured_details
                        const regionLabel =
                          details &&
                          typeof details.region === 'string' &&
                          details.region.trim()
                            ? details.district &&
                              typeof details.district === 'string' &&
                              details.district.trim()
                              ? `${details.district.trim()}, ${details.region.trim()}`
                              : details.region.trim()
                            : opp.location

                        return (
                          <div
                            key={`exp-opp-${opp.id}`}
                            className="mc-print-avoid-break rounded-xl border border-[#DDD4C4] bg-white p-4"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="font-sans font-semibold text-[#B85D19]">
                                {formatOpportunityCategory(opp)}
                              </span>
                              {opp.reference_code && (
                                <span className="font-mono text-[10.5px] text-[#57534E]">
                                  {opp.reference_code}
                                </span>
                              )}
                            </div>
                            <h3 className="mt-1.5 font-display text-lg font-medium text-[#1C1917]">
                              {opp.title}
                            </h3>
                            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#57534E]">
                              <span className="inline-flex items-center gap-1">
                                <MapPin size={11} className="shrink-0 text-[#B85D19]" />
                                <span>{regionLabel}</span>
                              </span>
                              {opp.deadline && (
                                <span className="inline-flex items-center gap-1 tabular-nums">
                                  <Calendar size={11} className="shrink-0 text-[#B85D19]" />
                                  <span>Deadline {opp.deadline}</span>
                                </span>
                              )}
                            </div>
                            <p className="mt-2 font-sans text-xs leading-relaxed text-[#3F3F46]">
                              {opp.description}
                            </p>
                          </div>
                        )
                      })}

                      {resolvedProfile.curatedProjects.map((proj) => (
                        <div
                          key={`exp-proj-${proj.id}`}
                          className="mc-print-avoid-break rounded-xl border border-[#DDD4C4] bg-white p-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-sans font-semibold text-[#B85D19]">
                              {proj.minerals.join(' · ')}
                            </span>
                            <span className="font-mono text-[10.5px] text-[#57534E]">
                              {proj.id}
                            </span>
                          </div>
                          <h3 className="mt-1.5 font-display text-lg font-medium text-[#1C1917]">
                            {proj.title}
                          </h3>
                          <p className="mt-1 text-xs text-[#57534E]">
                            {proj.district}, {proj.region} · {proj.licence.type} · {proj.stage}
                          </p>
                          <p className="mt-2 font-sans text-xs leading-relaxed text-[#3F3F46]">
                            {proj.summary}
                          </p>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {/* Live Public Technical Services */}
                {totalServices > 0 && (
                  <section className="mt-7 border-t border-[#E6DFD3] pt-6">
                    <h2 className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#B85D19]">
                      Live Technical Services ({totalServices})
                    </h2>
                    <div className="mt-3 space-y-3">
                      {liveServices.map((srv) => (
                        <div
                          key={`exp-srv-${srv.id}`}
                          className="mc-print-avoid-break rounded-xl border border-[#DDD4C4] bg-white p-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-sans font-semibold text-[#B85D19]">
                              {formatServiceCategory(srv)}
                            </span>
                            {srv.reference_code && (
                              <span className="font-mono text-[10.5px] text-[#57534E]">
                                {srv.reference_code}
                              </span>
                            )}
                          </div>
                          <h3 className="mt-1.5 font-display text-lg font-medium text-[#1C1917]">
                            {srv.service_name}
                          </h3>
                          <p className="mt-1 text-xs text-[#57534E]">
                            {srv.regional_coverage}
                            {srv.rate_or_pricing_model
                              ? ` · ${srv.rate_or_pricing_model}`
                              : ''}
                          </p>
                          <p className="mt-2 font-sans text-xs leading-relaxed text-[#3F3F46]">
                            {srv.scope_description}
                          </p>
                        </div>
                      ))}

                      {resolvedProfile.curatedServices.map((sp) => (
                        <div
                          key={`exp-csp-${sp.id}`}
                          className="mc-print-avoid-break rounded-xl border border-[#DDD4C4] bg-white p-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-sans font-semibold text-[#B85D19]">
                              {sp.category}
                            </span>
                            <span className="font-mono text-[10.5px] uppercase text-[#57534E]">
                              {sp.id}
                            </span>
                          </div>
                          <h3 className="mt-1.5 font-display text-lg font-medium text-[#1C1917]">
                            {sp.name}
                          </h3>
                          <p className="mt-1 text-xs text-[#57534E]">
                            {sp.location}
                            {sp.nationwide ? ' · Nationwide Deployment' : ''}
                          </p>
                          <p className="mt-2 font-sans text-xs leading-relaxed text-[#3F3F46]">
                            {sp.summary}
                          </p>
                          {sp.services.length > 0 && (
                            <p className="mt-1.5 font-sans text-[11px] text-[#57534E]">
                              Capabilities: {sp.services.join(' · ')}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {/* Privacy & Verification Scope Footer */}
                <footer className="mc-print-avoid-break mt-7 border-t border-[#E6DFD3] pt-5">
                  <VerificationLimitsNotice compact />
                  <p className="mt-3 font-sans text-[11px] leading-relaxed text-[#57534E]">
                    Privacy Boundary: This Executive Capability Dossier includes public
                    verified counterparty records only. Private KYC documents, government
                    IDs, internal admin notes, and other users&apos; private contact records
                    are strictly excluded from exported briefs.
                  </p>
                </footer>
              </article>
            )}
          </div>
        </div>
      </div>
    ) : null

  return (
    <>
      <button
        type="button"
        disabled={verifyingAccess}
        onClick={() => void handleTriggerExport()}
        className={`inline-flex shrink-0 items-center justify-center border border-[#DDD4C4] bg-[#FAF8F5] font-sans font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19] disabled:opacity-60 ${btnShapeClasses} ${className}`}
      >
        {verifyingAccess ? (
          <Loader2 size={14} className="shrink-0 animate-spin text-[#B85D19]" />
        ) : (
          <FileDown size={variant === 'button' ? 15 : 13} className="shrink-0 text-[#B85D19]" />
        )}
        <span>{ui('Export Dossier', 'Hamisha Faili', 'Exportar Expediente')}</span>
      </button>

      {modalContent && typeof document !== 'undefined'
        ? createPortal(modalContent, document.body)
        : null}
    </>
  )
})

export default ExecutiveDossierExportButton

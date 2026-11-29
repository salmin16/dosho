import { useCallback, useEffect, useMemo, useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import {
  AlertCircle,
  ArrowRight,
  BadgeCheck,
  Building2,
  Check,
  CircleSlash,
  Clock,
  Compass,
  FileCheck2,
  Pickaxe,
  ShieldCheck,
  UserCheck,
  Wrench,
} from 'lucide-react'
import {
  AccountVerificationStatusPill,
  OneTimeAccountVerificationCard,
  PaidPublishingUpgradeCard,
} from '../components/OneTimeVerificationGate'
import {
  APPLICANT_CATEGORY_LIST,
  APPLICANT_VERIFICATION_PROFILES,
  getSubscriptionTierLabel,
  resolveAccountPublishingGate,
  type ApplicantCategory,
} from '../lib/accountEntitlement'
import { useSubscription } from '../lib/subscriptions'
import {
  fetchGroundedUserData,
  fetchMyLatestVerificationSubmission,
  useAuthState,
  type MyLatestVerificationSubmission,
} from '../lib/supabaseAuth'

export const Route = createFileRoute('/verification')({
  head: () => ({
    meta: [{ title: 'Account Verification — Verify Once, Publish Freely · MineConnect' }],
  }),
  component: VerificationPage,
})

const APPLICANT_ICONS: Record<ApplicantCategory, typeof Building2> = {
  individual: UserCheck,
  company: Building2,
  mine_operator: Pickaxe,
}

function VerificationPage() {
  const { session, profile: authProfile, isAdmin, loading: authLoading } = useAuthState()
  const {
    planId,
    accountState,
    isPaidActive,
    entitlements,
    refreshSubscription,
  } = useSubscription()

  const [freshProfile, setFreshProfile] = useState(authProfile)
  const [latestSubmission, setLatestSubmission] =
    useState<MyLatestVerificationSubmission | null>(null)
  const [loadingSubmission, setLoadingSubmission] = useState(false)

  const userId = session?.user.id ?? null

  useEffect(() => {
    setFreshProfile(authProfile)
  }, [authProfile])

  const loadAccountVerificationContext = useCallback(async () => {
    if (!userId) {
      setLatestSubmission(null)
      return
    }
    setLoadingSubmission(true)
    try {
      const [grounded, latest] = await Promise.all([
        fetchGroundedUserData(),
        fetchMyLatestVerificationSubmission(),
      ])
      if (grounded.profile) {
        setFreshProfile(grounded.profile)
      }
      setLatestSubmission(latest)
    } finally {
      setLoadingSubmission(false)
    }
  }, [userId])

  useEffect(() => {
    void loadAccountVerificationContext()
  }, [loadAccountVerificationContext])

  const activeProfile = freshProfile ?? authProfile

  const gate = useMemo(
    () =>
      resolveAccountPublishingGate({
        planId,
        isPaidActive,
        isAdmin,
        profile: activeProfile,
        activeListingsCount: entitlements.active_listings_count,
        maxActiveListings: entitlements.max_active_listings,
      }),
    [
      planId,
      isPaidActive,
      isAdmin,
      activeProfile,
      entitlements.active_listings_count,
      entitlements.max_active_listings,
    ],
  )

  const tierLabel = getSubscriptionTierLabel(gate.subscription_tier)
  const quotaLabel =
    gate.subscription_tier === 'explorer'
      ? '0 active listings · View-only'
      : gate.maxActiveListings < 0
        ? `${gate.activeListingsCount} / Unlimited active listings`
        : `${gate.activeListingsCount} / ${gate.maxActiveListings} active listings`

  const submittedApplicantLabel = latestSubmission
    ? APPLICANT_VERIFICATION_PROFILES[latestSubmission.applicant_type].label
    : null

  const clarificationNote =
    latestSubmission?.reviewer_notes ||
    (gate.verification_status === 'rejected'
      ? activeProfile?.verification_notes || null
      : null)

  return (
    <div className="min-h-[100dvh] bg-[#F3EFE6] pt-[72px] text-[#1C1917]">
      {/* Header & Account Standing Overview */}
      <section className="border-b border-[#E4DDD0] bg-[#F3EFE6]">
        <div className="mx-auto w-full max-w-[1920px] px-4 py-12 sm:px-6 lg:px-8 lg:py-16 xl:px-10">
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-end">
            <div className="lg:col-span-7">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-[#B85D19]">
                Account Credibility · Verify-Once, Publish-Freely
              </p>
              <h1 className="mt-3 font-display text-4xl font-light leading-[1.06] tracking-tight text-[#1C1917] sm:text-5xl lg:text-6xl">
                Verify your account once,{' '}
                <em className="italic text-[#B85D19]">publish freely</em>
              </h1>
              <p className="mt-4 max-w-2xl text-sm leading-relaxed text-[#44403C] sm:text-base">
                Every publisher on MineConnect completes a single credibility check matched to
                their role. Once approved alongside an active{' '}
                <strong className="font-semibold text-[#1C1917]">Operator Pro</strong> or{' '}
                <strong className="font-semibold text-[#1C1917]">
                  Institutional / JV Desk
                </strong>{' '}
                subscription, your opportunities and technical services publish immediately
                within your plan quota—without repetitive per-listing queues.
              </p>
            </div>

            {/* Signed-In Live Account Standing Snapshot */}
            <div className="lg:col-span-5">
              {session ? (
                <div className="rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-5 shadow-2xs sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                      Current Account Standing
                    </span>
                    <AccountVerificationStatusPill status={gate.verification_status} />
                  </div>

                  <dl className="mt-4 grid grid-cols-1 gap-3 border-t border-[#EAE4DA] pt-4 sm:grid-cols-2">
                    <div>
                      <dt className="font-mono text-[10px] uppercase tracking-wider text-[#57534E]">
                        Subscription Plan
                      </dt>
                      <dd className="mt-1 text-sm font-semibold text-[#1C1917]">
                        {tierLabel}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-mono text-[10px] uppercase tracking-wider text-[#57534E]">
                        Active Listing Allowance
                      </dt>
                      <dd className="mt-1 font-mono text-xs font-semibold text-[#1C1917] tabular-nums">
                        {quotaLabel}
                      </dd>
                    </div>
                    {submittedApplicantLabel && (
                      <div className="sm:col-span-2">
                        <dt className="font-mono text-[10px] uppercase tracking-wider text-[#57534E]">
                          Registered Applicant Profile
                        </dt>
                        <dd className="mt-1 text-xs font-semibold text-[#1C1917]">
                          {submittedApplicantLabel}
                          {latestSubmission?.company_name
                            ? ` · ${latestSubmission.company_name}`
                            : ''}
                        </dd>
                      </div>
                    )}
                  </dl>

                  {clarificationNote && (
                    <div className="mt-4 flex items-start gap-2 rounded-xl border border-danger/35 bg-danger/10 p-3 text-xs text-danger">
                      <AlertCircle size={14} className="mt-0.5 shrink-0" />
                      <div className="min-w-0">
                        <span className="font-semibold">Admin Clarification Note: </span>
                        <span className="text-[#1C1917]">{clarificationNote}</span>
                      </div>
                    </div>
                  )}

                  <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-[#EAE4DA] pt-4">
                    {gate.requiresPaidUpgrade ? (
                      <Link
                        to="/pricing"
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#B85D19] px-4 py-2 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
                      >
                        <span>Upgrade Plan to Publish</span>
                        <ArrowRight size={14} />
                      </Link>
                    ) : gate.isVerifiedAccount ? (
                      <>
                        <Link
                          to="/dashboard/opportunities"
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#B85D19] px-4 py-2 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
                        >
                          <span>Publish Opportunity</span>
                          <ArrowRight size={14} />
                        </Link>
                        <Link
                          to="/dashboard/services"
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#1C1917] bg-white px-4 py-2 text-xs font-semibold text-[#1C1917] transition hover:bg-[#1C1917] hover:text-[#FAF8F5]"
                        >
                          <span>Publish Service</span>
                        </Link>
                      </>
                    ) : (
                      <a
                        href="#account-verification-panel"
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#B85D19] px-4 py-2 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
                      >
                        <span>
                          {gate.verification_status === 'pending_review'
                            ? 'Review Submission Status'
                            : 'Complete One-Time Verification'}
                        </span>
                        <ArrowRight size={14} />
                      </a>
                    )}
                    <Link
                      to="/dashboard"
                      className="inline-flex min-h-[40px] items-center rounded-xl border border-[#DDD4C4] bg-[#F3EFE6] px-3.5 py-2 text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19]"
                    >
                      Dashboard
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-5 shadow-2xs sm:p-6">
                  <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#B85D19]">
                    Start Your Credibility Check
                  </span>
                  <h2 className="mt-2 font-display text-2xl font-medium text-[#1C1917]">
                    Sign in to verify your account
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#44403C]">
                    Verify once on <strong className="text-[#1C1917]">Operator Pro</strong> (up
                    to 3 active listings) or{' '}
                    <strong className="text-[#1C1917]">Institutional / JV Desk</strong>{' '}
                    (unlimited listings) to publish directly across Tanzania&apos;s mineral
                    marketplace.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2.5">
                    <Link
                      to="/login"
                      className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#B85D19] px-4 py-2 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
                    >
                      <span>Sign In to Verify</span>
                      <ArrowRight size={14} />
                    </Link>
                    <Link
                      to="/pricing"
                      className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#1C1917] bg-white px-4 py-2 text-xs font-semibold text-[#1C1917] transition hover:bg-[#1C1917] hover:text-[#FAF8F5]"
                    >
                      <span>Compare Plans</span>
                    </Link>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Active Account Verification Intake / Standing Panel */}
      <section
        id="account-verification-panel"
        className="mx-auto w-full max-w-[1920px] px-4 py-10 sm:px-6 lg:px-8 xl:px-10"
      >
        {authLoading || loadingSubmission ? (
          <div className="rounded-2xl border border-[#E4DDD0] bg-[#FAF8F5] p-8 text-sm text-[#57534E]">
            Loading account verification standing...
          </div>
        ) : !session ? (
          <div className="rounded-2xl border border-[#E4DDD0] bg-[#FAF8F5] p-6 sm:p-8">
            <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
              <div className="max-w-2xl">
                <div className="flex flex-wrap items-center gap-2">
                  <AccountVerificationStatusPill status="unverified" />
                  <span className="font-mono text-xs text-[#57534E]">
                    Paid Subscribers Verify Once
                  </span>
                </div>
                <h2 className="mt-3 font-display text-2xl font-medium text-[#1C1917] sm:text-3xl">
                  Ready to become a Verified Counterparty?
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[#44403C]">
                  Sign in to check your active subscription tier and submit your one-time
                  verification profile as an Individual / Specialist, Company / Service
                  Provider / Association, or Mine Operator / Licence Holder.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2.5">
                <Link
                  to="/login"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#B85D19] px-5 py-2.5 text-sm font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
                >
                  <span>Sign In</span>
                  <ArrowRight size={15} />
                </Link>
                <Link
                  to="/pricing"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#DDD4C4] bg-white px-5 py-2.5 text-sm font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19]"
                >
                  <span>Explore Subscription Plans</span>
                </Link>
              </div>
            </div>
          </div>
        ) : gate.requiresPaidUpgrade ? (
          <PaidPublishingUpgradeCard
            contextLabel="Opportunities & Technical Services"
            accountState={accountState}
          />
        ) : gate.requiresOneTimeVerification ? (
          <OneTimeAccountVerificationCard
            profile={activeProfile}
            subscriptionTier={gate.subscription_tier}
            verificationStatus={gate.verification_status}
            activeListingsCount={gate.activeListingsCount}
            maxActiveListings={gate.maxActiveListings}
            contextLabel="Opportunities & Technical Services"
            latestSubmission={latestSubmission}
            onSubmitted={() => {
              void loadAccountVerificationContext()
              void refreshSubscription()
            }}
          />
        ) : (
          /* Verified Counterparty Confirmation Panel */
          <section className="rounded-2xl border border-moss/35 bg-[#FAF8F5] p-6 shadow-2xs sm:p-8">
            <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
              <div className="max-w-3xl">
                <div className="flex flex-wrap items-center gap-2.5">
                  <AccountVerificationStatusPill status="verified" />
                  <span className="rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-3 py-1 font-mono text-[11px] font-semibold text-[#1C1917] tabular-nums">
                    {tierLabel} · {quotaLabel}
                  </span>
                  {submittedApplicantLabel && (
                    <span className="rounded-full border border-[#DDD4C4] bg-white px-3 py-1 font-mono text-[11px] font-medium text-[#44403C]">
                      {submittedApplicantLabel}
                    </span>
                  )}
                </div>

                <h2 className="mt-3 font-display text-2xl font-medium text-[#1C1917] sm:text-3xl">
                  Your account is verified for direct publishing
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[#44403C] lg:text-[15px]">
                  Your one-time credibility review is complete. You can publish mining
                  opportunities and technical services directly—no per-listing approval queue
                  required. Your active{' '}
                  <strong className="font-semibold text-[#1C1917]">{tierLabel}</strong> plan
                  includes{' '}
                  <strong className="font-semibold text-[#1C1917]">
                    {gate.maxActiveListings < 0
                      ? 'unlimited active listings'
                      : `up to ${gate.maxActiveListings} active listings`}
                  </strong>
                  .
                </p>

                {gate.reachedListingQuota && (
                  <p className="mt-3 rounded-xl border border-[#B85D19]/35 bg-[#FBF7F0] px-4 py-2.5 text-xs font-medium text-[#1C1917]">
                    You are currently using all {gate.maxActiveListings} active listing slots
                    on Operator Pro. Archive an existing listing or upgrade to{' '}
                    <Link
                      to="/pricing"
                      search={{ plan: 'enterprise' }}
                      className="font-semibold text-[#B85D19] underline"
                    >
                      Institutional / JV Desk
                    </Link>{' '}
                    for unlimited active listings.
                  </p>
                )}
              </div>

              <div className="flex shrink-0 flex-col gap-2.5 sm:flex-row lg:flex-col">
                <Link
                  to="/dashboard/opportunities"
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#B85D19] px-5 py-2.5 text-sm font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12]"
                >
                  <Compass size={15} />
                  <span>Publish Mining Opportunity</span>
                </Link>
                <Link
                  to="/dashboard/services"
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#1C1917] bg-white px-5 py-2.5 text-sm font-semibold text-[#1C1917] transition hover:bg-[#1C1917] hover:text-[#FAF8F5]"
                >
                  <Wrench size={15} />
                  <span>Publish Technical Service</span>
                </Link>
              </div>
            </div>
          </section>
        )}
      </section>

      {/* 3-Column Custom Account Standing Model */}
      <section className="border-t border-[#E4DDD0] bg-[#F3EFE6]">
        <div className="mx-auto w-full max-w-[1920px] px-4 py-12 sm:px-6 lg:px-8 xl:px-10">
          <div className="max-w-2xl">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#B85D19]">
              Account Standing Lifecycle
            </p>
            <h2 className="mt-2 font-display text-3xl font-light text-[#1C1917] sm:text-4xl">
              Three clear standing states—no tiered bureaucracy
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#44403C]">
              Standing is governed by two transparent signals: your active subscription tier (
              <strong className="text-[#1C1917]">Explorer</strong>,{' '}
              <strong className="text-[#1C1917]">Operator Pro</strong>, or{' '}
              <strong className="text-[#1C1917]">Institutional / JV Desk</strong>) and your
              one-time account verification status.
            </p>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-5 lg:grid-cols-3">
            {/* State 1: Unverified Account */}
            <article className="flex flex-col justify-between rounded-2xl border border-[#E4DDD0] bg-[#FAF8F5] p-6">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <AccountVerificationStatusPill status="unverified" />
                  <span className="font-mono text-[11px] font-semibold text-[#57534E]">
                    Step 01
                  </span>
                </div>
                <h3 className="mt-4 font-display text-2xl font-medium text-[#1C1917]">
                  Unverified Account
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#44403C]">
                  Default standing for new or view-only Explorer accounts. Browse live mineral
                  benchmarks, inspect the regional GIS map, and review public listings.
                </p>
              </div>
              <ul className="mt-5 space-y-2 border-t border-[#EAE4DA] pt-4 text-xs text-[#44403C]">
                <li className="flex items-start gap-2">
                  <Check size={14} className="mt-0.5 shrink-0 text-[#B85D19]" />
                  <span>Explorer accounts remain view-only (0 active listings).</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check size={14} className="mt-0.5 shrink-0 text-[#B85D19]" />
                  <span>
                    Upgrade to Operator Pro or Institutional / JV Desk to unlock one-time
                    verification.
                  </span>
                </li>
              </ul>
            </article>

            {/* State 2: Verification Under Review */}
            <article className="flex flex-col justify-between rounded-2xl border border-[#B85D19]/35 bg-[#FBF7F0] p-6">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <AccountVerificationStatusPill status="pending_review" />
                  <span className="font-mono text-[11px] font-semibold text-[#B85D19]">
                    Step 02
                  </span>
                </div>
                <h3 className="mt-4 font-display text-2xl font-medium text-[#1C1917]">
                  Verification Under Review
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#44403C]">
                  Paid subscribers submit role-specific credibility documents once. Our Admin
                  Assessment Queue verifies identity, registration, or mineral licence records.
                </p>
              </div>
              <ul className="mt-5 space-y-2 border-t border-[#E4DDD0] pt-4 text-xs text-[#44403C]">
                <li className="flex items-start gap-2">
                  <Clock size={14} className="mt-0.5 shrink-0 text-[#B85D19]" />
                  <span>Prepare and save draft listings while verification is in review.</span>
                </li>
                <li className="flex items-start gap-2">
                  <FileCheck2 size={14} className="mt-0.5 shrink-0 text-[#B85D19]" />
                  <span>
                    If clarification is requested, admin notes appear directly on your
                    verification card.
                  </span>
                </li>
              </ul>
            </article>

            {/* State 3: Verified Counterparty */}
            <article className="flex flex-col justify-between rounded-2xl border border-moss/35 bg-[#FAF8F5] p-6">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <AccountVerificationStatusPill status="verified" />
                  <span className="font-mono text-[11px] font-semibold text-moss">
                    Step 03
                  </span>
                </div>
                <h3 className="mt-4 font-display text-2xl font-medium text-[#1C1917]">
                  Verified Counterparty
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#44403C]">
                  One-time credibility approved. Publish mining opportunities and technical
                  services directly with a Verified Counterparty badge—zero per-listing wait.
                </p>
              </div>
              <ul className="mt-5 space-y-2 border-t border-[#EAE4DA] pt-4 text-xs text-[#44403C]">
                <li className="flex items-start gap-2">
                  <BadgeCheck size={14} className="mt-0.5 shrink-0 text-moss" />
                  <span>
                    <strong className="text-[#1C1917]">Operator Pro:</strong> up to 3 active
                    listings &amp; 25 monthly RFQs.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <BadgeCheck size={14} className="mt-0.5 shrink-0 text-moss" />
                  <span>
                    <strong className="text-[#1C1917]">Institutional / JV Desk:</strong>{' '}
                    unlimited active listings, unlimited RFQs &amp; NDA data rooms.
                  </span>
                </li>
              </ul>
            </article>
          </div>
        </div>
      </section>

      {/* Role-Specific Verification Requirements */}
      <section className="border-t border-[#E4DDD0] bg-[#FAF8F5]">
        <div className="mx-auto w-full max-w-[1920px] px-4 py-12 sm:px-6 lg:px-8 xl:px-10">
          <div className="max-w-2xl">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#B85D19]">
              Tailored Credibility Intake
            </p>
            <h2 className="mt-2 font-display text-3xl font-light text-[#1C1917] sm:text-4xl">
              Documents matched to your applicant profile
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#44403C]">
              Select the single profile that reflects how you operate. Documents are stored in
              encrypted private storage and reviewed exclusively by MineConnect&apos;s
              compliance desk.
            </p>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-5 lg:grid-cols-3">
            {APPLICANT_CATEGORY_LIST.map((spec) => {
              const Icon = APPLICANT_ICONS[spec.id]
              return (
                <article
                  key={spec.id}
                  className="flex flex-col justify-between rounded-2xl border border-[#E4DDD0] bg-[#F3EFE6]/60 p-6"
                >
                  <div>
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#B85D19]/30 bg-[#FAF8F5] text-[#B85D19]">
                        <Icon size={18} />
                      </span>
                      <h3 className="font-display text-xl font-medium text-[#1C1917]">
                        {spec.label}
                      </h3>
                    </div>
                    <p className="mt-3 text-xs leading-relaxed text-[#44403C]">
                      {spec.subtitle}
                    </p>

                    <div className="mt-5 space-y-2.5 border-t border-[#E4DDD0] pt-4">
                      <span className="block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                        Verification Checklist
                      </span>
                      {spec.documents.map((doc) => (
                        <div
                          key={doc.slotKey}
                          className="rounded-xl border border-[#E4DDD0] bg-[#FAF8F5] p-3"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#1C1917]">
                              {doc.label}
                            </span>
                            <span
                              className={`shrink-0 rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase ${
                                doc.required
                                  ? 'border-[#B85D19]/35 bg-[#B85D19]/10 text-[#B85D19]'
                                  : 'border-[#DDD4C4] bg-[#F3EFE6] text-[#57534E]'
                              }`}
                            >
                              {doc.required ? 'Required' : 'Optional'}
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] leading-relaxed text-[#57534E]">
                            {doc.hint}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        </div>
      </section>

      {/* Regulatory Boundaries & Post-Publication Oversight */}
      <section className="border-t border-[#E4DDD0] bg-[#F3EFE6]">
        <div className="mx-auto grid w-full max-w-[1920px] gap-8 px-4 py-14 sm:px-6 lg:grid-cols-2 lg:px-8 xl:px-10">
          <div className="rounded-2xl border border-[#E4DDD0] bg-[#FAF8F5] p-6 sm:p-8">
            <div className="flex items-center gap-2 text-[#B85D19]">
              <ShieldCheck size={18} />
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider">
                Regulatory Scope &amp; Marketplace Integrity
              </span>
            </div>
            <h2 className="mt-3 font-display text-3xl font-light text-[#1C1917]">
              What verification covers—and what it does not
            </h2>
            <ul className="mt-5 space-y-3 text-sm leading-relaxed text-[#44403C]">
              {[
                'MineConnect verifies counterparty identity, registration, and submitted mineral right records—not geological reserves, assay grades, or commercial profitability.',
                'MineConnect is not a licensing authority, broker-dealer, escrow custodian, or legal advisor. Always verify licences directly with the Mining Commission of Tanzania.',
                'To keep the market clean after publication, administrators maintain post-publication oversight with the right to suspend any listing or revoke account verification upon confirmed misrepresentation.',
              ].map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <CircleSlash size={16} className="mt-1 shrink-0 text-[#B85D19]" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="flex flex-col justify-between rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6 sm:p-8">
            <div>
              <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#B85D19]">
                Transparent Publishing Entitlements
              </p>
              <h3 className="mt-3 font-display text-3xl font-light text-[#1C1917]">
                Activate a plan and verify once
              </h3>
              <p className="mt-3 text-sm leading-relaxed text-[#44403C]">
                Choose <strong className="text-[#1C1917]">Operator Pro</strong> for up to 3
                active listings and 25 monthly RFQs, or{' '}
                <strong className="text-[#1C1917]">Institutional / JV Desk</strong> for
                unlimited active listings, unlimited RFQs, and full NDA data rooms.
              </p>
            </div>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                to="/pricing"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#B85D19] px-5 py-2.5 text-sm font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
              >
                <span>View Subscription Plans</span>
                <ArrowRight size={15} />
              </Link>
              <Link
                to="/dashboard"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#1C1917] bg-white px-5 py-2.5 text-sm font-semibold text-[#1C1917] transition hover:bg-[#1C1917] hover:text-[#FAF8F5]"
              >
                <span>Open Workspace Dashboard</span>
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}

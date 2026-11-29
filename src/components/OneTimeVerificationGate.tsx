'use client'

import { useEffect, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  AlertCircle,
  ArrowRight,
  BadgeCheck,
  Building2,
  CheckCircle2,
  Clock,
  Pickaxe,
  RefreshCw,
  ShieldCheck,
  UploadCloud,
  UserCheck,
  X,
} from 'lucide-react'
import {
  APPLICANT_CATEGORY_LIST,
  APPLICANT_VERIFICATION_PROFILES,
  encodeApplicantTypeInNotes,
  getSubscriptionTierLabel,
  getVerificationStatusPillMeta,
  type ApplicantCategory,
  type CanonicalSubscriptionTier,
  type CanonicalVerificationStatus,
} from '../lib/accountEntitlement'
import { formatTanzaniaPhoneDisplay } from '../lib/phoneFormat'
import {
  submitUserVerificationRequest,
  type MyLatestVerificationSubmission,
} from '../lib/supabaseAuth'
import {
  formatBytesCompact,
  validateAndCompressVerificationFile,
  type PreparedVerificationFile,
} from '../lib/verificationUpload'
import type { UserProfile } from '../types/database'

export function AccountVerificationStatusPill({
  status,
}: {
  status: CanonicalVerificationStatus
}) {
  const meta = getVerificationStatusPillMeta(status)
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[11px] font-semibold tracking-wide ${meta.pillClassName}`}
    >
      {status === 'verified' ? (
        <BadgeCheck size={13} />
      ) : status === 'pending_review' ? (
        <Clock size={13} />
      ) : status === 'rejected' ? (
        <AlertCircle size={13} />
      ) : (
        <ShieldCheck size={13} />
      )}
      <span>{meta.label}</span>
    </span>
  )
}

export function PaidPublishingUpgradeCard({
  contextLabel,
  accountState,
}: {
  contextLabel:
    | 'Mining Opportunities'
    | 'Technical Services'
    | 'Opportunities & Technical Services'
  accountState: 'free' | 'active' | 'dormant'
}) {
  const isDormant = accountState === 'dormant'
  return (
    <section className="rounded-2xl border border-[#E4DDD0] bg-[#FAF8F5] p-6 shadow-2xs sm:p-8">
      <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
        <div className="max-w-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <AccountVerificationStatusPill status="unverified" />
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D6CEC0] bg-[#F3EFE6] px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
              {isDormant ? 'Subscription Dormant' : 'Explorer · View-Only'}
            </span>
            <span className="font-mono text-xs text-[#57534E] tabular-nums">
              0 active listings included
            </span>
          </div>

          <h2 className="mt-3 font-display text-2xl font-medium text-[#1C1917] sm:text-3xl">
            {isDormant
              ? `Renew your subscription to publish ${contextLabel}`
              : `Activate a paid plan to publish ${contextLabel}`}
          </h2>

          <p className="mt-2 text-sm leading-relaxed text-[#44403C] lg:text-[15px]">
            {isDormant
              ? 'Your previous paid period has ended. Renew Operator Pro (up to 3 active listings) or Institutional / JV Desk (unlimited listings) to restore immediate verified publishing.'
              : 'Explorer accounts are view-only. Activate Operator Pro (up to 3 active listings) or Institutional / JV Desk (unlimited listings), verify your account once, and publish freely without per-listing delays.'}
          </p>

          <dl className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-[#B85D19]/35 bg-[#FBF7F0] p-4">
              <dt className="font-display text-lg font-medium text-[#1C1917]">
                Operator Pro
              </dt>
              <dd className="mt-1 text-xs leading-relaxed text-[#44403C]">
                Up to <strong className="text-[#1C1917] tabular-nums">3 active listings</strong>, 25 monthly RFQs, full tenement dossiers, and one-time account verification.
              </dd>
            </div>
            <div className="rounded-xl border border-[#DDD4C4] bg-[#F5F0E6] p-4">
              <dt className="font-display text-lg font-medium text-[#1C1917]">
                Institutional / JV Desk
              </dt>
              <dd className="mt-1 text-xs leading-relaxed text-[#44403C]">
                <strong className="text-[#1C1917]">Unlimited active listings</strong>, unlimited RFQs, NDA data room access, and direct verified publishing.
              </dd>
            </div>
          </dl>
        </div>

        <div className="flex shrink-0 flex-col gap-2.5 sm:flex-row lg:flex-col">
          <Link
            to="/pricing"
            search={{ plan: 'pro' }}
            className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#B85D19] px-5 py-2.5 text-sm font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12]"
          >
            <span>Activate Operator Pro</span>
            <ArrowRight size={15} />
          </Link>
          <Link
            to="/pricing"
            search={{ plan: 'enterprise' }}
            className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#1C1917] bg-white px-5 py-2.5 text-sm font-semibold text-[#1C1917] transition hover:bg-[#1C1917] hover:text-[#FAF8F5]"
          >
            <span>Compare Institutional Plan</span>
          </Link>
        </div>
      </div>
    </section>
  )
}

export interface OneTimeAccountVerificationCardProps {
  profile: UserProfile | null
  subscriptionTier: CanonicalSubscriptionTier
  verificationStatus: CanonicalVerificationStatus
  activeListingsCount: number
  maxActiveListings: number
  contextLabel:
    | 'Opportunities'
    | 'Technical Services'
    | 'Opportunities & Technical Services'
  latestSubmission?: MyLatestVerificationSubmission | null
  onSubmitted?: () => void
  onToggleDraftWorkspace?: () => void
  draftWorkspaceOpen?: boolean
}

export function OneTimeAccountVerificationCard({
  profile,
  subscriptionTier,
  verificationStatus,
  activeListingsCount,
  maxActiveListings,
  contextLabel,
  latestSubmission = null,
  onSubmitted,
  onToggleDraftWorkspace,
  draftWorkspaceOpen = false,
}: OneTimeAccountVerificationCardProps) {
  const [applicantType, setApplicantType] = useState<ApplicantCategory>(
    latestSubmission?.applicant_type ?? 'company',
  )
  const [entityName, setEntityName] = useState('')
  const [phone, setPhone] = useState('')
  const [referenceNo, setReferenceNo] = useState('')
  const [notes, setNotes] = useState('')
  const [slotFiles, setSlotFiles] = useState<Record<string, PreparedVerificationFile>>({})
  const [slotErrors, setSlotErrors] = useState<Record<string, string>>({})
  const [slotProcessing, setSlotProcessing] = useState<Record<string, boolean>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [showUpdateForm, setShowUpdateForm] = useState(
    verificationStatus !== 'pending_review',
  )
  const initializedRef = useRef(false)
  const submissionSeededRef = useRef(false)

  useEffect(() => {
    if (!initializedRef.current && profile) {
      initializedRef.current = true
      if (profile.company_name) {
        setEntityName((prev) => prev || profile.company_name || '')
      } else if (profile.full_name) {
        setEntityName((prev) => prev || profile.full_name || '')
      }
      if (profile.phone) {
        setPhone((prev) => prev || formatTanzaniaPhoneDisplay(profile.phone || ''))
      }
    }
  }, [profile])

  useEffect(() => {
    if (!submissionSeededRef.current && latestSubmission) {
      submissionSeededRef.current = true
      setApplicantType(latestSubmission.applicant_type)
      if (latestSubmission.company_name) {
        setEntityName((prev) => prev || latestSubmission.company_name || '')
      }
      if (latestSubmission.phone) {
        setPhone((prev) =>
          prev || formatTanzaniaPhoneDisplay(latestSubmission.phone || ''),
        )
      }
      if (latestSubmission.licence_reference) {
        setReferenceNo((prev) => prev || latestSubmission.licence_reference || '')
      }
    }
  }, [latestSubmission])

  const activeSpec = APPLICANT_VERIFICATION_PROFILES[applicantType]
  const requiredDocs = activeSpec.documents.filter((d) => d.required)
  const attachedRequiredCount = requiredDocs.filter((d) =>
    Boolean(slotFiles[d.slotKey]),
  ).length
  const anyProcessing = Object.values(slotProcessing).some(Boolean)
  const tierLabel = getSubscriptionTierLabel(subscriptionTier)
  const quotaText =
    maxActiveListings < 0
      ? `${activeListingsCount} / Unlimited listings`
      : `${activeListingsCount} / ${maxActiveListings} active listings`

  const handleFileChange = async (
    slotKey: string,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    setFormError(null)
    setSlotErrors((prev) => {
      const next = { ...prev }
      delete next[slotKey]
      return next
    })
    if (!file) return

    setSlotProcessing((prev) => ({ ...prev, [slotKey]: true }))
    try {
      const res = await validateAndCompressVerificationFile(file)
      if (!res.ok) {
        setSlotErrors((prev) => ({ ...prev, [slotKey]: res.error }))
      } else {
        setSlotFiles((prev) => ({ ...prev, [slotKey]: res.prepared }))
      }
    } finally {
      setSlotProcessing((prev) => ({ ...prev, [slotKey]: false }))
    }
  }

  const handleRemoveFile = (slotKey: string) => {
    setSlotFiles((prev) => {
      const next = { ...prev }
      delete next[slotKey]
      return next
    })
    setSlotErrors((prev) => {
      const next = { ...prev }
      delete next[slotKey]
      return next
    })
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)
    setSuccessMsg(null)

    if (entityName.trim().length < 2) {
      setFormError(`Please enter your ${activeSpec.entityFieldLabel.replace(' *', '')}.`)
      return
    }

    if (applicantType !== 'individual' && referenceNo.trim().length < 3) {
      setFormError(
        `Please enter your ${activeSpec.referenceFieldLabel.replace(' *', '')}.`,
      )
      return
    }

    const missing = activeSpec.documents.filter(
      (doc) => doc.required && !slotFiles[doc.slotKey],
    )
    if (missing.length > 0) {
      const nextErrs: Record<string, string> = {}
      for (const doc of missing) {
        nextErrs[doc.slotKey] = 'Required document: attach a PDF, JPG, PNG, or WebP (< 10 MB).'
      }
      setSlotErrors((prev) => ({ ...prev, ...nextErrs }))
      setFormError(
        `Please attach ${missing.length} required document(s) for ${activeSpec.label} verification.`,
      )
      return
    }

    const preparedDocuments = activeSpec.documents
      .filter((doc) => Boolean(slotFiles[doc.slotKey]))
      .map((doc) => ({
        slotKey: doc.slotKey,
        label: doc.label,
        required: doc.required,
        prepared: slotFiles[doc.slotKey],
      }))

    setSubmitting(true)
    try {
      const res = await submitUserVerificationRequest({
        companyName: entityName.trim(),
        phone: phone.trim(),
        licenceReference: referenceNo.trim(),
        applicantType,
        requestedLevel: activeSpec.recommendedLevel,
        notes: encodeApplicantTypeInNotes(applicantType, notes),
        preparedDocuments,
      })

      if (res.error) {
        setFormError(res.error)
        return
      }

      setSuccessMsg(
        res.warning ||
          'One-Time Account Verification submitted. Once approved by our compliance desk, you will be able to publish opportunities and technical services directly with zero per-listing delays.',
      )
      setShowUpdateForm(false)
      onSubmitted?.()
    } finally {
      setSubmitting(false)
    }
  }

  const applicantIcons: Record<ApplicantCategory, typeof Building2> = {
    individual: UserCheck,
    company: Building2,
    mine_operator: Pickaxe,
  }

  return (
    <section className="rounded-2xl border border-[#E4DDD0] bg-[#FAF8F5] p-6 shadow-2xs sm:p-8">
      {/* Header Row */}
      <div className="flex flex-col justify-between gap-4 border-b border-[#EAE4DA] pb-5 lg:flex-row lg:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <AccountVerificationStatusPill status={verificationStatus} />
            <span className="rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-3 py-1 font-mono text-[11px] font-semibold text-[#1C1917] tabular-nums">
              {tierLabel} · {quotaText}
            </span>
          </div>
          <h2 className="mt-3 font-display text-2xl font-medium text-[#1C1917] sm:text-3xl">
            {verificationStatus === 'pending_review'
              ? 'One-Time Account Verification Under Review'
              : verificationStatus === 'rejected'
                ? 'Clarification Needed for Account Verification'
                : 'Verify Your Account Once, Publish Freely'}
          </h2>
          <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-[#44403C]">
            {verificationStatus === 'pending_review'
              ? `Your paid ${tierLabel} plan is active. Our Admin Assessment Queue is reviewing your one-time credibility submission. Once approved, all ${contextLabel} publish immediately without per-listing review delays.`
              : `Your paid ${tierLabel} plan is active. Complete this one-time credibility check once — once approved, you can publish ${contextLabel} directly within your plan quota with zero per-listing verification steps.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {onToggleDraftWorkspace && (
            <button
              type="button"
              onClick={onToggleDraftWorkspace}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#DDD4C4] bg-white px-4 py-2 text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19]"
            >
              {draftWorkspaceOpen ? 'Hide Draft Workspace' : `Prepare & Save Draft`}
            </button>
          )}
          {verificationStatus === 'pending_review' && (
            <button
              type="button"
              onClick={() => setShowUpdateForm((v) => !v)}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#B85D19]/40 bg-[#FBF7F0] px-4 py-2 text-xs font-semibold text-[#B85D19] transition hover:bg-[#B85D19]/10"
            >
              {showUpdateForm ? 'Hide Update Form' : 'Supplement / Update Documents'}
            </button>
          )}
        </div>
      </div>

      {/* Submitted Verification Details Summary (Pending Review / Clarification Requested) */}
      {(verificationStatus === 'pending_review' ||
        verificationStatus === 'rejected') && (
        <div className="mt-5 grid grid-cols-1 gap-3 rounded-xl border border-[#E4DDD0] bg-[#F3EFE6]/70 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <span className="block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
              Applicant Type
            </span>
            <p className="mt-1 text-sm font-semibold text-[#1C1917]">
              {
                APPLICANT_VERIFICATION_PROFILES[
                  latestSubmission?.applicant_type ?? applicantType
                ].label
              }
            </p>
          </div>
          <div>
            <span className="block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
              Active Plan
            </span>
            <p className="mt-1 text-sm font-semibold text-[#1C1917]">
              {tierLabel}
            </p>
          </div>
          <div>
            <span className="block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
              Submitted Entity / Reference
            </span>
            <p className="mt-1 truncate text-sm font-medium text-[#1C1917]">
              {latestSubmission?.company_name ||
                profile?.company_name ||
                profile?.full_name ||
                'Account Holder'}
              {latestSubmission?.licence_reference
                ? ` · ${latestSubmission.licence_reference}`
                : ''}
            </p>
          </div>
          <div>
            <span className="block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
              Credibility Packet
            </span>
            <p className="mt-1 font-mono text-xs font-semibold text-[#1C1917] tabular-nums">
              {latestSubmission
                ? `${latestSubmission.document_count} document${latestSubmission.document_count === 1 ? '' : 's'} attached`
                : 'In Admin Review Queue'}
            </p>
          </div>
        </div>
      )}

      {/* Reviewer clarification callout if rejected or reviewer note exists */}
      {(() => {
        const clarificationNote =
          latestSubmission?.reviewer_notes ||
          (verificationStatus === 'rejected'
            ? profile?.verification_notes
            : null)
        if (!clarificationNote) return null
        const isRejected = verificationStatus === 'rejected'
        return (
          <div
            role="alert"
            className={`mt-4 flex items-start gap-2.5 rounded-xl border p-4 text-sm ${
              isRejected
                ? 'border-danger/35 bg-danger/10 text-danger'
                : 'border-[#B85D19]/35 bg-[#FBF7F0] text-[#B85D19]'
            }`}
          >
            <AlertCircle size={17} className="mt-0.5 shrink-0" />
            <div>
              <p className="font-semibold">Administrator Clarification Note</p>
              <p className="mt-0.5 text-xs leading-relaxed text-[#1C1917]">
                {clarificationNote}
              </p>
            </div>
          </div>
        )
      })()}

      {successMsg && (
        <div
          role="status"
          className="mt-5 flex items-start gap-2.5 rounded-xl border border-moss/35 bg-moss-light p-4 text-sm text-moss"
        >
          <CheckCircle2 size={17} className="mt-0.5 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {showUpdateForm && (
        <form onSubmit={handleSubmit} className="mt-6 space-y-6">
          {/* Applicant Type Selector */}
          <div>
            <span className="block font-mono text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
              1. Select Applicant Type *
            </span>
            <div className="mt-2.5 grid grid-cols-1 gap-3 md:grid-cols-3">
              {APPLICANT_CATEGORY_LIST.map((spec) => {
                const Icon = applicantIcons[spec.id]
                const active = applicantType === spec.id
                return (
                  <button
                    key={spec.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setApplicantType(spec.id)
                      setFormError(null)
                    }}
                    className={`flex flex-col rounded-xl border p-4 text-left transition ${
                      active
                        ? 'border-[1.5px] border-[#B85D19] bg-[#FBF7F0] shadow-2xs'
                        : 'border-[#E4DDD0] bg-white hover:border-[#B85D19]/45'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Icon
                        size={17}
                        className={active ? 'text-[#B85D19]' : 'text-[#57534E]'}
                      />
                      <span className="font-display text-lg font-medium text-[#1C1917]">
                        {spec.label}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#57534E]">
                      {spec.subtitle}
                    </p>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Entity & Contact Details */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label
                htmlFor="otv-entity-name"
                className="block text-xs font-semibold uppercase tracking-wider text-[#3F3F46]"
              >
                {activeSpec.entityFieldLabel}
              </label>
              <input
                id="otv-entity-name"
                type="text"
                required
                value={entityName}
                onChange={(e) => setEntityName(e.target.value)}
                placeholder={activeSpec.entityPlaceholder}
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-2.5 text-base text-[#1C1917] placeholder-[#8C857B] focus:border-[#B85D19] focus:outline-none focus:ring-2 focus:ring-[#B85D19]/20"
              />
            </div>

            <div>
              <label
                htmlFor="otv-phone"
                className="block text-xs font-semibold uppercase tracking-wider text-[#3F3F46]"
              >
                Direct Phone Number *
              </label>
              <input
                id="otv-phone"
                type="tel"
                inputMode="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                onBlur={() => setPhone((prev) => formatTanzaniaPhoneDisplay(prev))}
                placeholder="0712 345 678 or +255 712 345 678"
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-2.5 font-mono text-base text-[#1C1917] placeholder-[#8C857B] tabular-nums focus:border-[#B85D19] focus:outline-none focus:ring-2 focus:ring-[#B85D19]/20"
              />
            </div>

            <div>
              <label
                htmlFor="otv-reference"
                className="block text-xs font-semibold uppercase tracking-wider text-[#3F3F46]"
              >
                {activeSpec.referenceFieldLabel}
              </label>
              <input
                id="otv-reference"
                type="text"
                required={applicantType !== 'individual'}
                value={referenceNo}
                onChange={(e) => setReferenceNo(e.target.value)}
                placeholder={activeSpec.referencePlaceholder}
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-2.5 font-mono text-base text-[#1C1917] placeholder-[#8C857B] focus:border-[#B85D19] focus:outline-none focus:ring-2 focus:ring-[#B85D19]/20"
              />
            </div>
          </div>

          {/* Tailored Supporting Document Slots */}
          <div className="rounded-xl border border-[#E4DDD0] bg-[#F3EFE6]/70 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#1C1917]">
                  2. Credibility Documents · {activeSpec.label}
                </h3>
                <p className="mt-0.5 text-xs text-[#57534E]">
                  Attach PDF, JPG, PNG, or WebP files (&lt; 10 MB per document). Verified once for your entire account.
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums ${
                  attachedRequiredCount === requiredDocs.length
                    ? 'border-moss/35 bg-moss-light text-moss'
                    : 'border-[#B85D19]/35 bg-[#B85D19]/10 text-[#B85D19]'
                }`}
              >
                {attachedRequiredCount} / {requiredDocs.length} required attached
              </span>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-3">
              {activeSpec.documents.map((doc) => {
                const attached = slotFiles[doc.slotKey]
                const slotErr = slotErrors[doc.slotKey]
                const processing = Boolean(slotProcessing[doc.slotKey])
                const inputId = `otv-doc-${doc.slotKey}`
                return (
                  <div
                    key={doc.slotKey}
                    className={`flex flex-col justify-between rounded-xl border p-4 transition ${
                      slotErr
                        ? 'border-danger/45 bg-danger/5'
                        : attached
                          ? 'border-moss/35 bg-white'
                          : 'border-[#DDD4C4] bg-[#FAF8F5]'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor={inputId}
                          className="text-xs font-semibold leading-snug text-[#1C1917]"
                        >
                          {doc.label}
                        </label>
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
                      <p className="mt-1 text-[11.5px] leading-relaxed text-[#57534E]">
                        {doc.hint}
                      </p>
                    </div>

                    <div className="mt-3">
                      <input
                        id={inputId}
                        type="file"
                        accept=".pdf,image/jpeg,image/png,image/webp"
                        onChange={(e) => void handleFileChange(doc.slotKey, e)}
                        className="sr-only"
                      />

                      {attached ? (
                        <div className="space-y-2 rounded-lg border border-moss/30 bg-[#FAF8F5] p-2.5">
                          <div className="flex items-start gap-2">
                            <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-moss" />
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-mono text-[11px] font-semibold text-[#1C1917]">
                                {attached.fileName}
                              </p>
                              <p className="font-mono text-[10px] text-[#57534E] tabular-nums">
                                {formatBytesCompact(attached.compressedBytes)}
                                {attached.wasCompressed ? ' · optimized' : ''}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <label
                              htmlFor={inputId}
                              className="inline-flex min-h-[34px] flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg border border-[#DDD4C4] bg-white px-2.5 py-1 font-mono text-[10.5px] font-semibold text-[#1C1917] hover:border-[#B85D19] hover:text-[#B85D19]"
                            >
                              <RefreshCw size={11} /> Replace
                            </label>
                            <button
                              type="button"
                              onClick={() => handleRemoveFile(doc.slotKey)}
                              className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-danger/30 bg-danger/5 px-2.5 py-1 font-mono text-[10.5px] font-semibold text-danger hover:bg-danger/15"
                            >
                              <X size={12} /> Remove
                            </button>
                          </div>
                        </div>
                      ) : (
                        <label
                          htmlFor={inputId}
                          className="flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-[#CBBFA9] bg-white px-3 py-2 text-xs font-medium text-[#3F3F46] transition hover:border-[#B85D19] hover:text-[#B85D19]"
                        >
                          <UploadCloud size={15} className="shrink-0 text-[#B85D19]" />
                          <span className="truncate font-mono text-[11px]">
                            {processing ? 'Optimizing file...' : 'Upload PDF / Image'}
                          </span>
                        </label>
                      )}

                      {slotErr && (
                        <p
                          role="alert"
                          className="mt-2 rounded-lg border border-danger/30 bg-danger/10 px-2.5 py-1.5 text-[11px] font-medium text-danger"
                        >
                          {slotErr}
                        </p>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Optional Reviewer Notes + Submit */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_auto] md:items-end">
            <div>
              <label
                htmlFor="otv-notes"
                className="block text-xs font-semibold uppercase tracking-wider text-[#3F3F46]"
              >
                Additional Context for Assessment Desk (Optional)
              </label>
              <input
                id="otv-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Any licence history, operating region, or credential context"
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-2.5 text-base text-[#1C1917] placeholder-[#8C857B] focus:border-[#B85D19] focus:outline-none focus:ring-2 focus:ring-[#B85D19]/20"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || anyProcessing}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#B85D19] px-6 py-2.5 text-sm font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12] disabled:opacity-50"
            >
              <ShieldCheck size={16} />
              <span>
                {submitting
                  ? 'Submitting Verification...'
                  : verificationStatus === 'pending_review'
                    ? 'Update Verification Submission'
                    : 'Submit One-Time Verification'}
              </span>
            </button>
          </div>

          {formError && (
            <p
              role="alert"
              className="rounded-xl border border-danger/35 bg-danger/10 px-4 py-2.5 text-xs font-medium text-danger"
            >
              {formError}
            </p>
          )}
        </form>
      )}
    </section>
  )
}

'use client'

import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  FileText,
  Lock,
  Mail,
  MapPin,
  Phone,
  Send,
  ShieldCheck,
  Unlock,
  X,
} from 'lucide-react'
import { useI18n } from '../i18n'
import { useSubscription } from '../lib/subscriptions'
import { useAuthState } from '../lib/supabaseAuth'
import {
  fetchProtectedListingDossier,
  submitListingInquiry,
} from '../lib/listingEngagement'
import type { CounterpartyDossierData } from '../lib/counterpartyDossier'
import { resolveCounterpartySlugParam } from '../lib/publicCounterparty'
import type {
  ListingInquiryType,
  ProtectedDossierAttachment,
  ProtectedListingDossierRecord,
} from '../types/database'
import {
  VerifiedCounterpartyBadge,
  VerificationLimitsNotice,
} from './VerificationBadge'
import CounterpartyAlertButton from './CounterpartyAlertButton'
import CounterpartyAvatar from './CounterpartyAvatar'
import JvDataRoomSection from './JvDataRoomSection'

export interface TenementDossierGateProps {
  dossier: CounterpartyDossierData
  /** 'section' renders inline on detail pages; 'modal' renders an editorial sheet/dialog */
  variant?: 'section' | 'modal'
  /** Optional external RFQ handler (retained for backwards compatibility) */
  onTriggerRfq?: () => void
  rfqButtonLabel?: string
  onClose?: () => void
}

const INQUIRY_TYPES: readonly ListingInquiryType[] = [
  'RFQ',
  'Tender Bid',
  'Expression of Interest',
  'Technical Due Diligence',
]

export default function TenementDossierGate({
  dossier,
  variant = 'section',
  onClose,
}: TenementDossierGateProps) {
  const { lang } = useI18n()
  const ui = (en: string, sw: string, es: string) =>
    lang === 'sw' ? sw : lang === 'es' ? es : en

  const { session, isAdmin } = useAuthState()
  const {
    plan,
    subscriptionTier,
    accountState,
    isPaidActive,
    canAccessDataRoom,
    refreshSubscription,
  } = useSubscription()

  const isOwner = Boolean(
    session?.user.id && dossier.ownerId && session.user.id === dossier.ownerId,
  )
  const hasUnlockedTier =
    Boolean(session) &&
    (isAdmin ||
      isOwner ||
      canAccessDataRoom ||
      (isPaidActive &&
        (subscriptionTier === 'operator_pro' || subscriptionTier === 'institutional')))
  const isDormant = accountState === 'dormant'

  const isProcurementTender = dossier.opportunityMode === 'procurement_tender'
  const isAnonymizedTender = Boolean(
    dossier.isRedactedTender || (isProcurementTender && !hasUnlockedTier),
  )

  // Protected dossier state (loaded ONLY when unlocked via Supabase RLS)
  const [protectedRecord, setProtectedRecord] =
    useState<ProtectedListingDossierRecord | null>(null)
  const [signedAttachments, setSignedAttachments] = useState<
    ProtectedDossierAttachment[]
  >([])
  const [loadingProtected, setLoadingProtected] = useState(false)

  // Inline RFQ / Tender Bid / Expression of Interest form state (isolated from live FX ticks)
  const [inquiryType, setInquiryType] = useState<ListingInquiryType>(
    isProcurementTender
      ? 'Tender Bid'
      : dossier.entityKind === 'service'
        ? 'RFQ'
        : 'Expression of Interest',
  )
  const [subject, setSubject] = useState(
    `${isProcurementTender ? 'Bid / Quote' : dossier.entityKind === 'service' ? 'RFQ' : 'EOI'}: ${dossier.title}`,
  )
  const [message, setMessage] = useState('')
  const [submittingRfq, setSubmittingRfq] = useState(false)
  const [rfqError, setRfqError] = useState<string | null>(null)
  const [rfqConfirmation, setRfqConfirmation] = useState<string | null>(null)

  useEffect(() => {
    setInquiryType(
      isProcurementTender
        ? 'Tender Bid'
        : dossier.entityKind === 'service'
          ? 'RFQ'
          : 'Expression of Interest',
    )
    setSubject(
      `${isProcurementTender ? 'Bid / Quote' : dossier.entityKind === 'service' ? 'RFQ' : 'EOI'}: ${dossier.title}`,
    )
    setMessage('')
    setRfqError(null)
    setRfqConfirmation(null)
  }, [dossier.listingId, dossier.entityKind, dossier.title, isProcurementTender])

  useEffect(() => {
    if (!hasUnlockedTier || isAnonymizedTender) {
      setProtectedRecord(null)
      setSignedAttachments([])
      return
    }
    let active = true
    setLoadingProtected(true)
    void fetchProtectedListingDossier(
      dossier.entityKind,
      dossier.listingId,
      dossier.attachments ?? [],
    )
      .then((res) => {
        if (!active) return
        setProtectedRecord(res.dossier)
        setSignedAttachments(res.attachments)
      })
      .finally(() => {
        if (active) setLoadingProtected(false)
      })

    return () => {
      active = false
    }
  }, [hasUnlockedTier, dossier.entityKind, dossier.listingId, dossier.attachments])

  useEffect(() => {
    if (variant !== 'modal' || !onClose) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [variant, onClose])

  const handleSubmitInquiry = async (e: React.FormEvent) => {
    e.preventDefault()
    setRfqError(null)
    setRfqConfirmation(null)

    if (subject.trim().length < 3) {
      setRfqError('Please provide a subject of at least 3 characters.')
      return
    }
    if (message.trim().length < 10) {
      setRfqError('Please include at least 10 characters describing your scope or request.')
      return
    }

    setSubmittingRfq(true)
    try {
      const res = await submitListingInquiry({
        listingId: dossier.listingId,
        listingType: dossier.entityKind,
        listingTitle: dossier.title,
        ownerId: protectedRecord?.owner_id ?? dossier.ownerId ?? null,
        inquiryType,
        subject: subject.trim(),
        message: message.trim(),
      })
      if (res.error) {
        setRfqError(res.error)
        return
      }
      setRfqConfirmation(
        `${inquiryType} logged and delivered to the counterparty desk. Track responses in your Workspace Dashboard.`,
      )
      setMessage('')
      void refreshSubscription()
    } finally {
      setSubmittingRfq(false)
    }
  }

  // Resolve unlocked contact details strictly when entitled (never rendered in DOM when locked)
  const resolvedPhone = hasUnlockedTier
    ? protectedRecord?.direct_phone || dossier.directPhone
    : ''
  const resolvedEmail = hasUnlockedTier
    ? protectedRecord?.direct_email || dossier.directEmail
    : ''
  const resolvedRegistration = hasUnlockedTier
    ? protectedRecord?.company_registration || dossier.companyRegistration
    : ''
  const resolvedLocalContent = hasUnlockedTier
    ? protectedRecord?.local_content_ref || dossier.localContentRef
    : ''
  const resolvedLicenceRef = hasUnlockedTier
    ? protectedRecord?.licence_reference_full || dossier.licenceReference
    : ''

  const counterpartySlug = isAnonymizedTender
    ? null
    : dossier.counterpartySlug ||
      resolveCounterpartySlugParam({
        ownerId: dossier.ownerId,
        counterpartyId: dossier.counterpartyId,
        name: dossier.counterpartyName,
      })

  const sectionHeading = isProcurementTender
    ? ui(
        'Procurement / Subcontract Tender',
        'Zabuni ya Ununuzi / Ukandarasi',
        'Licitación de Subcontratación',
      )
    : dossier.entityKind === 'service'
      ? ui(
          'Service Specifications & Counterparty Dossier',
          'Maelezo ya Huduma na Faili la Mtoa Huduma',
          'Especificaciones del Servicio y Expediente',
        )
      : ui(
          'Opportunity Specifications & Counterparty Dossier',
          'Maelezo ya Fursa na Faili la Leseni',
          'Especificaciones y Expediente de Contraparte',
        )

  const body = (
    <div className="w-full min-w-0 max-w-full rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] text-[#1C1917] shadow-xl">
      {/* Header Bar */}
      <div className="flex w-full max-w-full min-w-0 flex-wrap items-start justify-between gap-3 rounded-t-2xl border-b border-[#E6DFD3] bg-[#F3EFE6] px-4 py-4 sm:px-6">
        <div className="w-full max-w-full min-w-0 flex-1">
          <div className="flex w-full max-w-full flex-wrap items-center gap-2">
            <span className="max-w-full shrink-0 rounded bg-[#1C1917] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#F3EFE6]">
              {dossier.recordCode}
            </span>
            <VerifiedCounterpartyBadge size="sm" />
            {!isAnonymizedTender && dossier.counterpartyId && (
              <CounterpartyAlertButton
                counterpartyId={dossier.counterpartyId}
                counterpartyName={dossier.counterpartyName}
                counterpartyRole={dossier.counterpartyRole}
                counterpartyKind={
                  dossier.entityKind === 'service'
                    ? 'service_provider'
                    : 'opportunity_issuer'
                }
                size="xs"
                alignMenu="left"
              />
            )}
            {hasUnlockedTier && !isAnonymizedTender && (
              <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-[#B7D7C4] bg-[#E7F3EC] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#14532D]">
                <Unlock size={11} className="shrink-0" />
                <span className="truncate">{isOwner ? 'Listing Owner' : `${plan.name} Unlocked`}</span>
              </span>
            )}
          </div>
          <h3 className="mt-2 w-full max-w-full font-display break-words text-xl font-medium leading-snug text-[#1C1917] sm:text-2xl">
            {variant === 'modal' ? dossier.title : sectionHeading}
          </h3>
          {variant === 'modal' && (
            <p className="mt-0.5 font-sans text-xs text-[#57534E]">
              {isAnonymizedTender ? (
                <>Verified Operator · Anonymized Subcontract Tender Preview</>
              ) : counterpartySlug ? (
                <>
                  <Link
                    to="/counterparty/$slug"
                    params={{ slug: counterpartySlug }}
                    onClick={() => onClose?.()}
                    className="font-semibold text-[#1C1917] underline decoration-[#B85D19]/50 underline-offset-2 transition hover:text-[#B85D19]"
                  >
                    {dossier.counterpartyName}
                  </Link>{' '}
                  · {sectionHeading}
                </>
              ) : (
                <>
                  {dossier.counterpartyName} · {sectionHeading}
                </>
              )}
            </p>
          )}
        </div>

        {variant === 'modal' && onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={ui('Close details', 'Funga maelezo', 'Cerrar detalles')}
            className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl border border-[#DDD4C4] bg-white text-[#57534E] transition hover:border-[#1C1917] hover:text-[#1C1917]"
          >
            <X size={16} />
          </button>
        )}
      </div>

      {/* Body Content */}
      {isAnonymizedTender ? (
        /* STRICT SERVER-REDACTED PROCUREMENT TENDER PREVIEW FOR EXPLORER & SIGNED-OUT VISITORS */
        <div className="space-y-5 p-4 sm:p-6">
          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="min-w-0 rounded-xl border border-[#E6DFD3] bg-white p-3.5">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]">
                Subcontract Category
              </span>
              <p className="mt-1.5 font-sans text-sm font-semibold text-[#1C1917]">
                {dossier.mineralsOrCategory[0] || 'Subcontract Tender'}
              </p>
            </div>
            <div className="min-w-0 rounded-xl border border-[#E6DFD3] bg-white p-3.5">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]">
                Region (Mkoa)
              </span>
              <div className="mt-1.5 flex items-center gap-1.5 text-sm font-semibold text-[#1C1917]">
                <MapPin size={13} className="shrink-0 text-[#B85D19]" />
                <span className="truncate">{dossier.regionLabel}</span>
              </div>
              <p className="mt-0.5 text-[11px] text-[#57534E]">
                District &amp; site coordinates hidden until unlocked
              </p>
            </div>
            <div className="min-w-0 rounded-xl border border-[#E6DFD3] bg-white p-3.5">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]">
                Submission Deadline
              </span>
              <p className="mt-1.5 font-sans text-sm font-semibold text-[#B85D19] tabular-nums">
                {dossier.licenceDates
                  ? dossier.licenceDates.replace(/^Submission Deadline:\s*/i, '')
                  : 'Open Tender'}
              </p>
            </div>
          </div>

          <section className="rounded-2xl border border-[#DDD4C4] bg-[#F3EFE6] p-5 sm:p-6">
            <div className="flex items-center gap-2 border-b border-[#E6DFD3] pb-3">
              <Lock size={16} className="text-[#B85D19]" />
              <h4 className="font-display text-lg font-medium text-[#1C1917] sm:text-xl">
                Verified Counterparty &amp; Tender Deliverables Locked
              </h4>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-[#3F3F46]">
              To protect verified mining operators from off-platform circumvention, issuer
              identity, <strong className="font-semibold text-[#1C1917]">District (Wilaya)</strong>{' '}
              and site placement, full tender deliverables, and bid submission are reserved
              for active <strong className="font-semibold text-[#1C1917]">Operator Pro</strong>{' '}
              and <strong className="font-semibold text-[#1C1917]">Institutional / JV Desk</strong>{' '}
              subscribers.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Link
                to="/pricing"
                search={{ plan: 'pro', checkout: '1' } as unknown as undefined}
                onClick={onClose}
                className="inline-flex min-h-[46px] w-full max-w-full items-center justify-center gap-2 rounded-xl bg-[#B85D19] px-4 py-2.5 text-center text-sm font-semibold whitespace-normal break-words text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12] sm:w-auto sm:px-5"
              >
                <span className="min-w-0 break-words">
                  Upgrade to Operator Pro to Reveal Counterparty, Full Scope &amp; Submit Bid
                </span>
                <ArrowRight size={15} className="shrink-0" />
              </Link>
              {!session && (
                <Link
                  to="/login"
                  onClick={onClose}
                  className="inline-flex min-h-[46px] items-center justify-center rounded-xl border border-[#DDD4C4] bg-white px-4 py-2.5 text-xs font-semibold text-[#1C1917] transition hover:border-[#1C1917]"
                >
                  Sign In
                </Link>
              )}
            </div>
          </section>

          <VerificationLimitsNotice compact />
        </div>
      ) : (
      <div className="space-y-5 p-4 sm:p-6">
        {/* PUBLIC SPECIFICATIONS (Visible to everyone) */}
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="min-w-0 rounded-xl border border-[#E6DFD3] bg-white p-3.5">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]">
              {dossier.entityKind === 'service'
                ? ui('Discipline', 'Utaalamu', 'Disciplina')
                : ui('Commodity / Focus', 'Madini', 'Mineral')}
            </span>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {dossier.mineralsOrCategory.map((item) => (
                <span
                  key={item}
                  className="rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-2.5 py-0.5 font-sans text-xs font-semibold text-[#1C1917]"
                >
                  {item}
                </span>
              ))}
            </div>
          </div>

          <div className="min-w-0 rounded-xl border border-[#E6DFD3] bg-white p-3.5">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]">
              {ui('Region / Footprint', 'Mkoa / Eneo', 'Región / Área')}
            </span>
            <div className="mt-1.5 flex items-center gap-1.5 text-sm font-semibold text-[#1C1917]">
              <MapPin size={13} className="shrink-0 text-[#B85D19]" />
              <span className="truncate">{dossier.regionLabel}</span>
            </div>
            {(dossier.areaLabel || dossier.licenceDates) && (
              <p className="mt-0.5 text-[11px] leading-snug text-[#57534E]">
                {dossier.areaLabel || dossier.licenceDates}
              </p>
            )}
          </div>

          <div className="min-w-0 rounded-xl border border-[#E6DFD3] bg-white p-3.5">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]">
              {dossier.entityKind === 'service'
                ? ui('Licence Classes Served', 'Madaraja ya Leseni', 'Clases Atendidas')
                : ui('Licence Class', 'Daraja la Leseni', 'Clase de Licencia')}
            </span>
            <div className="mt-1.5 font-sans text-sm font-semibold text-[#B85D19]">
              {dossier.licenceClass}
            </div>
            <p className="mt-0.5 text-[11px] leading-snug text-[#57534E]">
              {dossier.licenceStatus}
            </p>
          </div>

          <div className="min-w-0 rounded-xl border border-[#E6DFD3] bg-white p-3.5">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]">
              {ui('Account Standing', 'Hali ya Akaunti', 'Estado de Cuenta')}
            </span>
            <div className="mt-1.5 flex items-center gap-1.5 text-sm font-semibold text-[#14532D]">
              <ShieldCheck size={14} className="shrink-0 text-[#14532D]" />
              <span className="truncate">{dossier.verificationStatus}</span>
            </div>
            <p className="mt-0.5 text-[11px] leading-snug text-[#57534E]">
              {dossier.verificationAuthority}
            </p>
          </div>
        </div>

        {/* Public Scope & Compliance Highlights */}
        <div className="w-full max-w-full min-w-0 rounded-xl border border-[#E6DFD3] bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFEAE0] pb-2.5">
            <span className="inline-flex min-w-0 items-center gap-1.5 break-words font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#1C1917]">
              <FileCheck2 size={13} className="shrink-0 text-[#B85D19]" />
              {ui(
                'Public Scope & Technical Highlights',
                'Muhtasari wa Wazi na Taarifa za Kiufundi',
                'Alcance Público y Aspectos Técnicos',
              )}
            </span>
            {dossier.licenceDates && (
              <span className="break-words font-sans text-xs text-[#57534E] tabular-nums">
                {dossier.licenceDates}
              </span>
            )}
          </div>
          <p className="mt-3 w-full max-w-full break-words text-[15px] leading-relaxed text-[#3F3F46] sm:text-base">
            {dossier.scopeSummary}
          </p>
          {dossier.deliverables && dossier.deliverables.length > 0 && (
            <div className="mt-4 w-full max-w-full min-w-0 border-t border-[#EFEAE0] pt-3.5">
              <span className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#B85D19]">
                Tender Scope &amp; Deliverables ({dossier.deliverables.length})
              </span>
              <ul className="mt-2 space-y-1.5 text-xs text-[#3F3F46]">
                {dossier.deliverables.map((item, idx) => (
                  <li key={`${item}-${idx}`} className="flex min-w-0 items-start gap-2">
                    <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-[#14532D]" />
                    <span className="min-w-0 flex-1 break-words">{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {dossier.complianceNotes.length > 0 && (
            <ul className="mt-3.5 grid w-full max-w-full grid-cols-1 gap-2.5 sm:grid-cols-2">
              {dossier.complianceNotes.map((note, idx) => (
                <li
                  key={`${note.label}-${idx}`}
                  className="flex w-full max-w-full min-w-0 items-start gap-2 rounded-lg border border-[#EFEAE0] bg-[#FAF8F5] px-3 py-2.5 text-xs"
                >
                  <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-[#14532D]" />
                  <div className="min-w-0 flex-1">
                    <span className="block break-words font-mono text-[10px] font-semibold uppercase tracking-wider text-[#B85D19]">
                      {note.label}
                    </span>
                    <span className="mt-0.5 block break-words leading-relaxed text-[#3F3F46]">
                      {note.detail}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* SUBSCRIPTION-GATED COUNTERPARTY CONTACT & TECHNICAL DOSSIER SECTION */}
        <section className="w-full max-w-full min-w-0 rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6DFD3] pb-3.5">
            <div className="flex min-w-0 items-center gap-2">
              {hasUnlockedTier ? (
                <Building2 size={16} className="shrink-0 text-[#B85D19]" />
              ) : (
                <Lock size={16} className="shrink-0 text-[#B85D19]" />
              )}
              <h4 className="font-display min-w-0 break-words text-lg font-medium text-[#1C1917] sm:text-xl">
                Counterparty Contact &amp; Technical Dossier
              </h4>
            </div>
            {hasUnlockedTier ? (
              <span className="inline-flex max-w-full items-center gap-1 break-words font-sans text-xs text-[#57534E]">
                <Clock size={12} className="shrink-0 text-[#B85D19]" />
                {dossier.responseSla}
              </span>
            ) : (
              <span className="max-w-full rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]">
                {isDormant ? 'Subscription Dormant' : 'Paid Member Access'}
              </span>
            )}
          </div>

          {!hasUnlockedTier ? (
            /* LOCKED VIEW — ZERO raw phone/email strings rendered in the DOM */
            <div className="mt-4 flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
              <div className="min-w-0 max-w-xl space-y-2">
                <p className="break-words text-sm font-medium text-[#1C1917]">
                  {isDormant
                    ? 'Renew your subscription to restore direct counterparty contacts and dossier access.'
                    : 'Direct contact details, confidential technical attachments, and structured RFQs are reserved for active subscribers.'}
                </p>
                <p className="break-words text-xs leading-relaxed text-[#3F3F46] lg:text-sm">
                  Activate <strong className="font-semibold text-[#1C1917]">Operator Pro</strong>{' '}
                  (25 monthly RFQs) or{' '}
                  <strong className="font-semibold text-[#1C1917]">
                    Institutional / JV Desk
                  </strong>{' '}
                  (unlimited RFQs &amp; NDA data rooms) to unlock verified phone, email, licence
                  references, private technical downloads, and direct RFQ logging.
                </p>
              </div>
              <div className="w-full shrink-0 sm:w-auto">
                <Link
                  to="/pricing"
                  search={{ plan: 'pro', checkout: '1' } as unknown as undefined}
                  onClick={onClose}
                  className="inline-flex min-h-[46px] w-full max-w-full items-center justify-center gap-2 rounded-xl bg-[#B85D19] px-4 py-2.5 text-center text-sm font-semibold whitespace-normal break-words text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12] sm:w-auto sm:px-5"
                >
                  <span>Upgrade to Unlock Contact &amp; RFQ</span>
                  <ArrowRight size={15} className="shrink-0" />
                </Link>
              </div>
            </div>
          ) : (
            /* UNLOCKED VIEW — Protected Contacts, Signed Technical Attachments & Inline RFQ Form */
            <div className="mt-4 space-y-5">
              {/* Direct Contact Grid */}
              <div className="rounded-xl border border-[#E6DFD3] bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <CounterpartyAvatar
                      src={dossier.counterpartyAvatarUrl}
                      name={protectedRecord?.counterparty_name || dossier.counterpartyName}
                      size="md"
                    />
                    <div className="min-w-0">
                      <p className="truncate font-display text-lg font-medium text-[#1C1917]">
                        {protectedRecord?.counterparty_name || dossier.counterpartyName}
                      </p>
                      <p className="truncate text-xs text-[#57534E]">
                        {protectedRecord?.counterparty_role || dossier.counterpartyRole}
                      </p>
                    </div>
                  </div>
                  {loadingProtected && (
                    <span className="font-mono text-[10px] text-[#57534E]">
                      Syncing secure dossier...
                    </span>
                  )}
                </div>

                <dl className="mt-3.5 grid grid-cols-1 gap-3 border-t border-[#EFEAE0] pt-3.5 sm:grid-cols-2">
                  <div className="min-w-0 rounded-lg border border-[#EFEAE0] bg-[#FAF8F5] px-3.5 py-2.5">
                    <dt className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]">
                      Direct Phone
                    </dt>
                    <dd className="mt-1">
                      <a
                        href={`tel:${resolvedPhone.replace(/\s+/g, '')}`}
                        className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[#B85D19] hover:underline tabular-nums"
                      >
                        <Phone size={12} className="shrink-0" />
                        <span>{resolvedPhone}</span>
                      </a>
                    </dd>
                  </div>

                  <div className="min-w-0 rounded-lg border border-[#EFEAE0] bg-[#FAF8F5] px-3.5 py-2.5">
                    <dt className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]">
                      Direct Email
                    </dt>
                    <dd className="mt-1">
                      <a
                        href={`mailto:${resolvedEmail}?subject=${encodeURIComponent(`MineConnect Inquiry: ${dossier.recordCode} — ${dossier.title}`)}`}
                        className="inline-flex max-w-full items-center gap-1.5 truncate font-mono text-xs font-semibold text-[#B85D19] hover:underline"
                      >
                        <Mail size={12} className="shrink-0" />
                        <span className="truncate">{resolvedEmail}</span>
                      </a>
                    </dd>
                  </div>

                  <div className="min-w-0 rounded-lg border border-[#EFEAE0] bg-[#FAF8F5] px-3.5 py-2.5">
                    <dt className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]">
                      Tenement / Reference Code
                    </dt>
                    <dd className="mt-1 break-all font-mono text-xs font-semibold text-[#1C1917] tabular-nums">
                      {resolvedLicenceRef}
                    </dd>
                  </div>

                  <div className="min-w-0 rounded-lg border border-[#EFEAE0] bg-[#FAF8F5] px-3.5 py-2.5">
                    <dt className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]">
                      Registration &amp; Local Content
                    </dt>
                    <dd className="mt-1 break-words font-mono text-[11px] text-[#3F3F46] tabular-nums">
                      {resolvedRegistration} · {resolvedLocalContent}
                    </dd>
                  </div>
                </dl>

                {/* Protected Technical Dossier Attachments (Signed Storage URLs) */}
                {signedAttachments.length > 0 && (
                  <div className="mt-4 border-t border-[#EFEAE0] pt-3.5">
                    <span className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]">
                      Protected Technical Dossier Attachments ({signedAttachments.length})
                    </span>
                    <ul className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {signedAttachments.map((att, idx) => (
                        <li
                          key={`${att.fileName}-${idx}`}
                          className="flex items-center justify-between gap-2 rounded-lg border border-[#E6DFD3] bg-[#FAF8F5] px-3 py-2 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <FileText size={14} className="shrink-0 text-[#B85D19]" />
                            <span className="truncate font-medium text-[#1C1917]">
                              {att.label || att.fileName}
                            </span>
                          </div>
                          {att.signedUrl ? (
                            <a
                              href={att.signedUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#B85D19]/35 bg-white px-2.5 py-1 font-mono text-[10px] font-semibold text-[#B85D19] transition hover:bg-[#B85D19] hover:text-[#FAF8F5]"
                            >
                              <Download size={11} />
                              Download
                            </a>
                          ) : (
                            <span className="shrink-0 font-mono text-[10px] text-[#57534E]">
                              On Request
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Inline Send RFQ / Expression of Interest Form */}
              <form
                onSubmit={handleSubmitInquiry}
                className="rounded-xl border border-[#DDD4C4] bg-[#F3EFE6]/70 p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h5 className="font-display text-lg font-medium text-[#1C1917]">
                    {isProcurementTender
                      ? 'Submit Bid / Quote'
                      : 'Send RFQ / Expression of Interest'}
                  </h5>
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[#57534E]">
                    Logged to Counterparty Inbox
                  </span>
                </div>

                {rfqConfirmation && (
                  <div
                    role="status"
                    className="mt-3 flex items-start gap-2 rounded-xl border border-[#B7D7C4] bg-[#E7F3EC] p-3 text-xs text-[#14532D]"
                  >
                    <CheckCircle2 size={15} className="mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <p className="font-semibold">{rfqConfirmation}</p>
                      <Link
                        to="/dashboard"
                        onClick={onClose}
                        className="mt-1 inline-block font-semibold underline"
                      >
                        Open Incoming RFQs &amp; Inquiries in Dashboard →
                      </Link>
                    </div>
                  </div>
                )}

                {rfqError && (
                  <div
                    role="alert"
                    className="mt-3 flex items-start gap-2 rounded-xl border border-[#E5B4B4] bg-[#FEE2E2] p-3 text-xs text-[#7F1D1D]"
                  >
                    <AlertCircle size={15} className="mt-0.5 shrink-0" />
                    <span>{rfqError}</span>
                  </div>
                )}

                <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="dossier-inquiry-type"
                      className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]"
                    >
                      Inquiry Type
                    </label>
                    <select
                      id="dossier-inquiry-type"
                      value={inquiryType}
                      onChange={(e) =>
                        setInquiryType(e.target.value as ListingInquiryType)
                      }
                      className="mt-1 min-h-[42px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none focus:ring-2 focus:ring-[#B85D19]/20"
                    >
                      {INQUIRY_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="dossier-inquiry-subject"
                      className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]"
                    >
                      Subject *
                    </label>
                    <input
                      id="dossier-inquiry-subject"
                      type="text"
                      required
                      maxLength={160}
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="e.g. Drilling RFQ — 3,000m RC Campaign in Geita"
                      className="mt-1 min-h-[42px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-2 text-sm text-[#1C1917] placeholder-[#8C857B] focus:border-[#B85D19] focus:outline-none focus:ring-2 focus:ring-[#B85D19]/20"
                    />
                  </div>
                </div>

                <div className="mt-3">
                  <label
                    htmlFor="dossier-inquiry-message"
                    className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]"
                  >
                    Scope, Commercial Terms &amp; Timeline *
                  </label>
                  <textarea
                    id="dossier-inquiry-message"
                    rows={3}
                    required
                    maxLength={4000}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Specify required deliverables, indicative timeline, site region/district, or due-diligence questions..."
                    className="mt-1 w-full rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-2.5 text-sm text-[#1C1917] placeholder-[#8C857B] focus:border-[#B85D19] focus:outline-none focus:ring-2 focus:ring-[#B85D19]/20"
                  />
                </div>

                <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[11px] text-[#57534E]">
                    Messages are sanitized and logged directly to the counterparty&apos;s
                    Dashboard inbox.
                  </span>
                  <button
                    type="submit"
                    disabled={submittingRfq}
                    className="inline-flex min-h-[44px] w-full max-w-full items-center justify-center gap-2 rounded-xl bg-[#B85D19] px-5 py-2.5 text-center text-xs font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12] disabled:opacity-50 sm:w-auto"
                  >
                    <Send size={14} className="shrink-0" />
                    <span>
                      {submittingRfq
                        ? isProcurementTender
                          ? 'Submitting Bid...'
                          : 'Sending Inquiry...'
                        : isProcurementTender
                          ? 'Submit Bid / Quote'
                          : 'Send RFQ / Expression of Interest'}
                    </span>
                  </button>
                </div>
              </form>
            </div>
          )}
        </section>

        {/* STRUCTURED JV DATA ROOM (Tier-Gated to Active Institutional / JV Desk + Verified Owner) */}
        {(dossier.entityKind === 'opportunity' || dossier.entityKind === 'project') && (
          <JvDataRoomSection
            opportunityId={dossier.listingId}
            opportunityTitle={dossier.title}
            ownerId={protectedRecord?.owner_id ?? dossier.ownerId ?? null}
            onNavigateAway={onClose}
          />
        )}

        <VerificationLimitsNotice compact />
      </div>
      )}
    </div>
  )

  if (variant === 'modal') {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={dossier.title}
        className="fixed inset-0 z-[75] flex items-end justify-center p-0 sm:items-center sm:p-4"
      >
        <div
          className="absolute inset-0 bg-[#1C1917]/65 backdrop-blur-xs animate-fade"
          onClick={onClose}
        />
        <div className="relative z-10 max-h-[92vh] w-full overflow-y-auto rounded-t-2xl animate-rise sm:max-w-3xl sm:rounded-2xl">
          {body}
        </div>
      </div>
    )
  }

  return body
}

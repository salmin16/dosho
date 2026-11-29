import type {
  SubscriptionPlanId,
  UserProfile,
  UserVerificationStatus,
} from '../types/database'
import type { VerificationLevelCode } from './verificationLevels'

export type CanonicalSubscriptionTier = 'explorer' | 'operator_pro' | 'institutional'

export type CanonicalVerificationStatus =
  | 'unverified'
  | 'pending_review'
  | 'verified'
  | 'rejected'

export type ApplicantCategory = 'individual' | 'company' | 'mine_operator'

export interface ApplicantVerificationDocSlot {
  slotKey: string
  label: string
  hint: string
  required: boolean
}

export interface ApplicantVerificationProfile {
  id: ApplicantCategory
  label: string
  shortLabel: string
  subtitle: string
  entityFieldLabel: string
  entityPlaceholder: string
  referenceFieldLabel: string
  referencePlaceholder: string
  recommendedLevel: Exclude<VerificationLevelCode, 'L0'>
  documents: readonly ApplicantVerificationDocSlot[]
}

export const APPLICANT_VERIFICATION_PROFILES: Record<
  ApplicantCategory,
  ApplicantVerificationProfile
> = {
  individual: {
    id: 'individual',
    label: 'Individual / Specialist',
    shortLabel: 'Individual',
    subtitle:
      'Independent geologists, mining engineers, consultants, surveyors, or individual opportunity issuers.',
    entityFieldLabel: 'Full Name or Independent Practice *',
    entityPlaceholder: 'e.g. Eng. Juma M. Kapinga · Geological Consultant',
    referenceFieldLabel: 'NIDA / Passport or Professional Reg. No. (Optional)',
    referencePlaceholder: 'e.g. ERB-2024-1182 or NIDA reference',
    recommendedLevel: 'L1',
    documents: [
      {
        slotKey: 'individual_gov_id',
        label: 'Government ID (NIDA / Passport)',
        hint: 'Clear scan or photo of National ID (NIDA) or valid Passport (< 10 MB).',
        required: true,
      },
      {
        slotKey: 'individual_credential',
        label: 'Professional Registration / CV (Optional)',
        hint: 'ERB, TGS, AusIMM, or practising certificate to strengthen counterparty trust (< 10 MB).',
        required: false,
      },
    ],
  },
  company: {
    id: 'company',
    label: 'Company / Service Provider / Association',
    shortLabel: 'Company / Provider',
    subtitle:
      'Registered drilling contractors, assay laboratories, equipment suppliers, advisory firms, or procurement entities.',
    entityFieldLabel: 'Registered Company / Organization Name *',
    entityPlaceholder: 'e.g. Lake Zone GeoServices Ltd',
    referenceFieldLabel: 'BRELA Incorporation / TIN Reference *',
    referencePlaceholder: 'e.g. BRELA-148290 · TIN 123-456-789',
    recommendedLevel: 'L2',
    documents: [
      {
        slotKey: 'company_brela_cert',
        label: 'BRELA Certificate of Incorporation / Registration',
        hint: 'Official BRELA registration or business licence (< 10 MB).',
        required: true,
      },
      {
        slotKey: 'company_tin_cert',
        label: 'TIN / Tax Clearance Certificate',
        hint: 'TRA Taxpayer Identification Number or current Tax Clearance (< 10 MB).',
        required: true,
      },
      {
        slotKey: 'company_rep_id',
        label: 'Authorized Representative ID (Optional)',
        hint: 'Director or authorized signatory NIDA / Passport (< 10 MB).',
        required: false,
      },
    ],
  },
  mine_operator: {
    id: 'mine_operator',
    label: 'Mine Operator / Licence Holder',
    shortLabel: 'Licence Holder',
    subtitle:
      'PML, PL, ML, SML, or Processing Licence holders publishing joint ventures, farm-ins, tenders, or offtake opportunities.',
    entityFieldLabel: 'Mine Operator / Syndicate / Holder Name *',
    entityPlaceholder: 'e.g. Geita Reef Artisanal Mining Cooperative',
    referenceFieldLabel: 'Mineral Right Licence Reference (PML / PL / ML / SML) *',
    referencePlaceholder: 'e.g. PML-00412/LZW or PL-12840/2025',
    recommendedLevel: 'L2',
    documents: [
      {
        slotKey: 'operator_mineral_licence',
        label: 'Active Mineral Right Licence (PML / PL / ML / SML)',
        hint: 'Mining Commission licence certificate or official Cadastre extract (< 10 MB).',
        required: true,
      },
      {
        slotKey: 'operator_entity_reg',
        label: 'BRELA / Cooperative Registration or Holder ID',
        hint: 'Certificate of incorporation, cooperative registration, or licence holder NIDA (< 10 MB).',
        required: true,
      },
      {
        slotKey: 'operator_compliance_doc',
        label: 'Local Content / NEMC / Technical Summary (Optional)',
        hint: 'Supporting regulatory or site technical summary (< 10 MB).',
        required: false,
      },
    ],
  },
}

export const APPLICANT_CATEGORY_LIST: readonly ApplicantVerificationProfile[] = [
  APPLICANT_VERIFICATION_PROFILES.individual,
  APPLICANT_VERIFICATION_PROFILES.company,
  APPLICANT_VERIFICATION_PROFILES.mine_operator,
]

export function mapPlanIdToSubscriptionTier(
  planId: SubscriptionPlanId | string | null | undefined,
  isPaidActive: boolean,
): CanonicalSubscriptionTier {
  if (!isPaidActive) return 'explorer'
  if (planId === 'enterprise' || planId === 'institutional') return 'institutional'
  if (planId === 'pro' || planId === 'operator_pro') return 'operator_pro'
  return 'explorer'
}

export function getSubscriptionTierLabel(tier: CanonicalSubscriptionTier): string {
  switch (tier) {
    case 'institutional':
      return 'Institutional / JV Desk'
    case 'operator_pro':
      return 'Operator Pro'
    default:
      return 'Explorer'
  }
}

export function normalizeAccountVerificationStatus(
  rawStatus?: UserVerificationStatus | CanonicalVerificationStatus | string | null,
  verificationLevel?: VerificationLevelCode | string | null,
  isAdmin?: boolean,
): CanonicalVerificationStatus {
  if (isAdmin) return 'verified'
  const status = String(rawStatus ?? '').trim().toLowerCase()
  const level = String(verificationLevel ?? '').trim().toUpperCase()
  if (status === 'verified' || ['L1', 'L2', 'L3', 'L4'].includes(level)) {
    return 'verified'
  }
  if (status === 'pending' || status === 'pending_review') {
    return 'pending_review'
  }
  if (status === 'rejected') {
    return 'rejected'
  }
  return 'unverified'
}

export function getVerificationStatusPillMeta(status: CanonicalVerificationStatus): {
  label: string
  description: string
  pillClassName: string
} {
  switch (status) {
    case 'verified':
      return {
        label: 'Verified Counterparty',
        description: 'One-time credibility approved — direct publication enabled.',
        pillClassName: 'border-[#B7D7C4] bg-[#E7F3EC] text-[#14532D]',
      }
    case 'pending_review':
      return {
        label: 'Verification Under Review',
        description:
          'Your one-time account verification is in the Admin Assessment Queue. You may save drafts while awaiting approval.',
        pillClassName: 'border-[#E6C57A] bg-[#FEF3C7] text-[#78350F]',
      }
    case 'rejected':
      return {
        label: 'Clarification Needed',
        description:
          'Please review the administrator note and update your one-time verification details.',
        pillClassName: 'border-[#E5B4B4] bg-[#FEE2E2] text-[#7F1D1D]',
      }
    default:
      return {
        label: 'Unverified Account',
        description:
          'Complete one-time account verification once to publish opportunities and services directly.',
        pillClassName: 'border-[#E5B4B4] bg-[#FEE2E2] text-[#7F1D1D]',
      }
  }
}

export interface UserEntitlementGateState {
  subscription_tier: CanonicalSubscriptionTier
  verification_status: CanonicalVerificationStatus
  isPaidActive: boolean
  isVerifiedAccount: boolean
  canPublishDirectly: boolean
  requiresPaidUpgrade: boolean
  requiresOneTimeVerification: boolean
  reachedListingQuota: boolean
  activeListingsCount: number
  maxActiveListings: number
}

export function resolveAccountPublishingGate(params: {
  planId: SubscriptionPlanId
  isPaidActive: boolean
  isAdmin?: boolean
  profile?: Pick<UserProfile, 'verification_status' | 'verification_level'> | null
  activeListingsCount: number
  maxActiveListings: number
}): UserEntitlementGateState {
  const subscription_tier = mapPlanIdToSubscriptionTier(
    params.planId,
    params.isPaidActive,
  )
  const verification_status = normalizeAccountVerificationStatus(
    params.profile?.verification_status,
    params.profile?.verification_level,
    params.isAdmin,
  )
  const isPaidActive = subscription_tier !== 'explorer'
  const isVerifiedAccount = verification_status === 'verified'
  const reachedListingQuota =
    isPaidActive &&
    params.maxActiveListings >= 0 &&
    params.activeListingsCount >= params.maxActiveListings
  const canPublishDirectly = isPaidActive && isVerifiedAccount && !reachedListingQuota

  return {
    subscription_tier,
    verification_status,
    isPaidActive,
    isVerifiedAccount,
    canPublishDirectly,
    requiresPaidUpgrade: !isPaidActive,
    requiresOneTimeVerification: isPaidActive && !isVerifiedAccount,
    reachedListingQuota,
    activeListingsCount: params.activeListingsCount,
    maxActiveListings: params.maxActiveListings,
  }
}

const APPLICANT_TAG_PREFIX = '[APPLICANT_TYPE:'

export function encodeApplicantTypeInNotes(
  applicantType: ApplicantCategory,
  notes?: string,
): string {
  const clean = (notes || '').trim()
  const tag = `${APPLICANT_TAG_PREFIX}${applicantType}]`
  return clean ? `${tag} ${clean}` : tag
}

export function extractApplicantTypeFromNotes(notes?: string | null): {
  applicantType: ApplicantCategory
  cleanNotes: string
} {
  const raw = (notes || '').trim()
  const match = raw.match(/^\[APPLICANT_TYPE:(individual|company|mine_operator)\]\s*/i)
  if (match) {
    return {
      applicantType: match[1].toLowerCase() as ApplicantCategory,
      cleanNotes: raw.slice(match[0].length).trim(),
    }
  }
  return {
    applicantType: 'company',
    cleanNotes: raw,
  }
}

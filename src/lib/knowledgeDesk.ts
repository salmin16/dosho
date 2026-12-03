import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient'
import { waitForAuthReady } from './supabaseAuth'
import type {
  Json,
  KnowledgeArticleRecord,
  KnowledgeArticleStatus,
  KnowledgeContentSection,
  KnowledgePillar,
} from '../types/database'

export const KNOWLEDGE_UPDATED_EVENT = 'mineconnect:knowledge-updated'

export interface KnowledgePillarMeta {
  id: KnowledgePillar
  label: string
  shortLabel: string
  scope: string
  isDatedNews: boolean
  badgeClasses: string
  accentLabel: string
  defaultSubtopic: string
  defaultAuthority: string
}

export const KNOWLEDGE_PILLAR_ORDER: readonly KnowledgePillar[] = [
  'madini_licensing',
  'compliance_trade',
  'mining_education',
  'sector_news',
]

export const KNOWLEDGE_PILLARS: Record<KnowledgePillar, KnowledgePillarMeta> = {
  madini_licensing: {
    id: 'madini_licensing',
    label: 'Madini Portal & Licensing',
    shortLabel: 'Madini & Licensing',
    scope:
      'Step-by-step guides to portal.madini.go.tz registration, GePG control-number payments, and comparing PML, PL, ML, SML, Processing, and Dealer/Broker rights under the Mining Act (Cap. 123).',
    isDatedNews: false,
    badgeClasses: 'border-[#B85D19]/35 bg-[#FDF6EE] text-[#9A470E]',
    accentLabel: 'Evergreen Licensing Guide',
    defaultSubtopic: 'Online Cadastre Guide',
    defaultAuthority: 'Tume ya Madini (Tanzania Mining Commission)',
  },
  compliance_trade: {
    id: 'compliance_trade',
    label: 'Compliance & Mineral Trade',
    shortLabel: 'Compliance & Trade',
    scope:
      'Section 87 royalty benchmarks, Local Content Plans, Integrity Pledge, NEMC EIA, CSR plans, Masoko ya Madini valuation, domestic gold set-aside rules, export permits, and pre-deal cadastre due diligence.',
    isDatedNews: false,
    badgeClasses: 'border-[#B7D7C4] bg-[#E7F3EC] text-[#14532D]',
    accentLabel: 'Regulatory & Trade Reference',
    defaultSubtopic: 'Fiscal & Regulatory Compliance',
    defaultAuthority: 'Mining Act Cap. 123 · Tume ya Madini · NEMC · TRA',
  },
  mining_education: {
    id: 'mining_education',
    label: 'Mining Education & Careers',
    shortLabel: 'Education & Careers',
    scope:
      'Accredited Tanzanian mining engineering, metallurgy, and geoscience pathways—featuring UDSM School of Mines and Geosciences (SoMG), MRI Dodoma, VETA trades, and ERB / TGS registration.',
    isDatedNews: false,
    badgeClasses: 'border-[#DDD4C4] bg-[#F3EFE6] text-[#1C1917]',
    accentLabel: 'Accredited Directory',
    defaultSubtopic: 'Universities, Institutes & Careers',
    defaultAuthority: 'UDSM SoMG · MRI Dodoma · VETA · ERB · TGS',
  },
  sector_news: {
    id: 'sector_news',
    label: 'Sector News & Notices',
    shortLabel: 'Sector News',
    scope:
      'Dated circulars, Tume ya Madini licensing updates, indicative pricing announcements, and Tanzania Mining & Investment Conference (TMIC) policy briefs sorted newest-first.',
    isDatedNews: true,
    badgeClasses: 'border-[#E6C57A] bg-[#FEF3C7] text-[#78350F]',
    accentLabel: 'Dated Sector Notice',
    defaultSubtopic: 'Commission Notice & Sector Brief',
    defaultAuthority: 'Ministry of Minerals & Tume ya Madini',
  },
}

export const KNOWLEDGE_PILLAR_LIST: readonly KnowledgePillarMeta[] =
  KNOWLEDGE_PILLAR_ORDER.map((id) => KNOWLEDGE_PILLARS[id])

export function slugifyKnowledgeTitle(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120)
}

export function formatKnowledgeDate(iso?: string | null): string {
  if (!iso) return 'Recently Verified'
  const ts = Date.parse(iso)
  if (!Number.isFinite(ts)) return 'Recently Verified'
  return new Date(ts).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

export function isValidKnowledgePillar(raw: unknown): raw is KnowledgePillar {
  return (
    raw === 'madini_licensing' ||
    raw === 'compliance_trade' ||
    raw === 'mining_education' ||
    raw === 'sector_news'
  )
}

function normalizeSections(raw: unknown): KnowledgeContentSection[] {
  if (!Array.isArray(raw)) return []
  const out: KnowledgeContentSection[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const heading = typeof rec.heading === 'string' ? rec.heading.trim() : ''
    const body = typeof rec.body === 'string' ? rec.body.trim() : ''
    if (!heading && !body) continue
    const steps = Array.isArray(rec.steps)
      ? rec.steps
          .map((s) => (typeof s === 'string' ? s.trim() : ''))
          .filter(Boolean)
      : undefined
    const callout =
      typeof rec.callout === 'string' && rec.callout.trim()
        ? rec.callout.trim()
        : undefined
    out.push({
      heading: heading || 'Overview',
      body,
      ...(steps && steps.length > 0 ? { steps } : {}),
      ...(callout ? { callout } : {}),
    })
  }
  return out
}

function normalizeArticleRow(raw: Record<string, unknown>): KnowledgeArticleRecord | null {
  const id = typeof raw.id === 'string' ? raw.id : ''
  const slug = typeof raw.slug === 'string' ? raw.slug.trim().toLowerCase() : ''
  const title = typeof raw.title === 'string' ? raw.title.trim() : ''
  if (!slug || !title) return null

  const pillar: KnowledgePillar = isValidKnowledgePillar(raw.pillar)
    ? raw.pillar
    : 'madini_licensing'
  const status: KnowledgeArticleStatus =
    raw.status === 'published' ? 'published' : 'draft'
  const checklist = Array.isArray(raw.checklist)
    ? raw.checklist
        .map((c) => (typeof c === 'string' ? c.trim() : ''))
        .filter(Boolean)
    : []
  const readTime = Number(raw.read_time_minutes)

  return {
    id: id || slug,
    slug,
    title,
    pillar,
    subtopic_tag:
      typeof raw.subtopic_tag === 'string' && raw.subtopic_tag.trim()
        ? raw.subtopic_tag.trim()
        : KNOWLEDGE_PILLARS[pillar].defaultSubtopic,
    summary: typeof raw.summary === 'string' ? raw.summary.trim() : '',
    content_sections: normalizeSections(raw.content_sections),
    checklist,
    source_authority:
      typeof raw.source_authority === 'string' && raw.source_authority.trim()
        ? raw.source_authority.trim()
        : KNOWLEDGE_PILLARS[pillar].defaultAuthority,
    read_time_minutes:
      Number.isFinite(readTime) && readTime >= 1 && readTime <= 60
        ? Math.round(readTime)
        : 5,
    status,
    published_at:
      typeof raw.published_at === 'string' && raw.published_at.trim()
        ? raw.published_at
        : null,
    created_at:
      typeof raw.created_at === 'string' ? raw.created_at : undefined,
    updated_at:
      typeof raw.updated_at === 'string' && raw.updated_at.trim()
        ? raw.updated_at
        : new Date().toISOString(),
  }
}

function sortKnowledgeArticles(
  articles: KnowledgeArticleRecord[],
): KnowledgeArticleRecord[] {
  return [...articles].sort((a, b) => {
    const timeA = Date.parse(a.published_at || a.updated_at || '') || 0
    const timeB = Date.parse(b.published_at || b.updated_at || '') || 0
    return timeB - timeA
  })
}

function notifyKnowledgeUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(KNOWLEDGE_UPDATED_EVENT))
  }
}

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    /relation .* does not exist|could not find the table/i.test(error.message || '')
  )
}

/**
 * Verified Four-Pillar baseline briefs (mirrors migration 20261203000001).
 * Used ONLY as a resilient fallback if the remote table has not yet propagated.
 */
export const SEED_KNOWLEDGE_ARTICLES: readonly KnowledgeArticleRecord[] = [
  {
    id: 'seed-madini-portal-cadastre',
    slug: 'registering-lodging-applications-madini-cadastre-portal',
    title:
      'Registering & Lodging Applications on the Tanzania Mining Cadastre (portal.madini.go.tz)',
    pillar: 'madini_licensing',
    subtopic_tag: 'Online Cadastre Guide',
    summary:
      'Step-by-step operational guide to setting up a Mining Commission cadastre account, verifying open grid blocks, paying via GePG control numbers, preserving first-in-time priority, and avoiding arrears or late-renewal penalties.',
    content_sections: [
      {
        heading: '1. Creating & Activating Your Cadastre Account',
        body: 'All mineral right applications, renewals, transfers, and annual rent filings in mainland Tanzania are administered through the Mining Commission Online Mining Cadastre Portal (portal.madini.go.tz). Applicants must register either as an Individual (Tanzanian citizen with NIDA) or as a Corporate Entity (BRELA Certificate of Incorporation, Memorandum & Articles, TIN, and authorized director credentials).',
        steps: [
          'Navigate to portal.madini.go.tz and select Applicant Registration (Individual or Company).',
          'Enter exact legal identity details matching your NIDA or BRELA incorporation certificate and TRA TIN.',
          'Upload certified identification and corporate authorization letters where prompted, then confirm your account via the registered email/SMS OTP.',
          'Confirm your Resident Mines Office (RMO) jurisdiction so correspondence and site verification notices route to the correct region.',
        ],
      },
      {
        heading: '2. Verifying Open Coordinates on the Public Cadastre Map',
        body: 'Before preparing an application fee payment, inspect the Tanzania Mining Cadastre Map Portal to confirm that your target graticule cells are free of overlapping active licences, pending applications, national parks, forest reserves, or restricted buffer zones. Tanzania applies a strict first-in-time priority rule: the earliest complete application lodged over an open block holds priority.',
        steps: [
          'Open the Mining Commission public cadastre map and enter your WGS84 / Arc 1960 corner coordinates.',
          'Check for overlaps with existing PML, PL, ML, SML, or reserved areas and verify surface-land status.',
          'Record exact corner coordinates (degrees/minutes/seconds or decimal degrees per portal format) and compute total area in hectares or square kilometres.',
        ],
      },
      {
        heading: '3. GePG Control Numbers, Priority & Avoiding Arrears',
        body: 'Once your digital application form and attachments are submitted on portal.madini.go.tz, the system generates a Government e-Payment Gateway (GePG) control number. Applications are only queued for priority processing upon confirmed payment. Active holders must monitor annual rent invoices and renewal windows closely to prevent default notices, late-payment surcharges, or licence cancellation.',
        steps: [
          'Generate the GePG control number inside the portal and settle payment via commercial bank or approved mobile money channels before the control number expires.',
          'Retain the official GePG receipt and verify that the portal status updates from Pending Payment to Lodged / Under Review.',
          'Track statutory annual rent deadlines and submit renewal applications well ahead of the Mining Act window (at least 3 months before expiry for PML and at least 6 months for ML/SML).',
        ],
        callout:
          'Advisory Notice: Statutory application fees, annual rent rates, and portal workflows are governed by official Government Notices and Mining Commission directives. Always confirm current schedules directly on portal.madini.go.tz prior to lodging or remitting funds.',
      },
    ],
    checklist: [
      'Active portal.madini.go.tz account matching NIDA (individual) or BRELA + TIN (company)',
      'Verified open block coordinates checked against the public Mining Cadastre Map',
      'Complete technical work programme, financial capability proof, and Integrity Pledge',
      'GePG control-number payment settled within validity window to lock first-in-time priority',
      'Calendar reminders for annual rent and statutory renewal windows (3 months PML / 6 months ML & SML)',
    ],
    source_authority: 'Tume ya Madini (Tanzania Mining Commission)',
    read_time_minutes: 6,
    status: 'published',
    published_at: '2026-11-28T09:00:00Z',
    updated_at: '2026-12-01T09:00:00Z',
  },
  {
    id: 'seed-mineral-rights-cap-123',
    slug: 'comparing-tanzanian-mineral-rights-mining-act-cap-123',
    title: 'Comparing Tanzanian Mineral Rights under the Mining Act, Cap. 123',
    pillar: 'madini_licensing',
    subtopic_tag: 'Mineral Rights Framework',
    summary:
      "Clear breakdown of Tanzania's statutory mineral right classes—PML, PL, ML, SML, Processing/Refining/Smelting, and Dealer/Broker licences—covering eligibility, tenure, renewal notice periods, and operational scope.",
    content_sections: [
      {
        heading: 'Primary Mining Licence (PML) — Small-Scale Citizen Operations',
        body: 'Primary Mining Licences are reserved exclusively for Tanzanian citizens or corporate bodies/partnerships wholly owned and controlled by Tanzanian citizens. PMLs cover small-scale prospecting and mining operations with a statutory tenure of up to 7 years, renewable upon compliance with work, safety, and rent obligations. Renewal applications must be lodged at least 3 months before the expiry date.',
        steps: [
          'Eligibility: Tanzanian citizen(s), cooperatives, or citizen-owned companies registered in Tanzania.',
          'Tenure & Renewal: Valid for up to 7 years; submit renewal application at least 3 months before expiry via portal.madini.go.tz.',
          'Technical Partnerships: Foreign or local technical partners may support PML holders via compliant technical assistance, service contracts, or joint-venture structures approved in line with the Mining Act.',
        ],
      },
      {
        heading: 'Prospecting Licence (PL) — Systematic Exploration',
        body: 'A Prospecting Licence grants exclusive rights to explore for specified mineral groups (metallic, gemstones, industrial, building, or energy minerals) over defined graticular blocks. PL holders must execute approved exploration expenditure commitments, submit quarterly geological progress reports to the Mining Commission, and relinquish statutory portions at renewal intervals.',
        steps: [
          'Initial tenure varies by mineral category (typically up to 4 years for metallic minerals, with statutory renewal periods and relinquishment rules).',
          'Requires verified technical competence, a phased exploration work programme, and proof of financial resources.',
          'Does not authorize commercial mining sales without conversion to an ML/SML or specific bulk-sampling authorization.',
        ],
      },
      {
        heading: 'Mining Licence (ML) & Special Mining Licence (SML)',
        body: 'Medium-scale operations (Mining Licence — ML) and large-scale capital-intensive developments (Special Mining Licence — SML) require a completed feasibility study, NEMC Environmental Impact Assessment (EIA) certificate, Local Content Plan, Corporate Social Responsibility (CSR) plan, and compensation/relocation compliance. Renewal applications for ML and SML must be submitted at least 6 months prior to expiry.',
        steps: [
          'Mining Licence (ML): Medium-scale commercial mining (typically up to 10 years, renewable); requires feasibility report and NEMC EIA.',
          'Special Mining Licence (SML): Large-scale commercial developments (granted for the estimated life of mine or statutory term, subject to Cabinet/Ministerial approval and Government free-carried interest provisions under Section 10).',
          'Renewal Window: Lodge complete renewal dossiers at least 6 months before licence expiration.',
        ],
      },
      {
        heading: 'Processing, Refining, Smelting & Mineral Trading Licences',
        body: 'Downstream value addition and mineral trading are licensed separately from extraction under Cap. 123. Operators running cyanidation/elution plants, crushers, refineries, or smelters require a Processing, Refining, or Smelting Licence. Commercial mineral buyers require either a Mineral Dealer Licence (eligible to buy, process, and export via official centres) or a Broker Licence (limited to buying from miners and selling exclusively to licensed Dealers inside Tanzania).',
        callout:
          'Advisory Notice: Exact capital thresholds, tenure durations, relinquishment rules, and statutory fees are subject to amendments in the Mining Act (Cap. 123) and subsequent Government Notices. Confirm current terms on portal.madini.go.tz before structuring transactions.',
      },
    ],
    checklist: [
      'Confirm citizenship/ownership eligibility (PML strictly reserved for Tanzanian citizens/entities)',
      'Match project capital scale and resource stage to PL, PML, ML, or SML requirements',
      'Observe mandatory renewal lead times (3 months minimum for PML; 6 months minimum for ML/SML)',
      'Obtain separate Processing, Refining, or Smelting Licences for standalone beneficiation plants',
      'Verify Dealer vs Broker authority before contracting any mineral off-take or purchase',
    ],
    source_authority: 'Mining Act (Cap. 123) & Tume ya Madini',
    read_time_minutes: 7,
    status: 'published',
    published_at: '2026-11-27T09:00:00Z',
    updated_at: '2026-12-01T09:00:00Z',
  },
  {
    id: 'seed-royalties-local-content-nemc-csr',
    slug: 'statutory-royalties-local-content-integrity-nemc-csr',
    title:
      'Statutory Royalties (Section 87), Local Content, Integrity Pledge, NEMC & CSR Compliance',
    pillar: 'compliance_trade',
    subtopic_tag: 'Fiscal & Regulatory Compliance',
    summary:
      'Operational overview of Section 87 mineral royalty benchmarks, inspection/clearance fees, TRA tax clearance, Local Content Plans, Integrity Pledge obligations, NEMC EIA certification, and Local Government Authority CSR plans.',
    content_sections: [
      {
        heading: '1. Statutory Royalty Rates (Mining Act Section 87) & Inspection Fee',
        body: 'Under Section 87 of the Mining Act (Cap. 123), mineral rights holders and authorized dealers pay ad valorem royalties calculated on gross value at the point of valuation/export, alongside a statutory 1% inspection and clearance fee where applicable. Concessional rates apply to encourage domestic refining and beneficiation.',
        steps: [
          '6% royalty: Gold (non-refinery export), metallic minerals (copper, silver, platinum group), and rough gemstones & diamonds.',
          '5% royalty: Uranium minerals.',
          '4% royalty: Gold sold to approved domestic mineral refineries inside Tanzania (supporting value addition).',
          '3% royalty: Industrial minerals (salt, limestone, graphite, gypsum, kaolin) and building minerals.',
          '1% inspection / clearance fee: Assessed on gross value of minerals cleared for export or domestic transfer where applicable.',
        ],
      },
      {
        heading: '2. Local Content Plans & Tanzanian Participation',
        body: 'The Mining (Local Content) Regulations require mineral right holders, contractors, and subcontractors to submit annual and five-year Local Content Plans to the Mining Commission prioritizing indigenous Tanzanian companies for goods, drilling, assaying, engineering, insurance, legal, and banking services.',
        steps: [
          'Prioritize indigenous Tanzanian firms in procurement tenders and submit quarterly procurement & employment reports.',
          'Maintain local banking accounts with Tanzanian financial institutions and insure mining risks through locally registered insurers.',
          'Implement structured training, technology transfer, and succession plans for Tanzanian technical personnel.',
        ],
      },
      {
        heading: '3. Integrity Pledge, NEMC EIA, TRA Clearance & LGA CSR Plans',
        body: 'Good standing requires parallel compliance across four statutory pillars beyond the Mining Commission itself: anti-corruption governance, environmental protection, fiscal clearance, and host-community development.',
        steps: [
          'Integrity Pledge: Executed by every mineral right holder and contractor committing to transparent, corruption-free operations.',
          'NEMC Environmental Impact Assessment (EIA): Mandatory Environmental Certificate from the National Environment Management Council prior to commercial extraction or processing plant commissioning.',
          'TRA Tax Clearance: Current TIN, corporate/withholding tax compliance, and valid Tax Clearance Certificate for licence renewals and exports.',
          'Corporate Social Responsibility (CSR) Plan: Prepared annually in joint consultation with the host Local Government Authority (District/Municipal Council) and submitted for approval.',
        ],
        callout:
          'Advisory Notice: Royalty percentages, refinery concessions, service levies, and inspection fees are subject to Finance Act amendments and official Government Notices. Always verify active statutory rates with Tume ya Madini (portal.madini.go.tz) and TRA before commercial settlement.',
      },
    ],
    checklist: [
      'Budget statutory Section 87 royalties (6% gold/metallic/rough gems, 5% uranium, 4% domestic refinery gold, 3% industrial/building) + 1% inspection fee',
      'Maintain valid TRA TIN and current Tax Clearance Certificate',
      'File approved Local Content Plan and quarterly procurement/employment returns',
      'Execute and keep current the statutory Integrity Pledge',
      'Hold an active NEMC EIA Certificate / Environmental Management Plan',
      'Submit an LGA-agreed annual Corporate Social Responsibility (CSR) Plan',
    ],
    source_authority: 'Mining Act Cap. 123 · Tume ya Madini · NEMC · TRA',
    read_time_minutes: 7,
    status: 'published',
    published_at: '2026-11-26T09:00:00Z',
    updated_at: '2026-12-01T09:00:00Z',
  },
  {
    id: 'seed-mineral-gem-houses-export',
    slug: 'mineral-gem-houses-valuation-gold-set-aside-export',
    title:
      'Mineral & Gem Houses (Auction Centres), Valuation, Gold Set-Aside & Export Permits',
    pillar: 'compliance_trade',
    subtopic_tag: 'Mineral Trade & Export',
    summary:
      "Practical workflow for trading minerals lawfully through Tanzania's Mineral and Gem Houses (Masoko ya Madini), obtaining valuation & identification certificates, meeting domestic gold set-aside rules, and clearing export permits.",
    content_sections: [
      {
        heading: '1. Mandatory Trading Through Masoko ya Madini & Buying Centres',
        body: 'To guarantee transparent pricing, accurate weighing, and lawful royalty collection, all primary miners, brokers, and dealers must trade minerals through officially established Mineral Markets (Masoko ya Madini), Mineral Buying Centres, or designated Gem Houses supervised by the Mining Commission.',
        steps: [
          'Present valid mineral right (PML/ML/SML) or Broker/Dealer licence credentials upon entry to the Mineral Market.',
          'Have lots weighed, assayed/sorted, and valued by authorized Resident Mines Office (RMO) and Government Mineral Valuers.',
          'Issue and retain the official Mineral Identification / Valuation Certificate before any transfer of title.',
        ],
      },
      {
        heading: '2. Domestic Gold Set-Aside & Refinery Allocation Rules',
        body: "Under Tanzania's domestic gold reserve and value-addition directives (including Bank of Tanzania domestic gold purchase frameworks and domestic refinery initiatives), gold producers and licensed dealers must comply with prevailing statutory allocation/set-aside percentages before clearing remaining bullion for export.",
        steps: [
          'Confirm current Bank of Tanzania (BoT) / Mining Commission domestic gold set-aside percentages with your regional Resident Mines Officer.',
          'Deliver allocated gold portions to approved domestic refineries or designated BoT buying desks to qualify for applicable concessional royalty treatment (e.g. 4% domestic refinery benchmark).',
          'Obtain official settlement receipts evidencing compliance before lodging export permit requests.',
        ],
      },
      {
        heading: '3. Clearing Export Permits Through Tume ya Madini',
        body: 'No raw, semi-processed, or refined minerals may exit Tanzania without an official Export Permit issued by the Mining Commission and cleared through Tanzania Revenue Authority (TRA) Customs.',
        steps: [
          'Submit the valuation certificate, GePG royalty and 1% inspection fee payment receipts, and domestic set-aside proof via portal.madini.go.tz.',
          'Complete physical sealing of the consignment in the presence of Mining Commission and Customs officers.',
          'Accompany the sealed shipment with the signed Export Permit, packing list, invoice, and Certificate of Origin (plus Kimberley Process certification for rough diamonds).',
        ],
        callout:
          'Advisory Notice: Domestic gold set-aside quotas, valuation procedures, and export clearance rules are updated periodically via Mining Commission circulars and Government Notices. Confirm current directives with your Resident Mines Office and portal.madini.go.tz.',
      },
    ],
    checklist: [
      'Conduct all mineral trades inside official Masoko ya Madini, Buying Centres, or Gem Houses',
      'Obtain official weighing, assay, and Mineral Valuation / Identification Certificate',
      'Verify and fulfill active Bank of Tanzania / domestic gold set-aside obligations',
      'Settle GePG royalty and 1% inspection/clearance fee receipts prior to export filing',
      'Secure Tume ya Madini Export Permit and physical customs sealing before dispatch',
    ],
    source_authority: 'Tume ya Madini & Regional Mineral Markets (Masoko ya Madini)',
    read_time_minutes: 6,
    status: 'published',
    published_at: '2026-11-25T09:00:00Z',
    updated_at: '2026-12-01T09:00:00Z',
  },
  {
    id: 'seed-pre-deal-cadastre-dd',
    slug: 'pre-deal-cadastre-due-diligence-checklist-jv-offtake',
    title:
      'Pre-Deal Cadastre Due Diligence Checklist Before Signing a JV or Off-Take Agreement',
    pillar: 'compliance_trade',
    subtopic_tag: 'Transaction Due Diligence',
    summary:
      'Essential verification protocol for investors, JV desks, and off-takers evaluating Tanzanian tenements—covering live cadastre confirmation, holder standing, expiry windows, surface-right consent, and encumbrances.',
    content_sections: [
      {
        heading: '1. Verify Licence Number & Holder Standing on portal.madini.go.tz',
        body: 'Never rely solely on scanned PDF copies of licence certificates during JV, farm-in, acquisition, or off-take negotiations. Independently cross-check the exact licence code (PML, PL, ML, or SML) against the Mining Commission Online Cadastre and request an official Search Certificate from the Mining Commission.',
        steps: [
          "Confirm the legal name of the registered holder matches the counterparty's BRELA Certificate of Incorporation or NIDA identity.",
          'Verify current status is Active (not Suspended, Expired, Defaulted, or Cancelled) and confirm exact granted area coordinates.',
          'Check whether any competing application or partial relinquishment affects the mineralized target zone.',
        ],
      },
      {
        heading: '2. Audit Expiry Windows, Rent Arrears & Encumbrances',
        body: 'A tenement nearing expiration without a timely renewal filing or carrying unpaid annual rent arrears creates immediate title risk. Equally, third-party caveats, mortgages, or prior unapproved option agreements can block Mining Commission consent to assign or form a joint venture.',
        steps: [
          'Inspect grant and expiry dates against mandatory renewal lead times (3 months for PML; 6 months for ML/SML).',
          'Request official GePG annual rent payment history and TRA tax clearance confirming zero arrears.',
          'Verify via Mining Commission registry search that no registered charge, caveat, dispute, or prior transfer encumbers the tenement.',
        ],
      },
      {
        heading: '3. Confirm Surface-Right Consent, NEMC Status & Ministerial Approvals',
        body: 'Mineral rights under Cap. 123 are separate from surface land occupancy rights. Before committing drilling or development capital, confirm lawful landowner access agreements, village council minutes, NEMC EIA standing, and whether Mining Commission / Ministerial consent is required for the proposed transfer or change of control.',
        callout:
          'Advisory Notice: MineConnect verifies counterparty account identity once under our Verify-Once model, but independent legal, geological, and Mining Commission cadastre due diligence remains essential before executing binding agreements or releasing capital.',
      },
    ],
    checklist: [
      'Cross-check licence number and coordinates directly on portal.madini.go.tz and obtain an official Search Certificate',
      'Verify registered holder identity against BRELA directors/shareholders or NIDA records',
      'Confirm Active status, remaining tenure, and compliance with 3-month (PML) / 6-month (ML/SML) renewal windows',
      'Inspect GePG annual rent receipts and confirm zero statutory arrears or registered encumbrances',
      'Verify surface-land access consent, NEMC EIA standing, and required Mining Commission transfer consents',
    ],
    source_authority: 'MineConnect Compliance Desk & Tume ya Madini Cadastre',
    read_time_minutes: 5,
    status: 'published',
    published_at: '2026-11-24T09:00:00Z',
    updated_at: '2026-12-01T09:00:00Z',
  },
  {
    id: 'seed-mining-education-tanzania',
    slug: 'accredited-mining-geoscience-education-tanzania',
    title: 'Accredited Mining & Geoscience Education in Tanzania',
    pillar: 'mining_education',
    subtopic_tag: 'Universities, Institutes & Careers',
    summary:
      "Structured directory of Tanzania's premier mining engineering, metallurgy, and geoscience training pathways—featuring UDSM School of Mines and Geosciences (SoMG), MRI Dodoma, VETA mining trades, and ERB/TGS professional registration.",
    content_sections: [
      {
        heading:
          '1. University of Dar es Salaam — School of Mines and Geosciences (SoMG)',
        body: "The University of Dar es Salaam's School of Mines and Geosciences (SoMG) is Tanzania's flagship university centre for higher education, research, and consultancy in earth sciences and mineral resource engineering. SoMG offers five accredited 4-year undergraduate Bachelor of Science programmes alongside postgraduate MSc and PhD pathways:",
        steps: [
          'BSc in Mining Engineering (4 years) — surface & underground mine design, rock mechanics, drilling & blasting, mine ventilation, and mineral economics.',
          'BSc in Metallurgy and Mineral Processing Engineering (4 years) — comminution, flotation, hydrometallurgy, pyrometallurgy, plant design, and tailings engineering.',
          'BSc in Geology (4 years) — regional & structural geology, mineralogy, petrology, stratigraphy, and mineral exploration mapping.',
          'BSc in Engineering Geology (4 years) — geotechnical site investigation, slope stability, hydrogeology, and mine infrastructure foundations.',
          'BSc in Geology and Geothermal Resources (4 years) — geothermal exploration, rift-basin geology, geochemistry, and renewable subsurface energy.',
        ],
      },
      {
        heading: '2. Mineral Resources Institute (MRI) — Dodoma',
        body: "Operating under the Ministry of Minerals in Dodoma (with practical field training links across Tanzania's mineral corridors), the Mineral Resources Institute (MRI) trains operational technicians and diploma specialists essential to active mine sites, assay laboratories, and regional mineral markets.",
        steps: [
          'Certificate & Diploma tracks in Exploration and Mining Geology, Mining Engineering, Mineral Processing Engineering, and Environmental Engineering in Mining.',
          'Specialized practical training in gemology, lapidary, mine surveying, and petroleum/geoscience laboratory operations.',
        ],
      },
      {
        heading: '3. VETA Mining Trades & Artisanal Skills Centres',
        body: 'The Vocational Education and Training Authority (VETA) and regional Centres of Excellence in key mining zones (including Shinyanga, Geita, Mara, and Dodoma) deliver hands-on vocational certification for heavy plant operators, blasters, drill rig assistants, mine electricians, welders, and occupational safety technicians.',
      },
      {
        heading: '4. Professional Registration Pathways (ERB & TGS)',
        body: 'Graduates entering commercial mining projects, consulting, or regulatory reporting should pursue formal statutory and professional accreditation to sign off technical designs and geological reports.',
        steps: [
          'Engineers Registration Board (ERB): Mandatory statutory registration for Graduate, Professional, and Consulting Mining & Mineral Processing Engineers practising in Tanzania.',
          'Tanzania Geological Society (TGS): National professional body advancing geoscience standards, continuing professional development (CPD), and ethical exploration practice.',
        ],
        callout:
          'Advisory Notice: Programme entry requirements, TCU/NACTVET accreditation updates, and intake calendars are governed by the respective institutions. Verify current prospectuses directly with UDSM SoMG, MRI Dodoma, VETA, ERB, and TGS.',
      },
    ],
    checklist: [
      'Explore UDSM School of Mines and Geosciences (SoMG) 4-year BSc degrees in Mining Engineering, Metallurgy, Geology, Engineering Geology, and Geothermal Resources',
      'Review technician diplomas and certificates at Mineral Resources Institute (MRI) Dodoma',
      'Check VETA vocational certifications for mine safety, drilling, heavy equipment, and electrical trades',
      'Register with the Engineers Registration Board (ERB) upon graduation for statutory engineering practice',
      'Join the Tanzania Geological Society (TGS) for geoscience networking, CPD, and field ethics',
    ],
    source_authority: 'UDSM SoMG · MRI Dodoma · VETA · ERB · TGS',
    read_time_minutes: 6,
    status: 'published',
    published_at: '2026-11-23T09:00:00Z',
    updated_at: '2026-12-01T09:00:00Z',
  },
  {
    id: 'seed-tume-madini-tmic-brief',
    slug: 'tume-ya-madini-licensing-guidance-small-scale-mining-brief',
    title: 'Tume ya Madini Licensing Guidance & Small-Scale Mining Investment Brief',
    pillar: 'sector_news',
    subtopic_tag: 'Commission Notice & Sector Brief',
    summary:
      'Dated sector briefing highlighting Mining Commission online licensing guidance for small- and medium-scale operators, indicative mineral pricing reference discipline, and key investment priorities spotlighted at the Tanzania Mining & Investment Conference (TMIC).',
    content_sections: [
      {
        heading: 'Mining Commission Digital Licensing & Compliance Emphasis',
        body: 'Tume ya Madini continues to emphasize end-to-end digital compliance through portal.madini.go.tz—encouraging Primary Mining Licence (PML) holders, cooperatives, and medium-scale developers to keep annual rent accounts current, file timely quarterly production returns, and utilize official Regional Mineral Markets (Masoko ya Madini) for all bullion and gemstone transactions.',
      },
      {
        heading: 'Indicative Mineral Pricing & Transparent Off-Take Benchmarks',
        body: 'Transparent pricing remains central to small-scale mining bankability. Operators and buyers should benchmark local transactions against official Tume ya Madini indicative prices alongside international LBMA/LME spot references, factoring in assay purity, statutory Section 87 royalties, domestic refinery incentives, and refining/logistics spreads.',
        steps: [
          'Cross-check daily gold, copper, and industrial mineral reference prices on MineConnect Markets before negotiating off-take terms.',
          'Confirm independent fire-assay or XRF purity certificates at regional Mineral Markets prior to valuation.',
        ],
      },
      {
        heading: 'Tanzania Mining & Investment Conference (TMIC) Investment Priorities',
        body: 'Key themes highlighted across recent Tanzania Mining & Investment Conference (TMIC) dialogues include: accelerating domestic mineral value addition (refining, smelting, and lapidary), de-risking critical and battery minerals (graphite, nickel, rare earths, lithium), expanding geoscientific data coverage via the Geological Survey of Tanzania (GST), and connecting verified local licence holders with institutional capital and compliant local-content service contractors.',
        callout:
          'Sector Notice: Statutory fees, royalty benchmarks, and licensing notices are subject to official Government Notices and circulars published by the Ministry of Minerals and Tume ya Madini (portal.madini.go.tz).',
      },
    ],
    checklist: [
      'Confirm latest circulars and licence notices directly on portal.madini.go.tz',
      'Benchmark local transactions against Tume ya Madini indicative mineral prices and LBMA/LME spot feeds',
      'Prepare verified geological, cadastre, and Local Content documentation ahead of institutional JV discussions',
      'Complete MineConnect One-Time Account Verification before publishing opportunities or technical services',
    ],
    source_authority: 'Ministry of Minerals & Tume ya Madini · TMIC Brief',
    read_time_minutes: 4,
    status: 'published',
    published_at: '2026-12-02T08:00:00Z',
    updated_at: '2026-12-02T08:00:00Z',
  },
]

/**
 * Fetches all published Knowledge Desk articles from Supabase (RLS public SELECT),
 * falling back cleanly to verified baseline seed briefs only if the table is not yet live.
 */
export async function fetchPublishedKnowledgeArticles(): Promise<{
  articles: KnowledgeArticleRecord[]
  source: 'database' | 'seed'
}> {
  if (!isSupabaseConfigured()) {
    return {
      articles: sortKnowledgeArticles([...SEED_KNOWLEDGE_ARTICLES]),
      source: 'seed',
    }
  }
  const supabase = getSupabaseClient()
  if (!supabase) {
    return {
      articles: sortKnowledgeArticles([...SEED_KNOWLEDGE_ARTICLES]),
      source: 'seed',
    }
  }

  const { data, error } = await supabase
    .from('knowledge_articles')
    .select('*')
    .eq('status', 'published')
    .order('published_at', { ascending: false, nullsFirst: false })
    .order('updated_at', { ascending: false })

  if (error) {
    if (isMissingTableError(error)) {
      return {
        articles: sortKnowledgeArticles([...SEED_KNOWLEDGE_ARTICLES]),
        source: 'seed',
      }
    }
    return {
      articles: sortKnowledgeArticles([...SEED_KNOWLEDGE_ARTICLES]),
      source: 'seed',
    }
  }

  const normalized = (data ?? [])
    .map((row) => normalizeArticleRow(row as unknown as Record<string, unknown>))
    .filter((a): a is KnowledgeArticleRecord => a !== null)

  if (normalized.length === 0) {
    return {
      articles: sortKnowledgeArticles([...SEED_KNOWLEDGE_ARTICLES]),
      source: 'seed',
    }
  }

  return {
    articles: sortKnowledgeArticles(normalized),
    source: 'database',
  }
}

export async function fetchPublishedKnowledgeArticleBySlug(
  slug: string,
): Promise<KnowledgeArticleRecord | null> {
  const cleanSlug = (slug || '').trim().toLowerCase()
  if (!cleanSlug) return null

  if (isSupabaseConfigured()) {
    const supabase = getSupabaseClient()
    if (supabase) {
      const { data, error } = await supabase
        .from('knowledge_articles')
        .select('*')
        .eq('slug', cleanSlug)
        .eq('status', 'published')
        .maybeSingle()

      if (!error && data) {
        return normalizeArticleRow(data as unknown as Record<string, unknown>)
      }
      if (!error && !data) {
        // Table exists & article not published/found in DB — fall back only if DB has 0 rows
        const { count } = await supabase
          .from('knowledge_articles')
          .select('id', { head: true, count: 'exact' })
        if ((count ?? 0) > 0) {
          return null
        }
      }
    }
  }

  return SEED_KNOWLEDGE_ARTICLES.find((a) => a.slug === cleanSlug) ?? null
}

/**
 * Admin-only: fetches all draft + published knowledge articles for governance.
 */
export async function fetchAdminKnowledgeArticles(): Promise<{
  articles: KnowledgeArticleRecord[]
  error?: string
}> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { articles: [], error: 'Admin authentication required.' }
  }
  const supabase = getSupabaseClient()
  if (!supabase) {
    return { articles: [], error: 'Database client unavailable.' }
  }

  const { data, error } = await supabase
    .from('knowledge_articles')
    .select('*')
    .order('updated_at', { ascending: false })

  if (error) {
    return {
      articles: [],
      error: isMissingTableError(error)
        ? 'Knowledge Desk migration (20261203000001) is still propagating in Supabase.'
        : error.message,
    }
  }

  const articles = (data ?? [])
    .map((row) => normalizeArticleRow(row as unknown as Record<string, unknown>))
    .filter((a): a is KnowledgeArticleRecord => a !== null)

  return { articles: sortKnowledgeArticles(articles) }
}

export interface SaveKnowledgeArticleInput {
  id?: string
  slug: string
  title: string
  pillar: KnowledgePillar
  subtopic_tag: string
  summary: string
  content_sections: KnowledgeContentSection[]
  checklist: string[]
  source_authority: string
  read_time_minutes: number
  status: KnowledgeArticleStatus
  published_at?: string | null
}

export async function adminSaveKnowledgeArticle(
  input: SaveKnowledgeArticleInput,
): Promise<{ article?: KnowledgeArticleRecord; error?: string }> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { error: 'Admin authentication required.' }
  }
  const supabase = getSupabaseClient()
  if (!supabase) {
    return { error: 'Database client unavailable.' }
  }

  const cleanTitle = input.title.trim()
  const cleanSlug = slugifyKnowledgeTitle(input.slug || cleanTitle)
  const cleanSummary = input.summary.trim()
  const cleanSubtopic =
    input.subtopic_tag.trim() || KNOWLEDGE_PILLARS[input.pillar].defaultSubtopic
  const cleanAuthority =
    input.source_authority.trim() ||
    KNOWLEDGE_PILLARS[input.pillar].defaultAuthority

  if (cleanTitle.length < 5) {
    return { error: 'Title must be at least 5 characters.' }
  }
  if (cleanSlug.length < 3) {
    return { error: 'URL slug must be at least 3 characters (letters, numbers, hyphens).' }
  }
  if (cleanSummary.length < 20) {
    return { error: 'Summary must be at least 20 characters.' }
  }

  const cleanSections = input.content_sections
    .map((sec) => ({
      heading: sec.heading.trim(),
      body: sec.body.trim(),
      ...(sec.steps && sec.steps.filter((s) => s.trim()).length > 0
        ? { steps: sec.steps.map((s) => s.trim()).filter(Boolean) }
        : {}),
      ...(sec.callout?.trim() ? { callout: sec.callout.trim() } : {}),
    }))
    .filter((sec) => sec.heading.length > 0 || sec.body.length > 0)

  if (cleanSections.length === 0) {
    return { error: 'Add at least one content section before saving.' }
  }

  const cleanChecklist = input.checklist
    .map((item) => item.trim())
    .filter(Boolean)
  const readTime = Math.min(60, Math.max(1, Math.round(Number(input.read_time_minutes) || 5)))

  const resolvedPublishedAt =
    input.published_at && Number.isFinite(Date.parse(input.published_at))
      ? new Date(input.published_at).toISOString()
      : input.status === 'published'
        ? new Date().toISOString()
        : null

  const payload = {
    slug: cleanSlug,
    title: cleanTitle,
    pillar: input.pillar,
    subtopic_tag: cleanSubtopic,
    summary: cleanSummary,
    content_sections: cleanSections as unknown as Json,
    checklist: cleanChecklist,
    source_authority: cleanAuthority,
    read_time_minutes: readTime,
    status: input.status,
    published_at: resolvedPublishedAt,
    updated_at: new Date().toISOString(),
  }

  if (input.id) {
    const { data, error } = await supabase
      .from('knowledge_articles')
      .update(payload)
      .eq('id', input.id)
      .select('*')
      .single()

    if (error || !data) {
      return { error: error?.message || 'Unable to update knowledge article.' }
    }
    const normalized = normalizeArticleRow(data as unknown as Record<string, unknown>)
    notifyKnowledgeUpdated()
    return { article: normalized ?? undefined }
  }

  const { data, error } = await supabase
    .from('knowledge_articles')
    .insert(payload)
    .select('*')
    .single()

  if (error || !data) {
    return { error: error?.message || 'Unable to create knowledge article.' }
  }
  const normalized = normalizeArticleRow(data as unknown as Record<string, unknown>)
  notifyKnowledgeUpdated()
  return { article: normalized ?? undefined }
}

export async function adminToggleKnowledgeArticleStatus(
  id: string,
  nextStatus: KnowledgeArticleStatus,
  existingPublishedAt?: string | null,
): Promise<{ article?: KnowledgeArticleRecord; error?: string }> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { error: 'Admin authentication required.' }
  }
  const supabase = getSupabaseClient()
  if (!supabase) {
    return { error: 'Database client unavailable.' }
  }

  const { data, error } = await supabase
    .from('knowledge_articles')
    .update({
      status: nextStatus,
      published_at:
        nextStatus === 'published'
          ? existingPublishedAt || new Date().toISOString()
          : existingPublishedAt ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select('*')
    .single()

  if (error || !data) {
    return { error: error?.message || 'Unable to update publication status.' }
  }
  const normalized = normalizeArticleRow(data as unknown as Record<string, unknown>)
  notifyKnowledgeUpdated()
  return { article: normalized ?? undefined }
}

export async function adminDeleteKnowledgeArticle(
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { ok: false, error: 'Admin authentication required.' }
  }
  const supabase = getSupabaseClient()
  if (!supabase) {
    return { ok: false, error: 'Database client unavailable.' }
  }

  const { error } = await supabase
    .from('knowledge_articles')
    .delete()
    .eq('id', id)

  if (error) {
    return { ok: false, error: error.message }
  }
  notifyKnowledgeUpdated()
  return { ok: true }
}

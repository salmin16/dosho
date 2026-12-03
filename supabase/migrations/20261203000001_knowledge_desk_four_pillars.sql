-- ============================================================================
-- MineConnect: Four-Pillar Mining Knowledge, Licensing, Education & News Desk
-- Supabase project: iapqpsxodlhvhdfsftqi
--
-- Security & Data Architecture:
-- 1. `public.knowledge_articles` stores evergreen guides, directories, and
--    dated Sector News & Notices across 4 explicit pillars:
--      - 'madini_licensing'  (Madini Portal & Licensing)
--      - 'compliance_trade'  (Compliance & Mineral Trade)
--      - 'mining_education'  (Mining Education & Careers)
--      - 'sector_news'       (Sector News & Notices)
-- 2. Strict RLS:
--      - Public (`anon`, `authenticated`) `SELECT` ONLY for `status = 'published'`.
--      - Full `SELECT / INSERT / UPDATE / DELETE` restricted to verified Admins
--        via `public.is_admin()`.
-- 3. Idempotent seed (`ON CONFLICT (slug) DO NOTHING`) of 7 verified initial
--    briefs across all four pillars with statutory advisory disclaimers.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.knowledge_articles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE
    CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND char_length(slug) BETWEEN 3 AND 140),
  title TEXT NOT NULL CHECK (char_length(trim(title)) BETWEEN 5 AND 220),
  pillar TEXT NOT NULL
    CHECK (pillar IN ('madini_licensing', 'compliance_trade', 'mining_education', 'sector_news')),
  subtopic_tag TEXT NOT NULL CHECK (char_length(trim(subtopic_tag)) BETWEEN 2 AND 80),
  summary TEXT NOT NULL CHECK (char_length(trim(summary)) BETWEEN 20 AND 600),
  content_sections JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(content_sections) = 'array'),
  checklist TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  source_authority TEXT NOT NULL CHECK (char_length(trim(source_authority)) BETWEEN 2 AND 160),
  read_time_minutes INTEGER NOT NULL DEFAULT 5 CHECK (read_time_minutes BETWEEN 1 AND 60),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_knowledge_articles_published_pillar
  ON public.knowledge_articles (status, pillar, published_at DESC NULLS LAST, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_knowledge_articles_slug
  ON public.knowledge_articles (slug);

CREATE OR REPLACE FUNCTION public.trg_knowledge_articles_timestamps()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.slug := lower(trim(NEW.slug));
  NEW.updated_at := NOW();
  IF NEW.status = 'published' AND NEW.published_at IS NULL THEN
    NEW.published_at := NOW();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_knowledge_articles_set_timestamps ON public.knowledge_articles;
CREATE TRIGGER trg_knowledge_articles_set_timestamps
  BEFORE INSERT OR UPDATE ON public.knowledge_articles
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_knowledge_articles_timestamps();

-- Strict Row Level Security
ALTER TABLE public.knowledge_articles ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.knowledge_articles TO anon, authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON public.knowledge_articles TO authenticated, service_role;

DO $$
DECLARE
  pol RECORD;
BEGIN
  FOR pol IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'knowledge_articles'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I;', pol.policyname, pol.schemaname, pol.tablename);
  END LOOP;
END;
$$;

CREATE POLICY "knowledge_articles_public_select_published"
  ON public.knowledge_articles
  FOR SELECT
  TO anon, authenticated
  USING (status = 'published' OR (SELECT public.is_admin()));

CREATE POLICY "knowledge_articles_admin_insert"
  ON public.knowledge_articles
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT public.is_admin()));

CREATE POLICY "knowledge_articles_admin_update"
  ON public.knowledge_articles
  FOR UPDATE
  TO authenticated
  USING ((SELECT public.is_admin()))
  WITH CHECK ((SELECT public.is_admin()));

CREATE POLICY "knowledge_articles_admin_delete"
  ON public.knowledge_articles
  FOR DELETE
  TO authenticated
  USING ((SELECT public.is_admin()));

-- ============================================================================
-- Seed 7 Verified Four-Pillar Published Briefs (Idempotent)
-- ============================================================================

INSERT INTO public.knowledge_articles (
  slug,
  title,
  pillar,
  subtopic_tag,
  summary,
  content_sections,
  checklist,
  source_authority,
  read_time_minutes,
  status,
  published_at,
  updated_at
)
VALUES
(
  'registering-lodging-applications-madini-cadastre-portal',
  'Registering & Lodging Applications on the Tanzania Mining Cadastre (portal.madini.go.tz)',
  'madini_licensing',
  'Online Cadastre Guide',
  'Step-by-step operational guide to setting up a Mining Commission cadastre account, verifying open grid blocks, paying via GePG control numbers, preserving first-in-time priority, and avoiding arrears or late-renewal penalties.',
  '[
    {
      "heading": "1. Creating & Activating Your Cadastre Account",
      "body": "All mineral right applications, renewals, transfers, and annual rent filings in mainland Tanzania are administered through the Mining Commission Online Mining Cadastre Portal (portal.madini.go.tz). Applicants must register either as an Individual (Tanzanian citizen with NIDA) or as a Corporate Entity (BRELA Certificate of Incorporation, Memorandum & Articles, TIN, and authorized director credentials).",
      "steps": [
        "Navigate to portal.madini.go.tz and select Applicant Registration (Individual or Company).",
        "Enter exact legal identity details matching your NIDA or BRELA incorporation certificate and TRA TIN.",
        "Upload certified identification and corporate authorization letters where prompted, then confirm your account via the registered email/SMS OTP.",
        "Confirm your Resident Mines Office (RMO) jurisdiction so correspondence and site verification notices route to the correct region."
      ]
    },
    {
      "heading": "2. Verifying Open Coordinates on the Public Cadastre Map",
      "body": "Before preparing an application fee payment, inspect the Tanzania Mining Cadastre Map Portal to confirm that your target graticule cells are free of overlapping active licences, pending applications, national parks, forest reserves, or restricted buffer zones. Tanzania applies a strict first-in-time priority rule: the earliest complete application lodged over an open block holds priority.",
      "steps": [
        "Open the Mining Commission public cadastre map and enter your WGS84 / Arc 1960 corner coordinates.",
        "Check for overlaps with existing PML, PL, ML, SML, or reserved areas and verify surface-land status.",
        "Record exact corner coordinates (degrees/minutes/seconds or decimal degrees per portal format) and compute total area in hectares or square kilometres."
      ]
    },
    {
      "heading": "3. GePG Control Numbers, Priority & Avoiding Arrears",
      "body": "Once your digital application form and attachments are submitted on portal.madini.go.tz, the system generates a Government e-Payment Gateway (GePG) control number. Applications are only queued for priority processing upon confirmed payment. Active holders must monitor annual rent invoices and renewal windows closely to prevent default notices, late-payment surcharges, or licence cancellation.",
      "steps": [
        "Generate the GePG control number inside the portal and settle payment via commercial bank or approved mobile money channels before the control number expires.",
        "Retain the official GePG receipt and verify that the portal status updates from Pending Payment to Lodged / Under Review.",
        "Track statutory annual rent deadlines and submit renewal applications well ahead of the Mining Act window (at least 3 months before expiry for PML and at least 6 months for ML/SML)."
      ],
      "callout": "Advisory Notice: Statutory application fees, annual rent rates, and portal workflows are governed by official Government Notices and Mining Commission directives. Always confirm current schedules directly on portal.madini.go.tz prior to lodging or remitting funds."
    }
  ]'::jsonb,
  ARRAY[
    'Active portal.madini.go.tz account matching NIDA (individual) or BRELA + TIN (company)',
    'Verified open block coordinates checked against the public Mining Cadastre Map',
    'Complete technical work programme, financial capability proof, and Integrity Pledge',
    'GePG control-number payment settled within validity window to lock first-in-time priority',
    'Calendar reminders for annual rent and statutory renewal windows (3 months PML / 6 months ML & SML)'
  ],
  'Tume ya Madini (Tanzania Mining Commission)',
  6,
  'published',
  '2026-11-28T09:00:00Z',
  '2026-12-01T09:00:00Z'
),
(
  'comparing-tanzanian-mineral-rights-mining-act-cap-123',
  'Comparing Tanzanian Mineral Rights under the Mining Act, Cap. 123',
  'madini_licensing',
  'Mineral Rights Framework',
  'Clear breakdown of Tanzania''s statutory mineral right classes—PML, PL, ML, SML, Processing/Refining/Smelting, and Dealer/Broker licences—covering eligibility, tenure, renewal notice periods, and operational scope.',
  '[
    {
      "heading": "Primary Mining Licence (PML) — Small-Scale Citizen Operations",
      "body": "Primary Mining Licences are reserved exclusively for Tanzanian citizens or corporate bodies/partnerships wholly owned and controlled by Tanzanian citizens. PMLs cover small-scale prospecting and mining operations with a statutory tenure of up to 7 years, renewable upon compliance with work, safety, and rent obligations. Renewal applications must be lodged at least 3 months before the expiry date.",
      "steps": [
        "Eligibility: Tanzanian citizen(s), cooperatives, or citizen-owned companies registered in Tanzania.",
        "Tenure & Renewal: Valid for up to 7 years; submit renewal application at least 3 months before expiry via portal.madini.go.tz.",
        "Technical Partnerships: Foreign or local technical partners may support PML holders via compliant technical assistance, service contracts, or joint-venture structures approved in line with the Mining Act."
      ]
    },
    {
      "heading": "Prospecting Licence (PL) — Systematic Exploration",
      "body": "A Prospecting Licence grants exclusive rights to explore for specified mineral groups (metallic, gemstones, industrial, building, or energy minerals) over defined graticular blocks. PL holders must execute approved exploration expenditure commitments, submit quarterly geological progress reports to the Mining Commission, and relinquish statutory portions at renewal intervals.",
      "steps": [
        "Initial tenure varies by mineral category (typically up to 4 years for metallic minerals, with statutory renewal periods and relinquishment rules).",
        "Requires verified technical competence, a phased exploration work programme, and proof of financial resources.",
        "Does not authorize commercial mining sales without conversion to an ML/SML or specific bulk-sampling authorization."
      ]
    },
    {
      "heading": "Mining Licence (ML) & Special Mining Licence (SML)",
      "body": "Medium-scale operations (Mining Licence — ML) and large-scale capital-intensive developments (Special Mining Licence — SML) require a completed feasibility study, NEMC Environmental Impact Assessment (EIA) certificate, Local Content Plan, Corporate Social Responsibility (CSR) plan, and compensation/relocation compliance. Renewal applications for ML and SML must be submitted at least 6 months prior to expiry.",
      "steps": [
        "Mining Licence (ML): Medium-scale commercial mining (typically up to 10 years, renewable); requires feasibility report and NEMC EIA.",
        "Special Mining Licence (SML): Large-scale commercial developments (granted for the estimated life of mine or statutory term, subject to Cabinet/Ministerial approval and Government free-carried interest provisions under Section 10).",
        "Renewal Window: Lodge complete renewal dossiers at least 6 months before licence expiration."
      ]
    },
    {
      "heading": "Processing, Refining, Smelting & Mineral Trading Licences",
      "body": "Downstream value addition and mineral trading are licensed separately from extraction under Cap. 123. Operators running cyanidation/elution plants, crushers, refineries, or smelters require a Processing, Refining, or Smelting Licence. Commercial mineral buyers require either a Mineral Dealer Licence (eligible to buy, process, and export via official centres) or a Broker Licence (limited to buying from miners and selling exclusively to licensed Dealers inside Tanzania).",
      "callout": "Advisory Notice: Exact capital thresholds, tenure durations, relinquishment rules, and statutory fees are subject to amendments in the Mining Act (Cap. 123) and subsequent Government Notices. Confirm current terms on portal.madini.go.tz before structuring transactions."
    }
  ]'::jsonb,
  ARRAY[
    'Confirm citizenship/ownership eligibility (PML strictly reserved for Tanzanian citizens/entities)',
    'Match project capital scale and resource stage to PL, PML, ML, or SML requirements',
    'Observe mandatory renewal lead times (3 months minimum for PML; 6 months minimum for ML/SML)',
    'Obtain separate Processing, Refining, or Smelting Licences for standalone beneficiation plants',
    'Verify Dealer vs Broker authority before contracting any mineral off-take or purchase'
  ],
  'Mining Act (Cap. 123) & Tume ya Madini',
  7,
  'published',
  '2026-11-27T09:00:00Z',
  '2026-12-01T09:00:00Z'
),
(
  'statutory-royalties-local-content-integrity-nemc-csr',
  'Statutory Royalties (Section 87), Local Content, Integrity Pledge, NEMC & CSR Compliance',
  'compliance_trade',
  'Fiscal & Regulatory Compliance',
  'Operational overview of Section 87 mineral royalty benchmarks, inspection/clearance fees, TRA tax clearance, Local Content Plans, Integrity Pledge obligations, NEMC EIA certification, and Local Government Authority CSR plans.',
  '[
    {
      "heading": "1. Statutory Royalty Rates (Mining Act Section 87) & Inspection Fee",
      "body": "Under Section 87 of the Mining Act (Cap. 123), mineral rights holders and authorized dealers pay ad valorem royalties calculated on gross value at the point of valuation/export, alongside a statutory 1% inspection and clearance fee where applicable. Concessional rates apply to encourage domestic refining and beneficiation.",
      "steps": [
        "6% royalty: Gold (non-refinery export), metallic minerals (copper, silver, platinum group), and rough gemstones & diamonds.",
        "5% royalty: Uranium minerals.",
        "4% royalty: Gold sold to approved domestic mineral refineries inside Tanzania (supporting value addition).",
        "3% royalty: Industrial minerals (salt, limestone, graphite, gypsum, kaolin) and building minerals.",
        "1% inspection / clearance fee: Assessed on gross value of minerals cleared for export or domestic transfer where applicable."
      ]
    },
    {
      "heading": "2. Local Content Plans & Tanzanian Participation",
      "body": "The Mining (Local Content) Regulations require mineral right holders, contractors, and subcontractors to submit annual and five-year Local Content Plans to the Mining Commission prioritizing indigenous Tanzanian companies for goods, drilling, assaying, engineering, insurance, legal, and banking services.",
      "steps": [
        "Prioritize indigenous Tanzanian firms in procurement tenders and submit quarterly procurement & employment reports.",
        "Maintain local banking accounts with Tanzanian financial institutions and insure mining risks through locally registered insurers.",
        "Implement structured training, technology transfer, and succession plans for Tanzanian technical personnel."
      ]
    },
    {
      "heading": "3. Integrity Pledge, NEMC EIA, TRA Clearance & LGA CSR Plans",
      "body": "Good standing requires parallel compliance across four statutory pillars beyond the Mining Commission itself: anti-corruption governance, environmental protection, fiscal clearance, and host-community development.",
      "steps": [
        "Integrity Pledge: Executed by every mineral right holder and contractor committing to transparent, corruption-free operations.",
        "NEMC Environmental Impact Assessment (EIA): Mandatory Environmental Certificate from the National Environment Management Council prior to commercial extraction or processing plant commissioning.",
        "TRA Tax Clearance: Current TIN, corporate/withholding tax compliance, and valid Tax Clearance Certificate for licence renewals and exports.",
        "Corporate Social Responsibility (CSR) Plan: Prepared annually in joint consultation with the host Local Government Authority (District/Municipal Council) and submitted for approval."
      ],
      "callout": "Advisory Notice: Royalty percentages, refinery concessions, service levies, and inspection fees are subject to Finance Act amendments and official Government Notices. Always verify active statutory rates with Tume ya Madini (portal.madini.go.tz) and TRA before commercial settlement."
    }
  ]'::jsonb,
  ARRAY[
    'Budget statutory Section 87 royalties (6% gold/metallic/rough gems, 5% uranium, 4% domestic refinery gold, 3% industrial/building) + 1% inspection fee',
    'Maintain valid TRA TIN and current Tax Clearance Certificate',
    'File approved Local Content Plan and quarterly procurement/employment returns',
    'Execute and keep current the statutory Integrity Pledge',
    'Hold an active NEMC EIA Certificate / Environmental Management Plan',
    'Submit an LGA-agreed annual Corporate Social Responsibility (CSR) Plan'
  ],
  'Mining Act Cap. 123 · Tume ya Madini · NEMC · TRA',
  7,
  'published',
  '2026-11-26T09:00:00Z',
  '2026-12-01T09:00:00Z'
),
(
  'mineral-gem-houses-valuation-gold-set-aside-export',
  'Mineral & Gem Houses (Auction Centres), Valuation, Gold Set-Aside & Export Permits',
  'compliance_trade',
  'Mineral Trade & Export',
  'Practical workflow for trading minerals lawfully through Tanzania''s Mineral and Gem Houses (Masoko ya Madini), obtaining valuation & identification certificates, meeting domestic gold set-aside rules, and clearing export permits.',
  '[
    {
      "heading": "1. Mandatory Trading Through Masoko ya Madini & Buying Centres",
      "body": "To guarantee transparent pricing, accurate weighing, and lawful royalty collection, all primary miners, brokers, and dealers must trade minerals through officially established Mineral Markets (Masoko ya Madini), Mineral Buying Centres, or designated Gem Houses supervised by the Mining Commission.",
      "steps": [
        "Present valid mineral right (PML/ML/SML) or Broker/Dealer licence credentials upon entry to the Mineral Market.",
        "Have lots weighed, assayed/sorted, and valued by authorized Resident Mines Office (RMO) and Government Mineral Valuers.",
        "Issue and retain the official Mineral Identification / Valuation Certificate before any transfer of title."
      ]
    },
    {
      "heading": "2. Domestic Gold Set-Aside & Refinery Allocation Rules",
      "body": "Under Tanzania''s domestic gold reserve and value-addition directives (including Bank of Tanzania domestic gold purchase frameworks and domestic refinery initiatives), gold producers and licensed dealers must comply with prevailing statutory allocation/set-aside percentages before clearing remaining bullion for export.",
      "steps": [
        "Confirm current Bank of Tanzania (BoT) / Mining Commission domestic gold set-aside percentages with your regional Resident Mines Officer.",
        "Deliver allocated gold portions to approved domestic refineries or designated BoT buying desks to qualify for applicable concessional royalty treatment (e.g. 4% domestic refinery benchmark).",
        "Obtain official settlement receipts evidencing compliance before lodging export permit requests."
      ]
    },
    {
      "heading": "3. Clearing Export Permits Through Tume ya Madini",
      "body": "No raw, semi-processed, or refined minerals may exit Tanzania without an official Export Permit issued by the Mining Commission and cleared through Tanzania Revenue Authority (TRA) Customs.",
      "steps": [
        "Submit the valuation certificate, GePG royalty and 1% inspection fee payment receipts, and domestic set-aside proof via portal.madini.go.tz.",
        "Complete physical sealing of the consignment in the presence of Mining Commission and Customs officers.",
        "Accompany the sealed shipment with the signed Export Permit, packing list, invoice, and Certificate of Origin (plus Kimberley Process certification for rough diamonds)."
      ],
      "callout": "Advisory Notice: Domestic gold set-aside quotas, valuation procedures, and export clearance rules are updated periodically via Mining Commission circulars and Government Notices. Confirm current directives with your Resident Mines Office and portal.madini.go.tz."
    }
  ]'::jsonb,
  ARRAY[
    'Conduct all mineral trades inside official Masoko ya Madini, Buying Centres, or Gem Houses',
    'Obtain official weighing, assay, and Mineral Valuation / Identification Certificate',
    'Verify and fulfill active Bank of Tanzania / domestic gold set-aside obligations',
    'Settle GePG royalty and 1% inspection/clearance fee receipts prior to export filing',
    'Secure Tume ya Madini Export Permit and physical customs sealing before dispatch'
  ],
  'Tume ya Madini & Regional Mineral Markets (Masoko ya Madini)',
  6,
  'published',
  '2026-11-25T09:00:00Z',
  '2026-12-01T09:00:00Z'
),
(
  'pre-deal-cadastre-due-diligence-checklist-jv-offtake',
  'Pre-Deal Cadastre Due Diligence Checklist Before Signing a JV or Off-Take Agreement',
  'compliance_trade',
  'Transaction Due Diligence',
  'Essential verification protocol for investors, JV desks, and off-takers evaluating Tanzanian tenements—covering live cadastre confirmation, holder standing, expiry windows, surface-right consent, and encumbrances.',
  '[
    {
      "heading": "1. Verify Licence Number & Holder Standing on portal.madini.go.tz",
      "body": "Never rely solely on scanned PDF copies of licence certificates during JV, farm-in, acquisition, or off-take negotiations. Independently cross-check the exact licence code (PML, PL, ML, or SML) against the Mining Commission Online Cadastre and request an official Search Certificate from the Mining Commission.",
      "steps": [
        "Confirm the legal name of the registered holder matches the counterparty''s BRELA Certificate of Incorporation or NIDA identity.",
        "Verify current status is Active (not Suspended, Expired, Defaulted, or Cancelled) and confirm exact granted area coordinates.",
        "Check whether any competing application or partial relinquishment affects the mineralized target zone."
      ]
    },
    {
      "heading": "2. Audit Expiry Windows, Rent Arrears & Encumbrances",
      "body": "A tenement nearing expiration without a timely renewal filing or carrying unpaid annual rent arrears creates immediate title risk. Equally, third-party caveats, mortgages, or prior unapproved option agreements can block Mining Commission consent to assign or form a joint venture.",
      "steps": [
        "Inspect grant and expiry dates against mandatory renewal lead times (3 months for PML; 6 months for ML/SML).",
        "Request official GePG annual rent payment history and TRA tax clearance confirming zero arrears.",
        "Verify via Mining Commission registry search that no registered charge, caveat, dispute, or prior transfer encumbers the tenement."
      ]
    },
    {
      "heading": "3. Confirm Surface-Right Consent, NEMC Status & Ministerial Approvals",
      "body": "Mineral rights under Cap. 123 are separate from surface land occupancy rights. Before committing drilling or development capital, confirm lawful landowner access agreements, village council minutes, NEMC EIA standing, and whether Mining Commission / Ministerial consent is required for the proposed transfer or change of control.",
      "callout": "Advisory Notice: MineConnect verifies counterparty account identity once under our Verify-Once model, but independent legal, geological, and Mining Commission cadastre due diligence remains essential before executing binding agreements or releasing capital."
    }
  ]'::jsonb,
  ARRAY[
    'Cross-check licence number and coordinates directly on portal.madini.go.tz and obtain an official Search Certificate',
    'Verify registered holder identity against BRELA directors/shareholders or NIDA records',
    'Confirm Active status, remaining tenure, and compliance with 3-month (PML) / 6-month (ML/SML) renewal windows',
    'Inspect GePG annual rent receipts and confirm zero statutory arrears or registered encumbrances',
    'Verify surface-land access consent, NEMC EIA standing, and required Mining Commission transfer consents'
  ],
  'MineConnect Compliance Desk & Tume ya Madini Cadastre',
  5,
  'published',
  '2026-11-24T09:00:00Z',
  '2026-12-01T09:00:00Z'
),
(
  'accredited-mining-geoscience-education-tanzania',
  'Accredited Mining & Geoscience Education in Tanzania',
  'mining_education',
  'Universities, Institutes & Careers',
  'Structured directory of Tanzania''s premier mining engineering, metallurgy, and geoscience training pathways—featuring UDSM School of Mines and Geosciences (SoMG), MRI Dodoma, VETA mining trades, and ERB/TGS professional registration.',
  '[
    {
      "heading": "1. University of Dar es Salaam — School of Mines and Geosciences (SoMG)",
      "body": "The University of Dar es Salaam''s School of Mines and Geosciences (SoMG) is Tanzania''s flagship university centre for higher education, research, and consultancy in earth sciences and mineral resource engineering. SoMG offers five accredited 4-year undergraduate Bachelor of Science programmes alongside postgraduate MSc and PhD pathways:",
      "steps": [
        "BSc in Mining Engineering (4 years) — surface & underground mine design, rock mechanics, drilling & blasting, mine ventilation, and mineral economics.",
        "BSc in Metallurgy and Mineral Processing Engineering (4 years) — comminution, flotation, hydrometallurgy, pyrometallurgy, plant design, and tailings engineering.",
        "BSc in Geology (4 years) — regional & structural geology, mineralogy, petrology, stratigraphy, and mineral exploration mapping.",
        "BSc in Engineering Geology (4 years) — geotechnical site investigation, slope stability, hydrogeology, and mine infrastructure foundations.",
        "BSc in Geology and Geothermal Resources (4 years) — geothermal exploration, rift-basin geology, geochemistry, and renewable subsurface energy."
      ]
    },
    {
      "heading": "2. Mineral Resources Institute (MRI) — Dodoma",
      "body": "Operating under the Ministry of Minerals in Dodoma (with practical field training links across Tanzania''s mineral corridors), the Mineral Resources Institute (MRI) trains operational technicians and diploma specialists essential to active mine sites, assay laboratories, and regional mineral markets.",
      "steps": [
        "Certificate & Diploma tracks in Exploration and Mining Geology, Mining Engineering, Mineral Processing Engineering, and Environmental Engineering in Mining.",
        "Specialized practical training in gemology, lapidary, mine surveying, and petroleum/geoscience laboratory operations."
      ]
    },
    {
      "heading": "3. VETA Mining Trades & Artisanal Skills Centres",
      "body": "The Vocational Education and Training Authority (VETA) and regional Centres of Excellence in key mining zones (including Shinyanga, Geita, Mara, and Dodoma) deliver hands-on vocational certification for heavy plant operators, blasters, drill rig assistants, mine electricians, welders, and occupational safety technicians."
    },
    {
      "heading": "4. Professional Registration Pathways (ERB & TGS)",
      "body": "Graduates entering commercial mining projects, consulting, or regulatory reporting should pursue formal statutory and professional accreditation to sign off technical designs and geological reports.",
      "steps": [
        "Engineers Registration Board (ERB): Mandatory statutory registration for Graduate, Professional, and Consulting Mining & Mineral Processing Engineers practising in Tanzania.",
        "Tanzania Geological Society (TGS): National professional body advancing geoscience standards, continuing professional development (CPD), and ethical exploration practice."
      ],
      "callout": "Advisory Notice: Programme entry requirements, TCU/NACTVET accreditation updates, and intake calendars are governed by the respective institutions. Verify current prospectuses directly with UDSM SoMG, MRI Dodoma, VETA, ERB, and TGS."
    }
  ]'::jsonb,
  ARRAY[
    'Explore UDSM School of Mines and Geosciences (SoMG) 4-year BSc degrees in Mining Engineering, Metallurgy, Geology, Engineering Geology, and Geothermal Resources',
    'Review technician diplomas and certificates at Mineral Resources Institute (MRI) Dodoma',
    'Check VETA vocational certifications for mine safety, drilling, heavy equipment, and electrical trades',
    'Register with the Engineers Registration Board (ERB) upon graduation for statutory engineering practice',
    'Join the Tanzania Geological Society (TGS) for geoscience networking, CPD, and field ethics'
  ],
  'UDSM SoMG · MRI Dodoma · VETA · ERB · TGS',
  6,
  'published',
  '2026-11-23T09:00:00Z',
  '2026-12-01T09:00:00Z'
),
(
  'tume-ya-madini-licensing-guidance-small-scale-mining-brief',
  'Tume ya Madini Licensing Guidance & Small-Scale Mining Investment Brief',
  'sector_news',
  'Commission Notice & Sector Brief',
  'Dated sector briefing highlighting Mining Commission online licensing guidance for small- and medium-scale operators, indicative mineral pricing reference discipline, and key investment priorities spotlighted at the Tanzania Mining & Investment Conference (TMIC).',
  '[
    {
      "heading": "Mining Commission Digital Licensing & Compliance Emphasis",
      "body": "Tume ya Madini continues to emphasize end-to-end digital compliance through portal.madini.go.tz—encouraging Primary Mining Licence (PML) holders, cooperatives, and medium-scale developers to keep annual rent accounts current, file timely quarterly production returns, and utilize official Regional Mineral Markets (Masoko ya Madini) for all bullion and gemstone transactions."
    },
    {
      "heading": "Indicative Mineral Pricing & Transparent Off-Take Benchmarks",
      "body": "Transparent pricing remains central to small-scale mining bankability. Operators and buyers should benchmark local transactions against official Tume ya Madini indicative prices alongside international LBMA/LME spot references, factoring in assay purity, statutory Section 87 royalties, domestic refinery incentives, and refining/logistics spreads.",
      "steps": [
        "Cross-check daily gold, copper, and industrial mineral reference prices on MineConnect Markets before negotiating off-take terms.",
        "Confirm independent fire-assay or XRF purity certificates at regional Mineral Markets prior to valuation."
      ]
    },
    {
      "heading": "Tanzania Mining & Investment Conference (TMIC) Investment Priorities",
      "body": "Key themes highlighted across recent Tanzania Mining & Investment Conference (TMIC) dialogues include: accelerating domestic mineral value addition (refining, smelting, and lapidary), de-risking critical and battery minerals (graphite, nickel, rare earths, lithium), expanding geoscientific data coverage via the Geological Survey of Tanzania (GST), and connecting verified local licence holders with institutional capital and compliant local-content service contractors.",
      "callout": "Sector Notice: Statutory fees, royalty benchmarks, and licensing notices are subject to official Government Notices and circulars published by the Ministry of Minerals and Tume ya Madini (portal.madini.go.tz)."
    }
  ]'::jsonb,
  ARRAY[
    'Confirm latest circulars and licence notices directly on portal.madini.go.tz',
    'Benchmark local transactions against Tume ya Madini indicative mineral prices and LBMA/LME spot feeds',
    'Prepare verified geological, cadastre, and Local Content documentation ahead of institutional JV discussions',
    'Complete MineConnect One-Time Account Verification before publishing opportunities or technical services'
  ],
  'Ministry of Minerals & Tume ya Madini · TMIC Brief',
  4,
  'published',
  '2026-12-02T08:00:00Z',
  '2026-12-02T08:00:00Z'
)
ON CONFLICT (slug) DO NOTHING;

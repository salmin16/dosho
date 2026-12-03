-- ============================================================================
-- MineConnect: Multi-Language Freeform Knowledge Desk & Media Storage RLS
-- Supabase project: iapqpsxodlhvhdfsftqi
--
-- Upgrades `public.knowledge_articles` from 20261203000001 to support:
-- 1. Freeform rich Markdown `body_content`, optional `cover_image_url`,
--    downloadable `attachments` jsonb, and multi-language `translations` jsonb
--    (keyed by locale code e.g. 'sw', 'es').
-- 2. Flexible optional metadata (`summary`, `subtopic_tag`, `source_authority`,
--    `checklist`) so Admins can publish short circulars or full guides freely.
-- 3. Dedicated `knowledge-media` public-read storage bucket with strict
--    Admin-only INSERT / UPDATE / DELETE RLS (blocking SVG/HTML/executables).
-- 4. Bilingual (`EN` + `SW`) freeform content backfill for all 7 seed briefs
--    without overwriting any subsequent Admin edits.
-- ============================================================================

-- 1. Extend `public.knowledge_articles` schema & relax optional metadata constraints
DO $$
DECLARE
  con RECORD;
BEGIN
  IF to_regclass('public.knowledge_articles') IS NOT NULL THEN
    ALTER TABLE public.knowledge_articles
      ADD COLUMN IF NOT EXISTS body_content TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS cover_image_url TEXT,
      ADD COLUMN IF NOT EXISTS attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS translations JSONB NOT NULL DEFAULT '{}'::jsonb;

    -- Allow optional summary, subtopic_tag, and source_authority for short notices
    ALTER TABLE public.knowledge_articles
      ALTER COLUMN subtopic_tag SET DEFAULT '',
      ALTER COLUMN subtopic_tag DROP NOT NULL,
      ALTER COLUMN summary SET DEFAULT '',
      ALTER COLUMN summary DROP NOT NULL,
      ALTER COLUMN source_authority SET DEFAULT '',
      ALTER COLUMN source_authority DROP NOT NULL;

    -- Drop overly strict min-length checks on optional metadata columns if present
    FOR con IN
      SELECT c.conname
      FROM pg_constraint c
      WHERE c.conrelid = 'public.knowledge_articles'::regclass
        AND c.contype = 'c'
        AND (
          pg_get_constraintdef(c.oid) ~* 'subtopic_tag'
          OR pg_get_constraintdef(c.oid) ~* '\msummary\M'
          OR pg_get_constraintdef(c.oid) ~* 'source_authority'
        )
    LOOP
      EXECUTE format('ALTER TABLE public.knowledge_articles DROP CONSTRAINT IF EXISTS %I;', con.conname);
    END LOOP;

    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.knowledge_articles'::regclass
        AND conname = 'chk_knowledge_cover_image_url_safe'
    ) THEN
      ALTER TABLE public.knowledge_articles
        ADD CONSTRAINT chk_knowledge_cover_image_url_safe
        CHECK (
          cover_image_url IS NULL
          OR (char_length(cover_image_url) <= 1000 AND cover_image_url ~* '^https?://')
        );
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.knowledge_articles'::regclass
        AND conname = 'chk_knowledge_attachments_array'
    ) THEN
      ALTER TABLE public.knowledge_articles
        ADD CONSTRAINT chk_knowledge_attachments_array
        CHECK (jsonb_typeof(attachments) = 'array');
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.knowledge_articles'::regclass
        AND conname = 'chk_knowledge_translations_object'
    ) THEN
      ALTER TABLE public.knowledge_articles
        ADD CONSTRAINT chk_knowledge_translations_object
        CHECK (jsonb_typeof(translations) = 'object');
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.knowledge_articles'::regclass
        AND conname = 'chk_knowledge_optional_lengths'
    ) THEN
      ALTER TABLE public.knowledge_articles
        ADD CONSTRAINT chk_knowledge_optional_lengths
        CHECK (
          char_length(coalesce(subtopic_tag, '')) <= 120
          AND char_length(coalesce(summary, '')) <= 1000
          AND char_length(coalesce(source_authority, '')) <= 200
        );
    END IF;
  END IF;
END;
$$;

-- 2. Dedicated `knowledge-media` Storage Bucket & Strict Admin-Only Write RLS
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'buckets'
  ) THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'knowledge-media',
      'knowledge-media',
      TRUE,
      15728640,
      ARRAY[
        'image/jpeg',
        'image/png',
        'image/webp',
        'application/pdf',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      ]
    )
    ON CONFLICT (id) DO UPDATE
      SET public = TRUE,
          file_size_limit = 15728640,
          allowed_mime_types = ARRAY[
            'image/jpeg',
            'image/png',
            'image/webp',
            'application/pdf',
            'application/msword',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/vnd.ms-excel',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          ];
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN NULL;
END;
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'objects'
  ) THEN
    DROP POLICY IF EXISTS "knowledge_media_public_select" ON storage.objects;
    CREATE POLICY "knowledge_media_public_select"
      ON storage.objects
      FOR SELECT
      TO anon, authenticated
      USING (bucket_id = 'knowledge-media');

    DROP POLICY IF EXISTS "knowledge_media_admin_insert" ON storage.objects;
    CREATE POLICY "knowledge_media_admin_insert"
      ON storage.objects
      FOR INSERT
      TO authenticated
      WITH CHECK (
        bucket_id = 'knowledge-media'
        AND (SELECT public.is_admin())
        AND lower(coalesce(storage.extension(name), '')) IN ('jpg', 'jpeg', 'png', 'webp', 'pdf', 'doc', 'docx', 'xls', 'xlsx')
      );

    DROP POLICY IF EXISTS "knowledge_media_admin_update" ON storage.objects;
    CREATE POLICY "knowledge_media_admin_update"
      ON storage.objects
      FOR UPDATE
      TO authenticated
      USING (
        bucket_id = 'knowledge-media'
        AND (SELECT public.is_admin())
      )
      WITH CHECK (
        bucket_id = 'knowledge-media'
        AND (SELECT public.is_admin())
        AND lower(coalesce(storage.extension(name), '')) IN ('jpg', 'jpeg', 'png', 'webp', 'pdf', 'doc', 'docx', 'xls', 'xlsx')
      );

    DROP POLICY IF EXISTS "knowledge_media_admin_delete" ON storage.objects;
    CREATE POLICY "knowledge_media_admin_delete"
      ON storage.objects
      FOR DELETE
      TO authenticated
      USING (
        bucket_id = 'knowledge-media'
        AND (SELECT public.is_admin())
      );
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN NULL;
END;
$$;

-- 3. Backfill Freeform English `body_content` & Complete Kiswahili (`sw`) `translations`
--    on all 7 Verified Four-Pillar Briefs (Idempotent — never overwrites custom Admin edits)

UPDATE public.knowledge_articles
SET
  body_content = CASE
    WHEN length(trim(coalesce(body_content, ''))) = 0 THEN
$en$## 1. Creating & Activating Your Cadastre Account

All mineral right applications, renewals, transfers, and annual rent filings in mainland Tanzania are administered through the Mining Commission Online Mining Cadastre Portal ([portal.madini.go.tz](https://portal.madini.go.tz)). Applicants register either as an **Individual** (Tanzanian citizen with NIDA) or as a **Corporate Entity** (BRELA Certificate of Incorporation, Memorandum & Articles, TIN, and authorized director credentials).

1. Navigate to [portal.madini.go.tz](https://portal.madini.go.tz) and select **Applicant Registration** (Individual or Company).
2. Enter exact legal identity details matching your **NIDA** or **BRELA** incorporation certificate and **TRA TIN**.
3. Upload certified identification and corporate authorization letters where prompted, then confirm your account via the registered email/SMS OTP.
4. Confirm your **Resident Mines Office (RMO)** jurisdiction so correspondence and site verification notices route to the correct region.

## 2. Verifying Open Coordinates on the Public Cadastre Map

Before preparing an application fee payment, inspect the Tanzania Mining Cadastre Map Portal to confirm that your target graticule cells are free of overlapping active licences, pending applications, national parks, forest reserves, or restricted buffer zones. Tanzania applies a strict **first-in-time priority rule**: the earliest complete application lodged over an open block holds priority.

1. Open the Mining Commission public cadastre map and enter your **WGS84 / Arc 1960** corner coordinates.
2. Check for overlaps with existing **PML, PL, ML, SML**, or reserved areas and verify surface-land status.
3. Record exact corner coordinates and compute total area in hectares or square kilometres.

## 3. GePG Control Numbers, Priority & Avoiding Arrears

Once your digital application form and attachments are submitted on `portal.madini.go.tz`, the system generates a **Government e-Payment Gateway (GePG)** control number. Applications are queued for priority processing only upon confirmed payment.

1. Generate the **GePG control number** inside the portal and settle payment via commercial bank or approved mobile money channels before expiry.
2. Retain the official GePG receipt and verify that portal status updates from *Pending Payment* to *Lodged / Under Review*.
3. Track statutory annual rent deadlines and submit renewals well ahead of statutory windows (**at least 3 months before expiry for PML** and **at least 6 months for ML/SML**).

> **Advisory Notice:** Statutory application fees, annual rent rates, and portal workflows are governed by official Government Notices and Mining Commission directives. Always confirm current schedules directly on [portal.madini.go.tz](https://portal.madini.go.tz) prior to lodging or remitting funds.$en$
    ELSE body_content
  END,
  translations = CASE
    WHEN coalesce(translations, '{}'::jsonb) = '{}'::jsonb THEN
      jsonb_build_object(
        'sw', jsonb_build_object(
          'title', 'Usajili na Uwasilishaji wa Maombi kwenye Mfumo wa Kadasta ya Madini (portal.madini.go.tz)',
          'subtopic_tag', 'Mwongozo wa Kadasta Mtandaoni',
          'summary', 'Mwongozo wa hatua kwa hatua wa kufungua akaunti kwenye mfumo wa Tume ya Madini, kuhakiki mipaka ya maeneo yaliyo wazi, kulipa kwa namba ya kumbukumbu ya GePG, kulinda kipaumbele cha maombi na kuepuka malimbikizo ya kodi ya pango.',
          'source_authority', 'Tume ya Madini Tanzania',
          'body_content', $sw$## 1. Kufungua na Kuwezesha Akaunti ya Kadasta

Maombi yote ya leseni za madini, uhuishaji, uhamisho wa leseni na malipo ya ada za mwaka Tanzania Bara yanasimamiwa kupitia mfumo wa kidijitali wa Tume ya Madini ([portal.madini.go.tz](https://portal.madini.go.tz)). Mwombaji anaweza kujisajili kama **Mtu Binafsi** (raia wa Tanzania mwenye NIDA) au **Kampuni / Ushirika** (Cheti cha BRELA, Katiba ya Kampuni, TIN na barua ya uidhinishaji wa wakurugenzi).

1. Fungua [portal.madini.go.tz](https://portal.madini.go.tz) kisha chagua **Usajili wa Mwombaji** (Mtu Binafsi au Kampuni).
2. Ingiza taarifa sahihi zinazolingana na **NIDA** au cheti cha usajili cha **BRELA** na namba ya mlipa kodi (**TRA TIN**).
3. Pakia nakala zilizothibitishwa za vitambulisho na barua ya uidhinishaji, kisha thibitisha akaunti kwa msimbo wa OTP kupitia barua pepe au SMS.
4. Hakiki **Ofisi ya Afisa Madini Mkazi (RMO)** ya mkoa husika ili taarifa na ukaguzi wa eneo vifike kwa wakati.

## 2. Kuhakiki Mipaka na Maeneo Yaliyo Wazi kwenye Ramani ya Kadasta

Kabla ya kulipa ada ya maombi, kagua ramani ya wazi ya Kadasta ya Madini ili kuhakikisha eneo unalolenga halina mwingiliano na leseni hai, maombi yanayosubiri, hifadhi za taifa, misitu ya hifadhi au maeneo tengefu. Tanzania inatumia kanuni ya **kipaumbele cha aliyewasilisha kwanza (first-in-time)**.

1. Ingiza majira ya nukta za pembe (**WGS84 / Arc 1960**) kwenye ramani ya wazi ya Tume ya Madini.
2. Hakikisha hakuna mwingiliano na leseni za **PML, PL, ML, SML** au maeneo yaliyotengwa.
3. Hifadhi majira sahihi ya eneo na ukubwa wake kwa hekta au kilomita za mraba.

## 3. Namba ya Malipo ya GePG, Kipaumbele na Kuepuka Adhabu

Baada ya kujaza fomu na kupakia viambatisho kwenye `portal.madini.go.tz`, mfumo hutoa **namba ya kumbukumbu ya malipo ya Serikali (GePG)**. Maombi huingizwa kwenye foleni ya kipaumbele baada tu ya malipo kuthibitishwa.

1. Tengeneza **namba ya GePG** ndani ya mfumo na ulipe kupitia benki au mitandao ya simu kabla ya muda wa namba hiyo kuisha.
2. Hifadhi risiti rasmi ya GePG na hakikisha hali ya ombi inabadilika kutoka *Pending Payment* kwenda *Lodged / Under Review*.
3. Fuatilia ada za pango la mwaka (annual rent) na wasilisha maombi ya uhuishaji mapema (**angalau miezi 3 kabla ya kwisha kwa PML** na **angalau miezi 6 kabla ya kwisha kwa ML/SML**).

> **Angalizo la Kisheria:** Viwango vya ada za maombi, pango la mwaka na taratibu za mfumo vinaongozwa na Matangazo rasmi ya Serikali (Government Notices). Thibitisha viwango vya sasa moja kwa moja kupitia [portal.madini.go.tz](https://portal.madini.go.tz) kabla ya kufanya malipo.$sw$,
          'checklist', jsonb_build_array(
            'Akaunti hai ya portal.madini.go.tz inayolingana na NIDA (binafsi) au BRELA + TIN (kampuni)',
            'Majira ya eneo yaliyohakikiwa kuwa wazi kwenye Ramani ya Kadasta ya Madini',
            'Mpango wa kazi ya kiufundi, uthibitisho wa uwezo wa kifedha na Kiapo cha Uadilifu (Integrity Pledge)',
            'Risiti ya malipo ya GePG iliyolipwa ndani ya muda ili kufunga kipaumbele cha maombi',
            'Kumbusho la ada ya pango la mwaka na muda wa kuhuisha leseni (miezi 3 PML / miezi 6 ML & SML)'
          )
        )
      )
    ELSE translations
  END
WHERE slug = 'registering-lodging-applications-madini-cadastre-portal';

UPDATE public.knowledge_articles
SET
  body_content = CASE
    WHEN length(trim(coalesce(body_content, ''))) = 0 THEN
$en$## Primary Mining Licence (PML) — Small-Scale Citizen Operations

**Primary Mining Licences (PML)** are reserved exclusively for Tanzanian citizens or corporate bodies/partnerships wholly owned and controlled by Tanzanian citizens. PMLs cover small-scale prospecting and mining operations with a statutory tenure of **up to 7 years**, renewable upon compliance with work, safety, and rent obligations. Renewal applications must be lodged **at least 3 months before expiry**.

- **Eligibility:** Tanzanian citizen(s), cooperatives, or 100% citizen-owned companies registered in Tanzania.
- **Tenure & Renewal:** Valid for up to 7 years; submit renewal application at least 3 months before expiry via `portal.madini.go.tz`.
- **Technical Partnerships:** Foreign or local technical partners may support PML holders via compliant technical assistance, service contracts, or approved joint-venture structures under the Mining Act.

## Prospecting Licence (PL) — Systematic Exploration

A **Prospecting Licence (PL)** grants exclusive rights to explore for specified mineral groups (metallic, gemstones, industrial, building, or energy minerals) over defined graticular blocks. PL holders must execute approved exploration expenditure commitments, submit quarterly geological progress reports to the Mining Commission, and relinquish statutory portions at renewal intervals.

## Mining Licence (ML) & Special Mining Licence (SML)

Medium-scale operations (**Mining Licence — ML**) and large-scale capital-intensive developments (**Special Mining Licence — SML**) require a completed feasibility study, **NEMC Environmental Impact Assessment (EIA)** certificate, **Local Content Plan**, **Corporate Social Responsibility (CSR)** plan, and lawful land compensation/relocation compliance.

| Mineral Right | Primary Scope | Typical Tenure | Renewal Notice |
| --- | --- | --- | --- |
| PML | Small-scale citizen mining | Up to 7 years | At least 3 months before expiry |
| PL | Systematic exploration | Statutory exploration term | Per Mining Act relinquishment rules |
| ML | Medium-scale commercial mining | Up to 10 years | At least 6 months before expiry |
| SML | Large-scale commercial mining | Life of mine / statutory term | At least 6 months before expiry |

## Processing, Refining, Smelting & Mineral Trading Licences

Downstream value addition and mineral trading are licensed separately from extraction under Cap. 123. Standalone cyanidation/elution plants, crushers, refineries, or smelters require a **Processing, Refining, or Smelting Licence**. Commercial mineral buyers require either a **Mineral Dealer Licence** (authorized to buy, process, and export via official centres) or a **Broker Licence** (limited to buying from miners and selling exclusively to licensed Dealers inside Tanzania).

> **Advisory Notice:** Exact capital thresholds, tenure durations, relinquishment rules, and statutory fees are subject to amendments in the Mining Act (Cap. 123) and subsequent Government Notices. Confirm current terms on [portal.madini.go.tz](https://portal.madini.go.tz) before structuring transactions.$en$
    ELSE body_content
  END,
  translations = CASE
    WHEN coalesce(translations, '{}'::jsonb) = '{}'::jsonb THEN
      jsonb_build_object(
        'sw', jsonb_build_object(
          'title', 'Ulinganisho wa Leseni za Madini Chini ya Sheria ya Madini, Sura ya 123',
          'subtopic_tag', 'Mfumo wa Leseni za Madini',
          'summary', 'Ufafanuzi wa kina wa madaraja ya leseni za madini Tanzania—PML (raia pekee, miaka 7), PL, ML, SML, Leseni za Uchenjuaji/Usafishaji na Leseni za Wafanyabiashara (Dealer / Broker)—ikiwemo sifa, muda na masharti ya uhuishaji.',
          'source_authority', 'Sheria ya Madini (Sura ya 123) & Tume ya Madini',
          'body_content', $sw$## Leseni ya Uchimbaji Mdogo (PML) — Kwa Raia wa Tanzania Pekee

**Leseni ya Uchimbaji Mdogo (Primary Mining Licence — PML)** imetengwa mahususi kwa raia wa Tanzania pekee au kampuni/ushirika unaomilikiwa na kuongozwa kwa asilimia 100 na raia wa Tanzania. PML hudumu kwa **hadi miaka 7**, na maombi ya uhuishaji lazima yawasilishwe **angalau miezi 3 kabla ya tarehe ya kwisha**.

- **Sifa za Mwombaji:** Raia wa Tanzania, vyama vya ushirika au kampuni zilizosajiliwa Tanzania zinazomilikiwa na raia pekee.
- **Muda na Uhuishaji:** Miaka 7; wasilisha maombi ya kuhuisha angalau miezi 3 kabla ya kumalizika kupitia `portal.madini.go.tz`.
- **Ubia wa Kiufundi:** Washirika wa ndani au nje wanaweza kutoa msaada wa kiufundi, mikataba ya huduma au ubia uliothibitishwa kwa mujibu wa Sheria ya Madini.

## Leseni ya Utafiti wa Madini (PL)

**Prospecting Licence (PL)** humpa mmiliki haki ya kipekee kufanya utafiti wa makundi maalum ya madini (metali, vito, madini ya viwandani, ujenzi au nishati). Mmiliki anawajibika kutekeleza mpango wa utafiti, kuwasilisha ripoti za robo mwaka Tume ya Madini na kurejesha sehemu ya eneo wakati wa uhuishaji kwa mujibu wa sheria.

## Leseni ya Uchimbaji wa Kati (ML) na Uchimbaji Mkubwa (SML)

Miradi ya kati (**Mining Licence — ML**) na miradi mikubwa ya mitaji (**Special Mining Licence — SML**) inahitaji upembuzi yakinifu (feasibility study), **Cheti cha Tathmini ya Athari kwa Mazingira (NEMC EIA)**, **Mpango wa Ushirikishwaji wa Wazawa (Local Content)**, **Mpango wa Uwajibikaji kwa Jamii (CSR)** na fidia halali ya ardhi.

| Aina ya Leseni | Matumizi Makuu | Muda wa Kawaida | Muda wa Kuomba Uhuishaji |
| --- | --- | --- | --- |
| PML | Uchimbaji mdogo (raia pekee) | Hadi miaka 7 | Angalau miezi 3 kabla ya kwisha |
| PL | Utafiti wa kitaalamu wa madini | Muda wa kisheria wa utafiti | Kwa masharti ya Sheria ya Madini |
| ML | Uchimbaji wa kati wa kibiashara | Hadi miaka 10 | Angalau miezi 6 kabla ya kwisha |
| SML | Uchimbaji mkubwa wa kibiashara | Uhai wa mgodi / muda wa kisheria | Angalau miezi 6 kabla ya kwisha |

## Leseni za Uchenjuaji, Usafishaji (Refining/Smelting) na Biashara (Dealer / Broker)

Uongezaji thamani na biashara ya madini vinahitaji leseni tofauti chini ya Sura ya 123. Mitambo ya uchenjuaji (cyanidation/elution), viwanda vya kusafisha au kuyeyusha madini vinahitaji **Processing, Refining au Smelting Licence**. Wanunuzi wa kibiashara wanahitaji **Mineral Dealer Licence** (ruhusa ya kununua, kuongeza thamani na kusafirisha nje) au **Broker Licence** (kununua kutoka kwa wachimbaji na kuuza kwa Dealers waliosajiliwa ndani ya Tanzania pekee).

> **Angalizo la Kisheria:** Viwango vya mitaji, muda wa leseni na ada za kisheria vinaweza kubadilika kupitia marekebisho ya Sheria ya Madini (Sura ya 123) na Matangazo ya Serikali. Hakiki masharti ya sasa kwenye [portal.madini.go.tz](https://portal.madini.go.tz).$sw$,
          'checklist', jsonb_build_array(
            'Thibitisha sifa za umiliki wa uraia (PML imetengwa kwa raia/kampuni za Watanzania pekee)',
            'Linganisha ukubwa wa mtaji na hatua ya mradi na masharti ya PL, PML, ML au SML',
            'Zingatia muda wa kisheria wa kuhuisha leseni (miezi 3 kwa PML; miezi 6 kwa ML/SML)',
            'Pata Leseni tofauti za Processing, Refining au Smelting kwa mitambo ya uchenjuaji',
            'Hakiki tofauti ya mamlaka kati ya Dealer na Broker kabla ya kusaini mkataba wa ununuzi wa madini'
          )
        )
      )
    ELSE translations
  END
WHERE slug = 'comparing-tanzanian-mineral-rights-mining-act-cap-123';

UPDATE public.knowledge_articles
SET
  body_content = CASE
    WHEN length(trim(coalesce(body_content, ''))) = 0 THEN
$en$## 1. Statutory Royalty Rates (Mining Act Section 87) & Inspection Fee

Under **Section 87 of the Mining Act (Cap. 123)**, mineral right holders and authorized dealers pay *ad valorem* royalties calculated on gross value at valuation/export, alongside a statutory **1% inspection and clearance fee** where applicable. Concessional rates incentivize domestic refining and beneficiation inside Tanzania.

| Mineral Category | Indicative Royalty Rate | Notes |
| --- | --- | --- |
| Gold (non-refinery export), metallic minerals, rough gemstones & diamonds | **6%** | Gross value at valuation / export |
| Uranium minerals | **5%** | Statutory energy mineral tier |
| Gold sold to approved domestic refineries | **4%** | Domestic value-addition incentive |
| Industrial & building minerals (graphite, limestone, salt, gypsum, kaolin) | **3%** | Industrial & construction inputs |
| Inspection & clearance fee | **1%** | Assessed where applicable on cleared consignments |

## 2. Local Content Plans & Tanzanian Participation

The **Mining (Local Content) Regulations** require mineral right holders, contractors, and subcontractors to submit annual and five-year Local Content Plans to the Mining Commission prioritizing indigenous Tanzanian companies for drilling, assaying, engineering, goods supply, insurance, legal, and banking services.

1. Prioritize indigenous Tanzanian firms in procurement tenders and submit quarterly procurement & employment returns.
2. Maintain operational bank accounts with Tanzanian financial institutions and place mine insurance through locally registered insurers.
3. Implement structured training, technology transfer, and succession plans for Tanzanian technical personnel.

## 3. Integrity Pledge, NEMC EIA, TRA Clearance & LGA CSR Plans

Good standing requires parallel compliance across four statutory pillars beyond the Mining Commission itself:

1. **Integrity Pledge:** Executed by every mineral right holder and contractor committing to transparent, corruption-free operations.
2. **NEMC Environmental Impact Assessment (EIA):** Mandatory Environmental Certificate from the National Environment Management Council prior to commercial extraction or processing plant commissioning.
3. **TRA Tax Clearance:** Current TIN, corporate/withholding tax compliance, and valid Tax Clearance Certificate for licence renewals and exports.
4. **Corporate Social Responsibility (CSR) Plan:** Prepared annually in consultation with the host Local Government Authority (District/Municipal Council) and submitted for approval.

> **Advisory Notice:** Royalty percentages, domestic refinery concessions, service levies, and inspection fees are subject to Finance Act amendments and official Government Notices. Always verify active statutory rates with Tume ya Madini ([portal.madini.go.tz](https://portal.madini.go.tz)) and TRA before commercial settlement.$en$
    ELSE body_content
  END,
  translations = CASE
    WHEN coalesce(translations, '{}'::jsonb) = '{}'::jsonb THEN
      jsonb_build_object(
        'sw', jsonb_build_object(
          'title', 'Mrabaha wa Kisheria (Kifungu 87), Local Content, Kiapo cha Uadilifu, NEMC na CSR',
          'subtopic_tag', 'Uzingatiaji wa Kodi na Sheria',
          'summary', 'Muhtasari wa viwango vya mrabaha chini ya Kifungu cha 87, ada ya ukaguzi ya 1%, TRA Tax Clearance, Mipango ya Ushirikishwaji wa Wazawa (Local Content), Kiapo cha Uadilifu, Cheti cha NEMC na Mipango ya CSR kwa Halmashauri.',
          'source_authority', 'Sheria ya Madini Sura 123 · Tume ya Madini · NEMC · TRA',
          'body_content', $sw$## 1. Viwango vya Mrabaha (Kifungu cha 87) na Ada ya Ukaguzi

Chini ya **Kifungu cha 87 cha Sheria ya Madini (Sura ya 123)**, wamiliki wa leseni na wafanyabiashara wa madini hulipa mrabaha kwa asilimia ya thamani ghafi ya madini, pamoja na **ada ya ukaguzi ya 1%** pale inapohusika. Viwango nafuu vimewekwa kuhamasisha usafishaji na uongezaji thamani ndani ya Tanzania.

| Kundi la Madini | Kiwango Elekezi cha Mrabaha | Maelezo |
| --- | --- | --- |
| Dhahabu (nje ya kiwanda cha ndani), madini ya metali, vito ghafi na almasi | **6%** | Thamani ghafi wakati wa uthamini / usafirishaji |
| Madini ya Urani (Uranium) | **5%** | Daraja la madini ya nishati |
| Dhahabu inayouzwa kwenye viwanda vya ndani vilivyoidhinishwa (Refineries) | **4%** | Motisha ya uongezaji thamani nchini |
| Madini ya viwandani na ujenzi (graphite, chokaa, chumvi, jasi, kaolin) | **3%** | Malighafi za viwandani na ujenzi |
| Ada ya ukaguzi na uthibitishaji (Inspection Fee) | **1%** | Hutozwa kwenye shehena zinazothibitishwa |

## 2. Mipango ya Ushirikishwaji wa Wazawa (Local Content)

Kanuni za **Local Content** zinawataka wamiliki wa leseni na wakandarasi kuwasilisha mipango ya kila mwaka na ya miaka mitano inayotoa kipaumbele kwa kampuni za Watanzania katika huduma za uchorongaji, maabara, uhandisi, usambazaji vifaa, bima, sheria na benki.

1. Toa kipaumbele kwa kampuni za ndani kwenye zabuni na wasilisha ripoti za robo mwaka za manunuzi na ajira.
2. Tumia akaunti za benki za ndani na bima zilizosajiliwa Tanzania kwa shughuli za migodi.
3. Tekeleza mipango ya mafunzo, uhamishaji teknolojia na urithishaji wa nafasi za kiufundi kwa Watanzania.

## 3. Kiapo cha Uadilifu, Cheti cha NEMC, TRA na Mpango wa CSR

1. **Kiapo cha Uadilifu (Integrity Pledge):** Husainiwa na kila mmiliki wa leseni na mkandarasi kuahidi uendeshaji wazi usio na rushwa.
2. **Cheti cha Mazingira (NEMC EIA):** Lazima kipatikane kutoka Baraza la Taifa la Hifadhi na Usimamizi wa Mazingira kabla ya kuanza uzalishaji au kuwasha mtambo wa uchenjuaji.
3. **TRA Tax Clearance:** Kuwa na TIN hai na Cheti cha Utii wa Kodi kwa ajili ya kuhuisha leseni na kusafirisha madini.
4. **Mpango wa CSR:** Huandaliwa kila mwaka kwa kushirikiana na Halmashauri ya Wilaya/Manispaa husika na kuwasilishwa kwa idhini.

> **Angalizo la Kisheria:** Viwango vya mrabaha, tozo za halmashauri na ada za ukaguzi vinaweza kufanyiwa marekebisho kupitia Sheria ya Fedha (Finance Act) na Matangazo rasmi ya Serikali. Hakiki viwango halisi kupitia [portal.madini.go.tz](https://portal.madini.go.tz) na TRA.$sw$,
          'checklist', jsonb_build_array(
            'Panga bajeti ya mrabaha wa Kifungu 87 (6% dhahabu/metali/vito ghafi, 5% urani, 4% dhahabu kiwanda cha ndani, 3% viwandani/ujenzi) + ada ya ukaguzi 1%',
            'Hakikisha una TIN hai ya TRA na Cheti cha Tax Clearance',
            'Wasilisha Mpango wa Local Content ulioidhinishwa na ripoti za robo mwaka',
            'Saini na utunze Kiapo cha Uadilifu (Integrity Pledge)',
            'Pata Cheti hai cha Tathmini ya Mazingira (NEMC EIA)',
            'Wasilisha Mpango wa Mwaka wa CSR uliokubaliwa na Halmashauri husika'
          )
        )
      )
    ELSE translations
  END
WHERE slug = 'statutory-royalties-local-content-integrity-nemc-csr';

UPDATE public.knowledge_articles
SET
  body_content = CASE
    WHEN length(trim(coalesce(body_content, ''))) = 0 THEN
$en$## 1. Mandatory Trading Through Masoko ya Madini & Buying Centres

To guarantee transparent pricing, accurate weighing, and lawful royalty collection, all primary miners, brokers, and dealers must trade minerals through officially established **Mineral Markets (Masoko ya Madini)**, **Mineral Buying Centres**, or designated **Gem Houses** supervised by the Mining Commission.

1. Present valid mineral right (`PML/ML/SML`) or **Broker / Dealer** licence credentials upon entry to the Mineral Market.
2. Have lots weighed, assayed/sorted, and valued by authorized **Resident Mines Office (RMO)** and Government Mineral Valuers.
3. Issue and retain the official **Mineral Identification / Valuation Certificate** before any transfer of title.

## 2. Domestic Gold Set-Aside & Refinery Allocation Rules

Under Tanzania's domestic gold reserve and value-addition directives (including **Bank of Tanzania** domestic gold purchase frameworks and domestic refinery initiatives), gold producers and licensed dealers must comply with prevailing statutory allocation/set-aside percentages before clearing remaining bullion for export.

1. Confirm current **Bank of Tanzania (BoT)** and Mining Commission domestic gold set-aside percentages with your regional Resident Mines Officer.
2. Deliver allocated gold portions to approved domestic refineries or designated BoT buying desks to qualify for applicable concessional royalty treatment (such as the **4%** domestic refinery benchmark).
3. Obtain official settlement receipts evidencing compliance prior to lodging export permit requests.

## 3. Clearing Export Permits Through Tume ya Madini

No raw, semi-processed, or refined minerals may exit Tanzania without an official **Export Permit** issued by the Mining Commission and cleared through **Tanzania Revenue Authority (TRA) Customs**.

1. Submit the valuation certificate, GePG royalty and **1% inspection fee** payment receipts, and domestic set-aside proof via [portal.madini.go.tz](https://portal.madini.go.tz).
2. Complete physical sealing of the consignment in the presence of Mining Commission and Customs officers.
3. Accompany the sealed shipment with the signed Export Permit, packing list, invoice, and Certificate of Origin (plus Kimberley Process certification for rough diamonds).

> **Advisory Notice:** Domestic gold set-aside quotas, valuation procedures, and export clearance rules are updated periodically via Mining Commission circulars and Government Notices. Confirm current directives with your Resident Mines Office and [portal.madini.go.tz](https://portal.madini.go.tz).$en$
    ELSE body_content
  END,
  translations = CASE
    WHEN coalesce(translations, '{}'::jsonb) = '{}'::jsonb THEN
      jsonb_build_object(
        'sw', jsonb_build_object(
          'title', 'Masoko ya Madini na Vito, Uthamini, Utengaji wa Dhahabu ya Ndani na Vibali vya Kusafirisha Nje',
          'subtopic_tag', 'Biashara na Usafirishaji wa Madini',
          'summary', 'Utaratibu wa kisheria wa kuuza madini kupitia Masoko ya Madini na Vituo vya Ununuzi, kupata vyeti vya uthamini, kutekeleza masharti ya utengaji wa dhahabu ndani ya nchi na kupata vibali vya kusafirisha nje (Export Permits).',
          'source_authority', 'Tume ya Madini & Masoko ya Madini ya Mikoa',
          'body_content', $sw$## 1. Biashara Halali Kupitia Masoko ya Madini na Vituo vya Ununuzi

Ili kuhakikisha uwazi wa bei, upimaji sahihi na ukusanyaji halali wa mrabaha, wachimbaji wote, madalali (Brokers) na wafanyabiashara (Dealers) lazima wafanye biashara ndani ya **Masoko ya Madini**, **Vituo vya Ununuzi** au **Nyumba za Vito (Gem Houses)** zinazosimamiwa na Tume ya Madini.

1. Wasilisha leseni halali ya uchimbaji (`PML/ML/SML`) au leseni ya **Broker / Dealer** unapoingia sokoni.
2. Hakikisha mzigo unapimwa uzito, ubora (assay/sorting) na kuthaminiwa na wataalamu wa **Ofisi ya Afisa Madini Mkazi (RMO)** na Wathamini wa Serikali.
3. Pata na utunze **Cheti rasmi cha Utambulisho na Uthamini wa Madini** kabla ya kuhamisha umiliki.

## 2. Masharti ya Utengaji wa Dhahabu ya Ndani (Gold Set-Aside) na Viwanda vya Kusafisha

Chini ya miongozo ya akiba ya dhahabu ya ndani na uongezaji thamani (ikiwemo ununuzi wa dhahabu wa **Benki Kuu ya Tanzania — BoT** na viwanda vya ndani), wazalishaji na wauzaji wa dhahabu wanapaswa kuzingatia asilimia za kisheria za utengaji wa dhahabu kabla ya kuomba kibali cha kusafirisha nje.

1. Thibitisha asilimia za sasa za utengaji wa dhahabu (set-aside) kutoka Ofisi ya Afisa Madini Mkazi wa mkoa wako.
2. Wasilisha sehemu iliyotengwa kwenye viwanda vya ndani vilivyoidhinishwa au madawati ya BoT ili kunufaika na viwango nafuu vya mrabaha (kama **4%** kwa dhahabu inayosafishwa nchini).
3. Hifadhi risiti rasmi za utekelezaji kabla ya kuwasilisha ombi la kibali cha kusafirisha nje.

## 3. Kupata Vibali vya Kusafirisha Madini Nje (Export Permits)

Hakuna madini ghafi, yaliyochenjuliwa nusu au yaliyosafishwa yanayoruhusiwa kuondoka Tanzania bila **Export Permit** rasmi ya Tume ya Madini na idhini ya **Forodha ya TRA**.

1. Wasilisha cheti cha uthamini, risiti za GePG za mrabaha na **ada ya ukaguzi ya 1%**, pamoja na uthibitisho wa utengaji wa dhahabu kupitia [portal.madini.go.tz](https://portal.madini.go.tz).
2. Kagua na kufunga mzigo kwa lakiri (physical sealing) mbele ya maofisa wa Tume ya Madini na Forodha.
3. Ambatanisha kibali kilichosainiwa, orodha ya shehena (packing list), ankara na Cheti cha Asili (pamoja na Cheti cha Kimberley Process kwa almasi ghafi).

> **Angalizo la Kisheria:** Viwango vya utengaji wa dhahabu, taratibu za uthamini na sheria za usafirishaji huboreshwa mara kwa mara kupitia nyaraka za Tume ya Madini. Hakiki maelekezo ya hivi karibuni kupitia [portal.madini.go.tz](https://portal.madini.go.tz).$sw$,
          'checklist', jsonb_build_array(
            'Fanya biashara zote za madini ndani ya Masoko ya Madini, Vituo vya Ununuzi au Gem Houses',
            'Pata upimaji sahihi wa uzito/ubora na Cheti rasmi cha Uthamini wa Madini',
            'Hakiki na kutekeleza wajibu wa utengaji wa dhahabu ndani ya nchi (BoT / Viwanda vya ndani)',
            'Lipa mrabaha na ada ya ukaguzi ya 1% kupitia GePG kabla ya kuomba Export Permit',
            'Pata Export Permit ya Tume ya Madini na ufungaji rasmi wa Forodha kabla ya kusafirisha'
          )
        )
      )
    ELSE translations
  END
WHERE slug = 'mineral-gem-houses-valuation-gold-set-aside-export';

UPDATE public.knowledge_articles
SET
  body_content = CASE
    WHEN length(trim(coalesce(body_content, ''))) = 0 THEN
$en$## 1. Verify Licence Number & Holder Standing on portal.madini.go.tz

Never rely solely on scanned PDF copies of licence certificates during JV, farm-in, acquisition, or off-take negotiations. Independently cross-check the exact licence code (`PML`, `PL`, `ML`, or `SML`) against the **Mining Commission Online Cadastre** and request an official **Search Certificate** from the Mining Commission.

1. Confirm the legal name of the registered holder matches the counterparty's **BRELA Certificate of Incorporation** or **NIDA** identity.
2. Verify current status is **Active** (not Suspended, Expired, Defaulted, or Cancelled) and confirm exact granted area coordinates.
3. Check whether any competing application or partial relinquishment affects the mineralized target zone.

## 2. Audit Expiry Windows, Rent Arrears & Encumbrances

A tenement nearing expiration without a timely renewal filing or carrying unpaid annual rent arrears creates immediate title risk. Equally, third-party caveats, mortgages, or prior unapproved option agreements can block Mining Commission consent to assign or form a joint venture.

1. Inspect grant and expiry dates against mandatory renewal lead times (**3 months for PML**; **6 months for ML/SML**).
2. Request official **GePG annual rent payment history** and **TRA tax clearance** confirming zero arrears.
3. Verify via Mining Commission registry search that no registered charge, caveat, dispute, or prior transfer encumbers the tenement.

## 3. Confirm Surface-Right Consent, NEMC Status & Ministerial Approvals

Mineral rights under Cap. 123 are separate from surface land occupancy rights. Before committing drilling or development capital, confirm lawful landowner access agreements, village council minutes, **NEMC EIA** standing, and whether Mining Commission or Ministerial consent is required for the proposed transfer or change of control.

> **Advisory Notice:** MineConnect verifies counterparty account identity once under our Verify-Once model, but independent legal, geological, and Mining Commission cadastre due diligence remains essential before executing binding agreements or releasing capital.$en$
    ELSE body_content
  END,
  translations = CASE
    WHEN coalesce(translations, '{}'::jsonb) = '{}'::jsonb THEN
      jsonb_build_object(
        'sw', jsonb_build_object(
          'title', 'Orodha ya Uhakiki wa Kadasta Kabla ya Kusaini Mkataba wa Ubia (JV) au Ununuzi (Off-Take)',
          'subtopic_tag', 'Uhakiki Kabla ya Mkataba',
          'summary', 'Hatua muhimu za uhakiki kwa wawekezaji, washirika wa JV na wanunuzi wa madini wanaotathmini leseni za Tanzania—uhakiki wa namba ya leseni, hadhi ya mmiliki, muda wa uhuishaji, ridhaa ya ardhi na madeni.',
          'source_authority', 'Dawati la Uzingatiaji MineConnect & Kadasta ya Tume ya Madini',
          'body_content', $sw$## 1. Hakiki Namba ya Leseni na Hadhi ya Mmiliki kwenye portal.madini.go.tz

Usitegemee nakala za PDF za leseni pekee wakati wa majadiliano ya ubia (JV), ununuzi wa mradi au mkataba wa off-take. Hakiki mwenyewe namba halisi ya leseni (`PML`, `PL`, `ML` au `SML`) kwenye **Kadasta ya Mtandaoni ya Tume ya Madini** na uombe **Cheti rasmi cha Upekuzi (Search Certificate)** kutoka Tume ya Madini.

1. Thibitisha jina la kisheria la mmiliki aliyesajiliwa linalingana na **Cheti cha BRELA** au kitambulisho cha **NIDA**.
2. Hakikisha hali ya leseni ni **Hai (Active)** (sio Imesitishwa, Imeisha muda au Imefutwa) na kagua majira sahihi ya eneo.
3. Kagua kama kuna ombi shindani au punguzo la eneo (relinquishment) linaloathiri ukanda wa madini.

## 2. Kagua Muda wa Kwisha, Malimbikizo ya Pango na Vizuizi (Encumbrances)

Leseni inayokaribia kwisha bila kuwasilisha maombi ya uhuishaji kwa wakati au yenye madeni ya pango la mwaka ina hatari kubwa ya kisheria. Pia rehani, vizuizi vya mahakama au mikataba ya awali isiyoidhinishwa inaweza kuzuia kibali cha uhamisho au ubia.

1. Kagua tarehe ya kutolewa na kwisha dhidi ya muda wa kisheria wa kuhuisha (**miezi 3 kwa PML**; **miezi 6 kwa ML/SML**).
2. Omba historia rasmi ya **risiti za GePG za pango la mwaka** na **TRA Tax Clearance** kuthibitisha hakuna malimbikizo.
3. Thibitisha kupitia masijala ya Tume ya Madini kuwa hakuna rehani, mgogoro au zuio lililosajiliwa dhidi ya leseni hiyo.

## 3. Thibitisha Ridhaa ya Ardhi ya Juu, Hali ya NEMC na Idhini za Kisheria

Haki ya madini chini ya Sura ya 123 ni tofauti na umiliki wa ardhi ya juu. Kabla ya kutoa mtaji wa uchorongaji au uendelezaji, hakiki makubaliano halali na wamiliki wa ardhi, kumbukumbu za Serikali ya Kijiji, hali ya **NEMC EIA** na kama idhini ya Tume ya Madini au Waziri inahitajika kwa uhamisho au mabadiliko ya umiliki.

> **Angalizo la Kisheria:** MineConnect huhakiki utambulisho wa akaunti ya mshirika mara moja chini ya mfumo wa *Verify-Once*, lakini uhakiki huru wa kisheria, kijiolojia na kadasta ya Tume ya Madini ni lazima kabla ya kusaini mikataba au kulipa fedha.$sw$,
          'checklist', jsonb_build_array(
            'Hakiki namba ya leseni na majira moja kwa moja kwenye portal.madini.go.tz na upate Search Certificate rasmi',
            'Linganisha jina la mmiliki na rekodi za BRELA au NIDA',
            'Thibitisha leseni iko Active na ndani ya muda wa uhuishaji (miezi 3 PML / miezi 6 ML & SML)',
            'Kagua risiti za GePG za pango la mwaka na thibitisha hakuna malimbikizo wala vizuizi vya kisheria',
            'Hakiki ridhaa ya wamiliki wa ardhi ya juu, cheti cha NEMC EIA na vibali vya uhamisho vya Tume ya Madini'
          )
        )
      )
    ELSE translations
  END
WHERE slug = 'pre-deal-cadastre-due-diligence-checklist-jv-offtake';

UPDATE public.knowledge_articles
SET
  body_content = CASE
    WHEN length(trim(coalesce(body_content, ''))) = 0 THEN
$en$## 1. University of Dar es Salaam — School of Mines and Geosciences (SoMG)

The **University of Dar es Salaam — School of Mines and Geosciences (SoMG)** is Tanzania's flagship university centre for higher education, research, and technical consultancy in earth sciences and mineral resource engineering. SoMG offers five accredited **4-year undergraduate Bachelor of Science** programmes alongside postgraduate MSc and PhD tracks:

1. **BSc in Mining Engineering (4 years)** — surface & underground mine design, rock mechanics, drilling & blasting, mine ventilation, and mineral economics.
2. **BSc in Metallurgy and Mineral Processing Engineering (4 years)** — comminution, flotation, hydrometallurgy, pyrometallurgy, plant design, and tailings engineering.
3. **BSc in Geology (4 years)** — regional & structural geology, mineralogy, petrology, stratigraphy, and mineral exploration mapping.
4. **BSc in Engineering Geology (4 years)** — geotechnical site investigation, slope stability, hydrogeology, and mine infrastructure foundations.
5. **BSc in Geology and Geothermal Resources (4 years)** — geothermal exploration, rift-basin geology, geochemistry, and renewable subsurface energy.

## 2. Mineral Resources Institute (MRI) — Dodoma

Operating under the Ministry of Minerals in Dodoma, the **Mineral Resources Institute (MRI)** trains operational technicians and diploma specialists essential to active mine sites, assay laboratories, and regional mineral markets:

- **Certificate & Diploma programmes** in Exploration and Mining Geology, Mining Engineering, Mineral Processing Engineering, and Environmental Engineering in Mining.
- **Specialized practical tracks** in gemology, lapidary, mine surveying, and geoscience laboratory operations.

## 3. VETA Mining Trades & Artisanal Skills Centres

The **Vocational Education and Training Authority (VETA)** and regional Centres of Excellence in key mining zones (including Shinyanga, Geita, Mara, and Dodoma) deliver hands-on vocational certification for heavy plant operators, blasters, drill rig assistants, mine electricians, welders, and occupational safety technicians.

## 4. Professional Registration Pathways (ERB & TGS)

Graduates entering commercial mining projects, consulting, or statutory reporting should pursue formal accreditation:

- **Engineers Registration Board (ERB):** Mandatory statutory registration for Graduate, Professional, and Consulting Mining & Mineral Processing Engineers practising in Tanzania.
- **Tanzania Geological Society (TGS):** National professional body advancing geoscience standards, continuing professional development (CPD), and ethical exploration practice.

> **Advisory Notice:** Programme entry requirements, TCU/NACTVET accreditation updates, and intake calendars are governed by the respective institutions. Verify current prospectuses directly with UDSM SoMG, MRI Dodoma, VETA, ERB, and TGS.$en$
    ELSE body_content
  END,
  translations = CASE
    WHEN coalesce(translations, '{}'::jsonb) = '{}'::jsonb THEN
      jsonb_build_object(
        'sw', jsonb_build_object(
          'title', 'Elimu Inayotambulika ya Madini na Sayansi ya Ardhi Nchini Tanzania',
          'subtopic_tag', 'Vyuo Vikuu, Taasisi na Taaluma',
          'summary', 'Mwongozo rasmi wa vyuo na njia za kitaaluma za uhandisi wa madini, uchenjuaji na jiolojia Tanzania—ukihusisha UDSM School of Mines and Geosciences (SoMG), Chuo cha Madini (MRI) Dodoma, VETA na usajili wa ERB / TGS.',
          'source_authority', 'UDSM SoMG · MRI Dodoma · VETA · ERB · TGS',
          'body_content', $sw$## 1. Chuo Kikuu cha Dar es Salaam — School of Mines and Geosciences (SoMG)

**Shule ya Madini na Sayansi ya Ardhi (SoMG)** katika Chuo Kikuu cha Dar es Salaam ndicho kituo kikuu cha elimu ya juu, utafiti na ushauri wa kitaalamu katika sayansi ya ardhi na uhandisi wa rasilimali za madini nchini Tanzania. SoMG inatoa shahada tano za **miaka 4 za BSc** pamoja na programu za uzamili (MSc) na uzamivu (PhD):

1. **BSc in Mining Engineering (Miaka 4)** — usanifu wa migodi ya wazi na chini ya ardhi, rock mechanics, uchorongaji na ulipuaji, uingizaji hewa na uchumi wa madini.
2. **BSc in Metallurgy and Mineral Processing Engineering (Miaka 4)** — usagaji mawe, flotation, hydrometallurgy, pyrometallurgy, usanifu wa mitambo na usimamizi wa mabaki (tailings).
3. **BSc in Geology (Miaka 4)** — jiolojia ya kikanda na kimuundo, madini (mineralogy), petrolojia na uchoraji ramani za utafiti.
4. **BSc in Engineering Geology (Miaka 4)** — uchunguzi wa kijioteknolojia, uthabiti wa miteremko, haidrojiolojia na misingi ya miundombinu ya migodi.
5. **BSc in Geology and Geothermal Resources (Miaka 4)** — utafiti wa nishati ya jotoardhi, jiolojia ya bonde la ufa na jiokemia.

## 2. Chuo cha Madini — Mineral Resources Institute (MRI) Dodoma

Chini ya Wizara ya Madini jijini Dodoma, **Chuo cha Madini (MRI)** kinafundisha mafundi sanifu na wataalamu wa diploma wanaohitajika moja kwa moja migodini, kwenye maabara za upimaji madini na masoko ya madini ya mikoa:

- **Astashahada na Stashahada (Certificate & Diploma)** katika Exploration & Mining Geology, Mining Engineering, Mineral Processing Engineering na Environmental Engineering in Mining.
- **Mafunzo ya vitendo** katika utambuzi na ukataji vito (gemology & lapidary), upimaji wa migodi na maabara za jiolojia.

## 3. Mafunzo ya Ufundi Stadi ya VETA kwa Sekta ya Madini

**Mamlaka ya Elimu na Mafunzo ya Ufundi Stadi (VETA)** kupitia vituo vya kanda katika mikoa ya madini (ikiwemo Shinyanga, Geita, Mara na Dodoma) hutoa vyeti vya vitendo kwa waendeshaji mitambo mikubwa, wataalamu wa vilipuzi (blasters), wasaidizi wa mitambo ya uchorongaji, mafundi umeme wa migodi, wachomeleaji na wataalamu wa usalama kazini.

## 4. Usajili wa Kitaaluma (ERB & TGS)

Wahitimu wanaoingia kwenye miradi ya kibiashara, ushauri elekezi au uandaaji wa ripoti za kisheria wanapaswa kukamilisha usajili wa kitaaluma:

- **Bodi ya Usajili wa Wahandisi (ERB):** Usajili wa lazima wa kisheria kwa Wahandisi Wahitimu, Wataalamu na Washauri wa Madini na Uchenjuaji nchini Tanzania.
- **Tanzania Geological Society (TGS):** Chama cha kitaifa cha wanajiolojia kinachosimamia viwango vya taaluma, maendeleo endelevu (CPD) na maadili ya utafiti wa madini.

> **Angalizo:** Sifa za kujiunga, vibali vya TCU/NACTVET na kalenda za udahili husimamiwa na taasisi husika. Thibitisha miongozo ya hivi karibuni moja kwa moja kupitia UDSM SoMG, MRI Dodoma, VETA, ERB na TGS.$sw$,
          'checklist', jsonb_build_array(
            'Chunguza shahada 5 za miaka 4 za UDSM SoMG (Mining Engineering, Metallurgy, Geology, Engineering Geology na Geothermal Resources)',
            'Kagua programu za astashahada na stashahada za Chuo cha Madini (MRI) Dodoma',
            'Tazama vyeti vya ufundi stadi vya VETA kwa usalama mgodini, uchorongaji, mitambo na umeme',
            'Jisajili na Bodi ya Wahandisi (ERB) mara baada ya kuhitimu ili kufanya kazi za uhandisi kisheria',
            'Jiunge na Tanzania Geological Society (TGS) kwa mtandao wa kitaaluma na mafunzo endelevu (CPD)'
          )
        )
      )
    ELSE translations
  END
WHERE slug = 'accredited-mining-geoscience-education-tanzania';

UPDATE public.knowledge_articles
SET
  body_content = CASE
    WHEN length(trim(coalesce(body_content, ''))) = 0 THEN
$en$## Mining Commission Digital Licensing & Compliance Emphasis

**Tume ya Madini** continues to emphasize end-to-end digital compliance through [portal.madini.go.tz](https://portal.madini.go.tz)—encouraging Primary Mining Licence (`PML`) holders, cooperatives, and medium-scale developers to keep annual rent accounts current, file timely quarterly production returns, and utilize official Regional Mineral Markets (**Masoko ya Madini**) for all bullion and gemstone transactions.

## Indicative Mineral Pricing & Transparent Off-Take Benchmarks

Transparent pricing remains central to small-scale mining bankability. Operators and buyers should benchmark local transactions against official Tume ya Madini indicative prices alongside international LBMA/LME spot references, factoring in assay purity, statutory Section 87 royalties, domestic refinery incentives, and refining/logistics spreads.

1. Cross-check daily gold, copper, and industrial mineral reference prices on **MineConnect Markets** before negotiating off-take terms.
2. Confirm independent fire-assay or XRF purity certificates at regional Mineral Markets prior to valuation.

## Tanzania Mining & Investment Conference (TMIC) Investment Priorities

Key themes highlighted across recent **Tanzania Mining & Investment Conference (TMIC)** dialogues include:

- Accelerating domestic mineral value addition (refining, smelting, and lapidary).
- De-risking critical and battery minerals (graphite, nickel, rare earths, lithium).
- Expanding geoscientific data coverage via the **Geological Survey of Tanzania (GST)**.
- Connecting verified local licence holders with institutional capital and compliant local-content service contractors.

> **Sector Notice:** Statutory fees, royalty benchmarks, and licensing notices are subject to official Government Notices and circulars published by the Ministry of Minerals and Tume ya Madini ([portal.madini.go.tz](https://portal.madini.go.tz)).$en$
    ELSE body_content
  END,
  translations = CASE
    WHEN coalesce(translations, '{}'::jsonb) = '{}'::jsonb THEN
      jsonb_build_object(
        'sw', jsonb_build_object(
          'title', 'Mwongozo wa Leseni wa Tume ya Madini na Taarifa ya Uwekezaji kwa Uchimbaji Mdogo',
          'subtopic_tag', 'Taarifa ya Tume & Habari za Sekta',
          'summary', 'Taarifa yenye tarehe ya sekta inayoangazia miongozo ya leseni mtandaoni ya Tume ya Madini kwa wachimbaji wadogo na wa kati, matumizi ya bei elekezi za madini na vipaumbele vya uwekezaji vya Mkutano wa Madini na Uwekezaji Tanzania (TMIC).',
          'source_authority', 'Wizara ya Madini & Tume ya Madini · Muhtasari wa TMIC',
          'body_content', $sw$## Msisitizo wa Tume ya Madini juu ya Leseni za Kidijitali na Uzingatiaji

**Tume ya Madini** inaendelea kusisitiza matumizi kamili ya mfumo wa kidijitali kupitia [portal.madini.go.tz](https://portal.madini.go.tz)—ikiwahimiza wamiliki wa leseni za uchimbaji mdogo (`PML`), vyama vya ushirika na waendelezaji wa kati kulipa ada za pango la mwaka kwa wakati, kuwasilisha taarifa za uzalishaji za robo mwaka na kutumia **Masoko ya Madini ya Mikoa** kwa miamala yote ya dhahabu na vito.

## Bei Elekezi za Madini na Uwazi katika Mikataba ya Ununuzi

Uwazi wa bei ni msingi mkuu wa kuaminika kifedha kwa wachimbaji wadogo. Wachimbaji na wanunuzi wanashauriwa kulinganisha miamala ya ndani na bei elekezi za Tume ya Madini pamoja na bei za soko la dunia (LBMA/LME), wakizingatia ubora wa madini (assay), mrabaha wa Kifungu cha 87, motisha ya viwanda vya ndani na gharama za usafishaji.

1. Kagua bei elekezi za kila siku za dhahabu, shaba na madini ya viwandani kwenye ukurasa wa **Masoko wa MineConnect** kabla ya makubaliano ya mauzo.
2. Hakikisha unatumia vyeti huru vya upimaji ubora (fire-assay au XRF) katika Masoko ya Madini ya Mikoa kabla ya uthamini.

## Vipaumbele vya Uwekezaji vya Mkutano wa Madini na Uwekezaji Tanzania (TMIC)

Mada kuu zilizopewa kipaumbele katika mijadala ya **Tanzania Mining & Investment Conference (TMIC)** ni pamoja na:

- Kuharakisha uongezaji thamani wa madini ndani ya nchi (usafishaji, uyeyushaji na ukataji vito).
- Kukuza uwekezaji katika madini mkakati na ya betri (graphite, nickel, rare earths, lithium).
- Kupanua upatikanaji wa taarifa za kijiolojia kupitia **Taasisi ya Jiolojia na Utafiti wa Madini Tanzania (GST)**.
- Kuwaunganisha wamiliki wa leseni waliothibitishwa na mitaji ya kitaasisi pamoja na wakandarasi wa huduma za kiufundi wanaozingatia Local Content.

> **Taarifa ya Sekta:** Ada za kisheria, viwango vya mrabaha na matangazo ya leseni vinaongozwa na Matangazo rasmi ya Serikali na nyaraka za Wizara ya Madini na Tume ya Madini ([portal.madini.go.tz](https://portal.madini.go.tz)).$sw$,
          'checklist', jsonb_build_array(
            'Thibitisha matangazo na miongozo ya hivi karibuni moja kwa moja kwenye portal.madini.go.tz',
            'Linganisha miamala ya ndani na bei elekezi za Tume ya Madini na bei za LBMA/LME',
            'Andaa nyaraka zilizothibitishwa za jiolojia, kadasta na Local Content kabla ya mazungumzo ya ubia (JV)',
            'Kamilisha Uthibitishaji wa Akaunti Mara Moja (One-Time Verification) kwenye MineConnect kabla ya kuchapisha fursa au huduma'
          )
        )
      )
    ELSE translations
  END
WHERE slug = 'tume-ya-madini-licensing-guidance-small-scale-mining-brief';

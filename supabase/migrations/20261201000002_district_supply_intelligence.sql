-- ============================================================================
-- MineConnect: District-Level Supply & Activity Intelligence + Live Network Counters
-- Supabase project: iapqpsxodlhvhdfsftqi
--
-- Security & Privacy Guarantees:
-- 1. Live Network Counters (`Verified Counterparties`, `Active Opportunities`,
--    `Regions Covered`) aggregate strictly verified, live, non-expired records.
-- 2. Regional (`Region (Mkoa)`) breakdown is strictly aggregated & anonymized
--    (ZERO counterparty names, ZERO exact GPS coordinates, ZERO District details).
-- 3. Full `District (Wilaya)` breakdown (`district_breakdown`) and CSV export
--    capability (`can_export`) are strictly gated server-side via
--    `public.get_user_entitlement(auth.uid())`:
--      - Active 'operator_pro' / 'institutional' (or admin): unlocked
--      - 'explorer', dormant, or signed-out (`anon`): `district_breakdown = []`
-- ============================================================================

-- 1. Canonical Tanzania Region (Mkoa) Normalizer (31 Mikoa)
CREATE OR REPLACE FUNCTION public.normalize_tz_region_label(
  p_structured_region TEXT,
  p_fallback_location TEXT
)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_haystack TEXT;
  v_regions CONSTANT TEXT[] := ARRAY[
    'Arusha', 'Dar es Salaam', 'Dodoma', 'Geita', 'Iringa', 'Kagera',
    'Katavi', 'Kigoma', 'Kilimanjaro', 'Lindi', 'Manyara', 'Mara',
    'Mbeya', 'Morogoro', 'Mtwara', 'Mwanza', 'Njombe', 'Pemba North',
    'Pemba South', 'Pwani', 'Rukwa', 'Ruvuma', 'Shinyanga', 'Simiyu',
    'Singida', 'Songwe', 'Tabora', 'Tanga', 'Unguja North', 'Unguja South',
    'Zanzibar Urban/West'
  ];
  v_reg TEXT;
BEGIN
  v_haystack := lower(
    coalesce(NULLIF(trim(coalesce(p_structured_region, '')), ''), '')
    || ' '
    || coalesce(NULLIF(trim(coalesce(p_fallback_location, '')), ''), '')
  );

  IF trim(v_haystack) = '' THEN
    RETURN NULL;
  END IF;

  FOREACH v_reg IN ARRAY v_regions LOOP
    IF position(lower(v_reg) IN v_haystack) > 0 THEN
      RETURN v_reg;
    END IF;
  END LOOP;

  -- Common aliases
  IF position('coast' IN v_haystack) > 0 THEN
    RETURN 'Pwani';
  END IF;
  IF position('zanzibar' IN v_haystack) > 0 THEN
    RETURN 'Zanzibar Urban/West';
  END IF;

  RETURN NULL;
END;
$$;

-- 2. Authoritative Live Network Counters & Tier-Gated Supply Intelligence RPC
CREATE OR REPLACE FUNCTION public.get_network_supply_intelligence()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller UUID := auth.uid();
  v_is_admin BOOLEAN := CASE WHEN v_caller IS NOT NULL THEN public.is_platform_admin(v_caller) ELSE FALSE END;
  v_ent JSONB := CASE WHEN v_caller IS NOT NULL THEN public.get_user_entitlement(v_caller) ELSE NULL END;
  v_is_paid_active BOOLEAN := FALSE;
  v_tier TEXT := 'explorer';
  v_district_unlocked BOOLEAN := FALSE;
  v_can_export BOOLEAN := FALSE;

  v_verified_counterparties INTEGER := 0;
  v_active_opportunities INTEGER := 0;
  v_active_services INTEGER := 0;
  v_regions_covered INTEGER := 0;

  v_regional_summary JSONB := '[]'::JSONB;
  v_district_breakdown JSONB := '[]'::JSONB;
BEGIN
  IF v_is_admin THEN
    v_district_unlocked := TRUE;
    v_can_export := TRUE;
  ELSIF v_ent IS NOT NULL THEN
    v_is_paid_active := coalesce((v_ent->>'is_paid_active')::BOOLEAN, FALSE);
    v_tier := coalesce(v_ent->>'subscription_tier', 'explorer');
    v_district_unlocked := v_is_paid_active AND v_tier IN ('operator_pro', 'institutional');
    v_can_export := v_is_paid_active AND coalesce((v_ent->>'can_export_markets')::BOOLEAN, FALSE);
  END IF;

  -- Live Counter 1: Verified Counterparties (real verified active profiles)
  IF to_regclass('public.profiles') IS NOT NULL THEN
    SELECT count(*)::INTEGER
    INTO v_verified_counterparties
    FROM public.profiles p
    WHERE lower(coalesce(p.verification_status, 'unverified')) = 'verified'
      AND lower(coalesce(p.status, 'active')) NOT IN ('suspended', 'banned', 'deleted');
  END IF;

  -- Live Counter 2: Active Opportunities (live, approved, verified-publisher, non-expired)
  IF to_regclass('public.opportunities') IS NOT NULL THEN
    SELECT count(*)::INTEGER
    INTO v_active_opportunities
    FROM public.opportunities o
    WHERE coalesce(o.approved, FALSE) = TRUE
      AND lower(coalesce(o.status, '')) IN ('active', 'approved')
      AND public.is_eligible_live_publisher(o.user_id)
      AND NOT (
        o.opportunity_mode = 'procurement_tender'
        AND o.submission_deadline IS NOT NULL
        AND o.submission_deadline <= NOW()
      );
  END IF;

  -- Live Active Services count
  IF to_regclass('public.services') IS NOT NULL THEN
    SELECT count(*)::INTEGER
    INTO v_active_services
    FROM public.services s
    WHERE coalesce(s.approved, FALSE) = TRUE
      AND lower(coalesce(s.status, '')) IN ('active', 'approved')
      AND public.is_eligible_live_publisher(s.user_id);
  END IF;

  -- Regional (Region / Mkoa) Aggregated Anonymized Summary (ALL callers — ZERO district/names/GPS)
  WITH live_opps AS (
    SELECT
      public.normalize_tz_region_label(o.structured_details->>'region', o.location) AS region,
      CASE WHEN o.opportunity_mode = 'procurement_tender' THEN 1 ELSE 0 END AS is_tender
    FROM public.opportunities o
    WHERE to_regclass('public.opportunities') IS NOT NULL
      AND coalesce(o.approved, FALSE) = TRUE
      AND lower(coalesce(o.status, '')) IN ('active', 'approved')
      AND public.is_eligible_live_publisher(o.user_id)
      AND NOT (
        o.opportunity_mode = 'procurement_tender'
        AND o.submission_deadline IS NOT NULL
        AND o.submission_deadline <= NOW()
      )
  ),
  live_srvs AS (
    SELECT
      public.normalize_tz_region_label(
        coalesce(
          o_reg.reg_item,
          s.structured_details->>'region'
        ),
        s.regional_coverage
      ) AS region
    FROM public.services s
    LEFT JOIN LATERAL (
      SELECT jsonb_array_elements_text(
        CASE
          WHEN jsonb_typeof(s.structured_details->'coverageRegions') = 'array'
               AND jsonb_array_length(s.structured_details->'coverageRegions') > 0
          THEN s.structured_details->'coverageRegions'
          ELSE jsonb_build_array(NULL::TEXT)
        END
      ) AS reg_item
    ) o_reg ON TRUE
    WHERE to_regclass('public.services') IS NOT NULL
      AND coalesce(s.approved, FALSE) = TRUE
      AND lower(coalesce(s.status, '')) IN ('active', 'approved')
      AND public.is_eligible_live_publisher(s.user_id)
  ),
  opp_by_region AS (
    SELECT
      region,
      count(*)::INTEGER AS active_opportunities,
      coalesce(sum(is_tender), 0)::INTEGER AS procurement_tenders
    FROM live_opps
    WHERE region IS NOT NULL
    GROUP BY region
  ),
  srv_by_region AS (
    SELECT
      region,
      count(*)::INTEGER AS verified_services
    FROM live_srvs
    WHERE region IS NOT NULL
    GROUP BY region
  ),
  merged_regions AS (
    SELECT
      coalesce(o.region, s.region) AS region,
      coalesce(o.active_opportunities, 0)::INTEGER AS active_opportunities,
      coalesce(o.procurement_tenders, 0)::INTEGER AS procurement_tenders,
      coalesce(s.verified_services, 0)::INTEGER AS verified_services,
      (coalesce(o.active_opportunities, 0) + coalesce(s.verified_services, 0))::INTEGER AS total_activity
    FROM opp_by_region o
    FULL OUTER JOIN srv_by_region s ON o.region = s.region
  )
  SELECT
    count(*)::INTEGER,
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'region', m.region,
          'active_opportunities', m.active_opportunities,
          'procurement_tenders', m.procurement_tenders,
          'verified_services', m.verified_services,
          'total_activity', m.total_activity
        )
        ORDER BY m.total_activity DESC, m.region ASC
      ),
      '[]'::JSONB
    )
  INTO v_regions_covered, v_regional_summary
  FROM merged_regions m;

  -- Tier-Gated District (Wilaya) Breakdown — STRICTLY unlocked for active Operator Pro / Institutional / Admin
  IF v_district_unlocked THEN
    WITH live_opp_districts AS (
      SELECT
        public.normalize_tz_region_label(o.structured_details->>'region', o.location) AS region,
        coalesce(
          NULLIF(trim(coalesce(o.structured_details->>'district', '')), ''),
          'Regional Desk'
        ) AS district,
        CASE WHEN o.opportunity_mode = 'procurement_tender' THEN 0 ELSE 1 END AS is_asset_opp,
        CASE WHEN o.opportunity_mode = 'procurement_tender' THEN 1 ELSE 0 END AS is_tender
      FROM public.opportunities o
      WHERE to_regclass('public.opportunities') IS NOT NULL
        AND coalesce(o.approved, FALSE) = TRUE
        AND lower(coalesce(o.status, '')) IN ('active', 'approved')
        AND public.is_eligible_live_publisher(o.user_id)
        AND NOT (
          o.opportunity_mode = 'procurement_tender'
          AND o.submission_deadline IS NOT NULL
          AND o.submission_deadline <= NOW()
        )
    ),
    live_srv_districts AS (
      SELECT
        public.normalize_tz_region_label(s.structured_details->>'region', s.regional_coverage) AS region,
        coalesce(
          NULLIF(trim(coalesce(s.structured_details->>'district', '')), ''),
          'Regional Coverage'
        ) AS district
      FROM public.services s
      WHERE to_regclass('public.services') IS NOT NULL
        AND coalesce(s.approved, FALSE) = TRUE
        AND lower(coalesce(s.status, '')) IN ('active', 'approved')
        AND public.is_eligible_live_publisher(s.user_id)
    ),
    opp_by_dist AS (
      SELECT
        region,
        district,
        count(*)::INTEGER AS active_opportunities,
        coalesce(sum(is_asset_opp), 0)::INTEGER AS asset_opportunities,
        coalesce(sum(is_tender), 0)::INTEGER AS procurement_tenders
      FROM live_opp_districts
      WHERE region IS NOT NULL
      GROUP BY region, district
    ),
    srv_by_dist AS (
      SELECT
        region,
        district,
        count(*)::INTEGER AS verified_services
      FROM live_srv_districts
      WHERE region IS NOT NULL
      GROUP BY region, district
    ),
    merged_districts AS (
      SELECT
        coalesce(o.region, s.region) AS region,
        coalesce(o.district, s.district) AS district,
        coalesce(o.active_opportunities, 0)::INTEGER AS active_opportunities,
        coalesce(o.asset_opportunities, 0)::INTEGER AS asset_opportunities,
        coalesce(o.procurement_tenders, 0)::INTEGER AS procurement_tenders,
        coalesce(s.verified_services, 0)::INTEGER AS verified_services,
        (coalesce(o.active_opportunities, 0) + coalesce(s.verified_services, 0))::INTEGER AS total_activity
      FROM opp_by_dist o
      FULL OUTER JOIN srv_by_dist s
        ON o.region = s.region AND lower(o.district) = lower(s.district)
    )
    SELECT coalesce(
      jsonb_agg(
        jsonb_build_object(
          'region', d.region,
          'district', d.district,
          'active_opportunities', d.active_opportunities,
          'asset_opportunities', d.asset_opportunities,
          'procurement_tenders', d.procurement_tenders,
          'verified_services', d.verified_services,
          'total_activity', d.total_activity
        )
        ORDER BY d.total_activity DESC, d.region ASC, d.district ASC
      ),
      '[]'::JSONB
    )
    INTO v_district_breakdown
    FROM merged_districts d;
  END IF;

  RETURN jsonb_build_object(
    'counters', jsonb_build_object(
      'verified_counterparties', coalesce(v_verified_counterparties, 0),
      'active_opportunities', coalesce(v_active_opportunities, 0),
      'active_services', coalesce(v_active_services, 0),
      'regions_covered', coalesce(v_regions_covered, 0)
    ),
    'access', jsonb_build_object(
      'district_unlocked', v_district_unlocked,
      'can_export', v_can_export
    ),
    'regional_summary', coalesce(v_regional_summary, '[]'::JSONB),
    'district_breakdown', coalesce(v_district_breakdown, '[]'::JSONB),
    'generated_at', NOW()
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.normalize_tz_region_label(TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_network_supply_intelligence() TO anon, authenticated, service_role;

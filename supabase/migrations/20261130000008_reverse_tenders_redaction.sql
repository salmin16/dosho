-- ============================================================================
-- MineConnect: Reverse Tenders & Subcontracting Desk
-- 1. Extends `public.opportunities` with:
--      - opportunity_mode ('asset_jv_offtake' | 'procurement_tender')
--      - submission_deadline TIMESTAMPTZ (auto-closes expired tenders)
--      - deliverables JSONB (structured scope / deliverables list)
-- 2. Excludes expired procurement tenders from `active_listings_count` in
--    `get_user_entitlements(uid)` so expired tenders never consume quotas.
-- 3. Strict Anti-Circumvention Server-Side Redaction:
--      - Direct `SELECT` on `public.opportunities` blocks `procurement_tender`
--        rows from `anon` and `explorer` callers (only owner, admin, or active
--        paid subscribers can read raw tender rows).
--      - `public.get_public_opportunities_feed()` returns server-side redacted
--        anonymized demand previews to `anon` / `explorer` callers with ZERO
--        issuer name, ZERO counterparty_id / slug, ZERO district / GPS, ZERO
--        site/licence names, and ZERO raw scope.
--      - `public.get_public_counterparty_profile(p_slug)` hides procurement
--        tenders from `anon` / `explorer` to prevent cross-profile correlation.
-- ============================================================================

DO $$
BEGIN
  IF to_regclass('public.opportunities') IS NOT NULL THEN
    ALTER TABLE public.opportunities
      ADD COLUMN IF NOT EXISTS opportunity_mode TEXT NOT NULL DEFAULT 'asset_jv_offtake',
      ADD COLUMN IF NOT EXISTS submission_deadline TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS deliverables JSONB NOT NULL DEFAULT '[]'::JSONB;

    ALTER TABLE public.opportunities
      DROP CONSTRAINT IF EXISTS chk_opportunities_mode;
    ALTER TABLE public.opportunities
      ADD CONSTRAINT chk_opportunities_mode
      CHECK (opportunity_mode IN ('asset_jv_offtake', 'procurement_tender'));

    ALTER TABLE public.opportunities ENABLE ROW LEVEL SECURITY;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_opportunities_mode_deadline
  ON public.opportunities (opportunity_mode, submission_deadline);

-- Backfill submission_deadline safely from `deadline` (DATE column)
DO $$
BEGIN
  IF to_regclass('public.opportunities') IS NOT NULL THEN
    UPDATE public.opportunities
    SET
      opportunity_mode = CASE
        WHEN coalesce(structured_details->>'opportunityMode', '') = 'procurement_tender'
          THEN 'procurement_tender'
        ELSE opportunity_mode
      END,
      submission_deadline = CASE
        WHEN submission_deadline IS NULL
             AND deadline IS NOT NULL
             AND deadline::TEXT ~ '^\d{4}-\d{2}-\d{2}'
          THEN (left(deadline::TEXT, 10) || 'T23:59:59Z')::TIMESTAMPTZ
        ELSE submission_deadline
      END
    WHERE submission_deadline IS NULL
       OR coalesce(structured_details->>'opportunityMode', '') = 'procurement_tender';
  END IF;
END $$;

-- 1. Trigger: sync submission_deadline & auto-close expired procurement tenders
CREATE OR REPLACE FUNCTION public.sync_opportunity_tender_deadline()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.opportunity_mode IS NULL OR NEW.opportunity_mode NOT IN ('asset_jv_offtake', 'procurement_tender') THEN
    NEW.opportunity_mode := CASE
      WHEN coalesce(NEW.structured_details->>'opportunityMode', '') = 'procurement_tender'
        THEN 'procurement_tender'
      ELSE 'asset_jv_offtake'
    END;
  END IF;

  IF NEW.submission_deadline IS NULL
     AND NEW.deadline IS NOT NULL
     AND NEW.deadline::TEXT ~ '^\d{4}-\d{2}-\d{2}' THEN
    NEW.submission_deadline := (left(NEW.deadline::TEXT, 10) || 'T23:59:59Z')::TIMESTAMPTZ;
  END IF;

  IF NEW.opportunity_mode = 'procurement_tender'
     AND NEW.submission_deadline IS NOT NULL
     AND NEW.submission_deadline <= NOW()
     AND lower(coalesce(NEW.status, '')) IN ('active', 'approved') THEN
    NEW.status := 'archived';
    NEW.approved := FALSE;
  END IF;

  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.opportunities') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_opportunities_sync_tender_deadline ON public.opportunities;
    CREATE TRIGGER trg_opportunities_sync_tender_deadline
      BEFORE INSERT OR UPDATE OF opportunity_mode, deadline, submission_deadline, status, approved, structured_details
      ON public.opportunities
      FOR EACH ROW
      EXECUTE FUNCTION public.sync_opportunity_tender_deadline();
  END IF;
END $$;

-- Helper to transition any expired active procurement tenders to closed ('archived')
CREATE OR REPLACE FUNCTION public.close_expired_procurement_tenders()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_closed INTEGER := 0;
BEGIN
  IF to_regclass('public.opportunities') IS NULL THEN
    RETURN 0;
  END IF;

  UPDATE public.opportunities
  SET status = 'archived',
      approved = FALSE,
      updated_at = NOW()
  WHERE opportunity_mode = 'procurement_tender'
    AND submission_deadline IS NOT NULL
    AND submission_deadline <= NOW()
    AND (coalesce(approved, FALSE) = TRUE OR lower(coalesce(status, '')) IN ('active', 'approved'));

  GET DIAGNOSTICS v_closed = ROW_COUNT;
  RETURN v_closed;
END;
$$;

GRANT EXECUTE ON FUNCTION public.close_expired_procurement_tenders() TO authenticated, service_role;

-- 2. Exclude expired procurement tenders from `active_listings_count` in get_user_entitlements(uid)
CREATE OR REPLACE FUNCTION public.get_user_entitlements(uid UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sub RECORD;
  v_plan RECORD;
  v_is_admin BOOLEAN := FALSE;
  v_active_listings INTEGER := 0;
  v_monthly_rfqs INTEGER := 0;
  v_tmp_count INTEGER := 0;
  v_has_sub BOOLEAN := FALSE;
  v_has_paid_history BOOLEAN := FALSE;
  v_is_paid_active BOOLEAN := FALSE;
  v_effective_plan_id TEXT := 'free';
  v_effective_status TEXT := 'active';
  v_account_state TEXT := 'free';
  v_subscription_tier TEXT := 'explorer';
  v_raw_verif_status TEXT := 'unverified';
  v_verif_status TEXT := 'unverified';
  v_verif_level TEXT := 'L0';
  v_max_listings INTEGER := 0;
  v_can_publish_directly BOOLEAN := FALSE;
BEGIN
  IF uid IS NULL THEN
    RETURN jsonb_build_object(
      'plan_id', 'free',
      'plan_name', 'Explorer',
      'subscription_tier', 'explorer',
      'verification_status', 'unverified',
      'verification_level', 'L0',
      'status', 'active',
      'account_state', 'free',
      'is_paid_active', FALSE,
      'can_publish_directly', FALSE,
      'starts_at', NULL,
      'expires_at', NULL,
      'max_active_listings', 0,
      'max_monthly_rfqs', 0,
      'active_listings_count', 0,
      'monthly_rfqs_count', 0,
      'can_access_data_room', FALSE,
      'can_export_markets', FALSE
    );
  END IF;

  IF to_regclass('public.profiles') IS NOT NULL THEN
    SELECT
      (lower(coalesce(role, '')) = 'admin'),
      lower(coalesce(verification_status, 'unverified')),
      upper(coalesce(verification_level, 'L0'))
    INTO v_is_admin, v_raw_verif_status, v_verif_level
    FROM public.profiles
    WHERE id = uid
    LIMIT 1;
  END IF;

  IF NOT coalesce(v_is_admin, FALSE) AND to_regclass('public.user_profiles') IS NOT NULL THEN
    SELECT
      (lower(coalesce(role, '')) = 'admin'),
      coalesce(v_raw_verif_status, lower(coalesce(verification_status, 'unverified'))),
      coalesce(v_verif_level, upper(coalesce(verification_level, 'L0')))
    INTO v_is_admin, v_raw_verif_status, v_verif_level
    FROM public.user_profiles
    WHERE id = uid
    LIMIT 1;
  END IF;

  v_is_admin := coalesce(v_is_admin, FALSE);

  IF v_is_admin THEN
    v_verif_status := 'verified';
    v_verif_level := 'L4';
  ELSIF v_raw_verif_status = 'verified' OR v_verif_level IN ('L1', 'L2', 'L3', 'L4') THEN
    v_verif_status := 'verified';
  ELSIF v_raw_verif_status IN ('pending', 'pending_review') THEN
    v_verif_status := 'pending_review';
  ELSIF v_raw_verif_status = 'rejected' THEN
    v_verif_status := 'rejected';
  ELSE
    v_verif_status := 'unverified';
  END IF;

  -- Strictly count ONLY Live, non-expired listings
  IF to_regclass('public.opportunities') IS NOT NULL THEN
    SELECT count(*)::INTEGER INTO v_tmp_count
    FROM public.opportunities o
    WHERE o.user_id = uid
      AND coalesce(o.approved, FALSE) = TRUE
      AND lower(coalesce(o.status, '')) IN ('active', 'approved')
      AND NOT (
        o.opportunity_mode = 'procurement_tender'
        AND o.submission_deadline IS NOT NULL
        AND o.submission_deadline <= NOW()
      );
    v_active_listings := v_active_listings + coalesce(v_tmp_count, 0);
  END IF;

  IF to_regclass('public.services') IS NOT NULL THEN
    SELECT count(*)::INTEGER INTO v_tmp_count
    FROM public.services s
    WHERE s.user_id = uid
      AND coalesce(s.approved, FALSE) = TRUE
      AND lower(coalesce(s.status, '')) IN ('active', 'approved');
    v_active_listings := v_active_listings + coalesce(v_tmp_count, 0);
  END IF;

  IF to_regclass('public.user_projects') IS NOT NULL THEN
    SELECT count(*)::INTEGER INTO v_tmp_count
    FROM public.user_projects up
    WHERE up.user_id = uid
      AND coalesce(up.approved, FALSE) = TRUE
      AND upper(coalesce(up.status, '')) IN ('APPROVED', 'VERIFIED');
    v_active_listings := v_active_listings + coalesce(v_tmp_count, 0);
  ELSIF to_regclass('public.projects') IS NOT NULL THEN
    SELECT count(*)::INTEGER INTO v_tmp_count
    FROM public.projects p
    WHERE p.user_id = uid
      AND coalesce(p.approved, FALSE) = TRUE
      AND upper(coalesce(p.status, '')) IN ('APPROVED', 'VERIFIED');
    v_active_listings := v_active_listings + coalesce(v_tmp_count, 0);
  END IF;

  IF to_regclass('public.quotes') IS NOT NULL THEN
    SELECT count(*)::INTEGER INTO v_tmp_count
    FROM public.quotes q
    WHERE q.user_id = uid
      AND q.created_at >= date_trunc('month', NOW());
    v_monthly_rfqs := v_monthly_rfqs + coalesce(v_tmp_count, 0);
  END IF;

  IF to_regclass('public.quote_requests') IS NOT NULL THEN
    SELECT count(*)::INTEGER INTO v_tmp_count
    FROM public.quote_requests qr
    WHERE qr.user_id = uid
      AND qr.created_at >= date_trunc('month', NOW());
    v_monthly_rfqs := GREATEST(v_monthly_rfqs, coalesce(v_tmp_count, 0));
  END IF;

  IF to_regclass('public.listing_inquiries') IS NOT NULL THEN
    SELECT count(*)::INTEGER INTO v_tmp_count
    FROM public.listing_inquiries li
    WHERE li.requester_id = uid
      AND li.created_at >= date_trunc('month', NOW());
    v_monthly_rfqs := v_monthly_rfqs + coalesce(v_tmp_count, 0);
  END IF;

  IF v_is_admin THEN
    SELECT * INTO v_plan FROM public.subscription_plans WHERE id = 'enterprise';
    RETURN jsonb_build_object(
      'plan_id', 'enterprise',
      'plan_name', coalesce(v_plan.name, 'Institutional / JV Desk'),
      'subscription_tier', 'institutional',
      'verification_status', 'verified',
      'verification_level', 'L4',
      'status', 'active',
      'account_state', 'active',
      'is_paid_active', TRUE,
      'can_publish_directly', TRUE,
      'starts_at', NOW(),
      'expires_at', NOW() + INTERVAL '365 days',
      'max_active_listings', -1,
      'max_monthly_rfqs', -1,
      'active_listings_count', v_active_listings,
      'monthly_rfqs_count', v_monthly_rfqs,
      'can_access_data_room', TRUE,
      'can_export_markets', TRUE
    );
  END IF;

  SELECT * INTO v_sub
  FROM public.user_subscriptions us
  WHERE us.user_id = uid
  LIMIT 1;
  v_has_sub := FOUND;

  SELECT EXISTS (
    SELECT 1 FROM public.subscription_payments sp
    WHERE sp.user_id = uid
      AND sp.plan_id <> 'free'
      AND sp.status IN ('approved', 'settled')
  ) INTO v_has_paid_history;

  IF v_has_sub THEN
    v_effective_status := v_sub.status;
    IF v_sub.status = 'active' AND v_sub.expires_at > NOW() AND v_sub.plan_id <> 'free' THEN
      v_is_paid_active := TRUE;
      v_effective_plan_id := v_sub.plan_id;
      v_account_state := 'active';
    ELSIF v_sub.plan_id <> 'free' OR v_has_paid_history THEN
      v_effective_status := CASE WHEN v_sub.expires_at <= NOW() THEN 'expired' ELSE v_sub.status END;
      v_effective_plan_id := 'free';
      v_account_state := 'dormant';
    ELSE
      v_effective_plan_id := 'free';
      v_account_state := 'free';
    END IF;
  ELSIF v_has_paid_history THEN
    v_effective_status := 'expired';
    v_effective_plan_id := 'free';
    v_account_state := 'dormant';
  END IF;

  SELECT * INTO v_plan
  FROM public.subscription_plans sp
  WHERE sp.id = v_effective_plan_id;

  IF NOT FOUND THEN
    SELECT * INTO v_plan FROM public.subscription_plans WHERE id = 'free';
  END IF;

  v_subscription_tier := CASE
    WHEN v_is_paid_active AND coalesce(v_plan.id, 'free') = 'enterprise' THEN 'institutional'
    WHEN v_is_paid_active AND coalesce(v_plan.id, 'free') = 'pro' THEN 'operator_pro'
    ELSE 'explorer'
  END;

  v_max_listings := CASE WHEN v_is_paid_active THEN coalesce(v_plan.max_active_listings, 0) ELSE 0 END;
  v_can_publish_directly :=
    v_is_paid_active
    AND v_verif_status = 'verified'
    AND (v_max_listings < 0 OR v_active_listings < v_max_listings);

  RETURN jsonb_build_object(
    'plan_id', coalesce(v_plan.id, 'free'),
    'plan_name', coalesce(v_plan.name, 'Explorer'),
    'subscription_tier', v_subscription_tier,
    'verification_status', v_verif_status,
    'verification_level', v_verif_level,
    'status', v_effective_status,
    'account_state', v_account_state,
    'is_paid_active', v_is_paid_active,
    'can_publish_directly', v_can_publish_directly,
    'starts_at', CASE WHEN v_has_sub THEN v_sub.starts_at ELSE NULL END,
    'expires_at', CASE WHEN v_has_sub THEN v_sub.expires_at ELSE NULL END,
    'max_active_listings', v_max_listings,
    'max_monthly_rfqs', CASE WHEN v_is_paid_active THEN coalesce(v_plan.max_monthly_rfqs, 0) ELSE 0 END,
    'active_listings_count', v_active_listings,
    'monthly_rfqs_count', v_monthly_rfqs,
    'can_access_data_room', coalesce(v_plan.can_access_data_room, FALSE) AND v_is_paid_active,
    'can_export_markets', coalesce(v_plan.can_export_markets, FALSE) AND v_is_paid_active
  );
END;
$$;

-- Ensure `anon` can safely evaluate RLS helper functions returning FALSE when uid IS NULL
GRANT EXECUTE ON FUNCTION public.is_platform_admin(UUID) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_active_paid_subscriber(UUID) TO anon, authenticated, service_role;

-- 3. Strict Direct-Table RLS on `public.opportunities`
-- Prevents `anon` and `explorer` callers from EVER querying raw `procurement_tender` rows via PostgREST!
DO $$
BEGIN
  IF to_regclass('public.opportunities') IS NOT NULL THEN
    ALTER TABLE public.opportunities ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "opportunities_select_approved_own_or_admin" ON public.opportunities;
    CREATE POLICY "opportunities_select_approved_own_or_admin"
      ON public.opportunities
      FOR SELECT
      TO anon, authenticated
      USING (
        (auth.uid() IS NOT NULL AND auth.uid() = user_id)
        OR (auth.uid() IS NOT NULL AND public.is_platform_admin(auth.uid()))
        OR (
          coalesce(approved, FALSE) = TRUE
          AND lower(coalesce(status, '')) IN ('active', 'approved')
          AND public.is_eligible_live_publisher(user_id)
          AND NOT (
            opportunity_mode = 'procurement_tender'
            AND submission_deadline IS NOT NULL
            AND submission_deadline <= NOW()
          )
          AND (
            opportunity_mode <> 'procurement_tender'
            OR (auth.uid() IS NOT NULL AND public.is_active_paid_subscriber(auth.uid()))
          )
        )
      );
  END IF;
END $$;

-- 4. Server-Side Redacted Public Opportunities Discovery RPC
-- Returns full records to paid subscribers / owners / admins, and strictly anonymized
-- demand previews (Region only, zero issuer name/ID/slug/district/GPS/site/licence/scope)
-- for `procurement_tender` rows to `anon` and `explorer` callers.
CREATE OR REPLACE FUNCTION public.get_public_opportunities_feed()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller UUID := auth.uid();
  v_is_admin BOOLEAN := CASE WHEN v_caller IS NOT NULL THEN public.is_platform_admin(v_caller) ELSE FALSE END;
  v_is_paid BOOLEAN := CASE WHEN v_caller IS NOT NULL THEN public.is_active_paid_subscriber(v_caller) ELSE FALSE END;
  v_can_unmask_tenders BOOLEAN := v_is_admin OR v_is_paid;
  v_rows JSONB := '[]'::JSONB;
BEGIN
  IF to_regclass('public.opportunities') IS NULL THEN
    RETURN '[]'::JSONB;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      CASE
        WHEN o.opportunity_mode = 'procurement_tender'
             AND NOT v_can_unmask_tenders
             AND (v_caller IS NULL OR o.user_id <> v_caller)
        THEN
          -- STRICT SERVER-SIDE ANONYMIZATION (ZERO OFF-PLATFORM CLUES)
          jsonb_build_object(
            'id', o.id,
            'user_id', NULL,
            'counterparty_slug', NULL,
            'is_redacted_tender', TRUE,
            'opportunity_mode', 'procurement_tender',
            'title', 'Verified Operator — ' ||
              COALESCE(
                NULLIF(trim(coalesce(o.structured_details->>'tenderDiscipline', '')), ''),
                NULLIF(trim(coalesce(o.structured_details->>'categoryLabel', '')), ''),
                'Subcontract'
              ) || ' Tender',
            'organization', 'Verified Operator',
            'category', o.category,
            'location', COALESCE(
              NULLIF(trim(coalesce(o.structured_details->>'region', '')), ''),
              'Tanzania'
            ),
            'deadline', o.deadline,
            'submission_deadline', o.submission_deadline,
            'compensation_usd', 0,
            'description', 'Anonymized procurement & subcontracting demand preview from a verified Tanzanian mining operator. Upgrade to Operator Pro or Institutional / JV Desk to reveal the counterparty identity, district placement, full deliverables, and bid submission.',
            'requirements', '[]'::JSONB,
            'deliverables', '[]'::JSONB,
            'structured_details', jsonb_strip_nulls(
              jsonb_build_object(
                'opportunityMode', 'procurement_tender',
                'redacted', TRUE,
                'region', COALESCE(NULLIF(trim(coalesce(o.structured_details->>'region', '')), ''), 'Tanzania'),
                'primaryCommodity', o.structured_details->'primaryCommodity',
                'commodity', o.structured_details->'commodity',
                'categoryLabel', o.structured_details->'categoryLabel',
                'tenderDiscipline', o.structured_details->'tenderDiscipline'
              )
            ),
            'attachments', NULL,
            'reference_code', 'TND-' || upper(substr(replace(o.id::TEXT, '-', ''), 1, 6)),
            'status', o.status,
            'approved', o.approved,
            'is_featured', coalesce(o.is_featured, FALSE),
            'created_at', o.created_at,
            'updated_at', o.updated_at
          )
        ELSE
          -- FULL UNMASKED RECORD (Asset/JV/Offtake OR Paid Subscriber / Owner / Admin)
          jsonb_build_object(
            'id', o.id,
            'user_id', o.user_id,
            'counterparty_slug', (
              SELECT p.slug
              FROM public.profiles p
              WHERE p.id = o.user_id
              LIMIT 1
            ),
            'is_redacted_tender', FALSE,
            'opportunity_mode', o.opportunity_mode,
            'title', o.title,
            'organization', o.organization,
            'category', o.category,
            'location', o.location,
            'deadline', o.deadline,
            'submission_deadline', o.submission_deadline,
            'compensation_usd', o.compensation_usd,
            'description', o.description,
            'requirements', to_jsonb(COALESCE(o.requirements, ARRAY[]::TEXT[])),
            'deliverables', COALESCE(o.deliverables, '[]'::JSONB),
            'structured_details', o.structured_details,
            'attachments', CASE WHEN v_can_unmask_tenders OR (v_caller IS NOT NULL AND o.user_id = v_caller) THEN o.attachments ELSE NULL END,
            'reference_code', o.reference_code,
            'status', o.status,
            'approved', o.approved,
            'is_featured', coalesce(o.is_featured, FALSE),
            'created_at', o.created_at,
            'updated_at', o.updated_at
          )
      END
      ORDER BY coalesce(o.is_featured, FALSE) DESC, o.created_at DESC
    ),
    '[]'::JSONB
  )
  INTO v_rows
  FROM public.opportunities o
  WHERE coalesce(o.approved, FALSE) = TRUE
    AND lower(coalesce(o.status, '')) IN ('active', 'approved')
    AND public.is_eligible_live_publisher(o.user_id)
    AND NOT (
      o.opportunity_mode = 'procurement_tender'
      AND o.submission_deadline IS NOT NULL
      AND o.submission_deadline <= NOW()
    );

  RETURN v_rows;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_opportunities_feed() TO anon, authenticated, service_role;

-- 5. Anti-Correlation Guard on `/counterparty/[slug]`:
-- Never leak active `procurement_tender` listings on a public counterparty profile
-- to `anon` or `explorer` visitors (only paid subscribers, owner, or admins see them).
CREATE OR REPLACE FUNCTION public.get_public_counterparty_profile(p_slug TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller UUID := auth.uid();
  v_lookup TEXT;
  v_profile RECORD;
  v_is_verified BOOLEAN := FALSE;
  v_can_show_live_listings BOOLEAN := FALSE;
  v_can_view_tenders BOOLEAN := FALSE;
  v_display_name TEXT;
  v_applicant_type TEXT;
  v_opps JSONB := '[]'::JSONB;
  v_services JSONB := '[]'::JSONB;
BEGIN
  v_lookup := lower(trim(coalesce(p_slug, '')));
  IF length(v_lookup) < 2 OR length(v_lookup) > 120 THEN
    RETURN jsonb_build_object('available', FALSE);
  END IF;

  IF to_regclass('public.profiles') IS NULL THEN
    RETURN jsonb_build_object('available', FALSE);
  END IF;

  SELECT
    p.id,
    p.slug,
    p.full_name,
    p.company_name,
    p.role,
    p.status,
    p.verification_status,
    p.verification_level,
    p.verified_at,
    p.applicant_type,
    p.public_summary,
    p.operating_region,
    p.operating_district
  INTO v_profile
  FROM public.profiles p
  WHERE lower(coalesce(p.slug, '')) = v_lookup
     OR (
       v_lookup ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       AND p.id::TEXT = v_lookup
     )
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('available', FALSE);
  END IF;

  v_is_verified :=
    lower(coalesce(v_profile.status, 'active')) <> 'suspended'
    AND (
      lower(coalesce(v_profile.verification_status, '')) = 'verified'
      OR upper(coalesce(v_profile.verification_level, '')) IN ('L1', 'L2', 'L3', 'L4')
      OR lower(coalesce(v_profile.role, '')) = 'admin'
    );

  IF NOT v_is_verified THEN
    RETURN jsonb_build_object('available', FALSE);
  END IF;

  v_can_show_live_listings := public.is_eligible_live_publisher(v_profile.id);
  v_can_view_tenders :=
    v_caller IS NOT NULL
    AND (
      v_caller = v_profile.id
      OR public.is_platform_admin(v_caller)
      OR public.is_active_paid_subscriber(v_caller)
    );

  v_display_name := COALESCE(
    NULLIF(trim(coalesce(v_profile.company_name, '')), ''),
    NULLIF(trim(coalesce(v_profile.full_name, '')), ''),
    'Verified Counterparty'
  );

  v_applicant_type := NULLIF(trim(coalesce(v_profile.applicant_type, '')), '');
  IF v_applicant_type IS NULL AND to_regclass('public.verification_submissions') IS NOT NULL THEN
    SELECT NULLIF(trim(coalesce(vs.applicant_type, '')), '')
    INTO v_applicant_type
    FROM public.verification_submissions vs
    WHERE vs.user_id = v_profile.id
      AND lower(coalesce(vs.status, '')) = 'approved'
    ORDER BY vs.reviewed_at DESC NULLS LAST, vs.created_at DESC
    LIMIT 1;
  END IF;
  v_applicant_type := COALESCE(v_applicant_type, 'company');

  IF v_can_show_live_listings AND to_regclass('public.opportunities') IS NOT NULL THEN
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', o.id,
          'user_id', o.user_id,
          'opportunity_mode', o.opportunity_mode,
          'title', o.title,
          'organization', o.organization,
          'category', o.category,
          'location', o.location,
          'deadline', o.deadline,
          'submission_deadline', o.submission_deadline,
          'compensation_usd', o.compensation_usd,
          'description', o.description,
          'requirements', COALESCE(o.requirements, ARRAY[]::TEXT[]),
          'deliverables', COALESCE(o.deliverables, '[]'::JSONB),
          'reference_code', o.reference_code,
          'status', o.status,
          'approved', o.approved,
          'created_at', o.created_at,
          'structured_details', jsonb_strip_nulls(
            jsonb_build_object(
              'opportunityMode', o.opportunity_mode,
              'commodity', o.structured_details->'commodity',
              'region', o.structured_details->'region',
              'district', o.structured_details->'district',
              'customCategory', o.structured_details->'customCategory',
              'coverImageUrl', o.structured_details->'coverImageUrl',
              'dealStructure', o.structured_details->'dealStructure',
              'tenementType', o.structured_details->'tenementType',
              'locationPrecision', o.structured_details->'locationPrecision',
              'tenderDiscipline', o.structured_details->'tenderDiscipline'
            )
          )
        )
        ORDER BY o.created_at DESC
      ),
      '[]'::JSONB
    )
    INTO v_opps
    FROM public.opportunities o
    WHERE o.user_id = v_profile.id
      AND coalesce(o.approved, FALSE) = TRUE
      AND lower(coalesce(o.status, '')) IN ('active', 'approved')
      AND NOT (
        o.opportunity_mode = 'procurement_tender'
        AND o.submission_deadline IS NOT NULL
        AND o.submission_deadline <= NOW()
      )
      AND (
        o.opportunity_mode <> 'procurement_tender'
        OR v_can_view_tenders
      );
  END IF;

  IF v_can_show_live_listings AND to_regclass('public.services') IS NOT NULL THEN
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', s.id,
          'user_id', s.user_id,
          'service_name', s.service_name,
          'provider_organization', s.provider_organization,
          'expertise_area', s.expertise_area,
          'regional_coverage', s.regional_coverage,
          'rate_or_pricing_model', s.rate_or_pricing_model,
          'estimated_rate_usd', s.estimated_rate_usd,
          'scope_description', s.scope_description,
          'certifications', s.certifications,
          'reference_code', s.reference_code,
          'status', s.status,
          'approved', s.approved,
          'created_at', s.created_at,
          'structured_details', jsonb_strip_nulls(
            jsonb_build_object(
              'region', s.structured_details->'region',
              'district', s.structured_details->'district',
              'customCategory', s.structured_details->'customCategory',
              'rateModel', s.structured_details->'rateModel',
              'mobilizationRegions', s.structured_details->'mobilizationRegions',
              'locationPrecision', s.structured_details->'locationPrecision'
            )
          )
        )
        ORDER BY s.created_at DESC
      ),
      '[]'::JSONB
    )
    INTO v_services
    FROM public.services s
    WHERE s.user_id = v_profile.id
      AND coalesce(s.approved, FALSE) = TRUE
      AND lower(coalesce(s.status, '')) IN ('active', 'approved');
  END IF;

  RETURN jsonb_build_object(
    'available', TRUE,
    'counterparty_id', v_profile.id::TEXT,
    'slug', COALESCE(NULLIF(trim(coalesce(v_profile.slug, '')), ''), public.slugify_counterparty_name(v_display_name)),
    'display_name', v_display_name,
    'applicant_type', v_applicant_type,
    'verification_status', 'verified',
    'verified_at', v_profile.verified_at,
    'operating_region', NULLIF(trim(coalesce(v_profile.operating_region, '')), ''),
    'operating_district', NULLIF(trim(coalesce(v_profile.operating_district, '')), ''),
    'summary', NULLIF(trim(coalesce(v_profile.public_summary, '')), ''),
    'opportunities', v_opps,
    'services', v_services
  );
END;
$$;

-- 6. Allow 'Tender Bid' inquiry_type in public.listing_inquiries (preserving RFQ quota RLS)
DO $$
DECLARE
  v_con_name TEXT;
BEGIN
  IF to_regclass('public.listing_inquiries') IS NOT NULL THEN
    FOR v_con_name IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.listing_inquiries'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) ILIKE '%inquiry_type%'
    LOOP
      EXECUTE format('ALTER TABLE public.listing_inquiries DROP CONSTRAINT IF EXISTS %I', v_con_name);
    END LOOP;

    ALTER TABLE public.listing_inquiries ENABLE ROW LEVEL SECURITY;

    ALTER TABLE public.listing_inquiries
      ADD CONSTRAINT chk_listing_inquiries_type
      CHECK (
        inquiry_type IN (
          'RFQ',
          'Tender Bid',
          'Expression of Interest',
          'Technical Due Diligence',
          'Direct Contact'
        )
      );
  END IF;
END $$;

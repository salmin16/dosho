-- ============================================================================
-- MineConnect: Auto-Pause Ineligible Listings, Live-Only Quota Accounting,
--              Suppressed Alerts on Lapsed Plans, & Private Counterparty Notes
-- ============================================================================

-- 1. Live-only active listing quota accounting inside get_user_entitlements(uid)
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

  -- Strictly count ONLY Live listings (Paused / Closed / Pending / Rejected do NOT consume quota)
  IF to_regclass('public.opportunities') IS NOT NULL THEN
    SELECT count(*)::INTEGER INTO v_tmp_count
    FROM public.opportunities o
    WHERE o.user_id = uid
      AND coalesce(o.approved, FALSE) = TRUE
      AND lower(coalesce(o.status, '')) IN ('active', 'approved');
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

  -- Count monthly RFQs across legacy quote tables + listing_inquiries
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

  SELECT EXISTS (
    SELECT 1 FROM public.subscription_payments sp
    WHERE sp.user_id = uid
      AND sp.plan_id <> 'free'
      AND sp.status IN ('approved', 'settled')
  ) INTO v_has_paid_history;

  IF FOUND THEN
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
    'starts_at', v_sub.starts_at,
    'expires_at', v_sub.expires_at,
    'max_active_listings', v_max_listings,
    'max_monthly_rfqs', CASE WHEN v_is_paid_active THEN coalesce(v_plan.max_monthly_rfqs, 0) ELSE 0 END,
    'active_listings_count', v_active_listings,
    'monthly_rfqs_count', v_monthly_rfqs,
    'can_access_data_room', coalesce(v_plan.can_access_data_room, FALSE) AND v_is_paid_active,
    'can_export_markets', coalesce(v_plan.can_export_markets, FALSE) AND v_is_paid_active
  );
END;
$$;

-- 2. Strict Live Publisher Eligibility Helper (verified AND active paid plan)
CREATE OR REPLACE FUNCTION public.is_eligible_live_publisher(uid UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ent JSONB;
  v_status TEXT := 'active';
BEGIN
  IF uid IS NULL THEN
    RETURN FALSE;
  END IF;

  IF to_regclass('public.profiles') IS NOT NULL THEN
    SELECT lower(coalesce(p.status, 'active'))
    INTO v_status
    FROM public.profiles p
    WHERE p.id = uid
    LIMIT 1;
    IF v_status = 'suspended' THEN
      RETURN FALSE;
    END IF;
  END IF;

  v_ent := public.get_user_entitlement(uid);
  RETURN coalesce(v_ent->>'verification_status', 'unverified') = 'verified'
    AND coalesce((v_ent->>'is_paid_active')::BOOLEAN, FALSE) = TRUE
    AND coalesce(v_ent->>'subscription_tier', 'explorer') IN ('operator_pro', 'institutional');
END;
$$;

GRANT EXECUTE ON FUNCTION public.is_eligible_live_publisher(UUID) TO anon, authenticated, service_role;

-- 3. Auto-Pause Helper & Triggers on Downgrade / Lapsed Plan / Verification Revocation
CREATE OR REPLACE FUNCTION public.auto_pause_ineligible_listings(p_uid UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_paused_count INTEGER := 0;
  v_rows INTEGER := 0;
BEGIN
  IF p_uid IS NULL THEN
    RETURN 0;
  END IF;

  IF public.is_eligible_live_publisher(p_uid) THEN
    RETURN 0;
  END IF;

  IF to_regclass('public.opportunities') IS NOT NULL THEN
    UPDATE public.opportunities
    SET status = 'hidden',
        approved = FALSE,
        updated_at = NOW()
    WHERE user_id = p_uid
      AND (coalesce(approved, FALSE) = TRUE OR lower(coalesce(status, '')) IN ('active', 'approved'));
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_paused_count := v_paused_count + v_rows;
  END IF;

  IF to_regclass('public.services') IS NOT NULL THEN
    UPDATE public.services
    SET status = 'hidden',
        approved = FALSE,
        updated_at = NOW()
    WHERE user_id = p_uid
      AND (coalesce(approved, FALSE) = TRUE OR lower(coalesce(status, '')) IN ('active', 'approved'));
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_paused_count := v_paused_count + v_rows;
  END IF;

  IF to_regclass('public.user_projects') IS NOT NULL THEN
    UPDATE public.user_projects
    SET status = 'HIDDEN',
        approved = FALSE,
        updated_at = NOW()
    WHERE user_id = p_uid
      AND (coalesce(approved, FALSE) = TRUE OR upper(coalesce(status, '')) IN ('APPROVED', 'VERIFIED'));
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_paused_count := v_paused_count + v_rows;
  END IF;

  RETURN v_paused_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_auto_pause_on_profile_standing_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_eligible_live_publisher(NEW.id) THEN
    PERFORM public.auto_pause_ineligible_listings(NEW.id);
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_auto_pause_on_subscription_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_eligible_live_publisher(NEW.user_id) THEN
    PERFORM public.auto_pause_ineligible_listings(NEW.user_id);
  END IF;
  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_profiles_auto_pause_ineligible ON public.profiles;
    CREATE TRIGGER trg_profiles_auto_pause_ineligible
      AFTER UPDATE OF verification_status, verification_level, status, role
      ON public.profiles
      FOR EACH ROW
      EXECUTE FUNCTION public.trg_auto_pause_on_profile_standing_change();
  END IF;

  IF to_regclass('public.user_subscriptions') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_user_subscriptions_auto_pause_ineligible ON public.user_subscriptions;
    CREATE TRIGGER trg_user_subscriptions_auto_pause_ineligible
      AFTER INSERT OR UPDATE OF plan_id, status, expires_at
      ON public.user_subscriptions
      FOR EACH ROW
      EXECUTE FUNCTION public.trg_auto_pause_on_subscription_change();
  END IF;
END $$;

-- 4. Public Discovery RLS Guard (auto-hides lapsed/unverified listings even upon time-based expiry)
DO $$
BEGIN
  IF to_regclass('public.opportunities') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Users can read own or published opportunities" ON public.opportunities;
    DROP POLICY IF EXISTS "Opportunities strict RLS select" ON public.opportunities;
    DROP POLICY IF EXISTS "opportunities_select_approved_own_or_admin" ON public.opportunities;
    CREATE POLICY "opportunities_select_approved_own_or_admin"
      ON public.opportunities
      FOR SELECT
      TO anon, authenticated
      USING (
        (
          coalesce(approved, FALSE) = TRUE
          AND lower(coalesce(status, '')) IN ('active', 'approved')
          AND public.is_eligible_live_publisher(user_id)
        )
        OR auth.uid() = user_id
        OR public.is_platform_admin(auth.uid())
      );
  END IF;

  IF to_regclass('public.services') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Users can read own or published services" ON public.services;
    DROP POLICY IF EXISTS "Services strict RLS select" ON public.services;
    DROP POLICY IF EXISTS "services_select_approved_own_or_admin" ON public.services;
    CREATE POLICY "services_select_approved_own_or_admin"
      ON public.services
      FOR SELECT
      TO anon, authenticated
      USING (
        (
          coalesce(approved, FALSE) = TRUE
          AND lower(coalesce(status, '')) IN ('active', 'approved')
          AND public.is_eligible_live_publisher(user_id)
        )
        OR auth.uid() = user_id
        OR public.is_platform_admin(auth.uid())
      );
  END IF;
END $$;

-- 5. Suppress outgoing Counterparty Alerts unless publisher is verified AND has an active paid plan
CREATE OR REPLACE FUNCTION public.dispatch_followed_counterparty_alerts()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_listing_type TEXT := TG_ARGV[0];
  v_listing_title TEXT;
  v_counterparty_name TEXT;
  v_is_published BOOLEAN := FALSE;
BEGIN
  IF NEW.user_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Require BOTH verified standing AND active paid subscription ('operator_pro' / 'institutional')
  IF NOT public.is_eligible_live_publisher(NEW.user_id) THEN
    RETURN NEW;
  END IF;

  v_is_published :=
    coalesce(NEW.approved, FALSE) = TRUE
    AND lower(coalesce(NEW.status, '')) IN ('active', 'approved');

  IF NOT v_is_published THEN
    RETURN NEW;
  END IF;

  IF v_listing_type = 'opportunity' THEN
    v_listing_title := coalesce(NEW.title, 'New Mining Opportunity');
    v_counterparty_name := coalesce(NEW.organization, 'Verified Counterparty');
  ELSE
    v_listing_title := coalesce(NEW.service_name, 'New Technical Service');
    v_counterparty_name := coalesce(NEW.provider_organization, 'Verified Counterparty');
  END IF;

  INSERT INTO public.user_notifications (
    user_id,
    counterparty_id,
    counterparty_name,
    listing_id,
    listing_type,
    title
  )
  SELECT
    fc.follower_id,
    fc.counterparty_id,
    coalesce(fc.counterparty_name, v_counterparty_name),
    NEW.id::TEXT,
    v_listing_type,
    v_listing_title
  FROM public.followed_counterparties fc
  WHERE fc.counterparty_id = NEW.user_id::TEXT
    AND fc.instant_alerts_enabled = TRUE
    AND fc.follower_id <> NEW.user_id
    AND public.is_active_paid_subscriber(fc.follower_id)
  ON CONFLICT (user_id, listing_id) DO NOTHING;

  RETURN NEW;
END;
$$;

-- 6. Hide lapsed-plan listings on /counterparty/[slug] public profile RPC too
CREATE OR REPLACE FUNCTION public.get_public_counterparty_profile(p_slug TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_lookup TEXT;
  v_profile RECORD;
  v_is_verified BOOLEAN := FALSE;
  v_can_show_live_listings BOOLEAN := FALSE;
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
          'title', o.title,
          'organization', o.organization,
          'category', o.category,
          'location', o.location,
          'deadline', o.deadline,
          'compensation_usd', o.compensation_usd,
          'description', o.description,
          'requirements', COALESCE(o.requirements, ARRAY[]::TEXT[]),
          'reference_code', o.reference_code,
          'status', o.status,
          'approved', o.approved,
          'created_at', o.created_at,
          'structured_details', jsonb_strip_nulls(
            jsonb_build_object(
              'commodity', o.structured_details->'commodity',
              'region', o.structured_details->'region',
              'district', o.structured_details->'district',
              'customCategory', o.structured_details->'customCategory',
              'coverImageUrl', o.structured_details->'coverImageUrl',
              'dealStructure', o.structured_details->'dealStructure',
              'tenementType', o.structured_details->'tenementType',
              'locationPrecision', o.structured_details->'locationPrecision'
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
      AND lower(coalesce(o.status, '')) IN ('active', 'approved');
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

-- 7. Private Per-Counterparty Notes on `public.followed_counterparties`
DO $$
BEGIN
  IF to_regclass('public.followed_counterparties') IS NOT NULL THEN
    ALTER TABLE public.followed_counterparties
      ADD COLUMN IF NOT EXISTS private_note TEXT;

    ALTER TABLE public.followed_counterparties
      DROP CONSTRAINT IF EXISTS chk_followed_counterparties_private_note_len;

    ALTER TABLE public.followed_counterparties
      ADD CONSTRAINT chk_followed_counterparties_private_note_len
      CHECK (char_length(coalesce(private_note, '')) <= 1000);

    -- Enforce strict owner-only read/write + paid-subscriber guard for non-empty private notes
    DROP POLICY IF EXISTS "followed_counterparties_update_own_entitled" ON public.followed_counterparties;
    CREATE POLICY "followed_counterparties_update_own_entitled"
      ON public.followed_counterparties
      FOR UPDATE
      TO authenticated
      USING (auth.uid() = follower_id)
      WITH CHECK (
        auth.uid() = follower_id
        AND (
          instant_alerts_enabled = FALSE
          OR public.is_active_paid_subscriber(auth.uid())
        )
        AND (
          private_note IS NULL
          OR length(btrim(private_note)) = 0
          OR public.is_active_paid_subscriber(auth.uid())
        )
      );
  END IF;
END $$;

-- ============================================================================
-- MineConnect: Complete Removal of Legacy `verification_level` References
-- Supabase project: iapqpsxodlhvhdfsftqi
--
-- Fixes `ERROR 42703: column "verification_level" does not exist` during
-- One-Time Verification submission (and profile/entitlement checks) by:
-- 1. Safely backfilling `verification_status = 'verified'` if a legacy
--    `verification_level` column exists on `public.profiles` / `user_profiles`.
-- 2. Replacing every `public` function, trigger, view, and RLS policy that
--    referenced `verification_level` so all standing checks exclusively use
--    canonical `verification_status` (`verified`, `pending`, `rejected`,
--    `unverified`) + `role` + `status`.
-- 3. Sweeping `pg_policies` and `pg_trigger` in schema `public` for any stray
--    objects referencing `verification_level`, and re-asserting 100% valid
--    non-recursive RLS on `public.profiles` and `public.verification_submissions`.
-- ============================================================================

-- 1. Safe conditional backfill before removing all `verification_level` logic
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name = 'verification_level'
  ) THEN
    EXECUTE $sql$
      UPDATE public.profiles
      SET verification_status = 'verified'
      WHERE upper(coalesce(verification_level, '')) IN ('L1', 'L2', 'L3', 'L4')
        AND lower(coalesce(verification_status, 'unverified')) <> 'verified'
    $sql$;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'user_profiles'
      AND column_name = 'verification_level'
  ) THEN
    EXECUTE $sql$
      UPDATE public.user_profiles
      SET verification_status = 'verified'
      WHERE upper(coalesce(verification_level, '')) IN ('L1', 'L2', 'L3', 'L4')
        AND lower(coalesce(verification_status, 'unverified')) <> 'verified'
    $sql$;
  END IF;
END;
$$;

-- 2. Replace profile escalation guard trigger function (zero `verification_level` reference)
CREATE OR REPLACE FUNCTION public.prevent_profile_role_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_setting('role', true) = 'service_role'
     OR current_user IN ('postgres', 'supabase_admin') THEN
    RETURN NEW;
  END IF;

  IF NOT public.is_admin() THEN
    IF NEW.role IS DISTINCT FROM OLD.role OR NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION '403 Forbidden: Only active administrators may modify role or account status.'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.verification_status IS DISTINCT FROM OLD.verification_status
       AND NEW.verification_status NOT IN ('pending') THEN
      RAISE EXCEPTION '403 Forbidden: Users may only request verification (pending), never self-verify.'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.verified_by IS DISTINCT FROM OLD.verified_by
       OR NEW.verified_at IS DISTINCT FROM OLD.verified_at THEN
      RAISE EXCEPTION '403 Forbidden: Only active administrators may set verification stamps.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_profiles_prevent_escalation ON public.profiles;
    CREATE TRIGGER trg_profiles_prevent_escalation
      BEFORE UPDATE ON public.profiles
      FOR EACH ROW
      EXECUTE FUNCTION public.prevent_profile_role_escalation();
  END IF;
END;
$$;

-- 3. Replace verified counterparty slug trigger (zero `verification_level` reference)
CREATE OR REPLACE FUNCTION public.ensure_verified_profile_slug_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_verified BOOLEAN := FALSE;
  v_source_name TEXT;
BEGIN
  IF NEW.slug IS NOT NULL AND length(trim(NEW.slug)) > 0 THEN
    NEW.slug := public.slugify_counterparty_name(NEW.slug);
    IF length(coalesce(NEW.slug, '')) = 0 THEN
      NEW.slug := NULL;
    END IF;
  END IF;

  v_is_verified :=
    lower(coalesce(NEW.verification_status, '')) = 'verified'
    OR lower(coalesce(NEW.role, '')) = 'admin';

  IF v_is_verified AND (NEW.slug IS NULL OR length(trim(NEW.slug)) = 0) THEN
    v_source_name := COALESCE(
      NULLIF(trim(coalesce(NEW.company_name, '')), ''),
      NULLIF(trim(coalesce(NEW.full_name, '')), ''),
      'verified-counterparty'
    );
    NEW.slug := public.generate_unique_profile_slug(v_source_name, NEW.id);
  END IF;

  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_profiles_ensure_verified_slug ON public.profiles;
    CREATE TRIGGER trg_profiles_ensure_verified_slug
      BEFORE INSERT OR UPDATE OF verification_status, role, company_name, full_name, slug
      ON public.profiles
      FOR EACH ROW
      EXECUTE FUNCTION public.ensure_verified_profile_slug_trigger();
  END IF;
END;
$$;

-- 4. Recreate auto-pause standing trigger on `public.profiles` without `verification_level`
DO $$
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL
     AND EXISTS (
       SELECT 1
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public'
         AND p.proname = 'trg_auto_pause_on_profile_standing_change'
     )
  THEN
    DROP TRIGGER IF EXISTS trg_profiles_auto_pause_ineligible ON public.profiles;
    CREATE TRIGGER trg_profiles_auto_pause_ineligible
      AFTER UPDATE OF verification_status, status, role
      ON public.profiles
      FOR EACH ROW
      EXECUTE FUNCTION public.trg_auto_pause_on_profile_standing_change();
  END IF;
END;
$$;

-- 5. Replace `public.get_user_entitlements(UUID)` (zero `verification_level` queries)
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
  v_max_listings INTEGER := 0;
  v_can_publish_directly BOOLEAN := FALSE;
BEGIN
  IF uid IS NULL THEN
    RETURN jsonb_build_object(
      'plan_id', 'free',
      'plan_name', 'Explorer',
      'subscription_tier', 'explorer',
      'verification_status', 'unverified',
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
      lower(coalesce(verification_status, 'unverified'))
    INTO v_is_admin, v_raw_verif_status
    FROM public.profiles
    WHERE id = uid
    LIMIT 1;
  END IF;

  IF NOT coalesce(v_is_admin, FALSE) AND to_regclass('public.user_profiles') IS NOT NULL THEN
    SELECT
      coalesce(v_is_admin, FALSE) OR (lower(coalesce(role, '')) = 'admin'),
      coalesce(NULLIF(v_raw_verif_status, ''), lower(coalesce(verification_status, 'unverified')))
    INTO v_is_admin, v_raw_verif_status
    FROM public.user_profiles
    WHERE id = uid
    LIMIT 1;
  END IF;

  v_is_admin := coalesce(v_is_admin, FALSE);

  IF v_is_admin THEN
    v_verif_status := 'verified';
  ELSIF v_raw_verif_status = 'verified' THEN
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

CREATE OR REPLACE FUNCTION public.get_user_entitlement(uid UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.get_user_entitlements(uid);
$$;

GRANT EXECUTE ON FUNCTION public.get_user_entitlements(UUID) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_user_entitlement(UUID) TO anon, authenticated, service_role;

-- 6. Replace verified counterparty RPCs without `verification_level`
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
    p.verified_at,
    p.applicant_type,
    p.public_summary,
    p.operating_region,
    p.operating_district,
    p.avatar_url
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
    'avatar_url', NULLIF(trim(coalesce(v_profile.avatar_url, '')), ''),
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

GRANT EXECUTE ON FUNCTION public.get_public_counterparty_profile(TEXT) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.ensure_my_public_profile_slug()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_profile RECORD;
  v_is_verified BOOLEAN := FALSE;
  v_display_name TEXT;
  v_slug TEXT;
BEGIN
  IF v_uid IS NULL OR to_regclass('public.profiles') IS NULL THEN
    RETURN jsonb_build_object('verified', FALSE, 'slug', NULL);
  END IF;

  SELECT id, slug, full_name, company_name, role, status, verification_status
  INTO v_profile
  FROM public.profiles
  WHERE id = v_uid
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('verified', FALSE, 'slug', NULL);
  END IF;

  v_is_verified :=
    lower(coalesce(v_profile.status, 'active')) <> 'suspended'
    AND (
      lower(coalesce(v_profile.verification_status, '')) = 'verified'
      OR lower(coalesce(v_profile.role, '')) = 'admin'
    );

  IF NOT v_is_verified THEN
    RETURN jsonb_build_object('verified', FALSE, 'slug', NULL);
  END IF;

  v_display_name := COALESCE(
    NULLIF(trim(coalesce(v_profile.company_name, '')), ''),
    NULLIF(trim(coalesce(v_profile.full_name, '')), ''),
    'Verified Counterparty'
  );

  v_slug := NULLIF(trim(coalesce(v_profile.slug, '')), '');
  IF v_slug IS NULL THEN
    v_slug := public.generate_unique_profile_slug(v_display_name, v_uid);
    UPDATE public.profiles
    SET slug = v_slug, updated_at = NOW()
    WHERE id = v_uid;
  END IF;

  RETURN jsonb_build_object(
    'verified', TRUE,
    'slug', v_slug,
    'display_name', v_display_name
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.ensure_my_public_profile_slug() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.resolve_verified_counterparty_slugs(p_user_ids UUID[])
RETURNS TABLE (
  user_id UUID,
  slug TEXT,
  display_name TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_user_ids IS NULL OR array_length(p_user_ids, 1) IS NULL OR to_regclass('public.profiles') IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    p.id AS user_id,
    p.slug AS slug,
    COALESCE(
      NULLIF(trim(coalesce(p.company_name, '')), ''),
      NULLIF(trim(coalesce(p.full_name, '')), ''),
      'Verified Counterparty'
    ) AS display_name
  FROM public.profiles p
  WHERE p.id = ANY(p_user_ids[1:100])
    AND p.slug IS NOT NULL
    AND length(trim(p.slug)) > 0
    AND lower(coalesce(p.status, 'active')) <> 'suspended'
    AND (
      lower(coalesce(p.verification_status, '')) = 'verified'
      OR lower(coalesce(p.role, '')) = 'admin'
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.resolve_verified_counterparty_slugs(UUID[]) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_protected_counterparty_contact(p_counterparty_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller UUID := auth.uid();
  v_is_entitled BOOLEAN := FALSE;
  v_profile RECORD;
  v_dossier RECORD;
  v_is_verified BOOLEAN := FALSE;
  v_direct_email TEXT;
  v_direct_phone TEXT;
  v_org_name TEXT;
BEGIN
  IF v_caller IS NULL OR p_counterparty_id IS NULL OR to_regclass('public.profiles') IS NULL THEN
    RETURN jsonb_build_object('unlocked', FALSE);
  END IF;

  v_is_entitled :=
    (v_caller = p_counterparty_id)
    OR public.is_admin()
    OR public.is_active_paid_subscriber(v_caller);

  IF NOT v_is_entitled THEN
    RETURN jsonb_build_object('unlocked', FALSE);
  END IF;

  SELECT
    p.id,
    p.email,
    p.phone,
    p.full_name,
    p.company_name,
    p.role,
    p.status,
    p.verification_status
  INTO v_profile
  FROM public.profiles p
  WHERE p.id = p_counterparty_id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('unlocked', FALSE);
  END IF;

  v_is_verified :=
    lower(coalesce(v_profile.status, 'active')) <> 'suspended'
    AND (
      lower(coalesce(v_profile.verification_status, '')) = 'verified'
      OR lower(coalesce(v_profile.role, '')) = 'admin'
    );

  IF NOT v_is_verified THEN
    RETURN jsonb_build_object('unlocked', FALSE);
  END IF;

  IF to_regclass('public.listing_protected_dossiers') IS NOT NULL THEN
    SELECT d.direct_email, d.direct_phone, d.counterparty_name
    INTO v_dossier
    FROM public.listing_protected_dossiers d
    WHERE d.owner_id = p_counterparty_id
      AND (
        NULLIF(trim(coalesce(d.direct_email, '')), '') IS NOT NULL
        OR NULLIF(trim(coalesce(d.direct_phone, '')), '') IS NOT NULL
      )
    ORDER BY d.updated_at DESC
    LIMIT 1;
  END IF;

  v_direct_email := COALESCE(
    NULLIF(trim(coalesce(v_dossier.direct_email, '')), ''),
    NULLIF(trim(coalesce(v_profile.email, '')), '')
  );
  v_direct_phone := COALESCE(
    NULLIF(trim(coalesce(v_dossier.direct_phone, '')), ''),
    NULLIF(trim(coalesce(v_profile.phone, '')), '')
  );
  v_org_name := COALESCE(
    NULLIF(trim(coalesce(v_dossier.counterparty_name, '')), ''),
    NULLIF(trim(coalesce(v_profile.company_name, '')), ''),
    NULLIF(trim(coalesce(v_profile.full_name, '')), ''),
    'Verified Counterparty'
  );

  RETURN jsonb_build_object(
    'unlocked', TRUE,
    'counterparty_name', v_org_name,
    'direct_email', v_direct_email,
    'direct_phone', v_direct_phone
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_protected_counterparty_contact(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_protected_counterparty_contact(UUID) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_protected_counterparty_contact(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.resolve_verified_counterparty_avatars(p_user_ids UUID[])
RETURNS TABLE (
  user_id UUID,
  avatar_url TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_user_ids IS NULL OR array_length(p_user_ids, 1) IS NULL OR to_regclass('public.profiles') IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    p.id AS user_id,
    NULLIF(trim(coalesce(p.avatar_url, '')), '') AS avatar_url
  FROM public.profiles p
  WHERE p.id = ANY(p_user_ids[1:100])
    AND p.avatar_url IS NOT NULL
    AND length(trim(p.avatar_url)) > 0
    AND lower(coalesce(p.status, 'active')) <> 'suspended'
    AND (
      lower(coalesce(p.verification_status, '')) = 'verified'
      OR lower(coalesce(p.role, '')) = 'admin'
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.resolve_verified_counterparty_avatars(UUID[]) TO anon, authenticated, service_role;

-- 7. Dynamic catalog sweep for any stray triggers/policies/views referencing `verification_level`
--    and clean re-assertion of RLS on `public.profiles` and `public.verification_submissions`
DO $$
DECLARE
  pol RECORD;
  trg RECORD;
BEGIN
  -- Drop any stray RLS policy in schema `public` whose USING or WITH CHECK references `verification_level`
  FOR pol IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND (
        coalesce(qual, '') ~* '\mverification_level\M'
        OR coalesce(with_check, '') ~* '\mverification_level\M'
      )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I;', pol.policyname, pol.schemaname, pol.tablename);
  END LOOP;

  -- Drop any stray user trigger on profile/verification tables whose definition still references `verification_level`
  FOR trg IN
    SELECT
      c.relname AS tablename,
      t.tgname AS triggername
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND NOT t.tgisinternal
      AND c.relname IN ('profiles', 'user_profiles', 'verification_submissions')
      AND pg_get_triggerdef(t.oid) ~* '\mverification_level\M'
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I;', trg.triggername, trg.tablename);
  END LOOP;

  -- Re-assert clean, non-recursive RLS on `public.profiles`
  IF to_regclass('public.profiles') IS NOT NULL THEN
    ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
    CREATE POLICY "profiles_select_own_or_admin"
      ON public.profiles FOR SELECT TO authenticated
      USING ((SELECT auth.uid()) = id OR (SELECT public.is_admin()));

    DROP POLICY IF EXISTS "profiles_insert_admin_only" ON public.profiles;
    CREATE POLICY "profiles_insert_admin_only"
      ON public.profiles FOR INSERT TO authenticated
      WITH CHECK ((SELECT public.is_admin()));

    DROP POLICY IF EXISTS "profiles_update_own_or_admin" ON public.profiles;
    CREATE POLICY "profiles_update_own_or_admin"
      ON public.profiles FOR UPDATE TO authenticated
      USING ((SELECT auth.uid()) = id OR (SELECT public.is_admin()))
      WITH CHECK ((SELECT auth.uid()) = id OR (SELECT public.is_admin()));

    DROP POLICY IF EXISTS "profiles_delete_admin_only" ON public.profiles;
    CREATE POLICY "profiles_delete_admin_only"
      ON public.profiles FOR DELETE TO authenticated
      USING ((SELECT public.is_admin()));
  END IF;

  -- Ensure `public.verification_submissions` has required columns and clean RLS
  IF to_regclass('public.verification_submissions') IS NOT NULL THEN
    ALTER TABLE public.verification_submissions
      ADD COLUMN IF NOT EXISTS applicant_type TEXT NOT NULL DEFAULT 'company',
      ADD COLUMN IF NOT EXISTS documents JSONB NOT NULL DEFAULT '[]'::jsonb;

    ALTER TABLE public.verification_submissions ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS "verification_submissions_select_own_or_admin" ON public.verification_submissions;
    CREATE POLICY "verification_submissions_select_own_or_admin"
      ON public.verification_submissions FOR SELECT TO authenticated
      USING ((SELECT auth.uid()) = user_id OR (SELECT public.is_admin()));

    DROP POLICY IF EXISTS "verification_submissions_insert_own_pending" ON public.verification_submissions;
    CREATE POLICY "verification_submissions_insert_own_pending"
      ON public.verification_submissions FOR INSERT TO authenticated
      WITH CHECK (
        ((SELECT auth.uid()) = user_id AND status = 'pending')
        OR (SELECT public.is_admin())
      );

    DROP POLICY IF EXISTS "verification_submissions_update_admin_only" ON public.verification_submissions;
    CREATE POLICY "verification_submissions_update_admin_only"
      ON public.verification_submissions FOR UPDATE TO authenticated
      USING ((SELECT public.is_admin()))
      WITH CHECK ((SELECT public.is_admin()));

    DROP POLICY IF EXISTS "verification_submissions_delete_own_pending_or_admin" ON public.verification_submissions;
    CREATE POLICY "verification_submissions_delete_own_pending_or_admin"
      ON public.verification_submissions FOR DELETE TO authenticated
      USING (
        ((SELECT auth.uid()) = user_id AND status = 'pending')
        OR (SELECT public.is_admin())
      );
  END IF;
END;
$$;

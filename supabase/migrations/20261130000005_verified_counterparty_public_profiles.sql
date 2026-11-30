-- ============================================================================
-- MineConnect: Verified Counterparty Public Profile Links (/counterparty/[slug])
-- 1. Adds URL-safe unique `slug` + optional public profile fields to `public.profiles`
-- 2. Auto-generates & backfills clean slugs for verified counterparties
-- 3. Exposes strict public-only SECURITY DEFINER RPCs:
--      - public.get_public_counterparty_profile(p_slug TEXT)
--      - public.ensure_my_public_profile_slug()
--      - public.resolve_verified_counterparty_slugs(p_user_ids UUID[])
--    Privacy boundary:
--      - NEVER exposes email, phone, KYC files, government IDs, admin notes,
--        attachments, or listing_protected_dossiers.
--      - Returns { available: false } for nonexistent, unverified, or suspended
--        accounts without leaking account existence.
-- ============================================================================

DO $$
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    ALTER TABLE public.profiles
      ADD COLUMN IF NOT EXISTS slug TEXT,
      ADD COLUMN IF NOT EXISTS applicant_type TEXT,
      ADD COLUMN IF NOT EXISTS public_summary TEXT,
      ADD COLUMN IF NOT EXISTS operating_region TEXT,
      ADD COLUMN IF NOT EXISTS operating_district TEXT;
  END IF;

  IF to_regclass('public.user_profiles') IS NOT NULL THEN
    ALTER TABLE public.user_profiles
      ADD COLUMN IF NOT EXISTS slug TEXT;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_slug_lower_unique
  ON public.profiles (lower(slug))
  WHERE slug IS NOT NULL AND length(trim(slug)) > 0;

-- 1. Deterministic URL-safe slugifier
CREATE OR REPLACE FUNCTION public.slugify_counterparty_name(p_raw TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT left(
    trim(BOTH '-' FROM regexp_replace(lower(coalesce(p_raw, '')), '[^a-z0-9]+', '-', 'g')),
    48
  );
$$;

-- 2. Unique slug generator against public.profiles
CREATE OR REPLACE FUNCTION public.generate_unique_profile_slug(p_name TEXT, p_uid UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_base TEXT;
  v_candidate TEXT;
  v_suffix INTEGER := 2;
  v_exists BOOLEAN := FALSE;
BEGIN
  v_base := public.slugify_counterparty_name(p_name);
  IF v_base IS NULL OR length(v_base) < 2 THEN
    v_base := 'counterparty-' || substr(replace(coalesce(p_uid::TEXT, gen_random_uuid()::TEXT), '-', ''), 1, 6);
  END IF;

  v_candidate := v_base;
  LOOP
    SELECT EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE lower(p.slug) = lower(v_candidate)
        AND (p_uid IS NULL OR p.id <> p_uid)
    ) INTO v_exists;

    EXIT WHEN NOT v_exists;

    v_candidate := left(v_base, 42) || '-' || v_suffix::TEXT;
    v_suffix := v_suffix + 1;
    IF v_suffix > 50 THEN
      v_candidate := left(v_base, 39) || '-' || substr(replace(coalesce(p_uid::TEXT, gen_random_uuid()::TEXT), '-', ''), 1, 8);
      EXIT;
    END IF;
  END LOOP;

  RETURN v_candidate;
END;
$$;

-- 3. Trigger: auto-generate clean unique slug whenever a profile becomes verified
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
    OR upper(coalesce(NEW.verification_level, '')) IN ('L1', 'L2', 'L3', 'L4')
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
      BEFORE INSERT OR UPDATE OF verification_status, verification_level, role, company_name, full_name, slug
      ON public.profiles
      FOR EACH ROW
      EXECUTE FUNCTION public.ensure_verified_profile_slug_trigger();
  END IF;
END $$;

-- 4. Backfill slugs (and applicant_type) for existing verified/admin profiles
DO $$
DECLARE
  r RECORD;
  v_slug TEXT;
  v_app_type TEXT;
BEGIN
  IF to_regclass('public.profiles') IS NULL THEN
    RETURN;
  END IF;

  FOR r IN
    SELECT id, company_name, full_name, applicant_type
    FROM public.profiles
    WHERE (
      lower(coalesce(verification_status, '')) = 'verified'
      OR upper(coalesce(verification_level, '')) IN ('L1', 'L2', 'L3', 'L4')
      OR lower(coalesce(role, '')) = 'admin'
    )
    ORDER BY created_at ASC NULLS LAST
  LOOP
    v_app_type := r.applicant_type;
    IF v_app_type IS NULL AND to_regclass('public.verification_submissions') IS NOT NULL THEN
      SELECT vs.applicant_type
      INTO v_app_type
      FROM public.verification_submissions vs
      WHERE vs.user_id = r.id
        AND lower(coalesce(vs.status, '')) = 'approved'
      ORDER BY vs.reviewed_at DESC NULLS LAST, vs.created_at DESC
      LIMIT 1;
    END IF;

    v_slug := public.generate_unique_profile_slug(
      COALESCE(
        NULLIF(trim(coalesce(r.company_name, '')), ''),
        NULLIF(trim(coalesce(r.full_name, '')), ''),
        'verified-counterparty'
      ),
      r.id
    );

    UPDATE public.profiles
    SET
      slug = COALESCE(NULLIF(trim(coalesce(slug, '')), ''), v_slug),
      applicant_type = COALESCE(applicant_type, v_app_type)
    WHERE id = r.id;
  END LOOP;
END $$;

-- 5. Strict Public-Only Counterparty Profile Lookup RPC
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

  -- Public active Opportunities ONLY (strictly allowlisted public fields; zero private attachments/contacts/admin notes)
  IF to_regclass('public.opportunities') IS NOT NULL THEN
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
      AND (coalesce(o.approved, FALSE) = TRUE OR lower(coalesce(o.status, '')) IN ('active', 'approved'))
      AND lower(coalesce(o.status, 'pending')) NOT IN ('hidden', 'archived', 'rejected', 'flagged', 'pending', 'suspended');
  END IF;

  -- Public active Technical Services ONLY (strictly allowlisted public fields; zero private attachments/contacts/admin notes)
  IF to_regclass('public.services') IS NOT NULL THEN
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
      AND (coalesce(s.approved, FALSE) = TRUE OR lower(coalesce(s.status, '')) IN ('active', 'approved'))
      AND lower(coalesce(s.status, 'pending')) NOT IN ('hidden', 'archived', 'rejected', 'flagged', 'pending', 'suspended');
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

GRANT EXECUTE ON FUNCTION public.get_public_counterparty_profile(TEXT) TO anon, authenticated, service_role;

-- 6. Authenticated owner helper: ensures and returns caller's own public profile slug if verified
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

  SELECT id, slug, full_name, company_name, role, status, verification_status, verification_level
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
      OR upper(coalesce(v_profile.verification_level, '')) IN ('L1', 'L2', 'L3', 'L4')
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

-- 7. Batch public slug resolver for cards, detail modals, and Followed Counterparties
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
      OR upper(coalesce(p.verification_level, '')) IN ('L1', 'L2', 'L3', 'L4')
      OR lower(coalesce(p.role, '')) = 'admin'
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.resolve_verified_counterparty_slugs(UUID[]) TO anon, authenticated, service_role;

-- ============================================================================
-- MineConnect: Secure Profile Picture / Company Logo Storage & Anti-Circumvention
-- Supabase project: iapqpsxodlhvhdfsftqi
--
-- Security guarantees:
-- 1. Dedicated public-read `avatars` storage bucket (completely separate from
--    private KYC/verification buckets) enforcing 2 MB cap & JPEG/PNG/WebP ONLY
--    (explicitly rejecting SVG, HTML, and executable MIME types).
-- 2. Strict storage.objects RLS: public SELECT; INSERT/UPDATE/DELETE strictly
--    restricted to `auth.uid()::text = (storage.foldername(name))[1]`.
-- 3. `public.update_my_profile_avatar(p_avatar_url)` validates that any saved
--    avatar URL belongs to the caller's own `avatars/<uid>/` folder with a safe
--    raster extension (jpg/jpeg/png/webp).
-- 4. Anti-circumvention: `public.get_public_opportunities_feed()` returns
--    `avatar_url = NULL` on anonymized Reverse Tenders for `anon` and `explorer`
--    so free users cannot trace tender issuers via profile photos.
-- ============================================================================

-- 1. Add `avatar_url` column to `public.profiles` (and `public.user_profiles` if present)
DO $$
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    ALTER TABLE public.profiles
      ADD COLUMN IF NOT EXISTS avatar_url TEXT;

    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.profiles'::regclass
        AND conname = 'chk_profiles_avatar_url_safe'
    ) THEN
      ALTER TABLE public.profiles
        ADD CONSTRAINT chk_profiles_avatar_url_safe
        CHECK (
          avatar_url IS NULL
          OR (
            char_length(avatar_url) <= 1000
            AND avatar_url ~* '^https?://'
          )
        );
    END IF;
  END IF;

  IF to_regclass('public.user_profiles') IS NOT NULL THEN
    ALTER TABLE public.user_profiles
      ADD COLUMN IF NOT EXISTS avatar_url TEXT;
  END IF;
END;
$$;

-- 2. Dedicated `avatars` Storage Bucket & Strict Owner-Scoped Storage RLS
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'buckets'
  ) THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'avatars',
      'avatars',
      TRUE,
      2097152,
      ARRAY['image/jpeg', 'image/png', 'image/webp']
    )
    ON CONFLICT (id) DO UPDATE
      SET public = TRUE,
          file_size_limit = 2097152,
          allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];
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
    DROP POLICY IF EXISTS "avatars_public_select" ON storage.objects;
    CREATE POLICY "avatars_public_select"
      ON storage.objects
      FOR SELECT
      TO anon, authenticated
      USING (bucket_id = 'avatars');

    DROP POLICY IF EXISTS "avatars_owner_insert" ON storage.objects;
    CREATE POLICY "avatars_owner_insert"
      ON storage.objects
      FOR INSERT
      TO authenticated
      WITH CHECK (
        bucket_id = 'avatars'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
        AND lower(coalesce(storage.extension(name), '')) IN ('jpg', 'jpeg', 'png', 'webp')
      );

    DROP POLICY IF EXISTS "avatars_owner_update" ON storage.objects;
    CREATE POLICY "avatars_owner_update"
      ON storage.objects
      FOR UPDATE
      TO authenticated
      USING (
        bucket_id = 'avatars'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
      )
      WITH CHECK (
        bucket_id = 'avatars'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
        AND lower(coalesce(storage.extension(name), '')) IN ('jpg', 'jpeg', 'png', 'webp')
      );

    DROP POLICY IF EXISTS "avatars_owner_delete" ON storage.objects;
    CREATE POLICY "avatars_owner_delete"
      ON storage.objects
      FOR DELETE
      TO authenticated
      USING (
        bucket_id = 'avatars'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
      );
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN NULL;
END;
$$;

-- 3. Authenticated Self-Service Avatar URL Updater (validates caller folder & safe extension)
CREATE OR REPLACE FUNCTION public.update_my_profile_avatar(p_avatar_url TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_clean TEXT := NULLIF(trim(coalesce(p_avatar_url, '')), '');
  v_expected_fragment TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF v_clean IS NOT NULL THEN
    v_expected_fragment := '/storage/v1/object/public/avatars/' || v_uid::text || '/';
    IF char_length(v_clean) > 1000
       OR v_clean !~* '^https?://'
       OR position(lower(v_expected_fragment) IN lower(v_clean)) = 0
       OR lower(v_clean) !~ '\.(jpg|jpeg|png|webp)(\?[^#]*)?$'
    THEN
      RAISE EXCEPTION 'Invalid avatar URL: must be a JPEG, PNG, or WebP inside your own avatars folder';
    END IF;
  END IF;

  IF to_regclass('public.profiles') IS NOT NULL THEN
    UPDATE public.profiles
    SET avatar_url = v_clean,
        updated_at = NOW()
    WHERE id = v_uid;
  END IF;

  IF to_regclass('public.user_profiles') IS NOT NULL THEN
    UPDATE public.user_profiles
    SET avatar_url = v_clean,
        updated_at = NOW()
    WHERE id = v_uid;
  END IF;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'avatar_url', v_clean
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.update_my_profile_avatar(TEXT) TO authenticated, service_role;

-- 4. Update `public.get_public_opportunities_feed()` with Strict Avatar Redaction on Anonymized Reverse Tenders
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
          -- STRICT SERVER-SIDE ANONYMIZATION (ZERO OFF-PLATFORM CLUES, ZERO AVATAR URL)
          jsonb_build_object(
            'id', o.id,
            'user_id', NULL,
            'counterparty_slug', NULL,
            'avatar_url', NULL,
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
            'avatar_url', (
              SELECT NULLIF(trim(coalesce(p.avatar_url, '')), '')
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

-- 5. Update `public.get_public_counterparty_profile(p_slug TEXT)` to include `avatar_url`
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

-- 6. Batch Verified Counterparty Avatar Resolver (for Followed Counterparties & unmasked cards)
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
      OR upper(coalesce(p.verification_level, '')) IN ('L1', 'L2', 'L3', 'L4')
      OR lower(coalesce(p.role, '')) = 'admin'
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.resolve_verified_counterparty_avatars(UUID[]) TO anon, authenticated, service_role;

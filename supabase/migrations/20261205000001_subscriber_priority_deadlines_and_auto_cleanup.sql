-- ==============================================================================
-- Migration: 20261205000001_subscriber_priority_deadlines_and_auto_cleanup.sql
-- Purpose:
--   1. Automatic subscription-based post priority (`Institutional / JV Desk` ->
--      `Operator Pro` -> standard certified) without any manual "urgent" toggle.
--   2. Flexible timeline support (`deadline_at TIMESTAMPTZ NULL` for Custom
--      Closing Deadline vs. `NULL` for Ongoing / Open-Ended) across both
--      `public.opportunities` and `public.services`.
--   3. Deterministic feed ranking:
--      (1) Subscription Tier Priority (`priority_rank ASC`)
--      (2) Active timed deadlines closing soonest (`deadline_at ASC NULLS LAST`)
--      (3) Newest post date (`published_at DESC`).
--   4. Immediate exclusion of expired posts (`deadline_at IS NOT NULL AND deadline_at <= NOW()`)
--      across RLS policies, Opportunities, Services, and 31-Region GIS Map while
--      preserving Reverse Tender server-side anonymization and Verify-Once Publish-Freely.
--   5. Deduplicated 24-hour pre-expiry author notifications (in-app + email queue)
--      tracked via `expiry_notified_at` (auto-reset when deadline is extended).
--   6. Permanent automatic deletion of expired posts + safe attachment cleanup
--      queue scheduled via CI-safe conditional `pg_cron` registration.
-- Target: Supabase PostgreSQL (MineConnect · project iapqpsxodlhvhdfsftqi)
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. SCHEMA ENHANCEMENTS (`opportunities`, `services`, `user_notifications`)
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.opportunities') IS NOT NULL THEN
    ALTER TABLE public.opportunities
      ADD COLUMN IF NOT EXISTS deadline_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      ADD COLUMN IF NOT EXISTS publisher_tier TEXT NOT NULL DEFAULT 'explorer',
      ADD COLUMN IF NOT EXISTS priority_rank SMALLINT NOT NULL DEFAULT 3,
      ADD COLUMN IF NOT EXISTS expiry_notified_at TIMESTAMPTZ;

    -- Allow legacy `deadline` (DATE) column to be NULL for Ongoing / Open-Ended listings
    BEGIN
      ALTER TABLE public.opportunities ALTER COLUMN deadline DROP NOT NULL;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;

    -- Backfill `published_at` from `created_at`
    UPDATE public.opportunities
    SET published_at = COALESCE(created_at, NOW())
    WHERE published_at IS NULL OR published_at > COALESCE(created_at, NOW()) + INTERVAL '1 minute';

    -- Backfill `deadline_at` from `submission_deadline` or legacy `deadline` (DATE)
    UPDATE public.opportunities
    SET deadline_at = COALESCE(
      submission_deadline,
      CASE
        WHEN deadline IS NOT NULL
             AND deadline::TEXT ~ '^\d{4}-\d{2}-\d{2}'
          THEN (left(deadline::TEXT, 10) || 'T23:59:59Z')::TIMESTAMPTZ
        ELSE NULL
      END
    )
    WHERE deadline_at IS NULL;

    CREATE INDEX IF NOT EXISTS idx_opportunities_priority_deadline_published
      ON public.opportunities (priority_rank ASC, deadline_at ASC NULLS LAST, published_at DESC)
      WHERE approved = TRUE;

    CREATE INDEX IF NOT EXISTS idx_opportunities_deadline_expiry
      ON public.opportunities (deadline_at)
      WHERE deadline_at IS NOT NULL;
  END IF;

  IF to_regclass('public.services') IS NOT NULL THEN
    ALTER TABLE public.services
      ADD COLUMN IF NOT EXISTS deadline_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      ADD COLUMN IF NOT EXISTS publisher_tier TEXT NOT NULL DEFAULT 'explorer',
      ADD COLUMN IF NOT EXISTS priority_rank SMALLINT NOT NULL DEFAULT 3,
      ADD COLUMN IF NOT EXISTS expiry_notified_at TIMESTAMPTZ;

    UPDATE public.services
    SET published_at = COALESCE(created_at, NOW())
    WHERE published_at IS NULL OR published_at > COALESCE(created_at, NOW()) + INTERVAL '1 minute';

    CREATE INDEX IF NOT EXISTS idx_services_priority_deadline_published
      ON public.services (priority_rank ASC, deadline_at ASC NULLS LAST, published_at DESC)
      WHERE approved = TRUE;

    CREATE INDEX IF NOT EXISTS idx_services_deadline_expiry
      ON public.services (deadline_at)
      WHERE deadline_at IS NOT NULL;
  END IF;

  IF to_regclass('public.user_notifications') IS NOT NULL THEN
    ALTER TABLE public.user_notifications
      ADD COLUMN IF NOT EXISTS notification_type TEXT NOT NULL DEFAULT 'counterparty_post',
      ADD COLUMN IF NOT EXISTS message TEXT,
      ADD COLUMN IF NOT EXISTS action_url TEXT,
      ADD COLUMN IF NOT EXISTS deadline_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS email_queued_at TIMESTAMPTZ;

    -- Allow both counterparty post alerts and pre-expiry warnings per listing
    BEGIN
      ALTER TABLE public.user_notifications
        DROP CONSTRAINT IF EXISTS user_notifications_user_id_listing_id_key;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;

    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = 'user_notifications_user_listing_type_key'
        AND conrelid = 'public.user_notifications'::regclass
    ) THEN
      ALTER TABLE public.user_notifications
        ADD CONSTRAINT user_notifications_user_listing_type_key
        UNIQUE (user_id, listing_id, notification_type);
    END IF;
  END IF;
END;
$$;

-- ------------------------------------------------------------------------------
-- 2. EMAIL DISPATCH & STORAGE CLEANUP QUEUES (100% RLS ENABLED)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.listing_expiry_email_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  recipient_email TEXT NOT NULL,
  recipient_name TEXT,
  listing_id UUID NOT NULL,
  listing_type TEXT NOT NULL CHECK (listing_type IN ('opportunity', 'service')),
  listing_title TEXT NOT NULL,
  reference_code TEXT,
  deadline_at TIMESTAMPTZ NOT NULL,
  edit_url TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (listing_type, listing_id, deadline_at)
);

ALTER TABLE public.listing_expiry_email_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.listing_expiry_email_queue FROM anon, authenticated;
GRANT ALL ON public.listing_expiry_email_queue TO service_role;
GRANT SELECT ON public.listing_expiry_email_queue TO authenticated;

DROP POLICY IF EXISTS "expiry_email_queue_admin_read" ON public.listing_expiry_email_queue;
CREATE POLICY "expiry_email_queue_admin_read"
  ON public.listing_expiry_email_queue
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_admin()));

CREATE TABLE IF NOT EXISTS public.listing_storage_cleanup_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_name TEXT NOT NULL DEFAULT 'verification-documents',
  storage_path TEXT NOT NULL,
  listing_type TEXT NOT NULL CHECK (listing_type IN ('opportunity', 'service')),
  listing_id UUID NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'deleted', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ,
  UNIQUE (bucket_name, storage_path)
);

ALTER TABLE public.listing_storage_cleanup_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.listing_storage_cleanup_queue FROM anon, authenticated;
GRANT ALL ON public.listing_storage_cleanup_queue TO service_role;

DROP POLICY IF EXISTS "storage_cleanup_queue_admin_read" ON public.listing_storage_cleanup_queue;
CREATE POLICY "storage_cleanup_queue_admin_read"
  ON public.listing_storage_cleanup_queue
  FOR SELECT
  TO authenticated
  USING ((SELECT public.is_admin()));

-- ------------------------------------------------------------------------------
-- 3. AUTOMATIC SUBSCRIBER TIER PRIORITY HELPER & TRIGGERS
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.resolve_publisher_priority(uid UUID)
RETURNS TABLE (
  tier TEXT,
  priority_rank SMALLINT,
  is_priority BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ent JSONB;
  v_tier TEXT := 'explorer';
BEGIN
  IF uid IS NULL THEN
    RETURN QUERY SELECT 'explorer'::TEXT, 3::SMALLINT, FALSE;
    RETURN;
  END IF;

  v_ent := public.get_user_entitlement(uid);
  v_tier := coalesce(v_ent->>'subscription_tier', 'explorer');

  IF v_tier = 'institutional' THEN
    RETURN QUERY SELECT 'institutional'::TEXT, 1::SMALLINT, TRUE;
  ELSIF v_tier = 'operator_pro' THEN
    RETURN QUERY SELECT 'operator_pro'::TEXT, 2::SMALLINT, TRUE;
  ELSE
    RETURN QUERY SELECT 'explorer'::TEXT, 3::SMALLINT, FALSE;
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.resolve_publisher_priority(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.sync_opportunity_priority_and_deadline()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prio RECORD;
BEGIN
  -- Resolve automatic subscription priority (no manual urgent flag needed)
  SELECT * INTO v_prio FROM public.resolve_publisher_priority(NEW.user_id);
  NEW.publisher_tier := COALESCE(v_prio.tier, 'explorer');
  NEW.priority_rank := COALESCE(v_prio.priority_rank, 3);
  IF COALESCE(v_prio.is_priority, FALSE) THEN
    NEW.is_featured := TRUE;
  END IF;

  IF NEW.published_at IS NULL THEN
    NEW.published_at := COALESCE(NEW.created_at, NOW());
  END IF;

  -- Synchronize flexible deadline (`deadline_at`, `submission_deadline`, and DATE `deadline`)
  IF NEW.deadline_at IS NULL AND NEW.submission_deadline IS NOT NULL THEN
    NEW.deadline_at := NEW.submission_deadline;
  END IF;

  IF NEW.deadline_at IS NULL
     AND NEW.deadline IS NOT NULL
     AND NEW.deadline::TEXT ~ '^\d{4}-\d{2}-\d{2}' THEN
    NEW.deadline_at := (left(NEW.deadline::TEXT, 10) || 'T23:59:59Z')::TIMESTAMPTZ;
  END IF;

  IF NEW.deadline_at IS NOT NULL THEN
    NEW.submission_deadline := NEW.deadline_at;
    NEW.deadline := (NEW.deadline_at AT TIME ZONE 'UTC')::DATE;
  ELSE
    NEW.submission_deadline := NULL;
    NEW.deadline := NULL;
  END IF;

  -- Reset pre-expiry warning marker whenever author extends deadline or switches to Ongoing
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.deadline_at IS NULL AND OLD.deadline_at IS NOT NULL)
       OR (NEW.deadline_at IS NOT NULL AND OLD.deadline_at IS NOT NULL AND NEW.deadline_at > OLD.deadline_at)
       OR (NEW.deadline_at IS NOT NULL AND OLD.deadline_at IS NULL) THEN
      NEW.expiry_notified_at := NULL;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_service_priority_and_deadline()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prio RECORD;
BEGIN
  SELECT * INTO v_prio FROM public.resolve_publisher_priority(NEW.user_id);
  NEW.publisher_tier := COALESCE(v_prio.tier, 'explorer');
  NEW.priority_rank := COALESCE(v_prio.priority_rank, 3);
  IF COALESCE(v_prio.is_priority, FALSE) THEN
    NEW.is_featured := TRUE;
  END IF;

  IF NEW.published_at IS NULL THEN
    NEW.published_at := COALESCE(NEW.created_at, NOW());
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF (NEW.deadline_at IS NULL AND OLD.deadline_at IS NOT NULL)
       OR (NEW.deadline_at IS NOT NULL AND OLD.deadline_at IS NOT NULL AND NEW.deadline_at > OLD.deadline_at)
       OR (NEW.deadline_at IS NOT NULL AND OLD.deadline_at IS NULL) THEN
      NEW.expiry_notified_at := NULL;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.opportunities') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_opportunities_sync_priority_deadline ON public.opportunities;
    CREATE TRIGGER trg_opportunities_sync_priority_deadline
      BEFORE INSERT OR UPDATE ON public.opportunities
      FOR EACH ROW
      EXECUTE FUNCTION public.sync_opportunity_priority_and_deadline();

    -- Backfill automatic subscriber priority on existing opportunities (valid PostgreSQL derived subquery)
    UPDATE public.opportunities o
    SET
      publisher_tier = sub.tier,
      priority_rank = sub.priority_rank,
      is_featured = CASE WHEN sub.is_priority THEN TRUE ELSE COALESCE(o.is_featured, FALSE) END
    FROM (
      SELECT src.id, p.tier, p.priority_rank, p.is_priority
      FROM public.opportunities src
      CROSS JOIN LATERAL public.resolve_publisher_priority(src.user_id) p
    ) sub
    WHERE o.id = sub.id;
  END IF;

  IF to_regclass('public.services') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_services_sync_priority_deadline ON public.services;
    CREATE TRIGGER trg_services_sync_priority_deadline
      BEFORE INSERT OR UPDATE ON public.services
      FOR EACH ROW
      EXECUTE FUNCTION public.sync_service_priority_and_deadline();

    -- Backfill automatic subscriber priority on existing services (valid PostgreSQL derived subquery)
    UPDATE public.services s
    SET
      publisher_tier = sub.tier,
      priority_rank = sub.priority_rank,
      is_featured = CASE WHEN sub.is_priority THEN TRUE ELSE COALESCE(s.is_featured, FALSE) END
    FROM (
      SELECT src.id, p.tier, p.priority_rank, p.is_priority
      FROM public.services src
      CROSS JOIN LATERAL public.resolve_publisher_priority(src.user_id) p
    ) sub
    WHERE s.id = sub.id;
  END IF;
END;
$$;

-- Sync existing listing priority ranks automatically whenever a user's subscription changes
CREATE OR REPLACE FUNCTION public.sync_user_listings_priority_on_sub_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prio RECORD;
BEGIN
  IF NEW.user_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_prio FROM public.resolve_publisher_priority(NEW.user_id);

  IF to_regclass('public.opportunities') IS NOT NULL THEN
    UPDATE public.opportunities
    SET
      publisher_tier = v_prio.tier,
      priority_rank = v_prio.priority_rank,
      is_featured = v_prio.is_priority
    WHERE user_id = NEW.user_id;
  END IF;

  IF to_regclass('public.services') IS NOT NULL THEN
    UPDATE public.services
    SET
      publisher_tier = v_prio.tier,
      priority_rank = v_prio.priority_rank,
      is_featured = v_prio.is_priority
    WHERE user_id = NEW.user_id;
  END IF;

  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF to_regclass('public.user_subscriptions') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_user_subscriptions_sync_listing_priority ON public.user_subscriptions;
    CREATE TRIGGER trg_user_subscriptions_sync_listing_priority
      AFTER INSERT OR UPDATE OF plan_id, status, expires_at ON public.user_subscriptions
      FOR EACH ROW
      EXECUTE FUNCTION public.sync_user_listings_priority_on_sub_change();
  END IF;
END;
$$;

-- ------------------------------------------------------------------------------
-- 4. ENHANCE INSTANT COUNTERPARTY MATCH ALERTS ON PRIORITY SUBSCRIBER POSTS
-- ------------------------------------------------------------------------------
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
  v_is_not_expired BOOLEAN := TRUE;
BEGIN
  IF NEW.user_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Verify-Once, Publish-Freely: skip unless publisher is verified
  IF NOT public.is_verified_publisher(NEW.user_id) THEN
    RETURN NEW;
  END IF;

  v_is_published :=
    coalesce(NEW.approved, FALSE)
    OR lower(coalesce(NEW.status, '')) IN ('active', 'approved');

  v_is_not_expired := (NEW.deadline_at IS NULL OR NEW.deadline_at > NOW());

  IF NOT v_is_published OR NOT v_is_not_expired THEN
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
    notification_type,
    title,
    message,
    action_url,
    deadline_at
  )
  SELECT
    fc.follower_id,
    fc.counterparty_id,
    coalesce(fc.counterparty_name, v_counterparty_name),
    NEW.id::TEXT,
    v_listing_type,
    'counterparty_post',
    v_listing_title,
    CASE
      WHEN NEW.priority_rank = 1 THEN 'Priority Institutional / JV Desk post from a verified counterparty you follow.'
      WHEN NEW.priority_rank = 2 THEN 'Priority Operator Pro post from a verified counterparty you follow.'
      ELSE 'New listing published by a verified counterparty you follow.'
    END,
    CASE WHEN v_listing_type = 'service' THEN '/services' ELSE '/opportunities' END,
    NEW.deadline_at
  FROM public.followed_counterparties fc
  WHERE fc.counterparty_id = NEW.user_id::TEXT
    AND fc.instant_alerts_enabled = TRUE
    AND fc.follower_id <> NEW.user_id
    AND public.is_active_paid_subscriber(fc.follower_id)
  ON CONFLICT (user_id, listing_id, notification_type) DO NOTHING;

  RETURN NEW;
END;
$$;

-- ------------------------------------------------------------------------------
-- 5. STRICT EXCLUSION OF EXPIRED POSTS & DETERMINISTIC RANKING IN PUBLIC FEEDS
--    Ranking order:
--      1. Subscription Tier Priority (`priority_rank ASC`: 1=Institutional, 2=Operator Pro, 3=Standard)
--      2. Active timed deadlines closing soonest (`deadline_at ASC NULLS LAST`)
--      3. Newest post date (`published_at DESC`)
-- ------------------------------------------------------------------------------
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
            'deadline', COALESCE(o.deadline::TEXT, 'Ongoing'),
            'deadline_at', o.deadline_at,
            'submission_deadline', o.submission_deadline,
            'published_at', o.published_at,
            'publisher_tier', o.publisher_tier,
            'priority_rank', o.priority_rank,
            'compensation_usd', 0,
            'description', 'Anonymized procurement and subcontracting demand preview from a verified Tanzanian mining operator. Upgrade to Operator Pro or Institutional / JV Desk to reveal the counterparty identity, district placement, full deliverables, and bid submission.',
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
            'is_featured', (o.priority_rank <= 2 OR coalesce(o.is_featured, FALSE)),
            'created_at', o.created_at,
            'updated_at', o.updated_at
          )
        ELSE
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
            'deadline', COALESCE(o.deadline::TEXT, 'Ongoing'),
            'deadline_at', o.deadline_at,
            'submission_deadline', o.submission_deadline,
            'published_at', o.published_at,
            'publisher_tier', o.publisher_tier,
            'priority_rank', o.priority_rank,
            'compensation_usd', o.compensation_usd,
            'description', o.description,
            'requirements', to_jsonb(COALESCE(o.requirements, ARRAY[]::TEXT[])),
            'deliverables', COALESCE(o.deliverables, '[]'::JSONB),
            'structured_details', o.structured_details,
            'attachments', CASE WHEN v_can_unmask_tenders OR (v_caller IS NOT NULL AND o.user_id = v_caller) THEN o.attachments ELSE NULL END,
            'reference_code', o.reference_code,
            'status', o.status,
            'approved', o.approved,
            'is_featured', (o.priority_rank <= 2 OR coalesce(o.is_featured, FALSE)),
            'created_at', o.created_at,
            'updated_at', o.updated_at
          )
      END
      ORDER BY o.priority_rank ASC, o.deadline_at ASC NULLS LAST, o.published_at DESC
    ),
    '[]'::JSONB
  )
  INTO v_rows
  FROM public.opportunities o
  WHERE coalesce(o.approved, FALSE) = TRUE
    AND lower(coalesce(o.status, '')) IN ('active', 'approved')
    AND public.is_eligible_live_publisher(o.user_id)
    AND (o.deadline_at IS NULL OR o.deadline_at > NOW())
    AND (o.submission_deadline IS NULL OR o.submission_deadline > NOW());

  RETURN v_rows;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_opportunities_feed() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_public_services_feed()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rows JSONB := '[]'::JSONB;
BEGIN
  IF to_regclass('public.services') IS NULL THEN
    RETURN '[]'::JSONB;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'user_id', s.user_id,
        'counterparty_slug', (
          SELECT p.slug
          FROM public.profiles p
          WHERE p.id = s.user_id
          LIMIT 1
        ),
        'avatar_url', (
          SELECT NULLIF(trim(coalesce(p.avatar_url, '')), '')
          FROM public.profiles p
          WHERE p.id = s.user_id
          LIMIT 1
        ),
        'service_name', s.service_name,
        'provider_organization', s.provider_organization,
        'expertise_area', s.expertise_area,
        'regional_coverage', s.regional_coverage,
        'rate_or_pricing_model', s.rate_or_pricing_model,
        'estimated_rate_usd', s.estimated_rate_usd,
        'scope_description', s.scope_description,
        'portfolio_links', s.portfolio_links,
        'certifications', s.certifications,
        'structured_details', s.structured_details,
        'attachments', s.attachments,
        'reference_code', s.reference_code,
        'status', s.status,
        'approved', s.approved,
        'is_featured', (s.priority_rank <= 2 OR coalesce(s.is_featured, FALSE)),
        'deadline_at', s.deadline_at,
        'published_at', s.published_at,
        'publisher_tier', s.publisher_tier,
        'priority_rank', s.priority_rank,
        'created_at', s.created_at,
        'updated_at', s.updated_at
      )
      ORDER BY s.priority_rank ASC, s.deadline_at ASC NULLS LAST, s.published_at DESC
    ),
    '[]'::JSONB
  )
  INTO v_rows
  FROM public.services s
  WHERE coalesce(s.approved, FALSE) = TRUE
    AND lower(coalesce(s.status, '')) IN ('active', 'approved')
    AND public.is_eligible_live_publisher(s.user_id)
    AND (s.deadline_at IS NULL OR s.deadline_at > NOW());

  RETURN v_rows;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_services_feed() TO anon, authenticated, service_role;

-- Update RLS policies on `public.opportunities` and `public.services` so expired rows
-- are immediately excluded from non-owner/non-admin reads while strictly preserving
-- Reverse Tender redaction and eligible-publisher auto-pause enforcement.
DO $$
BEGIN
  IF to_regclass('public.opportunities') IS NOT NULL THEN
    ALTER TABLE public.opportunities ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS "opportunities_select_approved_own_or_admin" ON public.opportunities;
    DROP POLICY IF EXISTS "opportunities_public_select_approved" ON public.opportunities;
    DROP POLICY IF EXISTS "Anyone can view approved opportunities" ON public.opportunities;
    DROP POLICY IF EXISTS "opportunities_select_live_or_owner_or_admin" ON public.opportunities;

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
          AND (deadline_at IS NULL OR deadline_at > NOW())
          AND (submission_deadline IS NULL OR submission_deadline > NOW())
          AND (
            opportunity_mode <> 'procurement_tender'
            OR (auth.uid() IS NOT NULL AND public.is_active_paid_subscriber(auth.uid()))
          )
        )
      );
  END IF;

  IF to_regclass('public.services') IS NOT NULL THEN
    ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS "services_select_approved_own_or_admin" ON public.services;
    DROP POLICY IF EXISTS "services_public_select_approved" ON public.services;
    DROP POLICY IF EXISTS "Anyone can view approved services" ON public.services;
    DROP POLICY IF EXISTS "services_select_live_or_owner_or_admin" ON public.services;

    CREATE POLICY "services_select_approved_own_or_admin"
      ON public.services
      FOR SELECT
      TO anon, authenticated
      USING (
        (auth.uid() IS NOT NULL AND auth.uid() = user_id)
        OR (auth.uid() IS NOT NULL AND public.is_platform_admin(auth.uid()))
        OR (
          coalesce(approved, FALSE) = TRUE
          AND lower(coalesce(status, '')) IN ('active', 'approved')
          AND public.is_eligible_live_publisher(user_id)
          AND (deadline_at IS NULL OR deadline_at > NOW())
        )
      );
  END IF;
END;
$$;

-- ------------------------------------------------------------------------------
-- 6. EXTEND `owner_update_listing_details` WITH FLEXIBLE DEADLINE EXTENSION
--    Drop legacy 5-arg overload cleanly so 7-arg signature with defaults has zero ambiguity
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.owner_update_listing_details(TEXT, UUID, TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.owner_update_listing_details(
  p_listing_type TEXT,
  p_listing_id UUID,
  p_title TEXT,
  p_description TEXT,
  p_location TEXT,
  p_deadline_at TIMESTAMPTZ DEFAULT NULL,
  p_update_deadline BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_owner_id UUID;
  v_is_admin BOOLEAN := FALSE;
  v_clean_title TEXT := btrim(coalesce(p_title, ''));
  v_clean_desc TEXT := btrim(coalesce(p_description, ''));
  v_clean_loc TEXT := btrim(coalesce(p_location, ''));
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'Authentication required.');
  END IF;

  IF p_listing_type NOT IN ('opportunity', 'service') THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'Unsupported listing type.');
  END IF;

  IF char_length(v_clean_title) < 3 THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'Title must be at least 3 characters.');
  END IF;

  IF char_length(v_clean_desc) < 10 THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'Summary/description must be at least 10 characters.');
  END IF;

  IF p_update_deadline AND p_deadline_at IS NOT NULL AND p_deadline_at <= NOW() THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'Custom closing deadline must be in the future, or switch to Ongoing / Open-Ended.');
  END IF;

  v_is_admin := public.is_platform_admin(v_uid);

  IF p_listing_type = 'opportunity' THEN
    SELECT user_id INTO v_owner_id FROM public.opportunities WHERE id = p_listing_id;
  ELSE
    SELECT user_id INTO v_owner_id FROM public.services WHERE id = p_listing_id;
  END IF;

  IF v_owner_id IS NULL THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'Listing not found.');
  END IF;

  IF v_owner_id <> v_uid AND NOT v_is_admin THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'Only the listing owner can edit this listing.');
  END IF;

  IF p_listing_type = 'opportunity' THEN
    UPDATE public.opportunities
    SET title = left(v_clean_title, 200),
        description = left(v_clean_desc, 4000),
        location = CASE WHEN char_length(v_clean_loc) > 0 THEN left(v_clean_loc, 160) ELSE location END,
        deadline_at = CASE WHEN p_update_deadline THEN p_deadline_at ELSE deadline_at END,
        submission_deadline = CASE WHEN p_update_deadline THEN p_deadline_at ELSE submission_deadline END,
        deadline = CASE
          WHEN p_update_deadline AND p_deadline_at IS NOT NULL THEN (p_deadline_at AT TIME ZONE 'UTC')::DATE
          WHEN p_update_deadline AND p_deadline_at IS NULL THEN NULL
          ELSE deadline
        END,
        expiry_notified_at = CASE WHEN p_update_deadline THEN NULL ELSE expiry_notified_at END,
        updated_at = NOW()
    WHERE id = p_listing_id;
  ELSE
    UPDATE public.services
    SET service_name = left(v_clean_title, 200),
        scope_description = left(v_clean_desc, 4000),
        regional_coverage = CASE WHEN char_length(v_clean_loc) > 0 THEN left(v_clean_loc, 160) ELSE regional_coverage END,
        deadline_at = CASE WHEN p_update_deadline THEN p_deadline_at ELSE deadline_at END,
        expiry_notified_at = CASE WHEN p_update_deadline THEN NULL ELSE expiry_notified_at END,
        updated_at = NOW()
    WHERE id = p_listing_id;
  END IF;

  -- Mark any prior pre-expiry alert for this listing as read once the author updates its deadline
  IF p_update_deadline AND to_regclass('public.user_notifications') IS NOT NULL THEN
    UPDATE public.user_notifications
    SET is_read = TRUE
    WHERE user_id = v_owner_id
      AND listing_id = p_listing_id::TEXT
      AND notification_type = 'expiry_warning';
  END IF;

  RETURN jsonb_build_object('ok', TRUE, 'deadline_at', CASE WHEN p_update_deadline THEN p_deadline_at ELSE NULL END);
END;
$$;

GRANT EXECUTE ON FUNCTION public.owner_update_listing_details(TEXT, UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, BOOLEAN) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 7. PRE-EXPIRY EXTENSION NOTICES (IN-APP + EMAIL QUEUE) & AUTO-DELETION
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.process_listing_expiry_notices(p_window_hours INTEGER DEFAULT 24)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_opp RECORD;
  v_srv RECORD;
  v_opp_notified INTEGER := 0;
  v_srv_notified INTEGER := 0;
  v_email TEXT;
  v_name TEXT;
  v_edit_url TEXT;
  v_msg TEXT;
BEGIN
  -- 1. Opportunities expiring within `p_window_hours`
  IF to_regclass('public.opportunities') IS NOT NULL THEN
    FOR v_opp IN
      SELECT o.id, o.user_id, o.title, o.organization, o.reference_code, o.deadline_at
      FROM public.opportunities o
      WHERE o.deadline_at IS NOT NULL
        AND o.deadline_at > NOW()
        AND o.deadline_at <= NOW() + make_interval(hours => GREATEST(1, p_window_hours))
        AND o.expiry_notified_at IS NULL
        AND coalesce(o.approved, FALSE) = TRUE
        AND lower(coalesce(o.status, '')) IN ('active', 'approved')
    LOOP
      SELECT
        COALESCE(NULLIF(trim(p.email), ''), au.email),
        COALESCE(NULLIF(trim(p.company_name), ''), NULLIF(trim(p.full_name), ''), v_opp.organization, 'MineConnect Member')
      INTO v_email, v_name
      FROM auth.users au
      LEFT JOIN public.profiles p ON p.id = au.id
      WHERE au.id = v_opp.user_id
      LIMIT 1;

      v_edit_url := format('/dashboard?tab=listings&edit=%s&editType=opportunity', v_opp.id::TEXT);
      v_msg := format(
        'Your opportunity "%s" (%s) expires on %s UTC and will be automatically removed unless you edit the listing and extend its deadline or switch it to Ongoing / Open-Ended.',
        v_opp.title,
        COALESCE(v_opp.reference_code, 'OPP'),
        to_char(v_opp.deadline_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI')
      );

      IF to_regclass('public.user_notifications') IS NOT NULL THEN
        INSERT INTO public.user_notifications (
          user_id,
          counterparty_id,
          counterparty_name,
          listing_id,
          listing_type,
          notification_type,
          title,
          message,
          action_url,
          deadline_at,
          is_read,
          email_queued_at
        ) VALUES (
          v_opp.user_id,
          v_opp.user_id::TEXT,
          v_opp.organization,
          v_opp.id::TEXT,
          'opportunity',
          'expiry_warning',
          'Expiring Soon: ' || v_opp.title,
          v_msg,
          v_edit_url,
          v_opp.deadline_at,
          FALSE,
          CASE WHEN v_email IS NOT NULL THEN NOW() ELSE NULL END
        )
        ON CONFLICT (user_id, listing_id, notification_type) DO UPDATE SET
          title = EXCLUDED.title,
          message = EXCLUDED.message,
          action_url = EXCLUDED.action_url,
          deadline_at = EXCLUDED.deadline_at,
          is_read = FALSE,
          created_at = NOW();
      END IF;

      IF v_email IS NOT NULL THEN
        INSERT INTO public.listing_expiry_email_queue (
          user_id,
          recipient_email,
          recipient_name,
          listing_id,
          listing_type,
          listing_title,
          reference_code,
          deadline_at,
          edit_url
        ) VALUES (
          v_opp.user_id,
          v_email,
          v_name,
          v_opp.id,
          'opportunity',
          v_opp.title,
          v_opp.reference_code,
          v_opp.deadline_at,
          v_edit_url
        )
        ON CONFLICT (listing_type, listing_id, deadline_at) DO NOTHING;
      END IF;

      UPDATE public.opportunities
      SET expiry_notified_at = NOW()
      WHERE id = v_opp.id;

      v_opp_notified := v_opp_notified + 1;
    END LOOP;
  END IF;

  -- 2. Services expiring within `p_window_hours`
  IF to_regclass('public.services') IS NOT NULL THEN
    FOR v_srv IN
      SELECT s.id, s.user_id, s.service_name, s.provider_organization, s.reference_code, s.deadline_at
      FROM public.services s
      WHERE s.deadline_at IS NOT NULL
        AND s.deadline_at > NOW()
        AND s.deadline_at <= NOW() + make_interval(hours => GREATEST(1, p_window_hours))
        AND s.expiry_notified_at IS NULL
        AND coalesce(s.approved, FALSE) = TRUE
        AND lower(coalesce(s.status, '')) IN ('active', 'approved')
    LOOP
      SELECT
        COALESCE(NULLIF(trim(p.email), ''), au.email),
        COALESCE(NULLIF(trim(p.company_name), ''), NULLIF(trim(p.full_name), ''), v_srv.provider_organization, 'MineConnect Member')
      INTO v_email, v_name
      FROM auth.users au
      LEFT JOIN public.profiles p ON p.id = au.id
      WHERE au.id = v_srv.user_id
      LIMIT 1;

      v_edit_url := format('/dashboard?tab=listings&edit=%s&editType=service', v_srv.id::TEXT);
      v_msg := format(
        'Your service listing "%s" (%s) expires on %s UTC and will be automatically removed unless you edit the listing and extend its deadline or switch it to Ongoing / Open-Ended.',
        v_srv.service_name,
        COALESCE(v_srv.reference_code, 'SRV'),
        to_char(v_srv.deadline_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI')
      );

      IF to_regclass('public.user_notifications') IS NOT NULL THEN
        INSERT INTO public.user_notifications (
          user_id,
          counterparty_id,
          counterparty_name,
          listing_id,
          listing_type,
          notification_type,
          title,
          message,
          action_url,
          deadline_at,
          is_read,
          email_queued_at
        ) VALUES (
          v_srv.user_id,
          v_srv.user_id::TEXT,
          v_srv.provider_organization,
          v_srv.id::TEXT,
          'service',
          'expiry_warning',
          'Expiring Soon: ' || v_srv.service_name,
          v_msg,
          v_edit_url,
          v_srv.deadline_at,
          FALSE,
          CASE WHEN v_email IS NOT NULL THEN NOW() ELSE NULL END
        )
        ON CONFLICT (user_id, listing_id, notification_type) DO UPDATE SET
          title = EXCLUDED.title,
          message = EXCLUDED.message,
          action_url = EXCLUDED.action_url,
          deadline_at = EXCLUDED.deadline_at,
          is_read = FALSE,
          created_at = NOW();
      END IF;

      IF v_email IS NOT NULL THEN
        INSERT INTO public.listing_expiry_email_queue (
          user_id,
          recipient_email,
          recipient_name,
          listing_id,
          listing_type,
          listing_title,
          reference_code,
          deadline_at,
          edit_url
        ) VALUES (
          v_srv.user_id,
          v_email,
          v_name,
          v_srv.id,
          'service',
          v_srv.service_name,
          v_srv.reference_code,
          v_srv.deadline_at,
          v_edit_url
        )
        ON CONFLICT (listing_type, listing_id, deadline_at) DO NOTHING;
      END IF;

      UPDATE public.services
      SET expiry_notified_at = NOW()
      WHERE id = v_srv.id;

      v_srv_notified := v_srv_notified + 1;
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'opportunities_notified', v_opp_notified,
    'services_notified', v_srv_notified,
    'executed_at', NOW()
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.purge_expired_listings()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_opp RECORD;
  v_srv RECORD;
  v_att JSONB;
  v_path TEXT;
  v_opps_deleted INTEGER := 0;
  v_srvs_deleted INTEGER := 0;
  v_storage_queued INTEGER := 0;
BEGIN
  -- 1. Permanently delete expired Opportunities (`deadline_at <= NOW()`)
  IF to_regclass('public.opportunities') IS NOT NULL THEN
    FOR v_opp IN
      SELECT id, user_id, title, reference_code, deadline_at, attachments
      FROM public.opportunities
      WHERE deadline_at IS NOT NULL
        AND deadline_at <= NOW()
    LOOP
      -- Queue attached storage objects for safe asynchronous bucket deletion
      IF jsonb_typeof(v_opp.attachments) = 'array' THEN
        FOR v_att IN SELECT * FROM jsonb_array_elements(v_opp.attachments)
        LOOP
          v_path := NULLIF(trim(coalesce(v_att->>'storagePath', v_att->>'storage_path', '')), '');
          IF v_path IS NOT NULL THEN
            INSERT INTO public.listing_storage_cleanup_queue (bucket_name, storage_path, listing_type, listing_id)
            VALUES (
              COALESCE(NULLIF(trim(coalesce(v_att->>'bucket', '')), ''), 'verification-documents'),
              v_path,
              'opportunity',
              v_opp.id
            )
            ON CONFLICT (bucket_name, storage_path) DO NOTHING;
            v_storage_queued := v_storage_queued + 1;
          END IF;
        END LOOP;
      END IF;

      -- Safe cascade cleanup of dependent TEXT-keyed metadata tables
      IF to_regclass('public.listing_protected_dossiers') IS NOT NULL THEN
        DELETE FROM public.listing_protected_dossiers
        WHERE listing_type = 'opportunity' AND listing_id = v_opp.id::TEXT;
      END IF;

      IF to_regclass('public.user_notifications') IS NOT NULL THEN
        DELETE FROM public.user_notifications
        WHERE listing_type = 'opportunity' AND listing_id = v_opp.id::TEXT;
      END IF;

      DELETE FROM public.opportunities WHERE id = v_opp.id;
      v_opps_deleted := v_opps_deleted + 1;

      IF to_regclass('public.admin_audit_logs') IS NOT NULL THEN
        INSERT INTO public.admin_audit_logs (
          actor_id, actor_email, action_type, target_table, target_id, target_summary, metadata
        ) VALUES (
          v_opp.user_id,
          'system@mineconnect.cron',
          'AUTO_PURGE_EXPIRED_OPPORTUNITY',
          'public.opportunities',
          v_opp.id::TEXT,
          v_opp.title,
          jsonb_build_object(
            'reference_code', v_opp.reference_code,
            'deadline_at', v_opp.deadline_at,
            'purged_at', NOW()
          )
        );
      END IF;
    END LOOP;
  END IF;

  -- 2. Permanently delete expired Services (`deadline_at <= NOW()`)
  IF to_regclass('public.services') IS NOT NULL THEN
    FOR v_srv IN
      SELECT id, user_id, service_name, reference_code, deadline_at, attachments
      FROM public.services
      WHERE deadline_at IS NOT NULL
        AND deadline_at <= NOW()
    LOOP
      IF jsonb_typeof(v_srv.attachments) = 'array' THEN
        FOR v_att IN SELECT * FROM jsonb_array_elements(v_srv.attachments)
        LOOP
          v_path := NULLIF(trim(coalesce(v_att->>'storagePath', v_att->>'storage_path', '')), '');
          IF v_path IS NOT NULL THEN
            INSERT INTO public.listing_storage_cleanup_queue (bucket_name, storage_path, listing_type, listing_id)
            VALUES (
              COALESCE(NULLIF(trim(coalesce(v_att->>'bucket', '')), ''), 'verification-documents'),
              v_path,
              'service',
              v_srv.id
            )
            ON CONFLICT (bucket_name, storage_path) DO NOTHING;
            v_storage_queued := v_storage_queued + 1;
          END IF;
        END LOOP;
      END IF;

      IF to_regclass('public.listing_protected_dossiers') IS NOT NULL THEN
        DELETE FROM public.listing_protected_dossiers
        WHERE listing_type = 'service' AND listing_id = v_srv.id::TEXT;
      END IF;

      IF to_regclass('public.user_notifications') IS NOT NULL THEN
        DELETE FROM public.user_notifications
        WHERE listing_type = 'service' AND listing_id = v_srv.id::TEXT;
      END IF;

      DELETE FROM public.services WHERE id = v_srv.id;
      v_srvs_deleted := v_srvs_deleted + 1;

      IF to_regclass('public.admin_audit_logs') IS NOT NULL THEN
        INSERT INTO public.admin_audit_logs (
          actor_id, actor_email, action_type, target_table, target_id, target_summary, metadata
        ) VALUES (
          v_srv.user_id,
          'system@mineconnect.cron',
          'AUTO_PURGE_EXPIRED_SERVICE',
          'public.services',
          v_srv.id::TEXT,
          v_srv.service_name,
          jsonb_build_object(
            'reference_code', v_srv.reference_code,
            'deadline_at', v_srv.deadline_at,
            'purged_at', NOW()
          )
        );
      END IF;
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'opportunities_deleted', v_opps_deleted,
    'services_deleted', v_srvs_deleted,
    'storage_paths_queued', v_storage_queued,
    'executed_at', NOW()
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.run_listing_lifecycle_maintenance()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller UUID := auth.uid();
  v_notices JSONB;
  v_purged JSONB;
BEGIN
  -- Allow pg_cron/service_role (v_caller IS NULL) OR verified Admin
  IF v_caller IS NOT NULL AND NOT public.is_admin() THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'Administrator clearance required.');
  END IF;

  v_notices := public.process_listing_expiry_notices(24);
  v_purged := public.purge_expired_listings();

  RETURN jsonb_build_object(
    'ok', TRUE,
    'notices', v_notices,
    'purged', v_purged,
    'executed_at', NOW()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.process_listing_expiry_notices(INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.purge_expired_listings() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.run_listing_lifecycle_maintenance() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.process_listing_expiry_notices(INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.purge_expired_listings() TO service_role;
GRANT EXECUTE ON FUNCTION public.run_listing_lifecycle_maintenance() TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 8. CI-SAFE CONDITIONAL `pg_cron` SCHEDULE (ZERO DDL ON `cron.*` SYSTEM TABLES)
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_existing_job_id BIGINT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron')
     AND to_regclass('cron.job') IS NOT NULL THEN
    SELECT jobid INTO v_existing_job_id
    FROM cron.job
    WHERE jobname = 'mineconnect_listing_lifecycle_15m'
    LIMIT 1;

    IF v_existing_job_id IS NOT NULL THEN
      PERFORM cron.unschedule(v_existing_job_id);
    END IF;

    PERFORM cron.schedule(
      'mineconnect_listing_lifecycle_15m',
      '*/15 * * * *',
      'SELECT public.run_listing_lifecycle_maintenance();'
    );
  END IF;
EXCEPTION
  WHEN insufficient_privilege OR undefined_function OR undefined_table THEN
    RAISE NOTICE 'pg_cron schedule skipped in this environment: %', SQLERRM;
END;
$$;

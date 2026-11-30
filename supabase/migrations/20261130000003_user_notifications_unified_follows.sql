-- ============================================================================
-- MineConnect: Unified Followed Counterparties & Workspace Alerts
-- Creates `public.user_notifications` with UNIQUE (user_id, listing_id)
-- and updates publish triggers to:
--   1. Skip alert generation if publisher verification_status <> 'verified'
--   2. Dispatch deduplicated instant notifications to active 'operator_pro'
--      and 'institutional' followers in `public.followed_counterparties`
-- ============================================================================

-- 1. Verified Publisher Guard backed by get_user_entitlement(uid)
CREATE OR REPLACE FUNCTION public.is_verified_publisher(uid UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ent JSONB;
BEGIN
  IF uid IS NULL THEN
    RETURN FALSE;
  END IF;

  v_ent := public.get_user_entitlement(uid);
  RETURN coalesce(v_ent->>'verification_status', 'unverified') = 'verified';
END;
$$;

GRANT EXECUTE ON FUNCTION public.is_verified_publisher(UUID) TO authenticated, service_role;

-- 2. Unified Workspace Alerts Table (`public.user_notifications`)
CREATE TABLE IF NOT EXISTS public.user_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  counterparty_id TEXT NOT NULL,
  counterparty_name TEXT,
  listing_id TEXT NOT NULL,
  listing_type TEXT NOT NULL CHECK (listing_type IN ('opportunity', 'service')),
  title TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, listing_id)
);

CREATE INDEX IF NOT EXISTS idx_user_notifications_user_created
  ON public.user_notifications (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_notifications_user_unread
  ON public.user_notifications (user_id, is_read, created_at DESC);

ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY;

GRANT SELECT, UPDATE ON public.user_notifications TO authenticated;
GRANT ALL ON public.user_notifications TO service_role;

DROP POLICY IF EXISTS "user_notifications_select_own" ON public.user_notifications;
CREATE POLICY "user_notifications_select_own"
  ON public.user_notifications
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "user_notifications_update_own" ON public.user_notifications;
CREATE POLICY "user_notifications_update_own"
  ON public.user_notifications
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 3. Trigger Function: Dispatch Deduplicated Notifications ONLY for Verified Publishers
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

  -- Skip alert generation unless the publisher's verification_status = 'verified'
  IF NOT public.is_verified_publisher(NEW.user_id) THEN
    RETURN NEW;
  END IF;

  v_is_published :=
    coalesce(NEW.approved, FALSE)
    OR lower(coalesce(NEW.status, '')) IN ('active', 'approved');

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

  -- Deduplicated insert on (user_id, listing_id) so editing a published listing never duplicates alerts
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

DO $$
BEGIN
  IF to_regclass('public.opportunities') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_dispatch_followed_opportunity_alerts ON public.opportunities;
    CREATE TRIGGER trg_dispatch_followed_opportunity_alerts
      AFTER INSERT OR UPDATE OF status, approved ON public.opportunities
      FOR EACH ROW
      EXECUTE FUNCTION public.dispatch_followed_counterparty_alerts('opportunity');
  END IF;

  IF to_regclass('public.services') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_dispatch_followed_service_alerts ON public.services;
    CREATE TRIGGER trg_dispatch_followed_service_alerts
      AFTER INSERT OR UPDATE OF status, approved ON public.services
      FOR EACH ROW
      EXECUTE FUNCTION public.dispatch_followed_counterparty_alerts('service');
  END IF;
END $$;

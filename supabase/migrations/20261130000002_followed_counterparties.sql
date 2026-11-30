-- ============================================================================
-- MineConnect: Profile-Based Counterparty Alerts (`followed_counterparties`
-- & deduplicated real-time `counterparty_alert_events`)
-- Enforces `get_user_entitlement(uid)` rules:
--   - explorer: up to 1 followed counterparty preview, instant_alerts_enabled = FALSE
--   - operator_pro / institutional: unlimited followed profiles + instant alerts
-- ============================================================================

-- 1. Followed Counterparties Table
CREATE TABLE IF NOT EXISTS public.followed_counterparties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  follower_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  counterparty_id TEXT NOT NULL,
  counterparty_name TEXT NOT NULL,
  counterparty_role TEXT,
  counterparty_kind TEXT NOT NULL DEFAULT 'company',
  instant_alerts_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (follower_id, counterparty_id)
);

CREATE INDEX IF NOT EXISTS idx_followed_counterparties_follower_created
  ON public.followed_counterparties (follower_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_followed_counterparties_counterparty
  ON public.followed_counterparties (counterparty_id);

ALTER TABLE public.followed_counterparties ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.followed_counterparties TO authenticated;
GRANT ALL ON public.followed_counterparties TO service_role;

CREATE OR REPLACE FUNCTION public.can_follow_counterparty(
  uid UUID,
  p_instant_enabled BOOLEAN
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_paid BOOLEAN;
  v_existing_count INTEGER := 0;
BEGIN
  IF uid IS NULL THEN
    RETURN FALSE;
  END IF;

  v_is_paid := public.is_active_paid_subscriber(uid);

  IF v_is_paid THEN
    RETURN TRUE;
  END IF;

  -- Explorer accounts: no instant alert dispatch; allow up to 1 followed counterparty preview
  IF coalesce(p_instant_enabled, FALSE) THEN
    RETURN FALSE;
  END IF;

  SELECT count(*)::INTEGER
  INTO v_existing_count
  FROM public.followed_counterparties
  WHERE follower_id = uid;

  RETURN v_existing_count < 1;
END;
$$;

GRANT EXECUTE ON FUNCTION public.can_follow_counterparty(UUID, BOOLEAN) TO authenticated, service_role;

DROP POLICY IF EXISTS "followed_counterparties_select_own" ON public.followed_counterparties;
CREATE POLICY "followed_counterparties_select_own"
  ON public.followed_counterparties
  FOR SELECT
  TO authenticated
  USING (auth.uid() = follower_id);

DROP POLICY IF EXISTS "followed_counterparties_insert_entitled" ON public.followed_counterparties;
CREATE POLICY "followed_counterparties_insert_entitled"
  ON public.followed_counterparties
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = follower_id
    AND public.can_follow_counterparty(auth.uid(), instant_alerts_enabled)
  );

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
  );

DROP POLICY IF EXISTS "followed_counterparties_delete_own" ON public.followed_counterparties;
CREATE POLICY "followed_counterparties_delete_own"
  ON public.followed_counterparties
  FOR DELETE
  TO authenticated
  USING (auth.uid() = follower_id);

-- 2. Deduplicated Workspace / Email Alert Events (`listing_id`, `follower_id`)
CREATE TABLE IF NOT EXISTS public.counterparty_alert_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  follower_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  counterparty_id TEXT NOT NULL,
  counterparty_name TEXT,
  listing_id TEXT NOT NULL,
  listing_type TEXT NOT NULL CHECK (listing_type IN ('opportunity', 'service')),
  listing_title TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  email_dispatched BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (listing_id, follower_id)
);

CREATE INDEX IF NOT EXISTS idx_counterparty_alert_events_follower_created
  ON public.counterparty_alert_events (follower_id, created_at DESC);

ALTER TABLE public.counterparty_alert_events ENABLE ROW LEVEL SECURITY;

GRANT SELECT, UPDATE ON public.counterparty_alert_events TO authenticated;
GRANT ALL ON public.counterparty_alert_events TO service_role;

DROP POLICY IF EXISTS "counterparty_alert_events_select_own" ON public.counterparty_alert_events;
CREATE POLICY "counterparty_alert_events_select_own"
  ON public.counterparty_alert_events
  FOR SELECT
  TO authenticated
  USING (auth.uid() = follower_id);

DROP POLICY IF EXISTS "counterparty_alert_events_update_own" ON public.counterparty_alert_events;
CREATE POLICY "counterparty_alert_events_update_own"
  ON public.counterparty_alert_events
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = follower_id)
  WITH CHECK (auth.uid() = follower_id);

-- 3. Automatic Real-Time Alert Trigger When a Followed Verified Counterparty Publishes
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

  INSERT INTO public.counterparty_alert_events (
    follower_id,
    counterparty_id,
    counterparty_name,
    listing_id,
    listing_type,
    listing_title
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
  ON CONFLICT (listing_id, follower_id) DO NOTHING;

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

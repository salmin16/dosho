-- ============================================================================
-- MineConnect: Subscription-Gated Protected Dossiers, Structured RFQ Logging,
-- and Saved Commodity/Region Alerts (Supabase project: iapqpsxodlhvhdfsftqi)
-- ============================================================================

-- 1. Security helper functions backed by get_user_entitlement(uid)
CREATE OR REPLACE FUNCTION public.is_platform_admin(uid UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin BOOLEAN := FALSE;
BEGIN
  IF uid IS NULL THEN
    RETURN FALSE;
  END IF;

  IF to_regclass('public.profiles') IS NOT NULL THEN
    SELECT (lower(coalesce(role, '')) = 'admin')
    INTO v_admin
    FROM public.profiles
    WHERE id = uid
    LIMIT 1;
  END IF;

  IF NOT coalesce(v_admin, FALSE) AND to_regclass('public.user_profiles') IS NOT NULL THEN
    SELECT (lower(coalesce(role, '')) = 'admin')
    INTO v_admin
    FROM public.user_profiles
    WHERE id = uid
    LIMIT 1;
  END IF;

  RETURN coalesce(v_admin, FALSE);
END;
$$;

CREATE OR REPLACE FUNCTION public.is_active_paid_subscriber(uid UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ent JSONB;
  v_tier TEXT;
  v_paid BOOLEAN;
BEGIN
  IF uid IS NULL THEN
    RETURN FALSE;
  END IF;

  v_ent := public.get_user_entitlement(uid);
  v_tier := coalesce(v_ent->>'subscription_tier', 'explorer');
  v_paid := coalesce((v_ent->>'is_paid_active')::BOOLEAN, FALSE);

  RETURN v_paid AND v_tier IN ('operator_pro', 'institutional');
END;
$$;

CREATE OR REPLACE FUNCTION public.can_submit_listing_inquiry(uid UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ent JSONB;
  v_tier TEXT;
  v_paid BOOLEAN;
  v_max_rfqs INTEGER;
  v_used_rfqs INTEGER;
BEGIN
  IF uid IS NULL THEN
    RETURN FALSE;
  END IF;

  v_ent := public.get_user_entitlement(uid);
  v_tier := coalesce(v_ent->>'subscription_tier', 'explorer');
  v_paid := coalesce((v_ent->>'is_paid_active')::BOOLEAN, FALSE);

  IF NOT (v_paid AND v_tier IN ('operator_pro', 'institutional')) THEN
    RETURN FALSE;
  END IF;

  v_max_rfqs := coalesce((v_ent->>'max_monthly_rfqs')::INTEGER, 0);
  v_used_rfqs := coalesce((v_ent->>'monthly_rfqs_count')::INTEGER, 0);

  RETURN v_max_rfqs < 0 OR v_used_rfqs < v_max_rfqs;
END;
$$;

GRANT EXECUTE ON FUNCTION public.is_platform_admin(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_active_paid_subscriber(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_submit_listing_inquiry(UUID) TO authenticated, service_role;

-- 2. Protected Counterparty Contact & Confidential Attachment Metadata
CREATE TABLE IF NOT EXISTS public.listing_protected_dossiers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id TEXT NOT NULL,
  listing_type TEXT NOT NULL CHECK (listing_type IN ('opportunity', 'service', 'project')),
  owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  counterparty_name TEXT,
  counterparty_role TEXT,
  direct_phone TEXT,
  direct_email TEXT,
  company_registration TEXT,
  local_content_ref TEXT,
  licence_reference_full TEXT,
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (listing_type, listing_id)
);

CREATE INDEX IF NOT EXISTS idx_listing_protected_dossiers_owner
  ON public.listing_protected_dossiers (owner_id);

CREATE INDEX IF NOT EXISTS idx_listing_protected_dossiers_lookup
  ON public.listing_protected_dossiers (listing_type, listing_id);

ALTER TABLE public.listing_protected_dossiers ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.listing_protected_dossiers TO authenticated;
GRANT ALL ON public.listing_protected_dossiers TO service_role;

DROP POLICY IF EXISTS "listing_protected_dossiers_select_entitled" ON public.listing_protected_dossiers;
CREATE POLICY "listing_protected_dossiers_select_entitled"
  ON public.listing_protected_dossiers
  FOR SELECT
  TO authenticated
  USING (
    auth.uid() = owner_id
    OR public.is_platform_admin(auth.uid())
    OR public.is_active_paid_subscriber(auth.uid())
  );

DROP POLICY IF EXISTS "listing_protected_dossiers_insert_owner_or_admin" ON public.listing_protected_dossiers;
CREATE POLICY "listing_protected_dossiers_insert_owner_or_admin"
  ON public.listing_protected_dossiers
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = owner_id
    OR public.is_platform_admin(auth.uid())
  );

DROP POLICY IF EXISTS "listing_protected_dossiers_update_owner_or_admin" ON public.listing_protected_dossiers;
CREATE POLICY "listing_protected_dossiers_update_owner_or_admin"
  ON public.listing_protected_dossiers
  FOR UPDATE
  TO authenticated
  USING (
    auth.uid() = owner_id
    OR public.is_platform_admin(auth.uid())
  )
  WITH CHECK (
    auth.uid() = owner_id
    OR public.is_platform_admin(auth.uid())
  );

DROP POLICY IF EXISTS "listing_protected_dossiers_delete_owner_or_admin" ON public.listing_protected_dossiers;
CREATE POLICY "listing_protected_dossiers_delete_owner_or_admin"
  ON public.listing_protected_dossiers
  FOR DELETE
  TO authenticated
  USING (
    auth.uid() = owner_id
    OR public.is_platform_admin(auth.uid())
  );

-- 3. Structured RFQ & Expression of Interest Logging (`public.listing_inquiries`)
CREATE TABLE IF NOT EXISTS public.listing_inquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id TEXT NOT NULL,
  listing_type TEXT NOT NULL CHECK (listing_type IN ('opportunity', 'service', 'project')),
  listing_title TEXT,
  requester_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  requester_name TEXT,
  requester_email TEXT,
  owner_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  inquiry_type TEXT NOT NULL DEFAULT 'RFQ'
    CHECK (inquiry_type IN ('RFQ', 'Expression of Interest', 'Technical Due Diligence', 'Direct Contact')),
  subject TEXT NOT NULL CHECK (char_length(btrim(subject)) BETWEEN 3 AND 160),
  message TEXT NOT NULL CHECK (char_length(btrim(message)) BETWEEN 10 AND 4000),
  status TEXT NOT NULL DEFAULT 'New'
    CHECK (status IN ('New', 'Responded', 'Archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_listing_inquiries_owner_created
  ON public.listing_inquiries (owner_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_listing_inquiries_requester_created
  ON public.listing_inquiries (requester_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_listing_inquiries_listing
  ON public.listing_inquiries (listing_type, listing_id);

ALTER TABLE public.listing_inquiries ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON public.listing_inquiries TO authenticated;
GRANT ALL ON public.listing_inquiries TO service_role;

DROP POLICY IF EXISTS "listing_inquiries_select_participants_or_admin" ON public.listing_inquiries;
CREATE POLICY "listing_inquiries_select_participants_or_admin"
  ON public.listing_inquiries
  FOR SELECT
  TO authenticated
  USING (
    auth.uid() = requester_id
    OR auth.uid() = owner_id
    OR public.is_platform_admin(auth.uid())
  );

DROP POLICY IF EXISTS "listing_inquiries_insert_paid_subscribers" ON public.listing_inquiries;
CREATE POLICY "listing_inquiries_insert_paid_subscribers"
  ON public.listing_inquiries
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = requester_id
    AND status = 'New'
    AND public.can_submit_listing_inquiry(auth.uid())
  );

DROP POLICY IF EXISTS "listing_inquiries_update_owner_or_admin" ON public.listing_inquiries;
CREATE POLICY "listing_inquiries_update_owner_or_admin"
  ON public.listing_inquiries
  FOR UPDATE
  TO authenticated
  USING (
    auth.uid() = owner_id
    OR public.is_platform_admin(auth.uid())
  )
  WITH CHECK (
    auth.uid() = owner_id
    OR public.is_platform_admin(auth.uid())
  );

-- 4. Saved Commodity/Region Alerts (`public.saved_search_alerts`)
CREATE TABLE IF NOT EXISTS public.saved_search_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  directory_type TEXT NOT NULL CHECK (directory_type IN ('opportunities', 'services')),
  label TEXT,
  commodity TEXT,
  category TEXT,
  region TEXT,
  district TEXT,
  instant_alerts_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_saved_search_alerts_user_created
  ON public.saved_search_alerts (user_id, created_at DESC);

ALTER TABLE public.saved_search_alerts ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.saved_search_alerts TO authenticated;
GRANT ALL ON public.saved_search_alerts TO service_role;

CREATE OR REPLACE FUNCTION public.can_create_saved_search_alert(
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

  -- Explorer accounts: instant alerts are restricted; allow 1 saved watchlist preview
  IF coalesce(p_instant_enabled, FALSE) THEN
    RETURN FALSE;
  END IF;

  SELECT count(*)::INTEGER
  INTO v_existing_count
  FROM public.saved_search_alerts
  WHERE user_id = uid;

  RETURN v_existing_count < 1;
END;
$$;

GRANT EXECUTE ON FUNCTION public.can_create_saved_search_alert(UUID, BOOLEAN) TO authenticated, service_role;

DROP POLICY IF EXISTS "saved_search_alerts_select_own_or_admin" ON public.saved_search_alerts;
CREATE POLICY "saved_search_alerts_select_own_or_admin"
  ON public.saved_search_alerts
  FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    OR public.is_platform_admin(auth.uid())
  );

DROP POLICY IF EXISTS "saved_search_alerts_insert_entitled" ON public.saved_search_alerts;
CREATE POLICY "saved_search_alerts_insert_entitled"
  ON public.saved_search_alerts
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND public.can_create_saved_search_alert(auth.uid(), instant_alerts_enabled)
  );

DROP POLICY IF EXISTS "saved_search_alerts_update_entitled" ON public.saved_search_alerts;
CREATE POLICY "saved_search_alerts_update_entitled"
  ON public.saved_search_alerts
  FOR UPDATE
  TO authenticated
  USING (
    auth.uid() = user_id
    OR public.is_platform_admin(auth.uid())
  )
  WITH CHECK (
    (auth.uid() = user_id OR public.is_platform_admin(auth.uid()))
    AND (
      instant_alerts_enabled = FALSE
      OR public.is_active_paid_subscriber(auth.uid())
    )
  );

DROP POLICY IF EXISTS "saved_search_alerts_delete_own_or_admin" ON public.saved_search_alerts;
CREATE POLICY "saved_search_alerts_delete_own_or_admin"
  ON public.saved_search_alerts
  FOR DELETE
  TO authenticated
  USING (
    auth.uid() = user_id
    OR public.is_platform_admin(auth.uid())
  );

-- 5. Include `listing_inquiries` in monthly RFQ counting inside get_user_entitlements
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

  IF to_regclass('public.opportunities') IS NOT NULL THEN
    SELECT count(*)::INTEGER INTO v_tmp_count
    FROM public.opportunities o
    WHERE o.user_id = uid
      AND lower(coalesce(o.status, 'pending')) NOT IN ('rejected', 'hidden', 'archived', 'suspended');
    v_active_listings := v_active_listings + coalesce(v_tmp_count, 0);
  END IF;

  IF to_regclass('public.services') IS NOT NULL THEN
    SELECT count(*)::INTEGER INTO v_tmp_count
    FROM public.services s
    WHERE s.user_id = uid
      AND lower(coalesce(s.status, 'pending')) NOT IN ('rejected', 'hidden', 'archived', 'suspended');
    v_active_listings := v_active_listings + coalesce(v_tmp_count, 0);
  END IF;

  IF to_regclass('public.user_projects') IS NOT NULL THEN
    SELECT count(*)::INTEGER INTO v_tmp_count
    FROM public.user_projects up
    WHERE up.user_id = uid
      AND upper(coalesce(up.status, 'PENDING')) NOT IN ('REJECTED', 'HIDDEN', 'ARCHIVED');
    v_active_listings := v_active_listings + coalesce(v_tmp_count, 0);
  ELSIF to_regclass('public.projects') IS NOT NULL THEN
    SELECT count(*)::INTEGER INTO v_tmp_count
    FROM public.projects p
    WHERE p.user_id = uid
      AND upper(coalesce(p.status, 'PENDING')) NOT IN ('REJECTED', 'HIDDEN', 'ARCHIVED');
    v_active_listings := v_active_listings + coalesce(v_tmp_count, 0);
  END IF;

  -- Monthly RFQs across legacy quote tables + structured listing_inquiries
  IF to_regclass('public.quotes') IS NOT NULL THEN
    SELECT count(*)::INTEGER INTO v_tmp_count
    FROM public.quotes q
    WHERE q.user_id = uid
      AND q.created_at >= date_trunc('month', NOW());
    v_monthly_rfqs := GREATEST(v_monthly_rfqs, coalesce(v_tmp_count, 0));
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

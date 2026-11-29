-- ============================================================================
-- Verify-Once, Publish-Freely: Unified Account Entitlement & Verification Gate
-- Extends get_user_entitlements (and adds get_user_entitlement alias) with:
--   - subscription_tier: 'explorer' | 'operator_pro' | 'institutional'
--   - verification_status: 'unverified' | 'pending_review' | 'verified' | 'rejected'
--   - can_publish_directly: BOOLEAN
-- Adds applicant_type to verification_submissions for tailored credibility review.
-- ============================================================================

DO $$
BEGIN
  IF to_regclass('public.verification_submissions') IS NOT NULL THEN
    ALTER TABLE public.verification_submissions
      ADD COLUMN IF NOT EXISTS applicant_type TEXT NOT NULL DEFAULT 'company';
  END IF;
END $$;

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

  -- Check admin role & profile verification state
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

  -- Count active listings across opportunities, services, and projects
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

  -- Count monthly RFQs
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

-- Singular alias matching get_user_entitlement(uid)
CREATE OR REPLACE FUNCTION public.get_user_entitlement(uid UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.get_user_entitlements(uid);
$$;

GRANT EXECUTE ON FUNCTION public.get_user_entitlements(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_user_entitlement(UUID) TO authenticated, service_role;

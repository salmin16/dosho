-- ============================================================================
-- MineConnect: Entitlement-Gated Direct Counterparty Contact RPC
-- Returns direct contact details (email / phone / organization) for a Verified
-- Counterparty strictly to:
--   - Active paid subscribers ('operator_pro' or 'institutional') via
--     public.is_active_paid_subscriber(auth.uid())
--   - The profile owner (auth.uid() = p_counterparty_id)
--   - Active Admins
-- Never granted to `anon`. Never exposes KYC files, IDs, or admin notes.
-- ============================================================================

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
    p.verification_status,
    p.verification_level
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
      OR upper(coalesce(v_profile.verification_level, '')) IN ('L1', 'L2', 'L3', 'L4')
      OR lower(coalesce(v_profile.role, '')) = 'admin'
    );

  IF NOT v_is_verified THEN
    RETURN jsonb_build_object('unlocked', FALSE);
  END IF;

  -- Prefer explicit protected dossier contact if owner configured one on a listing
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

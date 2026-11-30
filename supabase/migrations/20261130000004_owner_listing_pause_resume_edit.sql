-- ============================================================================
-- MineConnect: Entitlement-Enforced Owner Listing Pause / Resume / Edit RPCs
-- Enforces `get_user_entitlement(uid)`:
--   - explorer: 0 active listings (cannot resume to live)
--   - operator_pro: max 3 active listings
--   - institutional: unlimited active listings
--   - requires verification_status = 'verified' to resume to live
-- ============================================================================

CREATE OR REPLACE FUNCTION public.owner_set_listing_status(
  p_listing_type TEXT,
  p_listing_id UUID,
  p_action TEXT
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
  v_ent JSONB;
  v_tier TEXT;
  v_verif TEXT;
  v_max_listings INTEGER;
  v_active_listings INTEGER;
  v_next_status TEXT;
  v_next_approved BOOLEAN;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'Authentication required.');
  END IF;

  IF p_listing_type NOT IN ('opportunity', 'service') THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'Unsupported listing type.');
  END IF;

  IF p_action NOT IN ('pause', 'resume', 'close') THEN
    RETURN jsonb_build_object('ok', FALSE, 'error', 'Unsupported status action.');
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
    RETURN jsonb_build_object('ok', FALSE, 'error', 'Only the listing owner can change its status.');
  END IF;

  IF p_action = 'resume' THEN
    v_ent := public.get_user_entitlement(v_owner_id);
    v_tier := coalesce(v_ent->>'subscription_tier', 'explorer');
    v_verif := coalesce(v_ent->>'verification_status', 'unverified');
    v_max_listings := coalesce((v_ent->>'max_active_listings')::INTEGER, 0);
    v_active_listings := coalesce((v_ent->>'active_listings_count')::INTEGER, 0);

    IF NOT v_is_admin THEN
      IF v_tier = 'explorer' THEN
        RETURN jsonb_build_object(
          'ok', FALSE,
          'error', 'Explorer accounts include 0 active listings. Upgrade to Operator Pro or Institutional / JV Desk to publish or resume listings.'
        );
      END IF;

      IF v_verif <> 'verified' THEN
        RETURN jsonb_build_object(
          'ok', FALSE,
          'error', 'One-time account verification must be approved before resuming a listing live.'
        );
      END IF;

      IF v_max_listings >= 0 AND v_active_listings >= v_max_listings THEN
        RETURN jsonb_build_object(
          'ok', FALSE,
          'error', format('Active listing limit reached (%s / %s on Operator Pro). Pause another listing or upgrade to Institutional / JV Desk.', v_active_listings, v_max_listings)
        );
      END IF;
    END IF;

    v_next_status := 'active';
    v_next_approved := TRUE;
  ELSIF p_action = 'pause' THEN
    v_next_status := 'hidden';
    v_next_approved := FALSE;
  ELSE
    v_next_status := 'archived';
    v_next_approved := FALSE;
  END IF;

  IF p_listing_type = 'opportunity' THEN
    UPDATE public.opportunities
    SET status = v_next_status,
        approved = v_next_approved,
        updated_at = NOW()
    WHERE id = p_listing_id;
  ELSE
    UPDATE public.services
    SET status = v_next_status,
        approved = v_next_approved,
        updated_at = NOW()
    WHERE id = p_listing_id;
  END IF;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'status', v_next_status,
    'approved', v_next_approved
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_update_listing_details(
  p_listing_type TEXT,
  p_listing_id UUID,
  p_title TEXT,
  p_description TEXT,
  p_location TEXT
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
        updated_at = NOW()
    WHERE id = p_listing_id;
  ELSE
    UPDATE public.services
    SET service_name = left(v_clean_title, 200),
        scope_description = left(v_clean_desc, 4000),
        regional_coverage = CASE WHEN char_length(v_clean_loc) > 0 THEN left(v_clean_loc, 160) ELSE regional_coverage END,
        updated_at = NOW()
    WHERE id = p_listing_id;
  END IF;

  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

GRANT EXECUTE ON FUNCTION public.owner_set_listing_status(TEXT, UUID, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.owner_update_listing_details(TEXT, UUID, TEXT, TEXT, TEXT) TO authenticated, service_role;

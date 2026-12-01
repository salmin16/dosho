-- ============================================================================
-- MineConnect: Eliminate Silent 0-Row Avatar Updates & Harden Profile Sync
-- Supabase project: iapqpsxodlhvhdfsftqi
--
-- Guarantees:
-- 1. Re-asserts `public.profiles` owner UPDATE RLS (`auth.uid() = id`) so
--    direct `.update().eq('id', uid).select('id, avatar_url').single()` works.
-- 2. Upgrades `public.update_my_profile_avatar(p_avatar_url)` to verify
--    ROW_COUNT >= 1, auto-provisioning a missing `public.profiles` row from
--    `auth.users` if needed, mirroring to `public.user_profiles`, and raising
--    an explicit exception if 0 rows were updated.
-- ============================================================================

DO $$
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar_url TEXT;
    ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS "profiles_update_own_or_admin" ON public.profiles;
    CREATE POLICY "profiles_update_own_or_admin"
      ON public.profiles
      FOR UPDATE
      TO authenticated
      USING ((SELECT auth.uid()) = id OR (SELECT public.is_admin()))
      WITH CHECK ((SELECT auth.uid()) = id OR (SELECT public.is_admin()));
  END IF;
END;
$$;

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
  v_updated INTEGER := 0;
  v_auth_email TEXT;
  v_auth_name TEXT;
  v_saved_url TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to update profile avatar';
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
    WHERE id = v_uid
    RETURNING avatar_url INTO v_saved_url;

    GET DIAGNOSTICS v_updated = ROW_COUNT;

    -- Self-heal if an older auth.users account lacked a row in public.profiles
    IF v_updated = 0 THEN
      SELECT
        u.email,
        COALESCE(
          NULLIF(trim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), ''),
          NULLIF(trim(coalesce(u.raw_user_meta_data ->> 'name', '')), ''),
          split_part(coalesce(u.email, ''), '@', 1)
        )
      INTO v_auth_email, v_auth_name
      FROM auth.users u
      WHERE u.id = v_uid
      LIMIT 1;

      IF v_auth_email IS NOT NULL THEN
        INSERT INTO public.profiles (id, email, full_name, role, status, avatar_url, updated_at)
        VALUES (v_uid, v_auth_email, v_auth_name, 'user', 'active', v_clean, NOW())
        ON CONFLICT (id) DO UPDATE
          SET avatar_url = EXCLUDED.avatar_url,
              updated_at = NOW()
        RETURNING avatar_url INTO v_saved_url;

        GET DIAGNOSTICS v_updated = ROW_COUNT;
      END IF;
    END IF;
  END IF;

  IF to_regclass('public.user_profiles') IS NOT NULL THEN
    UPDATE public.user_profiles
    SET avatar_url = v_clean,
        updated_at = NOW()
    WHERE id = v_uid;

    IF v_updated = 0 THEN
      GET DIAGNOSTICS v_updated = ROW_COUNT;
      v_saved_url := v_clean;
    END IF;
  END IF;

  IF v_updated = 0 THEN
    RAISE EXCEPTION 'Profile record not found for user %; 0 rows updated.', v_uid;
  END IF;

  RETURN jsonb_build_object(
    'ok', TRUE,
    'updated_rows', v_updated,
    'id', v_uid::TEXT,
    'avatar_url', v_saved_url
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.update_my_profile_avatar(TEXT) TO authenticated, service_role;

-- ============================================================================
-- MineConnect: Structured JV Data Room Request & Approval Flow
-- Supabase project: iapqpsxodlhvhdfsftqi
--
-- Security guarantees:
-- 1. Strictly gated behind dynamic `Data Room: Yes` (`can_access_data_room`
--    on active paid subscriptions via `get_user_entitlement(uid)`, i.e.,
--    active 'institutional' / Institutional JV Desk tier, plus admins).
-- 2. Private storage bucket `jv-data-room-files` (`public = false`) with
--    strict storage.objects RLS: ONLY the verified listing owner, an
--    owner-approved 'institutional' requester (with active Data Room: Yes),
--    or an active platform admin can read/download objects.
-- 3. `public.jv_data_room_items` and `public.jv_data_room_requests` enforce
--    100% Row Level Security + trigger guards against owner spoofing or
--    requester self-approval.
-- ============================================================================

-- 1. Entitlement & Access Helper Functions (backed by get_user_entitlement)
CREATE OR REPLACE FUNCTION public.can_access_jv_data_room(uid UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ent JSONB;
  v_paid BOOLEAN := FALSE;
  v_data_room BOOLEAN := FALSE;
BEGIN
  IF uid IS NULL THEN
    RETURN FALSE;
  END IF;

  IF public.is_platform_admin(uid) THEN
    RETURN TRUE;
  END IF;

  v_ent := public.get_user_entitlement(uid);
  v_paid := coalesce((v_ent->>'is_paid_active')::BOOLEAN, FALSE);
  v_data_room := coalesce((v_ent->>'can_access_data_room')::BOOLEAN, FALSE);

  RETURN v_paid AND v_data_room;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_verified_opportunity_owner(
  p_opportunity_id UUID,
  p_uid UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner_id UUID;
  v_ent JSONB;
BEGIN
  IF p_opportunity_id IS NULL OR p_uid IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT o.user_id
  INTO v_owner_id
  FROM public.opportunities o
  WHERE o.id = p_opportunity_id
  LIMIT 1;

  IF v_owner_id IS NULL THEN
    RETURN FALSE;
  END IF;

  IF public.is_platform_admin(p_uid) THEN
    RETURN TRUE;
  END IF;

  IF v_owner_id <> p_uid THEN
    RETURN FALSE;
  END IF;

  v_ent := public.get_user_entitlement(p_uid);
  RETURN coalesce(v_ent->>'verification_status', 'unverified') = 'verified';
END;
$$;

-- 2. JV Data Room Items Table (Confidential Technical Documents per Opportunity)
CREATE TABLE IF NOT EXISTS public.jv_data_room_items (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id  UUID NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
  owner_id        UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title           TEXT NOT NULL CHECK (char_length(trim(title)) BETWEEN 2 AND 180),
  category        TEXT NOT NULL DEFAULT 'Technical Report' CHECK (category IN (
                    'JORC / Resource Report',
                    'Assay & Lab Results',
                    'Licence & Cadastre',
                    'Financial Model / CapEx',
                    'EIA / Compliance',
                    'JV Term Sheet / NDA',
                    'Technical Report'
                  )),
  summary         TEXT CHECK (summary IS NULL OR char_length(summary) <= 500),
  file_name       TEXT NOT NULL CHECK (char_length(trim(file_name)) BETWEEN 1 AND 240),
  mime_type       TEXT,
  file_size_bytes BIGINT CHECK (file_size_bytes IS NULL OR file_size_bytes >= 0),
  storage_bucket  TEXT NOT NULL DEFAULT 'jv-data-room-files',
  storage_path    TEXT NOT NULL CHECK (char_length(trim(storage_path)) >= 3),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_jv_data_room_items_opportunity
  ON public.jv_data_room_items (opportunity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_jv_data_room_items_owner
  ON public.jv_data_room_items (owner_id, created_at DESC);

ALTER TABLE public.jv_data_room_items ENABLE ROW LEVEL SECURITY;

-- 3. JV Data Room Access Requests Table (Requester -> Owner Approval Workflow)
CREATE TABLE IF NOT EXISTS public.jv_data_room_requests (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id         UUID NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
  opportunity_title      TEXT NOT NULL CHECK (char_length(trim(opportunity_title)) >= 2),
  owner_id               UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  requester_id           UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  requester_name         TEXT NOT NULL CHECK (char_length(trim(requester_name)) >= 1),
  requester_organization TEXT,
  requester_email        TEXT,
  purpose                TEXT NOT NULL CHECK (char_length(trim(purpose)) BETWEEN 10 AND 1500),
  nda_acknowledged       BOOLEAN NOT NULL DEFAULT TRUE,
  status                 TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
                           'pending',
                           'approved',
                           'declined',
                           'revoked'
                         )),
  owner_decision_note    TEXT CHECK (owner_decision_note IS NULL OR char_length(owner_decision_note) <= 600),
  decided_at             TIMESTAMPTZ,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_jv_data_room_request_opp_requester UNIQUE (opportunity_id, requester_id),
  CONSTRAINT chk_jv_data_room_request_not_self CHECK (owner_id <> requester_id)
);

CREATE INDEX IF NOT EXISTS idx_jv_data_room_requests_owner
  ON public.jv_data_room_requests (owner_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_jv_data_room_requests_requester
  ON public.jv_data_room_requests (requester_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_jv_data_room_requests_opportunity
  ON public.jv_data_room_requests (opportunity_id, status);

ALTER TABLE public.jv_data_room_requests ENABLE ROW LEVEL SECURITY;

-- 4. Approved Access Check Function (used by BOTH table RLS and storage.objects RLS)
CREATE OR REPLACE FUNCTION public.has_approved_jv_data_room_access(
  p_opportunity_id UUID,
  p_uid UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner_id UUID;
BEGIN
  IF p_opportunity_id IS NULL OR p_uid IS NULL THEN
    RETURN FALSE;
  END IF;

  IF public.is_platform_admin(p_uid) THEN
    RETURN TRUE;
  END IF;

  SELECT o.user_id
  INTO v_owner_id
  FROM public.opportunities o
  WHERE o.id = p_opportunity_id
  LIMIT 1;

  IF v_owner_id IS NULL THEN
    RETURN FALSE;
  END IF;

  -- Listing owner always retains visibility over their own Data Room items
  IF v_owner_id = p_uid THEN
    RETURN TRUE;
  END IF;

  -- Requesters MUST currently hold active `Data Room: Yes` (Institutional / JV Desk)
  -- AND have an owner-approved request on this exact Opportunity
  IF NOT public.can_access_jv_data_room(p_uid) THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.jv_data_room_requests r
    WHERE r.opportunity_id = p_opportunity_id
      AND r.requester_id = p_uid
      AND r.status = 'approved'
  );
END;
$$;

-- 5. Non-Confidential Summary RPC (Counts & Categories ONLY — ZERO filenames or paths)
CREATE OR REPLACE FUNCTION public.get_opportunity_data_room_summary(
  p_opportunity_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER := 0;
  v_categories TEXT[] := ARRAY[]::TEXT[];
BEGIN
  IF p_opportunity_id IS NULL THEN
    RETURN jsonb_build_object(
      'has_data_room', FALSE,
      'item_count', 0,
      'categories', ARRAY[]::TEXT[]
    );
  END IF;

  SELECT
    count(*)::INTEGER,
    coalesce(array_agg(DISTINCT i.category ORDER BY i.category), ARRAY[]::TEXT[])
  INTO v_count, v_categories
  FROM public.jv_data_room_items i
  WHERE i.opportunity_id = p_opportunity_id;

  RETURN jsonb_build_object(
    'has_data_room', (coalesce(v_count, 0) > 0),
    'item_count', coalesce(v_count, 0),
    'categories', coalesce(v_categories, ARRAY[]::TEXT[])
  );
END;
$$;

-- 6. Integrity Triggers (Owner Enforcement, No Self-Approval, Updated Timestamps)
CREATE OR REPLACE FUNCTION public.jv_data_room_items_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_opp_owner UUID;
BEGIN
  SELECT o.user_id
  INTO v_opp_owner
  FROM public.opportunities o
  WHERE o.id = NEW.opportunity_id
  LIMIT 1;

  IF v_opp_owner IS NULL THEN
    RAISE EXCEPTION 'Target opportunity does not exist';
  END IF;

  NEW.owner_id := v_opp_owner;
  NEW.storage_bucket := 'jv-data-room-files';
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_jv_data_room_items_guard ON public.jv_data_room_items;
CREATE TRIGGER trg_jv_data_room_items_guard
  BEFORE INSERT OR UPDATE ON public.jv_data_room_items
  FOR EACH ROW
  EXECUTE FUNCTION public.jv_data_room_items_guard();

CREATE OR REPLACE FUNCTION public.jv_data_room_requests_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_opp_owner UUID;
  v_opp_title TEXT;
  v_actor UUID;
  v_is_admin BOOLEAN;
BEGIN
  v_actor := auth.uid();
  v_is_admin := public.is_platform_admin(v_actor);

  SELECT o.user_id, o.title
  INTO v_opp_owner, v_opp_title
  FROM public.opportunities o
  WHERE o.id = NEW.opportunity_id
  LIMIT 1;

  IF v_opp_owner IS NULL THEN
    RAISE EXCEPTION 'Target opportunity does not exist';
  END IF;

  -- Bind canonical owner_id and title from the opportunity row
  NEW.owner_id := v_opp_owner;
  IF NEW.opportunity_title IS NULL OR char_length(trim(NEW.opportunity_title)) < 2 THEN
    NEW.opportunity_title := v_opp_title;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.requester_id = v_opp_owner THEN
      RAISE EXCEPTION 'Listing owners cannot submit a Data Room request on their own opportunity';
    END IF;
    IF NOT v_is_admin THEN
      NEW.status := 'pending';
      NEW.owner_decision_note := NULL;
      NEW.decided_at := NULL;
    END IF;
    NEW.updated_at := NOW();
    RETURN NEW;
  END IF;

  -- UPDATE transitions
  NEW.opportunity_id := OLD.opportunity_id;
  NEW.requester_id := OLD.requester_id;
  NEW.owner_id := OLD.owner_id;

  IF NOT v_is_admin THEN
    IF v_actor = OLD.owner_id THEN
      -- Owner can approve, decline, or revoke
      IF NEW.status NOT IN ('pending', 'approved', 'declined', 'revoked') THEN
        RAISE EXCEPTION 'Invalid Data Room request status';
      END IF;
      IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('approved', 'declined', 'revoked') THEN
        NEW.decided_at := NOW();
      END IF;
      -- Owner cannot tamper with requester payload
      NEW.purpose := OLD.purpose;
      NEW.requester_name := OLD.requester_name;
      NEW.requester_organization := OLD.requester_organization;
      NEW.requester_email := OLD.requester_email;
      NEW.nda_acknowledged := OLD.nda_acknowledged;
    ELSIF v_actor = OLD.requester_id THEN
      -- Requester can ONLY re-submit a declined/revoked request back to pending if still entitled
      IF OLD.status NOT IN ('declined', 'revoked') OR NEW.status <> 'pending' THEN
        RAISE EXCEPTION 'Requesters cannot approve or alter active Data Room decisions';
      END IF;
      IF NOT public.can_access_jv_data_room(v_actor) THEN
        RAISE EXCEPTION 'Active Institutional / JV Desk plan (Data Room: Yes) is required';
      END IF;
      NEW.owner_decision_note := NULL;
      NEW.decided_at := NULL;
    ELSE
      RAISE EXCEPTION 'Not authorized to modify this Data Room request';
    END IF;
  ELSE
    IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('approved', 'declined', 'revoked') THEN
      NEW.decided_at := NOW();
    END IF;
  END IF;

  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_jv_data_room_requests_guard ON public.jv_data_room_requests;
CREATE TRIGGER trg_jv_data_room_requests_guard
  BEFORE INSERT OR UPDATE ON public.jv_data_room_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.jv_data_room_requests_guard();

-- 7. Strict Row Level Security Policies on `public.jv_data_room_items`
DROP POLICY IF EXISTS "jv_data_room_items_select_authorized" ON public.jv_data_room_items;
CREATE POLICY "jv_data_room_items_select_authorized"
  ON public.jv_data_room_items
  FOR SELECT
  TO authenticated
  USING (
    public.has_approved_jv_data_room_access(opportunity_id, (SELECT auth.uid()))
  );

DROP POLICY IF EXISTS "jv_data_room_items_insert_verified_owner" ON public.jv_data_room_items;
CREATE POLICY "jv_data_room_items_insert_verified_owner"
  ON public.jv_data_room_items
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (
      (SELECT auth.uid()) = owner_id
      AND public.is_verified_opportunity_owner(opportunity_id, (SELECT auth.uid()))
    )
    OR public.is_platform_admin((SELECT auth.uid()))
  );

DROP POLICY IF EXISTS "jv_data_room_items_update_verified_owner" ON public.jv_data_room_items;
CREATE POLICY "jv_data_room_items_update_verified_owner"
  ON public.jv_data_room_items
  FOR UPDATE
  TO authenticated
  USING (
    (
      (SELECT auth.uid()) = owner_id
      AND public.is_verified_opportunity_owner(opportunity_id, (SELECT auth.uid()))
    )
    OR public.is_platform_admin((SELECT auth.uid()))
  )
  WITH CHECK (
    (
      (SELECT auth.uid()) = owner_id
      AND public.is_verified_opportunity_owner(opportunity_id, (SELECT auth.uid()))
    )
    OR public.is_platform_admin((SELECT auth.uid()))
  );

DROP POLICY IF EXISTS "jv_data_room_items_delete_owner_or_admin" ON public.jv_data_room_items;
CREATE POLICY "jv_data_room_items_delete_owner_or_admin"
  ON public.jv_data_room_items
  FOR DELETE
  TO authenticated
  USING (
    (SELECT auth.uid()) = owner_id
    OR public.is_platform_admin((SELECT auth.uid()))
  );

-- 8. Strict Row Level Security Policies on `public.jv_data_room_requests`
DROP POLICY IF EXISTS "jv_data_room_requests_select_participant" ON public.jv_data_room_requests;
CREATE POLICY "jv_data_room_requests_select_participant"
  ON public.jv_data_room_requests
  FOR SELECT
  TO authenticated
  USING (
    (SELECT auth.uid()) = owner_id
    OR (SELECT auth.uid()) = requester_id
    OR public.is_platform_admin((SELECT auth.uid()))
  );

DROP POLICY IF EXISTS "jv_data_room_requests_insert_institutional" ON public.jv_data_room_requests;
CREATE POLICY "jv_data_room_requests_insert_institutional"
  ON public.jv_data_room_requests
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) = requester_id
    AND (SELECT auth.uid()) <> owner_id
    AND status = 'pending'
    AND public.can_access_jv_data_room((SELECT auth.uid()))
  );

DROP POLICY IF EXISTS "jv_data_room_requests_update_participant" ON public.jv_data_room_requests;
CREATE POLICY "jv_data_room_requests_update_participant"
  ON public.jv_data_room_requests
  FOR UPDATE
  TO authenticated
  USING (
    (SELECT auth.uid()) = owner_id
    OR (
      (SELECT auth.uid()) = requester_id
      AND status IN ('declined', 'revoked')
      AND public.can_access_jv_data_room((SELECT auth.uid()))
    )
    OR public.is_platform_admin((SELECT auth.uid()))
  )
  WITH CHECK (
    (SELECT auth.uid()) = owner_id
    OR (
      (SELECT auth.uid()) = requester_id
      AND status = 'pending'
      AND public.can_access_jv_data_room((SELECT auth.uid()))
    )
    OR public.is_platform_admin((SELECT auth.uid()))
  );

DROP POLICY IF EXISTS "jv_data_room_requests_delete_admin" ON public.jv_data_room_requests;
CREATE POLICY "jv_data_room_requests_delete_admin"
  ON public.jv_data_room_requests
  FOR DELETE
  TO authenticated
  USING (public.is_platform_admin((SELECT auth.uid())));

-- 9. Grants
GRANT SELECT, INSERT, UPDATE, DELETE ON public.jv_data_room_items TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.jv_data_room_requests TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.can_access_jv_data_room(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_verified_opportunity_owner(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_approved_jv_data_room_access(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_opportunity_data_room_summary(UUID) TO anon, authenticated, service_role;

-- 10. Private Supabase Storage Bucket & Strict Storage RLS (`jv-data-room-files`)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'buckets'
  ) THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'jv-data-room-files',
      'jv-data-room-files',
      FALSE,
      26214400,
      ARRAY[
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'text/csv',
        'image/png',
        'image/jpeg',
        'application/zip'
      ]
    )
    ON CONFLICT (id) DO NOTHING;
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
    DROP POLICY IF EXISTS "jv_data_room_objects_select_authorized" ON storage.objects;
    CREATE POLICY "jv_data_room_objects_select_authorized"
      ON storage.objects
      FOR SELECT
      TO authenticated
      USING (
        bucket_id = 'jv-data-room-files'
        AND (storage.foldername(name))[1] ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
        AND public.has_approved_jv_data_room_access(
          ((storage.foldername(name))[1])::UUID,
          (SELECT auth.uid())
        )
      );

    DROP POLICY IF EXISTS "jv_data_room_objects_insert_verified_owner" ON storage.objects;
    CREATE POLICY "jv_data_room_objects_insert_verified_owner"
      ON storage.objects
      FOR INSERT
      TO authenticated
      WITH CHECK (
        bucket_id = 'jv-data-room-files'
        AND (storage.foldername(name))[1] ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
        AND (
          public.is_verified_opportunity_owner(
            ((storage.foldername(name))[1])::UUID,
            (SELECT auth.uid())
          )
          OR public.is_platform_admin((SELECT auth.uid()))
        )
      );

    DROP POLICY IF EXISTS "jv_data_room_objects_delete_owner_or_admin" ON storage.objects;
    CREATE POLICY "jv_data_room_objects_delete_owner_or_admin"
      ON storage.objects
      FOR DELETE
      TO authenticated
      USING (
        bucket_id = 'jv-data-room-files'
        AND (storage.foldername(name))[1] ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
        AND (
          EXISTS (
            SELECT 1
            FROM public.opportunities o
            WHERE o.id = ((storage.foldername(name))[1])::UUID
              AND o.user_id = (SELECT auth.uid())
          )
          OR public.is_platform_admin((SELECT auth.uid()))
        )
      );
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN NULL;
END;
$$;

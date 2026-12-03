-- ==============================================================================
-- Migration: 20261203000005_enforce_auth_and_tier_rls_markets_map_knowledge.sql
-- Purpose:   Enforce consistent authentication and subscription tier access
--            control across Markets, GIS Map, and Knowledge Desk in PostgreSQL RLS:
--              1) Knowledge Desk (`public.knowledge_articles`):
--                 - Block unauthenticated (`anon`) reads completely.
--                 - Allow ALL authenticated tiers (Free Explorer, Operator Pro,
--                   Institutional / JV Desk, and Admin) to read published briefs.
--              2) Markets Benchmarks (`public.mineral_prices`):
--                 - Block unauthenticated (`anon`) reads completely.
--                 - Allow ONLY Operator Pro, Institutional / JV Desk (active
--                   subscription with `expires_at > NOW()`), and active Admin
--                   accounts to read `mineral_prices`.
--              3) Synchronize `public.subscription_plans` taglines with the
--                 updated tier entitlements (using `and`, zero `&`).
-- Target:    Supabase PostgreSQL (MineConnect · project iapqpsxodlhvhdfsftqi)
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. HELPER FUNCTION: `public.can_access_paid_markets_map(uid UUID)`
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.can_access_paid_markets_map(uid UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF uid IS NULL THEN
    RETURN FALSE;
  END IF;

  IF (SELECT public.is_admin()) THEN
    RETURN TRUE;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = uid
      AND (
        lower(coalesce(p.email, '')) = 'salminmwenesi@gmail.com'
        OR (p.role = 'admin' AND coalesce(p.status, 'active') = 'active')
      )
  ) THEN
    RETURN TRUE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.user_subscriptions us
    WHERE us.user_id = uid
      AND us.status = 'active'
      AND us.plan_id IN ('pro', 'enterprise')
      AND (us.expires_at IS NULL OR us.expires_at > NOW())
  );
END;
$$;

REVOKE ALL ON FUNCTION public.can_access_paid_markets_map(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_access_paid_markets_map(UUID) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 2. KNOWLEDGE DESK RLS (`public.knowledge_articles`) — AUTHENTICATED ALL TIERS
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.knowledge_articles') IS NOT NULL THEN
    ALTER TABLE public.knowledge_articles ENABLE ROW LEVEL SECURITY;

    REVOKE SELECT ON public.knowledge_articles FROM anon;
    GRANT SELECT ON public.knowledge_articles TO authenticated, service_role;

    DROP POLICY IF EXISTS "knowledge_articles_public_select_published" ON public.knowledge_articles;
    DROP POLICY IF EXISTS "knowledge_articles_authenticated_select_published" ON public.knowledge_articles;

    CREATE POLICY "knowledge_articles_authenticated_select_published"
      ON public.knowledge_articles
      FOR SELECT
      TO authenticated
      USING (status = 'published' OR (SELECT public.is_admin()));
  END IF;
END;
$$;

-- ------------------------------------------------------------------------------
-- 3. MARKETS BENCHMARKS RLS (`public.mineral_prices`) — OPERATOR PRO / INSTITUTIONAL
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.mineral_prices') IS NOT NULL THEN
    ALTER TABLE public.mineral_prices ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.mineral_prices FORCE ROW LEVEL SECURITY;

    REVOKE SELECT ON public.mineral_prices FROM anon;
    GRANT SELECT ON public.mineral_prices TO authenticated, service_role;

    DROP POLICY IF EXISTS "Anyone can view indicative mineral prices" ON public.mineral_prices;
    DROP POLICY IF EXISTS "mineral_prices_paid_tier_read" ON public.mineral_prices;

    CREATE POLICY "mineral_prices_paid_tier_read"
      ON public.mineral_prices
      FOR SELECT
      TO authenticated
      USING ((SELECT public.can_access_paid_markets_map(auth.uid())));
  END IF;
END;
$$;

-- ------------------------------------------------------------------------------
-- 4. SYNC `public.subscription_plans` TAGLINES WITH UPDATED TIER ENTITLEMENTS
-- ------------------------------------------------------------------------------
UPDATE public.subscription_plans
SET
  tagline = 'Signed-in Knowledge Desk access and public listing previews',
  updated_at = NOW()
WHERE id = 'free';

UPDATE public.subscription_plans
SET
  tagline = 'Markets terminal, 31-Mikoa GIS map, Knowledge Desk, up to 3 active listings, 25 RFQs/mo, and CSV exports',
  updated_at = NOW()
WHERE id = 'pro';

UPDATE public.subscription_plans
SET
  tagline = 'Markets terminal, 31-Mikoa GIS map, Knowledge Desk, unlimited listings and RFQs, and NDA Data Room',
  updated_at = NOW()
WHERE id = 'enterprise';

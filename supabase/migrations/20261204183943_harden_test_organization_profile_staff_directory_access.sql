-- TEST-only security hardening for Organization A.
-- Preserve application reads and profile editing while removing direct privilege escalation paths.

-- 1) Organizations: expose only active organization metadata, and make it read-only.
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can view active organizations" ON public.organizations;
CREATE POLICY "Public can view active organizations"
ON public.organizations
FOR SELECT
TO anon, authenticated
USING (is_active IS TRUE);

REVOKE ALL PRIVILEGES ON TABLE public.organizations FROM PUBLIC, anon, authenticated;
REVOKE ALL (id, organization_code, name, description, is_active, created_at, updated_at)
ON TABLE public.organizations FROM PUBLIC, anon, authenticated;

GRANT SELECT (id, organization_code, name, description, is_active)
ON TABLE public.organizations TO anon, authenticated;

-- 2) Staff directory: retain the deliberately restricted SECURITY DEFINER view.
-- The underlying organization_customers table contains private customer fields and
-- is intentionally not exposed to Staff through a SECURITY INVOKER view.
-- Only SELECT is permitted on the filtered, active-customer directory view.
REVOKE ALL PRIVILEGES ON TABLE public.staff_customer_directory FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.staff_customer_directory TO authenticated;

-- 3) Profiles: retain self-read and self-update RLS, but restrict editable columns.
-- Auth/profile creation is handled by trusted server-side triggers/functions.
REVOKE ALL PRIVILEGES ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
REVOKE ALL (id, full_name, phone, avatar_url, is_active, created_at, updated_at, role)
ON TABLE public.profiles FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT UPDATE (full_name, phone, avatar_url)
ON TABLE public.profiles TO authenticated;

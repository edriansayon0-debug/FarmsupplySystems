-- Keep the existing Staff directory API view, but make it SECURITY INVOKER and non-updatable.
-- A private SECURITY DEFINER function returns only the approved active-customer fields
-- after verifying the caller is an active Staff member of the row's organization.

CREATE OR REPLACE FUNCTION private.is_org_staff_of(target_organization_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select (select auth.uid()) is not null and exists (
    select 1 from public.profiles p
    join public.organization_memberships om on om.user_id=p.id
    join public.organizations o on o.id=om.organization_id
    where p.id=(select auth.uid()) and p.role='staff' and p.is_active=true
      and om.organization_id=target_organization_id and om.role='staff'
      and om.status='active' and o.is_active=true
  );
$function$;

REVOKE ALL ON FUNCTION private.is_org_staff_of(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.is_org_staff_of(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION private.staff_customer_directory_rows()
RETURNS TABLE (
  id uuid,
  organization_id uuid,
  customer_type text,
  full_name text,
  business_name text,
  status text,
  auth_user_id uuid
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    c.id,
    c.organization_id,
    c.customer_type,
    c.full_name,
    c.business_name,
    c.status,
    c.auth_user_id
  FROM public.organization_customers AS c
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND c.status = 'active'
    AND private.is_org_staff_of(c.organization_id);
$function$;

REVOKE ALL PRIVILEGES ON FUNCTION private.staff_customer_directory_rows() FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.staff_customer_directory_rows() TO authenticated;

CREATE OR REPLACE VIEW public.staff_customer_directory
WITH (security_invoker = true, security_barrier = true)
AS
SELECT
  id,
  organization_id,
  customer_type,
  full_name,
  business_name,
  status,
  auth_user_id
FROM private.staff_customer_directory_rows();

REVOKE ALL PRIVILEGES ON TABLE public.staff_customer_directory FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.staff_customer_directory TO authenticated;

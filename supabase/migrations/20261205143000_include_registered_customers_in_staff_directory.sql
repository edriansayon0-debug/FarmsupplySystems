-- Include registered Organization A customers in the existing Staff directory
-- without creating duplicate organization_customers rows or exposing email/contact data.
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
    AND private.is_org_staff_of(c.organization_id)

  UNION ALL

  SELECT
    cp.id,
    '4e762e56-2d6c-468d-a50b-6c009e700064'::uuid,
    'individual'::text,
    NULLIF(pg_catalog.btrim(cp.full_name), ''),
    NULL::text,
    'active'::text,
    cp.id
  FROM public.customer_profiles AS cp
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND private.is_org_staff_of('4e762e56-2d6c-468d-a50b-6c009e700064'::uuid)
    AND EXISTS (
      SELECT 1
      FROM public.customer_orders AS o
      WHERE o.organization_id = '4e762e56-2d6c-468d-a50b-6c009e700064'::uuid
        AND o.customer_id = cp.id
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.organization_customers AS c
      WHERE c.organization_id = '4e762e56-2d6c-468d-a50b-6c009e700064'::uuid
        AND c.auth_user_id = cp.id
    );
$function$;

REVOKE ALL PRIVILEGES ON FUNCTION private.staff_customer_directory_rows() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.staff_customer_directory_rows() TO authenticated;

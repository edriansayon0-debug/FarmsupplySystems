ALTER TABLE public.customer_profiles
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

CREATE OR REPLACE FUNCTION private.is_active_customer()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT (SELECT auth.uid()) IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.customer_profiles cp
    WHERE cp.id = (SELECT auth.uid()) AND cp.is_active = true
  );
$function$;
REVOKE ALL ON FUNCTION private.is_active_customer() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_active_customer() TO authenticated;

DROP POLICY IF EXISTS "Customers can view their own profile" ON public.customer_profiles;
CREATE POLICY "Customers can view their own active profile" ON public.customer_profiles
FOR SELECT TO authenticated USING (auth.uid() = id AND is_active = true);
DROP POLICY IF EXISTS "Customers can update their own profile" ON public.customer_profiles;
CREATE POLICY "Customers can update their own active profile" ON public.customer_profiles
FOR UPDATE TO authenticated USING (auth.uid() = id AND is_active = true)
WITH CHECK (auth.uid() = id AND is_active = true);

DROP POLICY IF EXISTS "Customers can view their own orders" ON public.customer_orders;
CREATE POLICY "Customers can view their own active account orders" ON public.customer_orders
FOR SELECT TO authenticated USING (
  auth.uid() = customer_id AND EXISTS (
    SELECT 1 FROM public.customer_profiles cp
    WHERE cp.id = customer_id AND cp.is_active = true
  )
);
DROP POLICY IF EXISTS "Customers can view their own order items" ON public.customer_order_items;
CREATE POLICY "Customers can view their own active account order items" ON public.customer_order_items
FOR SELECT TO authenticated USING (
  EXISTS (
    SELECT 1 FROM public.customer_orders o
    JOIN public.customer_profiles cp ON cp.id = o.customer_id
    WHERE o.id = customer_order_items.order_id
      AND o.customer_id = auth.uid() AND cp.is_active = true
  )
);

DROP POLICY IF EXISTS "Customers can view their own favorites" ON public.customer_favorites;
CREATE POLICY "Customers can view their own active account favorites" ON public.customer_favorites
FOR SELECT TO authenticated USING (auth.uid() = customer_id AND private.is_active_customer());
DROP POLICY IF EXISTS "Customers can save active Organization A products" ON public.customer_favorites;
CREATE POLICY "Customers can save active Organization A products" ON public.customer_favorites
FOR INSERT TO authenticated WITH CHECK (
  auth.uid() = customer_id AND private.is_active_customer() AND EXISTS (
    SELECT 1 FROM public.products p WHERE p.id = customer_favorites.product_id
      AND p.organization_id = '4e762e56-2d6c-468d-a50b-6c009e700064'::uuid
      AND p.is_active = true
  )
);
DROP POLICY IF EXISTS "Customers can remove their own favorites" ON public.customer_favorites;
CREATE POLICY "Customers can remove their own active account favorites" ON public.customer_favorites
FOR DELETE TO authenticated USING (auth.uid() = customer_id AND private.is_active_customer());

CREATE OR REPLACE FUNCTION private.prevent_inactive_customer_order()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.customer_profiles cp
    WHERE cp.id = NEW.customer_id AND cp.is_active = true
  ) THEN
    RAISE EXCEPTION 'This customer account is inactive and cannot place orders.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.prevent_inactive_customer_order() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS prevent_inactive_customer_order ON public.customer_orders;
CREATE TRIGGER prevent_inactive_customer_order BEFORE INSERT ON public.customer_orders
FOR EACH ROW EXECUTE FUNCTION private.prevent_inactive_customer_order();

CREATE OR REPLACE FUNCTION public.manage_org_a_staff_account(
  p_actor_id uuid, p_target_id uuid, p_role text, p_status text
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_actor_role text;
  v_target_role text;
  v_target_status text;
  v_is_super_admin boolean := false;
  v_is_org_admin boolean := false;
  v_remaining_admins integer;
BEGIN
  IF p_actor_id IS NULL OR p_target_id IS NULL OR p_actor_id = p_target_id THEN
    RAISE EXCEPTION 'You cannot change your own account from this page.';
  END IF;
  IF p_role NOT IN ('staff','org_admin') OR p_status NOT IN ('active','inactive') THEN
    RAISE EXCEPTION 'Invalid staff role or account status.';
  END IF;
  SELECT p.role INTO v_actor_role FROM public.profiles p
  WHERE p.id = p_actor_id AND p.is_active = true;
  SELECT EXISTS (SELECT 1 FROM public.user_roles ur
    WHERE ur.user_id = p_actor_id AND ur.role = 'super_admin') INTO v_is_super_admin;
  SELECT EXISTS (SELECT 1 FROM public.organization_memberships om
    WHERE om.organization_id = '4e762e56-2d6c-468d-a50b-6c009e700064'::uuid
      AND om.user_id = p_actor_id AND om.role = 'org_admin' AND om.status = 'active')
    INTO v_is_org_admin;
  IF v_actor_role IS NULL OR NOT (
    (v_actor_role = 'super_admin' AND v_is_super_admin)
    OR (v_actor_role = 'organization_admin' AND v_is_org_admin)
  ) THEN
    RAISE EXCEPTION 'Only an active Organization A Administrator can manage staff accounts.'
      USING ERRCODE = '42501';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('org-a-user-admins', 0)
  );
  SELECT p.role, om.status INTO v_target_role, v_target_status
  FROM public.organization_memberships om
  JOIN public.profiles p ON p.id = om.user_id
  WHERE om.organization_id = '4e762e56-2d6c-468d-a50b-6c009e700064'::uuid
    AND om.user_id = p_target_id
  FOR UPDATE OF om, p;
  IF NOT FOUND THEN RAISE EXCEPTION 'Staff account was not found in Organization A.'; END IF;
  IF v_target_role = 'super_admin' OR EXISTS (
    SELECT 1 FROM public.user_roles ur WHERE ur.user_id = p_target_id AND ur.role = 'super_admin'
  ) THEN
    RAISE EXCEPTION 'Super Admin accounts are protected and cannot be changed here.';
  END IF;
  IF v_target_role = 'organization_admin'
     AND (p_role <> 'org_admin' OR p_status <> 'active')
     AND v_target_status = 'active' THEN
    SELECT count(*) INTO v_remaining_admins
    FROM public.organization_memberships om
    JOIN public.profiles p ON p.id = om.user_id
    WHERE om.organization_id = '4e762e56-2d6c-468d-a50b-6c009e700064'::uuid
      AND om.role = 'org_admin' AND om.status = 'active'
      AND p.role = 'organization_admin' AND p.is_active = true
      AND om.user_id <> p_target_id;
    IF v_remaining_admins < 1 THEN
      RAISE EXCEPTION 'At least one active Organization Admin must remain.';
    END IF;
  END IF;
  UPDATE public.profiles
  SET role = CASE WHEN p_role = 'org_admin' THEN 'organization_admin' ELSE 'staff' END,
      is_active = (p_status = 'active'), updated_at = pg_catalog.now()
  WHERE id = p_target_id;
  UPDATE public.organization_memberships
  SET role = p_role, status = p_status, updated_at = pg_catalog.now()
  WHERE organization_id = '4e762e56-2d6c-468d-a50b-6c009e700064'::uuid
    AND user_id = p_target_id;
END;
$function$;
REVOKE ALL ON FUNCTION public.manage_org_a_staff_account(uuid,uuid,text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.manage_org_a_staff_account(uuid,uuid,text,text)
  TO service_role;
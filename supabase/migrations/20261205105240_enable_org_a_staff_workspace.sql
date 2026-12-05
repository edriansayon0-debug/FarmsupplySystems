-- Organization A Staff workspace, invitation lifecycle, and order safeguards.
-- Production-safe consolidation; TEST-only organization/profile grants remain separate.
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

CREATE OR REPLACE FUNCTION private.staff_customer_directory_rows()
 RETURNS TABLE(id uuid, organization_id uuid, customer_type text, full_name text, business_name text, status text, auth_user_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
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

CREATE OR REPLACE FUNCTION private.create_admin_pos_sale_internal(p_organization_id uuid, p_customer_id uuid, p_payment_method text, p_idempotency_key uuid, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_profile_active boolean;
  v_profile_role text;
  v_org_active boolean;
  v_customer_name text := 'Walk-in Customer';
  v_item jsonb;
  v_product_text text;
  v_quantity_text text;
  v_product_id uuid;
  v_quantity integer;
  v_seen_products uuid[] := array[]::uuid[];
  v_normalized_items jsonb := '[]'::jsonb;
  v_sorted_items jsonb := '[]'::jsonb;
  v_fingerprint text;
  v_existing public.pos_sales%rowtype;
  v_product_name text;
  v_price numeric;
  v_stock integer;
  v_is_active boolean;
  v_unit_price numeric(12,2);
  v_line_total numeric(12,2);
  v_total numeric(12,2) := 0;
  v_lines jsonb := '[]'::jsonb;
  v_sale_id uuid;
  v_sale_number text;
  v_stock_after integer;
  v_line jsonb;
  v_receipt_items jsonb;
begin
  if v_user_id is null then
    raise exception 'Sign in with an authorized Organization A account to create a sale.';
  end if;

  select p.is_active, p.role
    into v_profile_active, v_profile_role
  from public.profiles p
  where p.id = v_user_id;

  if not found or v_profile_active is distinct from true then
    raise exception 'Your account is inactive or does not have an administrator profile.';
  end if;

  if p_organization_id is null then
    raise exception 'A sale organization is required.';
  end if;

  if not (
    (v_profile_role = 'super_admin' and private.is_super_admin())
    or (v_profile_role = 'organization_admin' and private.is_org_admin_of(p_organization_id))
    or (v_profile_role = 'staff' and private.is_org_staff_of(p_organization_id))
  ) then
    raise exception 'You are not authorized to make sales for this organization.';
  end if;

  select o.is_active
    into v_org_active
  from public.organizations o
  where o.id = p_organization_id;

  if not found or v_org_active is distinct from true then
    raise exception 'The selected organization is unavailable or inactive.';
  end if;

  if p_payment_method is null
     or p_payment_method not in ('cash','gcash','bank_transfer') then
    raise exception 'Choose Cash, GCash or Bank Transfer.';
  end if;

  if p_idempotency_key is null then
    raise exception 'The sale request is missing its unique submission key. Start a new sale.';
  end if;

  if p_customer_id is not null then
    select case
      when c.customer_type = 'business'
        then coalesce(nullif(btrim(c.business_name),''), c.full_name)
      else c.full_name
    end
    into v_customer_name
    from public.organization_customers c
    where c.id = p_customer_id
      and c.organization_id = p_organization_id
      and c.status = 'active';

    if not found then
      raise exception 'The selected customer is unavailable or inactive.';
    end if;
  end if;

  if p_items is null or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Add at least one valid product line.';
  end if;
  if jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one product to the sale.';
  end if;
  if jsonb_array_length(p_items) > 50 then
    raise exception 'A sale can contain at most 50 different products.';
  end if;

  -- Accept only product IDs and positive whole-number quantities.
  -- Prices, line totals and stock are always read and calculated here.
  for v_item in
    select value from jsonb_array_elements(p_items)
  loop
    if jsonb_typeof(v_item) is distinct from 'object' then
      raise exception 'Each sale line must contain a product ID and quantity.';
    end if;

    v_product_text := v_item->>'product_id';
    if v_product_text is null
       or v_product_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'A sale line contains an invalid product ID.';
    end if;
    v_product_id := v_product_text::uuid;

    v_quantity_text := v_item->>'quantity';
    if jsonb_typeof(v_item->'quantity') is distinct from 'number'
       or v_quantity_text is null
       or v_quantity_text !~ '^[0-9]{1,9}$' then
      raise exception 'Quantity must be a positive whole number.';
    end if;
    v_quantity := v_quantity_text::integer;
    if v_quantity <= 0 then
      raise exception 'Quantity must be greater than zero.';
    end if;

    if v_product_id = any(v_seen_products) then
      raise exception 'Duplicate products are not allowed. Edit the existing product line instead.';
    end if;

    v_seen_products := array_append(v_seen_products, v_product_id);
    v_normalized_items := v_normalized_items ||
      jsonb_build_array(jsonb_build_object('product_id',v_product_id,'quantity',v_quantity));
  end loop;

  select coalesce(jsonb_agg(x.value order by (x.value->>'product_id')::uuid), '[]'::jsonb)
    into v_sorted_items
  from jsonb_array_elements(v_normalized_items) as x(value);

  v_fingerprint := md5(
    jsonb_build_object(
      'organization_id',p_organization_id,
      'customer_id',p_customer_id,
      'payment_method',p_payment_method,
      'items',v_sorted_items
    )::text
  );

  -- Fast retry: return the original sale if the same account retries the same request.
  select *
    into v_existing
  from public.pos_sales s
  where s.organization_id = p_organization_id
    and s.created_by = v_user_id
    and s.idempotency_key = p_idempotency_key;

  if found then
    if v_existing.request_fingerprint <> v_fingerprint then
      raise exception 'This submission key already belongs to a different sale. Cancel and start a new sale.';
    end if;

    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'product_id',i.product_id,
          'product_name',i.product_name,
          'quantity',i.quantity,
          'unit_price',i.unit_price,
          'line_total',i.line_total
        ) order by i.created_at, i.id
      ), '[]'::jsonb
    )
    into v_receipt_items
    from public.pos_sale_items i
    where i.sale_id = v_existing.id;

    return jsonb_build_object(
      'sale_id',v_existing.id,
      'sale_number',v_existing.sale_number,
      'customer_name',v_existing.customer_name,
      'payment_method',v_existing.payment_method,
      'total_amount',v_existing.total_amount,
      'created_at',v_existing.created_at,
      'items',v_receipt_items,
      'replayed',true,
      'receipt_notice','NOT AN OFFICIAL RECEIPT'
    );
  end if;

  -- Acquire every product lock in ascending UUID order to reduce deadlock risk.
  -- No stock is changed until all selected products have been locked.
  for v_item in
    select value from jsonb_array_elements(v_sorted_items)
    order by (value->>'product_id')::uuid
  loop
    v_product_id := (v_item->>'product_id')::uuid;

    perform 1
    from public.products p
    where p.id = v_product_id
      and p.organization_id = p_organization_id
    for update;

    if not found then
      raise exception 'A selected product does not belong to this organization or no longer exists.';
    end if;
  end loop;

  -- A second check handles a concurrent retry while this request waited for product locks.
  select *
    into v_existing
  from public.pos_sales s
  where s.organization_id = p_organization_id
    and s.created_by = v_user_id
    and s.idempotency_key = p_idempotency_key;

  if found then
    if v_existing.request_fingerprint <> v_fingerprint then
      raise exception 'This submission key already belongs to a different sale. Cancel and start a new sale.';
    end if;

    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'product_id',i.product_id,
          'product_name',i.product_name,
          'quantity',i.quantity,
          'unit_price',i.unit_price,
          'line_total',i.line_total
        ) order by i.created_at, i.id
      ), '[]'::jsonb
    )
    into v_receipt_items
    from public.pos_sale_items i
    where i.sale_id = v_existing.id;

    return jsonb_build_object(
      'sale_id',v_existing.id,
      'sale_number',v_existing.sale_number,
      'customer_name',v_existing.customer_name,
      'payment_method',v_existing.payment_method,
      'total_amount',v_existing.total_amount,
      'created_at',v_existing.created_at,
      'items',v_receipt_items,
      'replayed',true,
      'receipt_notice','NOT AN OFFICIAL RECEIPT'
    );
  end if;

  -- Re-read prices and available stock while the rows are locked.
  for v_item in
    select value from jsonb_array_elements(v_sorted_items)
    order by (value->>'product_id')::uuid
  loop
    v_product_id := (v_item->>'product_id')::uuid;
    v_quantity := (v_item->>'quantity')::integer;

    select p.product_name,p.price,p.stock_quantity,p.is_active
      into v_product_name,v_price,v_stock,v_is_active
    from public.products p
    where p.id = v_product_id
      and p.organization_id = p_organization_id;

    if not found or v_is_active is distinct from true then
      raise exception 'A selected product is unavailable or inactive.';
    end if;

    if v_stock < v_quantity then
      raise exception 'Insufficient stock for % (available: %, requested: %).',
        v_product_name,v_stock,v_quantity;
    end if;

    v_unit_price := round(v_price,2);
    v_line_total := round(v_unit_price * v_quantity,2);
    v_total := v_total + v_line_total;

    v_lines := v_lines || jsonb_build_array(
      jsonb_build_object(
        'product_id',v_product_id,
        'product_name',v_product_name,
        'quantity',v_quantity,
        'unit_price',v_unit_price,
        'line_total',v_line_total
      )
    );
  end loop;

  v_sale_number :=
    'POS-' ||
    to_char(clock_timestamp() at time zone 'Asia/Manila','YYYYMMDD') ||
    '-' ||
    upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));

  -- The unique constraint is the final duplicate-submit guard, even for concurrent
  -- requests that contain different products and therefore do not share product locks.
  begin
    insert into public.pos_sales (
      organization_id,sale_number,customer_id,customer_name,
      payment_method,total_amount,created_by,idempotency_key,request_fingerprint
    ) values (
      p_organization_id,v_sale_number,p_customer_id,v_customer_name,
      p_payment_method,v_total,v_user_id,p_idempotency_key,v_fingerprint
    )
    returning id into v_sale_id;
  exception when unique_violation then
    select *
      into v_existing
    from public.pos_sales s
    where s.organization_id = p_organization_id
      and s.created_by = v_user_id
      and s.idempotency_key = p_idempotency_key;

    if not found or v_existing.request_fingerprint <> v_fingerprint then
      raise exception 'This sale was already submitted. Refresh the Transactions page before starting another sale.';
    end if;

    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'product_id',i.product_id,
          'product_name',i.product_name,
          'quantity',i.quantity,
          'unit_price',i.unit_price,
          'line_total',i.line_total
        ) order by i.created_at, i.id
      ), '[]'::jsonb
    )
    into v_receipt_items
    from public.pos_sale_items i
    where i.sale_id = v_existing.id;

    return jsonb_build_object(
      'sale_id',v_existing.id,
      'sale_number',v_existing.sale_number,
      'customer_name',v_existing.customer_name,
      'payment_method',v_existing.payment_method,
      'total_amount',v_existing.total_amount,
      'created_at',v_existing.created_at,
      'items',v_receipt_items,
      'replayed',true,
      'receipt_notice','NOT AN OFFICIAL RECEIPT'
    );
  end;

  -- Stock deduction, item snapshots and stock-ledger entries share this same transaction.
  -- Any exception rolls back the sale header and every preceding line/movement.
  for v_line in
    select value from jsonb_array_elements(v_lines)
    order by (value->>'product_id')::uuid
  loop
    v_product_id := (v_line->>'product_id')::uuid;
    v_quantity := (v_line->>'quantity')::integer;

    update public.products p
    set stock_quantity = p.stock_quantity - v_quantity,
        updated_at = now()
    where p.id = v_product_id
      and p.organization_id = p_organization_id
      and p.is_active = true
      and p.stock_quantity >= v_quantity
    returning p.stock_quantity into v_stock_after;

    if not found then
      raise exception 'Stock changed during checkout. Refresh the sale and try again.';
    end if;

    insert into public.pos_sale_items (
      sale_id,product_id,product_name,quantity,unit_price,line_total
    ) values (
      v_sale_id,v_product_id,v_line->>'product_name',v_quantity,
      (v_line->>'unit_price')::numeric,(v_line->>'line_total')::numeric
    );

    insert into public.inventory_stock_movements (
      organization_id,product_id,movement_type,quantity,quantity_change,
      stock_before,stock_after,reason_code,reference_number,notes,
      order_id,created_by,pos_sale_id
    ) values (
      p_organization_id,v_product_id,'stock_out',v_quantity,-v_quantity,
      v_stock_after + v_quantity,v_stock_after,'POS sale',v_sale_number,
      'Stock deducted for an in-store POS sale.',null,v_user_id,v_sale_id
    );
  end loop;

  return jsonb_build_object(
    'sale_id',v_sale_id,
    'sale_number',v_sale_number,
    'customer_name',v_customer_name,
    'payment_method',p_payment_method,
    'total_amount',v_total,
    'created_at',now(),
    'items',v_lines,
    'replayed',false,
    'receipt_notice','NOT AN OFFICIAL RECEIPT'
  );
end;
$function$;

CREATE OR REPLACE FUNCTION private.admin_update_customer_order_internal(p_order_id uuid, p_order_status text, p_payment_status text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org_id uuid;
  v_old_status text;
  v_old_payment text;
  v_profile_role text;
  v_profile_active boolean;
  v_is_staff boolean := false;
begin
  if auth.uid() is null then
    raise exception 'You must sign in with an authorized Organization A account.';
  end if;

  select p.role, p.is_active into v_profile_role, v_profile_active
  from public.profiles p where p.id = (select auth.uid());

  if not found or v_profile_active is distinct from true then
    raise exception 'Your account is inactive or does not have an active staff or administrator profile.';
  end if;

  select organization_id, order_status, payment_status
    into v_org_id, v_old_status, v_old_payment
  from public.customer_orders
  where id = p_order_id
  for update;

  if not found then raise exception 'Order not found.'; end if;
  v_is_staff := v_profile_role = 'staff' and private.is_org_staff_of(v_org_id);

  if not (
    (v_profile_role = 'super_admin' and private.is_super_admin())
    or (v_profile_role = 'organization_admin' and private.is_org_admin_of(v_org_id))
    or v_is_staff
  ) then
    raise exception 'You are not authorized to manage this order.';
  end if;

  if v_is_staff and p_payment_status is not null then
    raise exception 'Staff cannot change order payment status.';
  end if;
  if p_order_status not in ('pending','approved','processing','ready_for_pickup','out_for_delivery','completed','rejected','cancelled') then
    raise exception 'Invalid order status.';
  end if;
  if p_payment_status is not null and p_payment_status not in ('unpaid','paid') then
    raise exception 'Invalid payment status.';
  end if;
  if p_payment_status = 'paid' and v_old_payment <> 'paid'
     and v_old_status in ('rejected','cancelled') then
    raise exception 'Rejected or cancelled orders cannot be marked paid.';
  end if;
  if p_payment_status = 'unpaid' and v_old_payment = 'paid' then
    raise exception 'A paid order cannot be changed back to unpaid.';
  end if;

  if p_order_status <> v_old_status then
    if v_old_status in ('completed','rejected','cancelled') then
      raise exception 'This order is already closed.';
    end if;
    if v_is_staff and not (
      (v_old_status = 'pending' and p_order_status = 'approved') or
      (v_old_status = 'approved' and p_order_status = 'processing') or
      (v_old_status = 'processing' and p_order_status in ('ready_for_pickup','out_for_delivery')) or
      (v_old_status = 'ready_for_pickup' and p_order_status = 'completed') or
      (v_old_status = 'out_for_delivery' and p_order_status = 'completed')
    ) then
      raise exception 'Staff cannot make that order status change.';
    end if;

    if not v_is_staff and not (
      (v_old_status = 'pending' and p_order_status in ('approved','rejected','cancelled')) or
      (v_old_status = 'approved' and p_order_status in ('processing','rejected','cancelled')) or
      (v_old_status = 'processing' and p_order_status in ('ready_for_pickup','out_for_delivery','cancelled')) or
      (v_old_status = 'ready_for_pickup' and p_order_status in ('completed','cancelled')) or
      (v_old_status = 'out_for_delivery' and p_order_status = 'completed')
    ) then
      raise exception 'That order status change is not allowed.';
    end if;
    if p_order_status in ('ready_for_pickup','out_for_delivery') then
      if (p_order_status = 'ready_for_pickup' and (select fulfillment_method from public.customer_orders where id=p_order_id) <> 'pickup') or
         (p_order_status = 'out_for_delivery' and (select fulfillment_method from public.customer_orders where id=p_order_id) <> 'delivery') then
        raise exception 'The status does not match the order fulfillment method.';
      end if;
    end if;
    if p_order_status = 'rejected' and v_old_payment = 'paid' then
      raise exception 'Paid orders cannot be rejected.';
    end if;
    if p_order_status in ('rejected','cancelled') then
      update public.products p
      set stock_quantity = p.stock_quantity + oi.quantity,
          updated_at = pg_catalog.now()
      from public.customer_order_items oi
      where oi.order_id = p_order_id
        and p.id = oi.product_id
        and p.organization_id = v_org_id;
    end if;
  end if;

  update public.customer_orders
  set order_status = p_order_status,
      payment_status = coalesce(p_payment_status, v_old_payment),
      updated_at = pg_catalog.now()
  where id = p_order_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_org_a_user_directory()
 RETURNS TABLE(name text, email text, role text, membership_status text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid;
  v_allowed boolean := false;
begin
  v_uid := (select auth.uid());
  if v_uid is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.profiles p
    where p.id = v_uid and p.is_active = true
  ) then
    raise exception 'Active administrator access required.' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.profiles p
    join public.user_roles ur on ur.user_id = p.id
    where p.id = v_uid and p.is_active = true
      and p.role = 'super_admin' and ur.role = 'super_admin'
  ) then v_allowed := true; end if;
  if exists (
    select 1 from public.profiles p
    join public.organization_memberships om on om.user_id = p.id
    where p.id = v_uid and p.is_active = true
      and p.role = 'organization_admin'
      and om.organization_id = '4e762e56-2d6c-468d-a50b-6c009e700064'::uuid
      and om.role = 'org_admin' and om.status = 'active'
  ) then v_allowed := true; end if;
  if not v_allowed then
    raise exception 'Not authorized to view Organization A users.' using errcode = '42501';
  end if;
  return query
  select p.full_name::text, au.email::text, om.role::text, om.status::text
  from public.organization_memberships om
  join public.profiles p on p.id = om.user_id
  join auth.users au on au.id = om.user_id
  where om.organization_id = '4e762e56-2d6c-468d-a50b-6c009e700064'::uuid
    and om.status <> 'pending'
  order by p.full_name asc;
end;
$function$;

GRANT USAGE ON SCHEMA private TO authenticated;
REVOKE ALL ON FUNCTION private.is_org_staff_of(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.is_org_staff_of(uuid) TO authenticated;
REVOKE ALL ON FUNCTION private.staff_customer_directory_rows() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.staff_customer_directory_rows() TO authenticated;
REVOKE ALL ON FUNCTION private.create_admin_pos_sale_internal(uuid,uuid,text,uuid,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.create_admin_pos_sale_internal(uuid,uuid,text,uuid,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION private.admin_update_customer_order_internal(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.admin_update_customer_order_internal(uuid,text,text) TO authenticated;
REVOKE ALL ON FUNCTION public.get_org_a_user_directory() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_org_a_user_directory() TO authenticated;

CREATE TABLE IF NOT EXISTS public.staff_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  email text NOT NULL,
  full_name text NOT NULL,
  auth_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  invited_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','cancelled','expired')),
  sent_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '1 hour'),
  accepted_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT staff_invitations_email_normalized CHECK (email = lower(btrim(email))),
  CONSTRAINT staff_invitations_name_valid CHECK (char_length(btrim(full_name)) BETWEEN 2 AND 80)
);
CREATE UNIQUE INDEX IF NOT EXISTS staff_invitations_one_pending_email
  ON public.staff_invitations (organization_id, email) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS staff_invitations_org_created
  ON public.staff_invitations (organization_id, created_at DESC);
ALTER TABLE public.staff_invitations ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.staff_invitations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.staff_invitations TO authenticated;
DROP POLICY IF EXISTS "Organization A admins can view staff invitations" ON public.staff_invitations;
CREATE POLICY "Organization A admins can view staff invitations"
ON public.staff_invitations FOR SELECT TO authenticated
USING (
  organization_id = '4e762e56-2d6c-468d-a50b-6c009e700064'::uuid
  AND (private.is_super_admin() OR private.is_org_admin_of(organization_id))
);
COMMENT ON TABLE public.staff_invitations IS
  'Organization A Staff invitation lifecycle; writes are performed only by the staff-invitations Edge Function using the service role.';

DROP POLICY IF EXISTS "Staff can read Organization A orders" ON public.customer_orders;
CREATE POLICY "Staff can read Organization A orders"
ON public.customer_orders FOR SELECT TO authenticated
USING (private.is_org_staff_of(organization_id));

DROP POLICY IF EXISTS "Staff can read Organization A order items" ON public.customer_order_items;
CREATE POLICY "Staff can read Organization A order items"
ON public.customer_order_items FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.customer_orders o
    WHERE o.id = customer_order_items.order_id
      AND private.is_org_staff_of(o.organization_id)
  )
);

DROP POLICY IF EXISTS "Staff can read Organization A inventory threshold" ON public.organization_inventory_settings;
CREATE POLICY "Staff can read Organization A inventory threshold"
ON public.organization_inventory_settings FOR SELECT TO authenticated
USING (private.is_org_staff_of(organization_id));

DROP POLICY IF EXISTS "Staff can read own POS sales" ON public.pos_sales;
CREATE POLICY "Staff can read own POS sales"
ON public.pos_sales FOR SELECT TO authenticated
USING (created_by = (SELECT auth.uid()) AND private.is_org_staff_of(organization_id));

DROP POLICY IF EXISTS "Staff can read own POS sale items" ON public.pos_sale_items;
CREATE POLICY "Staff can read own POS sale items"
ON public.pos_sale_items FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.pos_sales s
    WHERE s.id = pos_sale_items.sale_id
      AND s.created_by = (SELECT auth.uid())
      AND private.is_org_staff_of(s.organization_id)
  )
);

CREATE OR REPLACE FUNCTION private.prevent_unpaid_order_completion()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF NEW.order_status = 'completed'
     AND NEW.payment_status IS DISTINCT FROM 'paid' THEN
    RAISE EXCEPTION 'Unpaid orders cannot be marked completed. An administrator must confirm payment first.'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION private.prevent_unpaid_order_completion() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS prevent_unpaid_order_completion ON public.customer_orders;
CREATE TRIGGER prevent_unpaid_order_completion
BEFORE UPDATE OF order_status, payment_status
ON public.customer_orders
FOR EACH ROW EXECUTE FUNCTION private.prevent_unpaid_order_completion();

CREATE OR REPLACE VIEW public.staff_customer_directory
WITH (security_invoker = true, security_barrier = true)
AS
SELECT id, organization_id, customer_type, full_name, business_name, status, auth_user_id
FROM private.staff_customer_directory_rows();
REVOKE ALL PRIVILEGES ON TABLE public.staff_customer_directory FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.staff_customer_directory TO authenticated;

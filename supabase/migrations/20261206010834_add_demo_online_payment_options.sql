-- Simulated online payment methods for customer orders.
-- No gateway, external transfer, or real-money processing is performed.

ALTER TABLE public.customer_orders
  ADD COLUMN IF NOT EXISTS payment_reference text;

ALTER TABLE public.customer_orders
  DROP CONSTRAINT IF EXISTS customer_orders_payment_method_check;
ALTER TABLE public.customer_orders
  ADD CONSTRAINT customer_orders_payment_method_check
  CHECK (payment_method = ANY (ARRAY[
    'cash_on_delivery'::text,
    'pay_upon_pickup'::text,
    'gcash_demo'::text,
    'maya_demo'::text,
    'bank_transfer_demo'::text
  ]));

ALTER TABLE public.customer_orders
  DROP CONSTRAINT IF EXISTS customer_orders_payment_status_check;
ALTER TABLE public.customer_orders
  ADD CONSTRAINT customer_orders_payment_status_check
  CHECK (payment_status = ANY (ARRAY[
    'unpaid'::text,
    'pending'::text,
    'paid'::text,
    'failed'::text
  ]));

CREATE UNIQUE INDEX IF NOT EXISTS customer_orders_payment_reference_uidx
  ON public.customer_orders (payment_reference)
  WHERE payment_reference IS NOT NULL;

ALTER TABLE public.customer_orders
  DROP CONSTRAINT IF EXISTS customer_orders_demo_payment_reference_check;
ALTER TABLE public.customer_orders
  ADD CONSTRAINT customer_orders_demo_payment_reference_check
  CHECK (
    payment_method NOT IN ('gcash_demo','maya_demo','bank_transfer_demo')
    OR payment_reference IS NOT NULL
  );

CREATE OR REPLACE FUNCTION public.place_customer_order(p_items jsonb, p_fulfillment_method text, p_payment_method text, p_delivery_address text DEFAULT NULL::text, p_customer_notes text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_customer_id UUID;
    v_organization_id UUID :=
        '4e762e56-2d6c-468d-a50b-6c009e700064';

    v_order_id UUID;
    v_order_number TEXT;
    v_payment_reference TEXT;

    v_item JSONB;
    v_product_id UUID;
    v_quantity INTEGER;
    v_product_name TEXT;
    v_unit_price NUMERIC(12,2);
    v_item_subtotal NUMERIC(12,2);

    v_total NUMERIC(12,2) := 0;
    v_item_count INTEGER;
    v_unique_count INTEGER;
BEGIN
    -- Verify the authenticated customer
    v_customer_id := auth.uid();

    IF v_customer_id IS NULL THEN
        RAISE EXCEPTION 'You must log in before placing an order.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.customer_profiles
        WHERE id = v_customer_id
    ) THEN
        RAISE EXCEPTION 'Customer profile not found.';
    END IF;

    -- Validate fulfillment method
    IF p_fulfillment_method NOT IN ('delivery', 'pickup') THEN
        RAISE EXCEPTION 'Invalid fulfillment method.';
    END IF;

    -- Validate payment method. Demo methods are available for delivery and pickup.
    IF p_payment_method IS NULL OR p_payment_method NOT IN ('cash_on_delivery','pay_upon_pickup','gcash_demo','maya_demo','bank_transfer_demo') THEN
        RAISE EXCEPTION 'Invalid payment method.';
    END IF;
    IF (p_payment_method = 'cash_on_delivery' AND p_fulfillment_method <> 'delivery')
       OR (p_payment_method = 'pay_upon_pickup' AND p_fulfillment_method <> 'pickup') THEN
        RAISE EXCEPTION 'Payment method does not match fulfillment method.';
    END IF;
    IF p_payment_method IN ('gcash_demo','maya_demo','bank_transfer_demo') THEN
        v_payment_reference := 'PAY-' || pg_catalog.to_char(pg_catalog.clock_timestamp(), 'YYYYMMDD') || '-' ||
            pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(pg_catalog.gen_random_uuid()::TEXT, '-', ''), 1, 10));
    END IF;

    IF p_fulfillment_method = 'delivery'
       AND NULLIF(pg_catalog.btrim(p_delivery_address), '') IS NULL THEN
        RAISE EXCEPTION 'Delivery address is required.';
    END IF;

    -- Validate item list
    IF p_items IS NULL
       OR pg_catalog.jsonb_typeof(p_items) <> 'array'
       OR pg_catalog.jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'Your cart is empty or invalid.';
    END IF;

    SELECT
        pg_catalog.count(*),
        pg_catalog.count(DISTINCT item->>'product_id')
    INTO v_item_count, v_unique_count
    FROM pg_catalog.jsonb_array_elements(p_items) AS x(item);

    IF v_item_count > 50 THEN
        RAISE EXCEPTION 'Too many different products in one order.';
    END IF;

    IF v_item_count <> v_unique_count THEN
        RAISE EXCEPTION 'Duplicate products are not allowed in the cart.';
    END IF;

    -- Generate order number
    v_order_number :=
        'ORD-' ||
        pg_catalog.to_char(pg_catalog.clock_timestamp(), 'YYYYMMDD') ||
        '-' ||
        pg_catalog.upper(
            pg_catalog.substr(
                pg_catalog.replace(
                    pg_catalog.gen_random_uuid()::TEXT,
                    '-',
                    ''
                ),
                1,
                8
            )
        );

    -- Create the order
    INSERT INTO public.customer_orders (
        customer_id,
        organization_id,
        order_number,
        fulfillment_method,
        payment_method,
        payment_reference,
        delivery_address,
        customer_notes,
        subtotal,
        total_amount,
        order_status,
        payment_status
    )
    VALUES (
        v_customer_id,
        v_organization_id,
        v_order_number,
        p_fulfillment_method,
        p_payment_method,
        v_payment_reference,
        NULLIF(pg_catalog.btrim(p_delivery_address), ''),
        p_customer_notes,
        0,
        0,
        'pending',
        CASE WHEN v_payment_reference IS NOT NULL THEN 'pending' ELSE 'unpaid' END
    )
    RETURNING id INTO v_order_id;

    -- Validate products, deduct stock, and save order items
    FOR v_item IN
        SELECT value
        FROM pg_catalog.jsonb_array_elements(p_items)
    LOOP
        v_product_id := (v_item->>'product_id')::UUID;
        v_quantity := (v_item->>'quantity')::INTEGER;

        IF v_product_id IS NULL OR v_quantity IS NULL OR v_quantity <= 0 THEN
            RAISE EXCEPTION 'Invalid product or quantity.';
        END IF;

        UPDATE public.products AS p
        SET
            stock_quantity = p.stock_quantity - v_quantity,
            updated_at = pg_catalog.now()
        WHERE p.id = v_product_id
          AND p.organization_id = v_organization_id
          AND p.is_active = TRUE
          AND p.stock_quantity >= v_quantity
        RETURNING p.product_name, p.price
        INTO v_product_name, v_unit_price;

        IF NOT FOUND THEN
            RAISE EXCEPTION
                'Product % is unavailable or has insufficient stock.',
                v_product_id;
        END IF;

        v_item_subtotal := v_unit_price * v_quantity;
        v_total := v_total + v_item_subtotal;

        INSERT INTO public.customer_order_items (
            order_id,
            product_id,
            product_name,
            quantity,
            unit_price,
            subtotal
        )
        VALUES (
            v_order_id,
            v_product_id,
            v_product_name,
            v_quantity,
            v_unit_price,
            v_item_subtotal
        );
    END LOOP;

    -- Save the calculated totals
    UPDATE public.customer_orders
    SET
        subtotal = v_total,
        total_amount = v_total,
        updated_at = pg_catalog.now()
    WHERE id = v_order_id;

    RETURN v_order_id;
END;
$function$
;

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
  v_payment_method text;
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

  select organization_id, order_status, payment_status, payment_method
    into v_org_id, v_old_status, v_old_payment, v_payment_method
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
  if p_payment_status is not null and p_payment_status not in ('unpaid','pending','paid','failed') then
    raise exception 'Invalid payment status.';
  end if;
  if p_payment_status = 'paid' and v_old_payment <> 'paid' and v_old_status in ('rejected','cancelled') then
    raise exception 'Rejected or cancelled orders cannot be marked paid.';
  end if;
  if p_payment_status = 'unpaid' and v_old_payment <> 'unpaid' then
    raise exception 'Payment status cannot be reset to unpaid.';
  end if;
  if p_payment_status = 'pending' and v_old_payment <> 'pending' then
    raise exception 'Payment status cannot be reset to pending.';
  end if;
  if p_payment_status = 'failed' then
    if v_payment_method not in ('gcash_demo','maya_demo','bank_transfer_demo') then
      raise exception 'Only simulated online payments can be marked failed.';
    end if;
    if v_old_payment <> 'pending' then
      raise exception 'Only pending simulated payments can be marked failed.';
    end if;
    if v_old_status in ('rejected','cancelled','completed') then
      raise exception 'Closed orders cannot have their payment marked failed.';
    end if;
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
$function$
;

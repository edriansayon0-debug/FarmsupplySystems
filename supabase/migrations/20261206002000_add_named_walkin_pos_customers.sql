-- Allow authorized Organization A POS users to register a named walk-in customer
-- and save the sale in one transaction. Existing POS RPC remains unchanged.
CREATE OR REPLACE FUNCTION public.create_admin_pos_sale_with_customer(
  p_organization_id uuid,
  p_customer_id uuid,
  p_customer_name text,
  p_customer_phone text,
  p_payment_method text,
  p_idempotency_key uuid,
  p_items jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_profile_active boolean;
  v_profile_role text;
  v_customer_id uuid := p_customer_id;
  v_customer_name text := NULLIF(pg_catalog.btrim(p_customer_name), '');
  v_customer_phone text := NULLIF(pg_catalog.btrim(p_customer_phone), '');
  v_phone_digits text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Sign in with an authorized Organization A account to create a sale.';
  END IF;

  SELECT p.is_active, p.role
    INTO v_profile_active, v_profile_role
  FROM public.profiles AS p
  WHERE p.id = v_user_id;

  IF NOT FOUND OR v_profile_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Your account is inactive or does not have an administrator profile.';
  END IF;

  IF p_organization_id IS NULL OR NOT (
    (v_profile_role = 'super_admin' AND private.is_super_admin())
    OR (v_profile_role = 'organization_admin' AND private.is_org_admin_of(p_organization_id))
    OR (v_profile_role = 'staff' AND private.is_org_staff_of(p_organization_id))
  ) THEN
    RAISE EXCEPTION 'You are not authorized to make sales for this organization.';
  END IF;

  IF v_customer_name IS NOT NULL AND p_customer_id IS NOT NULL THEN
    RAISE EXCEPTION 'Choose an existing customer or enter a new walk-in customer, not both.';
  END IF;

  IF v_customer_phone IS NOT NULL AND v_customer_name IS NULL THEN
    RAISE EXCEPTION 'Enter the walk-in customer name before adding a phone number.';
  END IF;

  IF v_customer_name IS NOT NULL THEN
    IF pg_catalog.char_length(v_customer_name) < 2
       OR pg_catalog.char_length(v_customer_name) > 80
       OR v_customer_name ~ '[[:cntrl:]]' THEN
      RAISE EXCEPTION 'Customer name must be 2 to 80 characters.';
    END IF;

    IF v_customer_phone IS NOT NULL THEN
      v_phone_digits := pg_catalog.regexp_replace(v_customer_phone, '[^0-9]', '', 'g');
      IF pg_catalog.char_length(v_phone_digits) < 7
         OR pg_catalog.char_length(v_phone_digits) > 15
         OR v_customer_phone !~ '^[+0-9() .-]+$' THEN
        RAISE EXCEPTION 'Enter a valid customer phone number (7 to 15 digits).';
      END IF;

      -- Serialize matching by organization + normalized phone to avoid duplicate records.
      PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(p_organization_id::text || ':' || v_phone_digits, 0)
      );

      SELECT c.id
        INTO v_customer_id
      FROM public.organization_customers AS c
      WHERE c.organization_id = p_organization_id
        AND c.status = 'active'
        AND pg_catalog.regexp_replace(COALESCE(c.phone, ''), '[^0-9]', '', 'g') = v_phone_digits
      ORDER BY c.created_at, c.id
      LIMIT 1;
    ELSE
      -- Without a phone number, require the operator to select a same-name record
      -- instead of silently creating a duplicate customer.
      IF EXISTS (
        SELECT 1
        FROM public.organization_customers AS c
        WHERE c.organization_id = p_organization_id
          AND c.status = 'active'
          AND pg_catalog.lower(pg_catalog.btrim(c.full_name)) = pg_catalog.lower(v_customer_name)
      ) THEN
        RAISE EXCEPTION 'A customer with this name already exists. Select the existing customer or provide a phone number to verify the match.';
      END IF;
    END IF;

    IF v_customer_id IS NULL THEN
      INSERT INTO public.organization_customers (
        organization_id, customer_type, full_name, phone, status, created_by, notes
      )
      VALUES (
        p_organization_id, 'individual', v_customer_name, v_customer_phone,
        'active', v_user_id, 'Walk-in customer registered through POS.'
      )
      RETURNING id INTO v_customer_id;
    END IF;
  END IF;

  RETURN private.create_admin_pos_sale_internal(
    p_organization_id,
    v_customer_id,
    p_payment_method,
    p_idempotency_key,
    p_items
  );
END;
$function$;

REVOKE ALL PRIVILEGES ON FUNCTION public.create_admin_pos_sale_with_customer(uuid, uuid, text, text, text, uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_admin_pos_sale_with_customer(uuid, uuid, text, text, text, uuid, jsonb)
  TO authenticated;

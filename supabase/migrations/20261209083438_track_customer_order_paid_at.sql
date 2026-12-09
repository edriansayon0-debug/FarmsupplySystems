-- Track the date an order becomes paid so daily sales use the payment date.
ALTER TABLE public.customer_orders
  ADD COLUMN IF NOT EXISTS paid_at timestamptz;

-- Recover the actual payment timestamp from the audit trail where available.
-- Older paid orders without a payment-status audit entry use created_at as a
-- conservative legacy fallback; their original payment time was not recorded.
UPDATE public.customer_orders AS o
SET paid_at = CASE
  WHEN o.payment_status = 'paid' THEN COALESCE(
    (
      SELECT MAX(a.created_at)
      FROM public.audit_logs AS a
      WHERE a.entity_type = 'customer_orders'
        AND a.entity_id = o.id
        AND a.changed_fields->'payment_status'->>'new' = 'paid'
    ),
    o.created_at
  )
  ELSE NULL
END
WHERE o.paid_at IS NULL
   OR o.payment_status <> 'paid';

CREATE OR REPLACE FUNCTION private.set_customer_order_paid_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF NEW.payment_status = 'paid' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.paid_at := pg_catalog.statement_timestamp();
    ELSIF OLD.payment_status IS DISTINCT FROM 'paid' THEN
      NEW.paid_at := pg_catalog.statement_timestamp();
    ELSE
      -- Once paid, preserve the original timestamp; clients cannot rewrite it.
      NEW.paid_at := COALESCE(OLD.paid_at, OLD.created_at, pg_catalog.statement_timestamp());
    END IF;
  ELSE
    NEW.paid_at := NULL;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS set_customer_order_paid_at ON public.customer_orders;

CREATE TRIGGER set_customer_order_paid_at
BEFORE INSERT OR UPDATE OF payment_status
ON public.customer_orders
FOR EACH ROW
EXECUTE FUNCTION private.set_customer_order_paid_at();

COMMENT ON COLUMN public.customer_orders.paid_at IS
  'Timestamp when this order first became paid. Legacy rows without a payment audit event are backfilled from created_at.';

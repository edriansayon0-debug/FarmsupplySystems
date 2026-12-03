-- Simple POS rollback. Run only before POS sales exist.
BEGIN;
DO $guard$
BEGIN
 IF to_regclass('public.pos_sales') IS NOT NULL AND EXISTS(SELECT 1 FROM public.pos_sales) THEN
  RAISE EXCEPTION 'Rollback stopped: POS sale records exist. Preserve sales and stock history; disable POS instead.';
 END IF;
END;
$guard$;
DROP POLICY IF EXISTS "Authorized admins can view POS sale items" ON public.pos_sale_items;
DROP POLICY IF EXISTS "Authorized admins can view POS sales" ON public.pos_sales;
REVOKE ALL ON FUNCTION public.create_admin_pos_sale(uuid,uuid,text,uuid,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION private.create_admin_pos_sale_internal(uuid,uuid,text,uuid,jsonb) FROM PUBLIC,anon,authenticated;
DROP FUNCTION IF EXISTS public.create_admin_pos_sale(uuid,uuid,text,uuid,jsonb);
DROP FUNCTION IF EXISTS private.create_admin_pos_sale_internal(uuid,uuid,text,uuid,jsonb);
DROP INDEX IF EXISTS public.inventory_stock_movements_pos_sale_idx;
DROP INDEX IF EXISTS public.pos_sale_items_sale_idx;
DROP INDEX IF EXISTS public.pos_sales_org_created_idx;
ALTER TABLE public.inventory_stock_movements DROP COLUMN IF EXISTS pos_sale_id;
DROP TABLE IF EXISTS public.pos_sale_items;
DROP TABLE IF EXISTS public.pos_sales;
COMMIT;

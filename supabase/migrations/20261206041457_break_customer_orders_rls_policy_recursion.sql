-- Break the mutual RLS dependency:
-- customer_profiles admin visibility checks customer_orders, so the customer_orders
-- policy must not query customer_profiles through RLS in return.
DROP POLICY IF EXISTS "Customers can view their own active account orders"
ON public.customer_orders;

CREATE POLICY "Customers can view their own active account orders"
ON public.customer_orders
FOR SELECT
TO authenticated
USING (
  (SELECT auth.uid()) = customer_id
  AND (SELECT private.is_active_customer())
);

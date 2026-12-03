-- Create a private Auth trigger that provisions customer profiles on signup.
-- This supports both immediate sessions and email-confirmation signup flows.
BEGIN;

CREATE OR REPLACE FUNCTION private.handle_new_customer_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  -- account_type is used only to decide whether to create a customer
  -- profile; it does not grant administrator permissions.
  IF COALESCE(NEW.raw_user_meta_data ->> 'account_type', '') = 'customer' THEN
    INSERT INTO public.customer_profiles (id, full_name)
    VALUES (
      NEW.id,
      COALESCE(
        NULLIF(BTRIM(NEW.raw_user_meta_data ->> 'full_name'), ''),
        NULLIF(SPLIT_PART(COALESCE(NEW.email, ''), '@', 1), ''),
        'Customer'
      )
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.handle_new_customer_profile() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.handle_new_customer_profile() FROM anon;
REVOKE ALL ON FUNCTION private.handle_new_customer_profile() FROM authenticated;

DROP TRIGGER IF EXISTS on_auth_customer_profile_created ON auth.users;

CREATE TRIGGER on_auth_customer_profile_created
AFTER INSERT ON auth.users
FOR EACH ROW
EXECUTE FUNCTION private.handle_new_customer_profile();

COMMIT;

ALTER TABLE public.customer_profiles
  ADD COLUMN IF NOT EXISTS avatar_url text,
  ADD COLUMN IF NOT EXISTS theme_preference text NOT NULL DEFAULT 'system';

ALTER TABLE public.customer_profiles
  DROP CONSTRAINT IF EXISTS customer_profiles_theme_preference_check;
ALTER TABLE public.customer_profiles
  ADD CONSTRAINT customer_profiles_theme_preference_check
  CHECK (theme_preference IN ('light','dark','system'));

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('customer-avatars','customer-avatars',true,2097152,ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT (id) DO UPDATE
SET public=true, file_size_limit=2097152,
    allowed_mime_types=ARRAY['image/jpeg','image/png','image/webp'];

DROP POLICY IF EXISTS "Customers can view customer avatar images" ON storage.objects;
CREATE POLICY "Customers can view customer avatar images"
ON storage.objects FOR SELECT
USING (bucket_id='customer-avatars');

DROP POLICY IF EXISTS "Customers can upload own customer avatar" ON storage.objects;
CREATE POLICY "Customers can upload own customer avatar"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id='customer-avatars'
  AND (storage.foldername(name))[1] = auth.uid()::text
  AND EXISTS (SELECT 1 FROM public.customer_profiles cp WHERE cp.id=auth.uid())
);

DROP POLICY IF EXISTS "Customers can update own customer avatar" ON storage.objects;
CREATE POLICY "Customers can update own customer avatar"
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id='customer-avatars'
  AND (storage.foldername(name))[1] = auth.uid()::text
  AND EXISTS (SELECT 1 FROM public.customer_profiles cp WHERE cp.id=auth.uid())
)
WITH CHECK (
  bucket_id='customer-avatars'
  AND (storage.foldername(name))[1] = auth.uid()::text
  AND EXISTS (SELECT 1 FROM public.customer_profiles cp WHERE cp.id=auth.uid())
);

DROP POLICY IF EXISTS "Customers can delete own customer avatar" ON storage.objects;
CREATE POLICY "Customers can delete own customer avatar"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id='customer-avatars'
  AND (storage.foldername(name))[1] = auth.uid()::text
  AND EXISTS (SELECT 1 FROM public.customer_profiles cp WHERE cp.id=auth.uid())
);

DROP POLICY IF EXISTS "Company members can view guard photos" ON storage.objects;
CREATE POLICY "Company members can view guard photos" ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'guard-photos'
  AND EXISTS (
    SELECT 1 FROM public.guards g
    WHERE g.id::text = (storage.foldername(name))[1]
      AND g.company_id = public.get_user_company_id(auth.uid())
  )
);
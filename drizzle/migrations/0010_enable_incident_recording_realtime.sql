SET LOCAL lock_timeout = '5s';
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = 'incident_report_photos' AND c.relrowsecurity) THEN
    RAISE EXCEPTION 'Recording table must have RLS enabled';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'incident_report_photos') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.incident_report_photos;
  END IF;
END $$;
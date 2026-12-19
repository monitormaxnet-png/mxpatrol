CREATE TABLE public.company_voice_settings (
  company_id uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  min_playback_volume_percent integer NOT NULL DEFAULT 70 CHECK (min_playback_volume_percent BETWEEN 0 AND 100),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.company_voice_settings TO authenticated;
GRANT ALL ON public.company_voice_settings TO service_role;

ALTER TABLE public.company_voice_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Company members read voice settings"
  ON public.company_voice_settings FOR SELECT TO authenticated
  USING (company_id = (SELECT public.get_user_company_id((SELECT auth.uid()))));
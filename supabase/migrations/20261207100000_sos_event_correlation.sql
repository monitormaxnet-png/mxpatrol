ALTER TABLE public.alerts ADD COLUMN IF NOT EXISTS sos_event_id uuid;
ALTER TABLE public.alerts ADD COLUMN IF NOT EXISTS acknowledged_at timestamptz;
ALTER TABLE public.alerts ADD COLUMN IF NOT EXISTS acknowledged_by uuid REFERENCES auth.users(id);
ALTER TABLE public.incident_report_photos ADD COLUMN IF NOT EXISTS sos_event_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS idx_alerts_sos_event ON public.alerts(company_id, device_identifier, sos_event_id);
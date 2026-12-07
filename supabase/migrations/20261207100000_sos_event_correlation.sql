-- SOS emergency reference, permanent acknowledgement/resolution, and evidence association.
ALTER TABLE public.alerts ADD COLUMN IF NOT EXISTS sos_event_id uuid;
ALTER TABLE public.alerts ADD COLUMN IF NOT EXISTS acknowledged_at timestamptz;
ALTER TABLE public.alerts ADD COLUMN IF NOT EXISTS acknowledged_by uuid;
ALTER TABLE public.alerts ADD COLUMN IF NOT EXISTS resolved_at timestamptz;
ALTER TABLE public.alerts ADD COLUMN IF NOT EXISTS resolved_by uuid;
ALTER TABLE public.alerts ADD COLUMN IF NOT EXISTS resolution_note text;
ALTER TABLE public.incident_report_photos ADD COLUMN IF NOT EXISTS sos_event_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS idx_alerts_sos_event
  ON public.alerts(company_id, device_identifier, sos_event_id)
  WHERE sos_event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_incident_report_photos_sos_event
  ON public.incident_report_photos(company_id, sos_event_id)
  WHERE sos_event_id IS NOT NULL;

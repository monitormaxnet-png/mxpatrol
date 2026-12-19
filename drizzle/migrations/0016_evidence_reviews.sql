CREATE TABLE public.evidence_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  media_id uuid NOT NULL REFERENCES public.incident_report_photos(id) ON DELETE CASCADE,
  incident_id uuid REFERENCES public.incidents(id) ON DELETE CASCADE,
  decision text NOT NULL CHECK (decision IN ('reviewed', 'attached')),
  decided_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT evidence_reviews_decision_incident CHECK ((decision = 'attached') = (incident_id IS NOT NULL)),
  CONSTRAINT evidence_reviews_unique UNIQUE NULLS NOT DISTINCT (media_id, incident_id)
);

CREATE INDEX idx_evidence_reviews_company_time ON public.evidence_reviews(company_id, created_at DESC);
CREATE INDEX idx_evidence_reviews_incident ON public.evidence_reviews(incident_id) WHERE incident_id IS NOT NULL;

GRANT SELECT, INSERT ON public.evidence_reviews TO authenticated;
GRANT ALL ON public.evidence_reviews TO service_role;

ALTER TABLE public.evidence_reviews ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Company members can view evidence reviews"
ON public.evidence_reviews FOR SELECT TO authenticated
USING (company_id = public.get_user_company_id(auth.uid()));

CREATE POLICY "Admins and supervisors can record evidence reviews"
ON public.evidence_reviews FOR INSERT TO authenticated
WITH CHECK (
  company_id = public.get_user_company_id(auth.uid())
  AND decided_by = auth.uid()
  AND (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_role(auth.uid(), 'supervisor'::public.app_role))
  AND EXISTS (SELECT 1 FROM public.incident_report_photos m WHERE m.id = media_id AND m.company_id = evidence_reviews.company_id)
  AND (incident_id IS NULL OR EXISTS (SELECT 1 FROM public.incidents i WHERE i.id = incident_id AND i.company_id = evidence_reviews.company_id))
);

NOTIFY pgrst, 'reload schema';
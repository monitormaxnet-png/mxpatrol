DROP POLICY "Company members can view evidence reviews" ON public.evidence_reviews;
CREATE POLICY "Company members can view evidence reviews"
ON public.evidence_reviews FOR SELECT TO authenticated
USING (company_id = (select public.get_user_company_id((select auth.uid()))));

DROP POLICY "Admins and supervisors can record evidence reviews" ON public.evidence_reviews;
CREATE POLICY "Admins and supervisors can record evidence reviews"
ON public.evidence_reviews FOR INSERT TO authenticated
WITH CHECK (
  company_id = (select public.get_user_company_id((select auth.uid())))
  AND decided_by = (select auth.uid())
  AND ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) OR (select public.has_role((select auth.uid()), 'supervisor'::public.app_role)))
  AND EXISTS (SELECT 1 FROM public.incident_report_photos m WHERE m.id = media_id AND m.company_id = evidence_reviews.company_id)
  AND (incident_id IS NULL OR EXISTS (SELECT 1 FROM public.incidents i WHERE i.id = incident_id AND i.company_id = evidence_reviews.company_id))
);
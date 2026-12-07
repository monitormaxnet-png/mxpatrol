-- Close direct-client SOS lifecycle bypass, profile company hopping and cross-company role grants.
-- Additive only: no rows are changed or deleted. Short lock timeout so a busy table fails fast instead of queueing.
SET LOCAL lock_timeout = '5s';

-- 1. SOS lifecycle columns are server-owned. Signed-in clients (anon/authenticated) may not set or change them;
--    service-role edge functions (management-actions, device-sos) and migrations are unaffected.
CREATE OR REPLACE FUNCTION public.guard_sos_lifecycle_columns()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF COALESCE(auth.role(), '') NOT IN ('authenticated', 'anon') THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.acknowledged_at IS NOT NULL OR NEW.acknowledged_by IS NOT NULL OR NEW.resolved_at IS NOT NULL
       OR NEW.resolved_by IS NOT NULL OR NEW.resolution_note IS NOT NULL OR NEW.resolved_source IS NOT NULL
       OR (NEW.type = 'panic_button' AND COALESCE(NEW.is_read, false)) THEN
      RAISE EXCEPTION 'SOS lifecycle fields are set by the server only' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.acknowledged_at IS DISTINCT FROM OLD.acknowledged_at OR NEW.acknowledged_by IS DISTINCT FROM OLD.acknowledged_by
     OR NEW.resolved_at IS DISTINCT FROM OLD.resolved_at OR NEW.resolved_by IS DISTINCT FROM OLD.resolved_by
     OR NEW.resolution_note IS DISTINCT FROM OLD.resolution_note OR NEW.resolved_source IS DISTINCT FROM OLD.resolved_source
     OR NEW.sos_event_id IS DISTINCT FROM OLD.sos_event_id OR NEW.type IS DISTINCT FROM OLD.type
     OR NEW.company_id IS DISTINCT FROM OLD.company_id
     OR (OLD.type = 'panic_button' AND NEW.is_read IS DISTINCT FROM OLD.is_read) THEN
    RAISE EXCEPTION 'SOS acknowledgement and resolution must use the Command Center action' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_sos_lifecycle_columns ON public.alerts;
CREATE TRIGGER trg_guard_sos_lifecycle_columns BEFORE INSERT OR UPDATE ON public.alerts
  FOR EACH ROW EXECUTE FUNCTION public.guard_sos_lifecycle_columns();

-- 2. A signed-in user can never move their own (or anyone's) profile to another company from the client.
CREATE OR REPLACE FUNCTION public.guard_profile_company_id()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF COALESCE(auth.role(), '') IN ('authenticated', 'anon') AND NEW.company_id IS DISTINCT FROM OLD.company_id THEN
    RAISE EXCEPTION 'Company membership can only be changed by the server' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_profile_company_id ON public.profiles;
CREATE TRIGGER trg_guard_profile_company_id BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_company_id();

-- 3. Admins manage roles only for users in their own company; no grants across tenants.
DROP POLICY IF EXISTS "Admins can manage roles" ON public.user_roles;
DROP POLICY IF EXISTS "Admins can view roles" ON public.user_roles;
CREATE POLICY "Admins can view roles" ON public.user_roles FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR (public.has_role(auth.uid(), 'admin')
    AND public.get_user_company_id(user_id) = public.get_user_company_id(auth.uid())));
CREATE POLICY "Admins manage same-company roles" ON public.user_roles FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin')
    AND public.get_user_company_id(user_id) = public.get_user_company_id(auth.uid()))
  WITH CHECK (public.has_role(auth.uid(), 'admin')
    AND public.get_user_company_id(user_id) IS NOT NULL
    AND public.get_user_company_id(user_id) = public.get_user_company_id(auth.uid()));

-- ROLLBACK (keeps every alert, incident, photo, recording and audit column/value):
--   DROP TRIGGER IF EXISTS trg_guard_sos_lifecycle_columns ON public.alerts;
--   DROP FUNCTION IF EXISTS public.guard_sos_lifecycle_columns();
--   DROP TRIGGER IF EXISTS trg_guard_profile_company_id ON public.profiles;
--   DROP FUNCTION IF EXISTS public.guard_profile_company_id();
--   DROP POLICY IF EXISTS "Admins manage same-company roles" ON public.user_roles;
--   DROP POLICY IF EXISTS "Admins can view roles" ON public.user_roles;
--   CREATE POLICY "Admins can view roles" ON public.user_roles FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin') OR user_id = auth.uid());
--   CREATE POLICY "Admins can manage roles" ON public.user_roles FOR ALL TO authenticated USING (public.has_role(auth.uid(), 'admin'));

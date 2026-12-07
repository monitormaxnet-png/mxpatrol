-- Final privilege blockers. Additive; no existing rows changed. Existing admins/platform owners untouched.
SET lock_timeout = '5s';

-- 1. New sign-ups no longer become admins or join any company (not even the demo tenant);
--    admin rights are granted only by an existing same-company admin or a platform owner (server action).
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO public.profiles (id, full_name, avatar_url, company_id)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', NEW.raw_user_meta_data ->> 'name', ''),
    COALESCE(NEW.raw_user_meta_data ->> 'avatar_url', ''),
    NULL -- no company: public sign-ups see no tenant's data until a server action assigns them
  ) ON CONFLICT (id) DO NOTHING;
  -- No role row: the app treats role-less users as guards, and invited admins get exactly one
  -- role row from the platform-companies server action (a second row would break single-role lookups).
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

-- 2. Company membership guard covers INSERT, UPDATE and UPSERT. Checked on current_user so the
--    signup trigger (SECURITY DEFINER, runs as owner) and service-role server actions still work,
--    while any direct client write (anon/authenticated) cannot choose or change company_id.
CREATE OR REPLACE FUNCTION public.guard_profile_company_id()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public'
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF TG_OP = 'INSERT' AND NEW.company_id IS NOT NULL THEN
      RAISE EXCEPTION 'Company membership can only be set by the server' USING ERRCODE = '42501';
    ELSIF TG_OP = 'UPDATE' AND NEW.company_id IS DISTINCT FROM OLD.company_id THEN
      RAISE EXCEPTION 'Company membership can only be changed by the server' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_profile_company_id ON public.profiles;
CREATE TRIGGER trg_guard_profile_company_id BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_company_id();

-- 3. Admins cannot change their own roles (no self-escalation/lock-out games); same-company rule kept.
DROP POLICY IF EXISTS "Admins manage same-company roles" ON public.user_roles;
CREATE POLICY "Admins manage same-company roles" ON public.user_roles FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin') AND user_id <> auth.uid()
    AND public.get_user_company_id(user_id) = public.get_user_company_id(auth.uid()))
  WITH CHECK (public.has_role(auth.uid(), 'admin') AND user_id <> auth.uid()
    AND public.get_user_company_id(user_id) IS NOT NULL
    AND public.get_user_company_id(user_id) = public.get_user_company_id(auth.uid()));

-- ROLLBACK (no data loss; existing roles/profiles stay as they are):
--   restore handle_new_user from 20260328025227 (NOTE: re-enables admin-on-signup);
--   recreate trg_guard_profile_company_id as BEFORE UPDATE only (20261207180000);
--   recreate "Admins manage same-company roles" from 20261207180000.

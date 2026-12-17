CREATE OR REPLACE FUNCTION public.demo_company_id()
RETURNS uuid
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$ SELECT 'a0000000-0000-0000-0000-000000000001'::uuid $$;

CREATE OR REPLACE FUNCTION public.guard_demo_checkpoint_location()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF OLD.company_id IS DISTINCT FROM public.demo_company_id() THEN
    RETURN NEW;
  END IF;
  IF NEW.location_lat IS NOT DISTINCT FROM OLD.location_lat
     AND NEW.location_lng IS NOT DISTINCT FROM OLD.location_lng THEN
    RETURN NEW;
  END IF;

  IF COALESCE(auth.role(), '') IN ('authenticated', 'anon')
     AND NOT EXISTS (
       SELECT 1 FROM public.platform_admins pa
       WHERE pa.user_id = auth.uid() AND pa.role = 'owner'
     ) THEN
    RAISE EXCEPTION 'Only the platform owner can relocate demonstration checkpoints'
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.checkpoint_audit_logs (
    company_id, site_id, checkpoint_id, action, previous_values, new_values, user_id, metadata
  ) VALUES (
    OLD.company_id, NEW.site_id, OLD.id, 'demo_location_updated',
    jsonb_build_object('location_lat', OLD.location_lat, 'location_lng', OLD.location_lng),
    jsonb_build_object('location_lat', NEW.location_lat, 'location_lng', NEW.location_lng),
    auth.uid(),
    jsonb_build_object(
      'source', COALESCE(NULLIF(current_setting('app.checkpoint_change_source', true), ''), 'direct_edit'),
      'changed_at', now()
    )
  );
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_demo_checkpoint_location() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_guard_demo_checkpoint_location ON public.checkpoints;
CREATE TRIGGER trg_guard_demo_checkpoint_location
BEFORE UPDATE OF location_lat, location_lng ON public.checkpoints
FOR EACH ROW EXECUTE FUNCTION public.guard_demo_checkpoint_location();

CREATE OR REPLACE FUNCTION public.relocate_demo_checkpoints(p_updates jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_item jsonb;
  v_id uuid;
  v_lat double precision;
  v_lng double precision;
  v_rows integer;
  v_count integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.platform_admins pa WHERE pa.user_id = v_uid AND pa.role = 'owner'
  ) THEN
    RAISE EXCEPTION 'Only the platform owner can relocate demonstration checkpoints'
      USING ERRCODE = '42501';
  END IF;

  IF p_updates IS NULL OR jsonb_typeof(p_updates) <> 'array'
     OR jsonb_array_length(p_updates) < 1 OR jsonb_array_length(p_updates) > 200 THEN
    RAISE EXCEPTION 'Select between 1 and 200 demonstration checkpoints' USING ERRCODE = '22023';
  END IF;

  PERFORM set_config('app.checkpoint_change_source', 'demo_relocation', true);

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_updates) LOOP
    v_id := (v_item ->> 'checkpoint_id')::uuid;
    v_lat := (v_item ->> 'lat')::double precision;
    v_lng := (v_item ->> 'lng')::double precision;

    IF v_id IS NULL OR v_lat IS NULL OR v_lng IS NULL
       OR v_lat < -90 OR v_lat > 90 OR v_lng < -180 OR v_lng > 180
       OR (v_lat = 0 AND v_lng = 0) THEN
      RAISE EXCEPTION 'Valid GPS coordinates are required for every selected checkpoint'
        USING ERRCODE = '22023';
    END IF;

    UPDATE public.checkpoints
    SET location_lat = v_lat, location_lng = v_lng
    WHERE id = v_id AND company_id = public.demo_company_id();
    GET DIAGNOSTICS v_rows = ROW_COUNT;

    IF v_rows = 0 THEN
      RAISE EXCEPTION 'Checkpoint % is not a demonstration checkpoint', v_id
        USING ERRCODE = '42501';
    END IF;
    v_count := v_count + v_rows;
  END LOOP;

  RETURN jsonb_build_object('updated', v_count);
END;
$$;

REVOKE ALL ON FUNCTION public.relocate_demo_checkpoints(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.relocate_demo_checkpoints(jsonb) TO authenticated, service_role;
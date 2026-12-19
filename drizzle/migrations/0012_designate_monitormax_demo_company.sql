CREATE OR REPLACE FUNCTION public.demo_company_id()
 RETURNS uuid
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$ SELECT '2a25d555-2b56-43c0-9a06-d823f20a8f1c'::uuid $function$;
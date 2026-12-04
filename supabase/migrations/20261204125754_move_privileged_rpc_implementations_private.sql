-- Keep the authenticated RPC names stable, but move the privileged
-- SECURITY DEFINER implementations out of PostgREST's public API schema.
-- Thin SECURITY INVOKER wrappers preserve existing client calls.
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

ALTER FUNCTION public.accept_team_invitation() SET SCHEMA private;
ALTER FUNCTION public.attempt_auto_publish(uuid) SET SCHEMA private;
ALTER FUNCTION public.compute_reputation(uuid) SET SCHEMA private;
ALTER FUNCTION public.register_install(uuid, text, text) SET SCHEMA private;

REVOKE ALL ON FUNCTION private.accept_team_invitation() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.attempt_auto_publish(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.compute_reputation(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.register_install(uuid, text, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION private.accept_team_invitation() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.attempt_auto_publish(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.compute_reputation(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.register_install(uuid, text, text) TO authenticated, service_role;

CREATE FUNCTION public.accept_team_invitation()
RETURNS boolean
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.accept_team_invitation();
$function$;

CREATE FUNCTION public.attempt_auto_publish(_listing_id uuid)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.attempt_auto_publish(_listing_id);
$function$;

CREATE FUNCTION public.compute_reputation(_developer uuid)
RETURNS integer
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.compute_reputation(_developer);
$function$;

CREATE FUNCTION public.register_install(
  _listing_id uuid,
  _device text DEFAULT NULL,
  _country text DEFAULT NULL
)
RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.register_install(_listing_id, _device, _country);
$function$;

REVOKE ALL ON FUNCTION public.accept_team_invitation() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.attempt_auto_publish(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.compute_reputation(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.register_install(uuid, text, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.accept_team_invitation() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.attempt_auto_publish(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.compute_reputation(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.register_install(uuid, text, text) TO authenticated, service_role;
CREATE OR REPLACE FUNCTION private.consume_didit_session_rate_limit()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  PERFORM private.consume_user_write_rate_limit('didit_session', 5, 3600);
  RETURN true;
EXCEPTION WHEN SQLSTATE 'P0001' THEN
  RETURN false;
END;
$function$;

CREATE OR REPLACE FUNCTION private.consume_payment_checkout_rate_limit()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  PERFORM private.consume_user_write_rate_limit('payment_checkout', 10, 3600);
  RETURN true;
EXCEPTION WHEN SQLSTATE 'P0001' THEN
  RETURN false;
END;
$function$;

REVOKE ALL ON FUNCTION private.consume_didit_session_rate_limit() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.consume_payment_checkout_rate_limit() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.consume_didit_session_rate_limit() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.consume_payment_checkout_rate_limit() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.consume_didit_session_rate_limit()
RETURNS boolean
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.consume_didit_session_rate_limit();
$function$;

CREATE OR REPLACE FUNCTION public.consume_payment_checkout_rate_limit()
RETURNS boolean
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.consume_payment_checkout_rate_limit();
$function$;

REVOKE ALL ON FUNCTION public.consume_didit_session_rate_limit() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.consume_payment_checkout_rate_limit() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consume_didit_session_rate_limit() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.consume_payment_checkout_rate_limit() TO authenticated, service_role;

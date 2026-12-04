-- One row per authenticated user, no client-visible data access.
CREATE TABLE IF NOT EXISTS private.api_rate_limits (
  user_id uuid PRIMARY KEY,
  window_started_at timestamptz NOT NULL,
  request_count integer NOT NULL DEFAULT 0 CHECK (request_count >= 0)
);

REVOKE ALL ON TABLE private.api_rate_limits FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.consume_api_rate_limit()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _now timestamptz := clock_timestamp();
  _count integer;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  INSERT INTO private.api_rate_limits AS limits (user_id, window_started_at, request_count)
  VALUES (_uid, _now, 1)
  ON CONFLICT (user_id) DO UPDATE
    SET window_started_at = CASE
          WHEN limits.window_started_at <= _now - interval '60 seconds' THEN _now
          ELSE limits.window_started_at
        END,
        request_count = CASE
          WHEN limits.window_started_at <= _now - interval '60 seconds' THEN 1
          ELSE limits.request_count + 1
        END
  RETURNING request_count INTO _count;

  RETURN _count <= 120;
END;
$function$;

REVOKE ALL ON FUNCTION private.consume_api_rate_limit() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.consume_api_rate_limit() TO authenticated, service_role;

-- Thin invoker wrapper keeps the public RPC surface free of SECURITY DEFINER
-- implementations while allowing the authenticated server middleware to call it.
CREATE OR REPLACE FUNCTION public.consume_api_rate_limit()
RETURNS boolean
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.consume_api_rate_limit();
$function$;

REVOKE ALL ON FUNCTION public.consume_api_rate_limit() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consume_api_rate_limit() TO authenticated, service_role;

-- Harden the nine MAS SECURITY DEFINER functions identified by Supabase's
-- authenticated_security_definer_function_executable advisor.
--
-- Keep the two internal authorization helpers outside the exposed public API
-- schema. Existing RLS policies retain their function OID dependencies when
-- ALTER FUNCTION SET SCHEMA moves the functions.
CREATE SCHEMA IF NOT EXISTS private;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

ALTER FUNCTION public.has_role(uuid, public.app_role) SET SCHEMA private;
ALTER FUNCTION public.is_team_member(uuid, uuid) SET SCHEMA private;

CREATE OR REPLACE FUNCTION private.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT CASE
    WHEN _user_id IS DISTINCT FROM auth.uid()
      AND COALESCE(auth.role(), '') <> 'service_role'
      THEN false
    ELSE EXISTS (
      SELECT 1
      FROM public.user_roles
      WHERE user_id = _user_id
        AND role = _role
    )
  END;
$function$;

CREATE OR REPLACE FUNCTION private.is_team_member(_owner uuid, _user uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT CASE
    WHEN _user IS DISTINCT FROM auth.uid()
      AND COALESCE(auth.role(), '') <> 'service_role'
      THEN false
    ELSE EXISTS (
      SELECT 1
      FROM public.team_members
      WHERE owner_id = _owner
        AND member_id = _user
        AND status = 'active'
    )
  END;
$function$;

REVOKE ALL ON FUNCTION private.has_role(uuid, public.app_role)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.has_role(uuid, public.app_role)
  TO authenticated, service_role;

REVOKE ALL ON FUNCTION private.is_team_member(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.is_team_member(uuid, uuid)
  TO authenticated, service_role;

-- The application has no direct call sites for these legacy RPCs. In
-- particular, confirm_phone() marked arbitrary caller-supplied numbers as
-- verified without checking an OTP. Keep service-role access for trusted
-- server-side maintenance only.
REVOKE ALL ON FUNCTION public.confirm_phone(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_phone(text) TO service_role;

REVOKE ALL ON FUNCTION public.request_pro_subscription(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_pro_subscription(text) TO service_role;

-- Pin every affected function to an empty search_path. Their object references
-- are schema-qualified, preventing object-shadowing through caller search paths.
ALTER FUNCTION public.accept_team_invitation() SET search_path = '';
ALTER FUNCTION public.attempt_auto_publish(uuid) SET search_path = '';
ALTER FUNCTION public.compute_reputation(uuid) SET search_path = '';
ALTER FUNCTION public.confirm_phone(text) SET search_path = '';
ALTER FUNCTION public.developer_stats(uuid, integer) SET search_path = '';
ALTER FUNCTION private.has_role(uuid, public.app_role) SET search_path = '';
ALTER FUNCTION private.is_team_member(uuid, uuid) SET search_path = '';
ALTER FUNCTION public.register_install(uuid, text, text) SET search_path = '';
ALTER FUNCTION public.request_pro_subscription(text) SET search_path = '';

-- Update the database functions that call the moved private role helper.
CREATE OR REPLACE FUNCTION public.developer_stats(_developer uuid, _days integer)
RETURNS TABLE(day date, installs bigint, views bigint)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL
    OR (auth.uid() <> _developer AND NOT private.has_role(auth.uid(), 'admin')) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;

  IF NOT private.has_role(auth.uid(), 'admin') AND NOT EXISTS (
    SELECT 1
    FROM public.subscriptions s
    WHERE s.user_id = auth.uid()
      AND s.plan = 'pro'
      AND s.status IN ('active', 'cancelled', 'trialing')
      AND s.current_period_end IS NOT NULL
      AND s.current_period_end > now()
  ) THEN
    RAISE EXCEPTION 'Developer Mode plan required for advanced analytics.';
  END IF;

  RETURN QUERY
  WITH days AS (
    SELECT generate_series(
      current_date - (LEAST(GREATEST(_days, 1), 365) - 1),
      current_date,
      interval '1 day'
    )::date AS d
  ),
  mine AS (
    SELECT id FROM public.listings WHERE developer_id = _developer
  )
  SELECT
    x.d,
    (SELECT count(*) FROM public.install_events i
      WHERE i.listing_id IN (SELECT id FROM mine) AND i.created_at::date = x.d),
    (SELECT count(*) FROM public.view_events v
      WHERE v.listing_id IN (SELECT id FROM mine) AND v.created_at::date = x.d)
  FROM days x
  ORDER BY x.d;
END;
$function$;

CREATE OR REPLACE FUNCTION public.guard_listing_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  _admin boolean := private.has_role(auth.uid(), 'admin');
  _auto_publish boolean := COALESCE(current_setting('app.auto_publish', true), 'off') = 'on';
BEGIN
  IF _admin THEN
    RETURN NEW;
  END IF;

  IF _auto_publish THEN
    IF TG_OP = 'UPDATE'
      AND NEW.status = 'published'
      AND OLD.status IN ('draft', 'rejected')
      AND NEW.developer_id = auth.uid() THEN
      NEW.featured := OLD.featured;
      NEW.rejection_reason := OLD.rejection_reason;
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Automated publishing permission is valid only for an eligible listing';
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.status := 'draft';
    NEW.featured := false;
    NEW.downloads := 0;
    NEW.rating_avg := 0;
    NEW.rating_count := 0;
    RETURN NEW;
  END IF;

  NEW.featured := OLD.featured;
  NEW.rejection_reason := OLD.rejection_reason;

  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
    (OLD.status = 'draft' AND NEW.status = 'pending')
    OR (OLD.status = 'pending' AND NEW.status = 'draft')
    OR (OLD.status = 'rejected' AND NEW.status = 'draft')
    OR (OLD.status = 'published' AND NEW.status = 'archived')
    OR (OLD.status = 'archived' AND NEW.status = 'draft')
  ) THEN
    RAISE EXCEPTION 'Listings are made live by the store review team or automated publishing checks';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.guard_profile_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF private.has_role(auth.uid(), 'admin') THEN
    RETURN NEW;
  END IF;

  -- Trusted server-side service-role requests may update KYC status through
  -- the authenticated Didit webhook/RPC. Ordinary users remain blocked.
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    NEW.kyc_status := OLD.kyc_status;
  END IF;

  NEW.suspended := OLD.suspended;
  NEW.reputation_score := OLD.reputation_score;
  NEW.follower_count := OLD.follower_count;
  NEW.phone_verified := OLD.phone_verified;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.require_pro_for_listing_submission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  _admin boolean := private.has_role(auth.uid(), 'admin');
  _auto_publish boolean := COALESCE(current_setting('app.auto_publish', true), 'off') = 'on';
BEGIN
  IF _admin THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE'
    AND (
      (OLD.status = 'draft' AND NEW.status = 'pending')
      OR (_auto_publish AND NEW.status = 'published' AND OLD.status IN ('draft', 'rejected'))
    )
    AND NOT public.is_pro(auth.uid()) THEN
    RAISE EXCEPTION 'Developer Pro subscription required to submit or publish products. Manage your plan in the Developer Console.';
  END IF;

  RETURN NEW;
END;
$function$;

ALTER FUNCTION public.guard_listing_status() SET search_path = '';
ALTER FUNCTION public.guard_profile_fields() SET search_path = '';
ALTER FUNCTION public.require_pro_for_listing_submission() SET search_path = '';

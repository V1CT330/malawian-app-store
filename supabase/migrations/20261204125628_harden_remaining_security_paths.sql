-- Tighten remaining MAS SECURITY DEFINER RPCs without removing
-- application-required RPC access.
--
-- developer_stats reads rows already governed by RLS policies for developer
-- ownership, Pro entitlement and administrator access, so it runs as INVOKER.
CREATE OR REPLACE FUNCTION public.developer_stats(_developer uuid, _days integer)
RETURNS TABLE(day date, installs bigint, views bigint)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL
    OR (auth.uid() <> _developer AND NOT private.has_role(auth.uid(), 'admin')) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;

  IF NOT private.has_role(auth.uid(), 'admin') AND NOT EXISTS (
    SELECT 1 FROM public.subscriptions s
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
  mine AS (SELECT id FROM public.listings WHERE developer_id = _developer)
  SELECT x.d,
    (SELECT count(*) FROM public.install_events i
      WHERE i.listing_id IN (SELECT id FROM mine) AND i.created_at::date = x.d),
    (SELECT count(*) FROM public.view_events v
      WHERE v.listing_id IN (SELECT id FROM mine) AND v.created_at::date = x.d)
  FROM days x
  ORDER BY x.d;
END;
$function$;

-- Restrict privileged reputation calculation to the developer themselves
-- or an administrator. The RPC returns only a scalar reputation score.
CREATE OR REPLACE FUNCTION public.compute_reputation(_developer uuid)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL
    OR _developer IS NULL
    OR (auth.uid() <> _developer AND NOT private.has_role(auth.uid(), 'admin')) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;

  RETURN (
    SELECT LEAST(100, GREATEST(0,
        (SELECT COALESCE(ROUND(AVG(rating_avg) * 8), 0)::int
         FROM public.listings
         WHERE developer_id = _developer AND status = 'published' AND rating_count > 0)
      + (SELECT LEAST(20, COUNT(*) * 4)::int
         FROM public.listings
         WHERE developer_id = _developer AND status = 'published')
      + (SELECT LEAST(15, COUNT(*) * 3)::int
         FROM public.listing_versions v
         JOIN public.listings l ON l.id = v.listing_id
         WHERE l.developer_id = _developer AND v.created_at > now() - interval '90 days')
      + (SELECT LEAST(15, COUNT(*) * 3)::int
         FROM public.reviews r
         JOIN public.listings l ON l.id = r.listing_id
         WHERE l.developer_id = _developer AND r.developer_reply IS NOT NULL)
      + (SELECT CASE WHEN kyc_status = 'approved' THEN 10 ELSE 0 END
              + CASE WHEN COALESCE(bio, '') <> '' THEN 5 ELSE 0 END
              + CASE WHEN COALESCE(website_url, '') <> '' THEN 5 ELSE 0 END
         FROM public.profiles WHERE id = _developer)
    ))
  );
END;
$function$;

-- Record at most one event per authenticated user/listing in a 10-minute
-- window. The advisory transaction lock makes check-and-insert atomic.
-- Duplicate calls return successfully so a repeated tracking call cannot
-- interrupt a download that the client has already opened.
CREATE OR REPLACE FUNCTION public.register_install(
  _listing_id uuid,
  _device text DEFAULT NULL,
  _country text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_device text;
  v_country text;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Sign in before recording a download';
  END IF;

  IF _listing_id IS NULL THEN
    RAISE EXCEPTION 'A valid listing is required';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended(v_user_id::text || ':' || _listing_id::text, 0)
  );

  PERFORM 1
  FROM public.listings
  WHERE id = _listing_id AND status = 'published'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Listing is not available';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.install_events
    WHERE listing_id = _listing_id
      AND user_id = v_user_id
      AND created_at > now() - interval '10 minutes'
  ) THEN
    RETURN;
  END IF;

  v_device := NULLIF(
    left(regexp_replace(COALESCE(_device, ''), '[[:cntrl:]]', '', 'g'), 40),
    ''
  );
  v_country := CASE
    WHEN _country ~ '^[A-Za-z]{2}$' THEN upper(_country)
    ELSE NULL
  END;

  INSERT INTO public.install_events (listing_id, user_id, device, country)
  VALUES (_listing_id, v_user_id, v_device, v_country);

  UPDATE public.listings
  SET downloads = downloads + 1
  WHERE id = _listing_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.compute_reputation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.compute_reputation(uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.developer_stats(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.developer_stats(uuid, integer) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.register_install(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_install(uuid, text, text) TO authenticated, service_role;
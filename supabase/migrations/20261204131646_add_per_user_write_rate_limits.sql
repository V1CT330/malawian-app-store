CREATE TABLE IF NOT EXISTS private.user_write_rate_limits (
  user_id uuid NOT NULL,
  scope text NOT NULL,
  window_started_at timestamptz NOT NULL,
  request_count integer NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  PRIMARY KEY (user_id, scope)
);

REVOKE ALL ON TABLE private.user_write_rate_limits FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.consume_user_write_rate_limit(
  _scope text,
  _max_requests integer,
  _window_seconds integer
)
RETURNS void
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
    RETURN;
  END IF;
  IF _scope IS NULL OR _scope !~ '^[a-z0-9_-]{1,64}$'
     OR _max_requests < 1 OR _max_requests > 1000
     OR _window_seconds < 1 OR _window_seconds > 86400 THEN
    RAISE EXCEPTION 'Invalid rate-limit configuration';
  END IF;

  INSERT INTO private.user_write_rate_limits AS limits
    (user_id, scope, window_started_at, request_count)
  VALUES (_uid, _scope, _now, 1)
  ON CONFLICT (user_id, scope) DO UPDATE
    SET window_started_at = CASE
          WHEN limits.window_started_at <= _now - make_interval(secs => _window_seconds) THEN _now
          ELSE limits.window_started_at
        END,
        request_count = CASE
          WHEN limits.window_started_at <= _now - make_interval(secs => _window_seconds) THEN 1
          ELSE limits.request_count + 1
        END
  RETURNING request_count INTO _count;

  IF _count > _max_requests THEN
    RAISE EXCEPTION 'Too many requests. Please try again later.'
      USING ERRCODE = 'P0001';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION private.consume_user_write_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.enforce_mas_write_rate_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  _scope text;
  _max_requests integer;
  _window_seconds integer := 60;
BEGIN
  IF auth.uid() IS NULL OR COALESCE(auth.role(), '') = 'service_role' THEN
    RETURN NEW;
  END IF;

  CASE TG_TABLE_NAME
    WHEN 'social_posts' THEN _scope := 'social_posts'; _max_requests := 8;
    WHEN 'social_post_comments' THEN _scope := 'social_comments'; _max_requests := 20;
    WHEN 'social_messages' THEN _scope := 'social_messages'; _max_requests := 60;
    WHEN 'social_post_reactions' THEN _scope := 'social_reactions'; _max_requests := 60;
    WHEN 'social_connections' THEN _scope := 'social_connections'; _max_requests := 20; _window_seconds := 3600;
    WHEN 'reviews' THEN _scope := 'reviews'; _max_requests := 10; _window_seconds := 3600;
    WHEN 'reports' THEN _scope := 'reports'; _max_requests := 5; _window_seconds := 3600;
    WHEN 'listings' THEN _scope := 'listings'; _max_requests := 10; _window_seconds := 3600;
    WHEN 'listing_versions' THEN _scope := 'listing_versions'; _max_requests := 20; _window_seconds := 3600;
    WHEN 'ad_events' THEN _scope := 'ad_events'; _max_requests := 180;
    WHEN 'install_events' THEN _scope := 'install_events'; _max_requests := 60;
    WHEN 'view_events' THEN _scope := 'view_events'; _max_requests := 180;
    WHEN 'search_events' THEN _scope := 'search_events'; _max_requests := 120;
    WHEN 'profile_views' THEN _scope := 'profile_views'; _max_requests := 120;
    WHEN 'kyc_submissions' THEN _scope := 'kyc_submissions'; _max_requests := 3; _window_seconds := 86400;
    WHEN 'feature_requests' THEN _scope := 'feature_requests'; _max_requests := 5; _window_seconds := 86400;
    WHEN 'feature_votes' THEN _scope := 'feature_votes'; _max_requests := 60;
    WHEN 'ad_campaigns' THEN _scope := 'ad_campaigns'; _max_requests := 5; _window_seconds := 86400;
    WHEN 'social_investment_opportunities' THEN _scope := 'investment_opportunities'; _max_requests := 5; _window_seconds := 86400;
    WHEN 'social_investment_profiles' THEN _scope := 'investment_profiles'; _max_requests := 1; _window_seconds := 86400;
    WHEN 'spotlight_applications' THEN _scope := 'spotlight_applications'; _max_requests := 5; _window_seconds := 86400;
    WHEN 'payout_methods' THEN _scope := 'payout_methods'; _max_requests := 5; _window_seconds := 86400;
    WHEN 'beta_feedback' THEN _scope := 'beta_feedback'; _max_requests := 10; _window_seconds := 86400;
    WHEN 'beta_testers' THEN _scope := 'beta_testers'; _max_requests := 10; _window_seconds := 86400;
    WHEN 'installed_apps' THEN _scope := 'installed_apps'; _max_requests := 30;
    WHEN 'login_events' THEN _scope := 'login_events'; _max_requests := 10;
    WHEN 'activity_logs' THEN _scope := 'activity_logs'; _max_requests := 120;
    WHEN 'follows' THEN _scope := 'follows'; _max_requests := 30;
    WHEN 'developer_portfolio_projects' THEN _scope := 'portfolio_projects'; _max_requests := 10; _window_seconds := 3600;
    WHEN 'promotions' THEN _scope := 'promotions'; _max_requests := 5; _window_seconds := 86400;
    WHEN 'coupons' THEN _scope := 'coupons'; _max_requests := 5; _window_seconds := 86400;
    WHEN 'announcements' THEN _scope := 'announcements'; _max_requests := 10; _window_seconds := 86400;
    WHEN 'team_members' THEN _scope := 'team_members'; _max_requests := 20; _window_seconds := 86400;
    WHEN 'security_settings' THEN _scope := 'security_settings'; _max_requests := 20;
    ELSE RETURN NEW;
  END CASE;

  PERFORM private.consume_user_write_rate_limit(_scope, _max_requests, _window_seconds);
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.enforce_mas_write_rate_limit() FROM PUBLIC, anon, authenticated, service_role;

DO $block$
DECLARE
  _table text;
BEGIN
  FOREACH _table IN ARRAY ARRAY[
    'social_posts','social_post_comments','social_messages','social_post_reactions',
    'social_connections','reviews','reports','listings','listing_versions',
    'ad_events','install_events','view_events','search_events','profile_views',
    'kyc_submissions','feature_requests','feature_votes','ad_campaigns',
    'social_investment_opportunities','social_investment_profiles','spotlight_applications',
    'payout_methods','beta_feedback','beta_testers','installed_apps','login_events',
    'activity_logs','follows','developer_portfolio_projects','promotions','coupons',
    'announcements','team_members','security_settings'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS enforce_mas_write_rate_limit_trg ON public.%I', _table);
    EXECUTE format(
      'CREATE TRIGGER enforce_mas_write_rate_limit_trg BEFORE INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION private.enforce_mas_write_rate_limit()',
      _table
    );
  END LOOP;
END;
$block$;

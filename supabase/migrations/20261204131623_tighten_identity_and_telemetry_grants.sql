-- Preserve existing anonymous analytics writes; these policies intentionally
-- support unauthenticated browsing and contain no privileged state.
GRANT INSERT ON public.profile_views, public.search_events TO anon;

-- Keep identity and role records read-only from clients wherever possible.
REVOKE DELETE ON public.profiles, public.kyc_submissions FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.user_roles FROM anon, authenticated;
GRANT SELECT ON public.user_roles TO authenticated;

-- This legacy OTP table is not used by either current client. Prevent direct
-- client mutation of verification codes and flags; trusted server flows only.
REVOKE ALL ON TABLE public.phone_verifications FROM anon, authenticated;

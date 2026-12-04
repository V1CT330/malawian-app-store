-- The current account-security page does not integrate Supabase Auth MFA.
-- Until real enrollment/challenge/verification exists, clients may only manage
-- their recovery email. MFA secrets and placeholder backup codes are not exposed.
REVOKE ALL PRIVILEGES ON TABLE public.security_settings FROM anon, authenticated;
GRANT SELECT (user_id, recovery_email),
      INSERT (user_id, recovery_email),
      UPDATE (user_id, recovery_email)
  ON TABLE public.security_settings TO authenticated;

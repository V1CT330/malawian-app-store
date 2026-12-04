-- Tighten default client grants for future public-schema objects.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLES FROM authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated;

-- Existing anon users should not mutate application tables. Anonymous install
-- and view telemetry remain the only permitted write paths.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON ALL TABLES IN SCHEMA public FROM anon;
GRANT INSERT ON public.install_events, public.view_events TO anon;

-- Remove operations that bypass row-level security and are not needed by clients.
REVOKE TRUNCATE, REFERENCES, TRIGGER
  ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;

-- Wallets, ledger entries and orders must only be written by trusted server
-- code until a verified payment/settlement flow exists. The current UI says
-- the earnings ledger is not connected and withdrawals are disabled.
DROP POLICY IF EXISTS wallets_own_insert ON public.wallets;
DROP POLICY IF EXISTS wallets_own_update ON public.wallets;
DROP POLICY IF EXISTS wtx_own_insert ON public.wallet_transactions;
DROP POLICY IF EXISTS orders_insert_buyer ON public.orders;
DROP POLICY IF EXISTS orders_update_seller ON public.orders;
DROP POLICY IF EXISTS payouts_insert_own ON public.payout_requests;

REVOKE INSERT, UPDATE, DELETE ON public.wallets FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.wallet_transactions FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.orders FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.payout_requests FROM authenticated;
GRANT SELECT ON public.wallets, public.wallet_transactions, public.orders, public.payout_requests TO authenticated;

-- Do not let a client mark its own KYC submission as approved or attach
-- reviewer notes. The trusted review process remains responsible for status.
CREATE OR REPLACE FUNCTION private.guard_kyc_submission()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NOT NULL
     AND NOT private.has_role(auth.uid(), 'admin'::public.app_role) THEN
    IF NEW.user_id IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'KYC submission must belong to the signed-in user';
    END IF;
    NEW.status := 'pending'::public.kyc_status;
    NEW.notes := NULL;
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.guard_kyc_submission() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS guard_kyc_submission_trg ON public.kyc_submissions;
CREATE TRIGGER guard_kyc_submission_trg
  BEFORE INSERT ON public.kyc_submissions
  FOR EACH ROW EXECUTE FUNCTION private.guard_kyc_submission();

-- This helper is used by anonymous listing-read RLS policies. Keep the
-- explicit anon/authenticated grants but remove the implicit PUBLIC grant.
REVOKE EXECUTE ON FUNCTION private.has_listing_publication_access(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.has_listing_publication_access(uuid, uuid) TO anon, authenticated, service_role;

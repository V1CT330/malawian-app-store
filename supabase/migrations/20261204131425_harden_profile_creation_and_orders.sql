-- Protect the self-insert profile path. Users may create their own profile,
-- but cannot bootstrap KYC approval, verification, suspension, or reputation.
CREATE OR REPLACE FUNCTION public.guard_profile_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NOT NULL
     AND private.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RETURN NEW;
  END IF;

  -- Trusted webhooks and server-side provisioning retain their existing path.
  IF COALESCE(auth.role(), '') = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.kyc_status := 'none'::public.kyc_status;
    NEW.suspended := false;
    NEW.reputation_score := 0;
    NEW.follower_count := 0;
    NEW.phone_verified := false;
  ELSE
    NEW.kyc_status := OLD.kyc_status;
    NEW.suspended := OLD.suspended;
    NEW.reputation_score := OLD.reputation_score;
    NEW.follower_count := OLD.follower_count;
    NEW.phone_verified := OLD.phone_verified;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_profile_fields() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS guard_profile_fields_trg ON public.profiles;
CREATE TRIGGER guard_profile_fields_trg
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_fields();

-- A future server-side order path must not be able to settle a purchase for an
-- unpublished listing or an unverified/suspended seller. Clients remain read-only.
ALTER TABLE public.orders ALTER COLUMN status SET DEFAULT 'pending';

CREATE OR REPLACE FUNCTION private.guard_order_seller_eligibility()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  _listing_developer uuid;
  _listing_status text;
  _kyc_status text;
  _is_developer boolean;
  _suspended boolean;
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IN ('paid', 'completed') THEN
    SELECT l.developer_id, l.status, p.kyc_status::text, p.is_developer, p.suspended
      INTO _listing_developer, _listing_status, _kyc_status, _is_developer, _suspended
      FROM public.listings AS l
      JOIN public.profiles AS p ON p.id = l.developer_id
     WHERE l.id = NEW.listing_id
     FOR SHARE OF l, p;

    IF NOT FOUND OR _listing_developer IS DISTINCT FROM NEW.seller_id THEN
      RAISE EXCEPTION 'Order seller must own the listing';
    END IF;
    IF _listing_status <> 'published' THEN
      RAISE EXCEPTION 'Only published listings can be sold';
    END IF;
    IF COALESCE(_kyc_status, 'none') <> 'approved'
       OR COALESCE(_is_developer, false) IS NOT TRUE
       OR COALESCE(_suspended, false) THEN
      RAISE EXCEPTION 'Only verified, active developers can sell products';
    END IF;
    IF NEW.buyer_id IS NULL OR NEW.buyer_id = NEW.seller_id THEN
      RAISE EXCEPTION 'A valid buyer is required';
    END IF;
    IF NEW.amount_mwk <= 0 OR NEW.commission_mwk < 0 OR NEW.net_mwk < 0 THEN
      RAISE EXCEPTION 'Order amounts are invalid';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.guard_order_seller_eligibility() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS guard_order_seller_eligibility_trg ON public.orders;
CREATE TRIGGER guard_order_seller_eligibility_trg
  BEFORE INSERT OR UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION private.guard_order_seller_eligibility();

-- Postpone Developer Pro while making per-listing Publisher billing monthly or annual.
-- Existing Pro subscriptions and pending legacy payment sessions are preserved.
-- New Pro checkout and trial entry points are removed in application code.

ALTER TABLE public.listing_publication_subscriptions
  ADD COLUMN IF NOT EXISTS billing_interval text NOT NULL DEFAULT 'monthly';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'listing_publication_subscriptions_billing_interval_check'
      AND conrelid = 'public.listing_publication_subscriptions'::regclass
  ) THEN
    ALTER TABLE public.listing_publication_subscriptions
      ADD CONSTRAINT listing_publication_subscriptions_billing_interval_check
      CHECK (billing_interval IN ('monthly', 'annual'));
  END IF;
END;
$$;

UPDATE public.listing_publication_subscriptions
SET billing_interval = CASE WHEN amount_mwk >= 12000 THEN 'annual' ELSE 'monthly' END;

-- Basic listing submission is free. The listing must have its own valid
-- Publisher payment before it can transition to published.
DROP TRIGGER IF EXISTS a_require_pro_for_listing_submission ON public.listings;
DROP FUNCTION IF EXISTS public.require_pro_for_listing_submission();

CREATE OR REPLACE FUNCTION public.require_listing_publication_entitlement()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  _publication public.listing_publication_subscriptions%ROWTYPE;
  _period interval;
  _billing_interval text;
BEGIN
  IF NEW.status <> 'published' OR OLD.status = 'published' THEN
    RETURN NEW;
  END IF;

  SELECT *
  INTO _publication
  FROM public.listing_publication_subscriptions
  WHERE listing_id = NEW.id
    AND developer_id = NEW.developer_id
  FOR UPDATE;

  IF FOUND AND _publication.status = 'paid_pending' THEN
    IF _publication.amount_mwk NOT IN (1000, 12000) THEN
      RAISE EXCEPTION 'Invalid Publisher amount for this listing';
    END IF;

    _period := CASE
      WHEN _publication.amount_mwk = 12000 THEN interval '365 days'
      ELSE interval '30 days'
    END;
    _billing_interval := CASE
      WHEN _publication.amount_mwk = 12000 THEN 'annual'
      ELSE 'monthly'
    END;

    UPDATE public.listing_publication_subscriptions
    SET status = 'active',
        billing_interval = _billing_interval,
        current_period_end = now() + _period,
        updated_at = now()
    WHERE id = _publication.id;
    RETURN NEW;
  END IF;

  IF FOUND
    AND _publication.status = 'active'
    AND _publication.current_period_end > now() THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION
    'Publisher payment required: MK1,000 per month or MK12,000 per year for each published app or website.';
END;
$function$;

-- Preserve settlement for already-created legacy Pro payment sessions.
-- New Publisher payments are accepted only at the published monthly/annual prices.
CREATE OR REPLACE FUNCTION public.settle_mas_payment_session(
  _tx_ref text,
  _provider_reference text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  _session public.payment_sessions%ROWTYPE;
  _listing_owner uuid;
  _listing_status text;
  _existing_end timestamptz;
  _included_listing uuid;
  _period interval;
  _billing_interval text;
BEGIN
  SELECT *
  INTO _session
  FROM public.payment_sessions
  WHERE tx_ref = _tx_ref
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN 'unknown';
  END IF;

  IF _session.status = 'paid' THEN
    RETURN 'already';
  END IF;

  IF _session.status <> 'pending' THEN
    RETURN 'not_pending';
  END IF;

  IF _session.currency <> 'MWK' OR _session.amount_mwk <= 0 THEN
    RAISE EXCEPTION 'Invalid payment session amount or currency';
  END IF;

  UPDATE public.payment_sessions
  SET status = 'paid',
      paid_at = now(),
      provider_reference = _provider_reference,
      updated_at = now()
  WHERE id = _session.id;

  IF _session.purpose = 'developer_pro' THEN
    -- Legacy fulfillment for checkout links created before Pro was postponed.
    _period := CASE
      WHEN _session.amount_mwk >= 12000 THEN interval '365 days'
      ELSE interval '30 days'
    END;

    SELECT current_period_end, included_listing_id
    INTO _existing_end, _included_listing
    FROM public.subscriptions
    WHERE user_id = _session.user_id
    FOR UPDATE;

    _existing_end := greatest(coalesce(_existing_end, now()), now());

    INSERT INTO public.subscriptions (
      user_id, plan, amount_mwk, status, payment_reference,
      current_period_end, included_listing_id
    )
    VALUES (
      _session.user_id, 'pro', _session.amount_mwk, 'active',
      _tx_ref, _existing_end + _period, _included_listing
    )
    ON CONFLICT (user_id) DO UPDATE
      SET plan = 'pro',
          amount_mwk = EXCLUDED.amount_mwk,
          status = 'active',
          payment_reference = EXCLUDED.payment_reference,
          current_period_end = EXCLUDED.current_period_end,
          updated_at = now();

    UPDATE public.subscriptions s
    SET included_listing_id = (
      SELECT l.id
      FROM public.listings l
      WHERE l.developer_id = _session.user_id
        AND l.status = 'published'
        AND NOT EXISTS (
          SELECT 1
          FROM public.listing_publication_subscriptions p
          WHERE p.listing_id = l.id
            AND p.status IN ('active', 'paid_pending')
        )
      ORDER BY l.created_at, l.id
      LIMIT 1
    )
    WHERE s.user_id = _session.user_id
      AND s.plan = 'pro'
      AND s.included_listing_id IS NULL;

  ELSIF _session.purpose = 'publisher_listing' THEN
    IF _session.listing_id IS NULL THEN
      RAISE EXCEPTION 'Publisher payment is missing its listing';
    END IF;

    IF _session.amount_mwk NOT IN (1000, 12000) THEN
      RAISE EXCEPTION 'Invalid Publisher payment amount';
    END IF;

    _period := CASE
      WHEN _session.amount_mwk = 12000 THEN interval '365 days'
      ELSE interval '30 days'
    END;
    _billing_interval := CASE
      WHEN _session.amount_mwk = 12000 THEN 'annual'
      ELSE 'monthly'
    END;

    SELECT developer_id, status
    INTO _listing_owner, _listing_status
    FROM public.listings
    WHERE id = _session.listing_id
    FOR UPDATE;

    IF NOT FOUND OR _listing_owner <> _session.user_id THEN
      RAISE EXCEPTION 'Publisher payment listing does not belong to this developer';
    END IF;

    SELECT current_period_end
    INTO _existing_end
    FROM public.listing_publication_subscriptions
    WHERE listing_id = _session.listing_id
    FOR UPDATE;

    IF _listing_status = 'published' THEN
      _existing_end := greatest(coalesce(_existing_end, now()), now());
      INSERT INTO public.listing_publication_subscriptions (
        listing_id, developer_id, amount_mwk, status, current_period_end,
        payment_reference, billing_interval
      )
      VALUES (
        _session.listing_id, _session.user_id, _session.amount_mwk, 'active',
        _existing_end + _period, _tx_ref, _billing_interval
      )
      ON CONFLICT (listing_id) DO UPDATE
        SET developer_id = EXCLUDED.developer_id,
            amount_mwk = EXCLUDED.amount_mwk,
            status = 'active',
            current_period_end = EXCLUDED.current_period_end,
            payment_reference = EXCLUDED.payment_reference,
            billing_interval = EXCLUDED.billing_interval,
            updated_at = now();
    ELSE
      INSERT INTO public.listing_publication_subscriptions (
        listing_id, developer_id, amount_mwk, status, current_period_end,
        payment_reference, billing_interval
      )
      VALUES (
        _session.listing_id, _session.user_id, _session.amount_mwk, 'paid_pending',
        NULL, _tx_ref, _billing_interval
      )
      ON CONFLICT (listing_id) DO UPDATE
        SET developer_id = EXCLUDED.developer_id,
            amount_mwk = EXCLUDED.amount_mwk,
            status = 'paid_pending',
            current_period_end = NULL,
            payment_reference = EXCLUDED.payment_reference,
            billing_interval = EXCLUDED.billing_interval,
            updated_at = now();
    END IF;
  ELSE
    RAISE EXCEPTION 'Unsupported MAS payment purpose: %', _session.purpose;
  END IF;

  RETURN 'paid';
END;
$function$;

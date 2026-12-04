-- Legacy Pro checkout links may still settle, but they no longer grant an included listing.
-- Existing subscription records are preserved; the included_listing_id field is left unused.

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
    -- Fulfil only previously created Pro checkout links; no listing is included.
    _period := CASE
      WHEN _session.amount_mwk >= 12000 THEN interval '365 days'
      ELSE interval '30 days'
    END;

    SELECT current_period_end
    INTO _existing_end
    FROM public.subscriptions
    WHERE user_id = _session.user_id
    FOR UPDATE;

    _existing_end := greatest(coalesce(_existing_end, now()), now());

    INSERT INTO public.subscriptions (
      user_id, plan, amount_mwk, status, payment_reference, current_period_end
    )
    VALUES (
      _session.user_id, 'pro', _session.amount_mwk, 'active',
      _tx_ref, _existing_end + _period
    )
    ON CONFLICT (user_id) DO UPDATE
      SET plan = 'pro',
          amount_mwk = EXCLUDED.amount_mwk,
          status = 'active',
          payment_reference = EXCLUDED.payment_reference,
          current_period_end = EXCLUDED.current_period_end,
          updated_at = now();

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

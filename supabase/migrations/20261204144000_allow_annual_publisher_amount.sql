-- Permit the two published Publisher prices: monthly and annual.
ALTER TABLE public.listing_publication_subscriptions
  DROP CONSTRAINT IF EXISTS listing_publication_subscriptions_amount_mwk_check;

ALTER TABLE public.listing_publication_subscriptions
  ADD CONSTRAINT listing_publication_subscriptions_amount_mwk_check
  CHECK (amount_mwk IN (1000, 12000));

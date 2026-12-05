-- Enforce the reviewed release-package requirement at the database boundary.
-- Preserve the hardened private role helper and empty search_path used in production.
CREATE OR REPLACE FUNCTION public.guard_listing_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  _admin boolean := private.has_role(auth.uid(), 'admin');
  _auto_publish boolean := COALESCE(current_setting('app.auto_publish', true), 'off') = 'on';
BEGIN
  IF _admin THEN
    IF NEW.status = 'published' AND NEW.kind IS DISTINCT FROM 'website' THEN
      IF TG_OP = 'INSERT' THEN
        IF NOT EXISTS (
          SELECT 1
          FROM public.listing_versions v
          WHERE v.listing_id = NEW.id
            AND NULLIF(btrim(v.file_url), '') IS NOT NULL
            AND v.status IN ('released', 'published')
        ) THEN
          RAISE EXCEPTION 'Cannot publish a downloadable listing without an approved release package';
        END IF;
      ELSIF OLD.status IS DISTINCT FROM NEW.status OR OLD.kind IS DISTINCT FROM NEW.kind THEN
        IF NOT EXISTS (
          SELECT 1
          FROM public.listing_versions v
          WHERE v.listing_id = NEW.id
            AND NULLIF(btrim(v.file_url), '') IS NOT NULL
            AND v.status IN ('released', 'published')
        ) THEN
          RAISE EXCEPTION 'Cannot publish a downloadable listing without an approved release package';
        END IF;
      END IF;
    END IF;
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

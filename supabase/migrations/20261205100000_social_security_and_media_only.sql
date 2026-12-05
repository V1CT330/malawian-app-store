-- Harden MAS Social messaging and connection requests without changing existing records.
-- Also permit media-only posts while preserving the existing 2,000-character limit.

ALTER TABLE public.social_posts
  DROP CONSTRAINT IF EXISTS social_posts_body_check;

ALTER TABLE public.social_posts
  ADD CONSTRAINT social_posts_body_check
  CHECK (
    char_length(btrim(body)) BETWEEN 1 AND 2000
    OR (
      char_length(btrim(body)) = 0
      AND media_url IS NOT NULL
      AND media_type IN ('image', 'video')
    )
  );

-- Messages may only be initiated between members with an accepted connection.
DROP POLICY IF EXISTS social_messages_sender_insert ON public.social_messages;
CREATE POLICY social_messages_sender_insert ON public.social_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = sender_id
    AND EXISTS (
      SELECT 1
      FROM public.social_connections AS connection
      WHERE connection.status = 'accepted'
        AND (
          (connection.requester_id = sender_id AND connection.recipient_id = recipient_id)
          OR
          (connection.requester_id = recipient_id AND connection.recipient_id = sender_id)
        )
    )
  );

-- Prevent duplicate connection rows in either direction, including concurrent requests.
CREATE OR REPLACE FUNCTION public.prevent_duplicate_social_connection()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _first uuid := LEAST(NEW.requester_id, NEW.recipient_id);
  _second uuid := GREATEST(NEW.requester_id, NEW.recipient_id);
  _pair_key text := _first::text || ':' || _second::text;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() <> NEW.requester_id THEN
    RAISE EXCEPTION 'Only the requesting member may create a connection';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(_pair_key, 0));

  IF EXISTS (
    SELECT 1
    FROM public.social_connections AS existing
    WHERE LEAST(existing.requester_id, existing.recipient_id) = _first
      AND GREATEST(existing.requester_id, existing.recipient_id) = _second
  ) THEN
    RAISE EXCEPTION 'A connection between these members already exists'
      USING ERRCODE = '23505';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS prevent_duplicate_social_connection_trg ON public.social_connections;
CREATE TRIGGER prevent_duplicate_social_connection_trg
  BEFORE INSERT ON public.social_connections
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_duplicate_social_connection();

-- Support efficient chronological loading of a conversation in either direction.
CREATE INDEX IF NOT EXISTS social_messages_pair_created_idx
  ON public.social_messages (
    LEAST(sender_id, recipient_id),
    GREATEST(sender_id, recipient_id),
    created_at DESC
  );

-- Fix trigger-record field access for post versus comment mention events.
CREATE OR REPLACE FUNCTION public.notify_social_mentions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _actor uuid;
  _post_id uuid;
  _comment_id uuid;
  _mention record;
  _body text;
  _is_comment boolean;
BEGIN
  _actor := NEW.author_id;
  _body := coalesce(NEW.body, '');

  IF TG_TABLE_NAME = 'social_post_comments' THEN
    _is_comment := true;
    _post_id := NEW.post_id;
    _comment_id := NEW.id;
  ELSE
    _is_comment := false;
    _post_id := NEW.id;
    _comment_id := NULL;
  END IF;

  IF length(_body) = 0 THEN
    RETURN NEW;
  END IF;

  FOR _mention IN
    SELECT p.id,
      regexp_replace(lower(coalesce(nullif(p.developer_name, ''), nullif(p.display_name, ''), '')),
                     '[^[:alnum:]_]', '', 'g') AS handle
    FROM public.profiles p
    WHERE p.id <> _actor
      AND regexp_replace(coalesce(nullif(p.developer_name, ''), nullif(p.display_name, ''), ''),
                         '[^[:alnum:]_]', '', 'g') <> ''
  LOOP
    IF _body ~* ('(^|[^[:alnum:]_])@' || _mention.handle || '([^[:alnum:]_]|$)') THEN
      INSERT INTO public.social_notifications
        (user_id, title, body, target_type, actor_id, post_id, comment_id)
      VALUES
        (_mention.id,
         CASE WHEN _is_comment THEN 'You were mentioned in a comment' ELSE 'You were mentioned in a post' END,
         'You were mentioned by ' || coalesce((SELECT coalesce(developer_name, display_name, 'A MAS member')
                                                FROM public.profiles WHERE id = _actor), 'A MAS member') || '.',
         CASE WHEN _is_comment THEN 'comment' ELSE 'post' END,
         _actor, _post_id, _comment_id);
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.notify_social_mentions() FROM PUBLIC, anon, authenticated;
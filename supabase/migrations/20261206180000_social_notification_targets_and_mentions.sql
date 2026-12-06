-- Add stable destinations to MAS Social notifications and notify mentioned members.
-- Additive: existing notification rows remain readable with null target metadata.

ALTER TABLE public.social_notifications
  ADD COLUMN IF NOT EXISTS target_type text,
  ADD COLUMN IF NOT EXISTS actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS post_id uuid REFERENCES public.social_posts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS comment_id uuid REFERENCES public.social_post_comments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS connection_id uuid REFERENCES public.social_connections(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'social_notifications_target_type_check'
      AND conrelid = 'public.social_notifications'::regclass
  ) THEN
    ALTER TABLE public.social_notifications
      ADD CONSTRAINT social_notifications_target_type_check
      CHECK (target_type IS NULL OR target_type IN ('post','comment','connection','message','profile'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS social_notifications_post_target_idx
  ON public.social_notifications (post_id)
  WHERE post_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS social_notifications_actor_target_idx
  ON public.social_notifications (actor_id, created_at DESC)
  WHERE actor_id IS NOT NULL;

-- Connection requests and accepted requests open the relevant Friends context.
CREATE OR REPLACE FUNCTION public.notify_social_connection()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _name text;
  _actor uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    _actor := NEW.requester_id;
    SELECT coalesce(developer_name, display_name, 'A MAS member')
      INTO _name FROM public.profiles WHERE id = _actor;
    INSERT INTO public.social_notifications
      (user_id, title, body, target_type, actor_id, connection_id)
    VALUES
      (NEW.recipient_id, 'New friend request', coalesce(_name, 'A MAS member') || ' wants to connect with you.',
       'connection', _actor, NEW.id);
  ELSIF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'accepted' THEN
    _actor := NEW.recipient_id;
    SELECT coalesce(developer_name, display_name, 'A MAS member')
      INTO _name FROM public.profiles WHERE id = _actor;
    INSERT INTO public.social_notifications
      (user_id, title, body, target_type, actor_id, connection_id)
    VALUES
      (NEW.requester_id, 'Friend request accepted', coalesce(_name, 'A MAS member') || ' accepted your connection request.',
       'connection', _actor, NEW.id);
  END IF;
  RETURN NEW;
END;
$$;

-- Reactions and comments carry the post/comment IDs needed by the native inbox.
CREATE OR REPLACE FUNCTION public.notify_social_post_activity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _owner uuid;
  _name text;
BEGIN
  IF TG_TABLE_NAME = 'social_post_reactions' THEN
    SELECT author_id INTO _owner FROM public.social_posts WHERE id = NEW.post_id;
    SELECT coalesce(display_name, developer_name, 'A MAS member')
      INTO _name FROM public.profiles WHERE id = NEW.user_id;
    IF _owner IS NOT NULL AND _owner <> NEW.user_id THEN
      INSERT INTO public.social_notifications
        (user_id, title, body, target_type, actor_id, post_id)
      VALUES
        (_owner, 'New reaction on your post', coalesce(_name, 'A MAS member') || ' liked your post.',
         'post', NEW.user_id, NEW.post_id);
    END IF;
  ELSIF TG_TABLE_NAME = 'social_post_comments' THEN
    SELECT author_id INTO _owner FROM public.social_posts WHERE id = NEW.post_id;
    SELECT coalesce(display_name, developer_name, 'A MAS member')
      INTO _name FROM public.profiles WHERE id = NEW.author_id;
    IF _owner IS NOT NULL AND _owner <> NEW.author_id THEN
      INSERT INTO public.social_notifications
        (user_id, title, body, target_type, actor_id, post_id, comment_id)
      VALUES
        (_owner, 'New comment on your post', coalesce(_name, 'A MAS member') || ' commented: ' || left(NEW.body, 180),
         'comment', NEW.author_id, NEW.post_id, NEW.id);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- Keep message alerts targetable for future use; the native Social inbox still
-- intentionally hides these because conversations have their own Messages tab.
CREATE OR REPLACE FUNCTION public.notify_social_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _name text;
BEGIN
  SELECT coalesce(developer_name, display_name, 'A MAS member')
    INTO _name FROM public.profiles WHERE id = NEW.sender_id;
  INSERT INTO public.social_notifications
    (user_id, title, body, target_type, actor_id)
  VALUES
    (NEW.recipient_id, 'New message from ' || coalesce(_name, 'A MAS member'),
     left(NEW.body, 180), 'message', NEW.sender_id);
  RETURN NEW;
END;
$$;

-- A mention is an @handle matching developer_name (or display_name when no
-- developer_name exists). Punctuation/spaces are removed from the stored name
-- for matching, so @VictorNdelemani matches "Victor Ndelemani".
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
  _is_comment := TG_TABLE_NAME = 'social_post_comments';
  _actor := CASE WHEN _is_comment THEN NEW.author_id ELSE NEW.author_id END;
  _post_id := CASE WHEN _is_comment THEN NEW.post_id ELSE NEW.id END;
  _comment_id := CASE WHEN _is_comment THEN NEW.id ELSE NULL END;
  _body := coalesce(NEW.body, '');

  IF length(_body) = 0 THEN
    RETURN NEW;
  END IF;

  FOR _mention IN
    SELECT p.id,
      coalesce(nullif(p.developer_name, ''), nullif(p.display_name, ''), 'A MAS member') AS display_label,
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

DROP TRIGGER IF EXISTS social_post_mention_notification_trg ON public.social_posts;
CREATE TRIGGER social_post_mention_notification_trg
  AFTER INSERT ON public.social_posts
  FOR EACH ROW EXECUTE FUNCTION public.notify_social_mentions();

DROP TRIGGER IF EXISTS social_comment_mention_notification_trg ON public.social_post_comments;
CREATE TRIGGER social_comment_mention_notification_trg
  AFTER INSERT ON public.social_post_comments
  FOR EACH ROW EXECUTE FUNCTION public.notify_social_mentions();

REVOKE EXECUTE ON FUNCTION public.notify_social_mentions() FROM PUBLIC, anon, authenticated;

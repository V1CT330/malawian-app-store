import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { supabase } from "@/integrations/supabase/client";
import { signedAssetUrl } from "@/lib/store";

export type Profile = {
  id: string;
  display_name: string | null;
  avatar_url: string | null;
  cover_image_url: string | null;
  bio: string | null;
  phone: string | null;
  phone_verified: boolean;
  is_developer: boolean;
  developer_name: string | null;
  kyc_status: "none" | "pending" | "approved" | "rejected";
  mode: string;
  developer_terms_accepted_at: string | null;
  developer_terms_version: string | null;
  suspended: boolean;

  website_url: string | null;
  github_url?: string | null;
  portfolio_url?: string | null;
  facebook_url: string | null;
  x_url: string | null;
  linkedin_url: string | null;
  instagram_url: string | null;
  youtube_url: string | null;
  whatsapp_url: string | null;
};

export function useSession() {
  const [userId, setUserId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    const acceptInvitation = () => {
      void supabase.rpc("accept_team_invitation").then(({ error }) => {
        if (active && error) {
          console.error("Could not accept workspace invitation:", error.message);
        }
      });
    };

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setUserId(data.session?.user.id ?? null);
      setReady(true);
      if (data.session) acceptInvitation();
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      setUserId(session?.user.id ?? null);
      setReady(true);
      if (event === "SIGNED_IN" && session) {
        // A same-user magic-link sign-in must recheck newly received invitations.
        setTimeout(() => {
          if (active) acceptInvitation();
        }, 0);
      }
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  return { userId, ready };
}

export function useProfile() {
  const { userId, ready } = useSession();
  const query = useQuery({
    queryKey: ["profile", userId],
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", userId!)
        .maybeSingle();
      if (error) throw error;
      return data as Profile | null;
    },
  });
  return {
    userId,
    ready,
    profile: query.data ?? null,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
  };
}

/** Query the signed-in account's explicit MAS administrator role. */
export function useAdminAccess() {
  const { userId, ready } = useSession();
  return useQuery({
    queryKey: ["is-admin", userId],
    enabled: Boolean(userId && ready),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", userId!)
        .eq("role", "admin")
        .maybeSingle();
      if (error) throw error;
      return Boolean(data);
    },
  });
}

/** True only after the administrator role query confirms access. */
export function useIsAdmin() {
  return useAdminAccess().data === true;
}

/**
 * The server profile is the source of truth for workspace mode.
 * Never restore developer mode from localStorage: an old cached value can
 * survive an offline session and incorrectly replace the shopper navigation.
 * Until the current profile confirms developer mode, show user navigation.
 */
export function useMode() {
  const { profile } = useProfile();
  return profile?.mode === "developer" ? "developer" : "user";
}

export type NotificationScope = "user" | "developer";

export function useUnreadCount(scope: NotificationScope = "user") {
  const { userId } = useSession();
  const query = useQuery({
    queryKey: ["unread", scope, userId],
    enabled: Boolean(userId),
    refetchInterval: 60_000,
    queryFn: async () => {
      const { count, error } = await supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId!)
        .eq("scope", scope)
        .eq("read", false);
      if (error) throw error;
      return count ?? 0;
    },
  });
  return query.data ?? 0;
}

export function useSocialUnreadCount() {
  const { userId } = useSession();
  const query = useQuery({
    queryKey: ["social", "notifications", userId, "unread"],
    enabled: Boolean(userId),
    refetchInterval: 30_000,
    queryFn: async () => {
      // social_notifications is introduced by the additive Social migration.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const socialDb = supabase as any;
      const { count, error } = await socialDb
        .from("social_notifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId!)
        .eq("read", false);
      if (error) throw error;
      return count ?? 0;
    },
  });
  return query.data ?? 0;
}

export function useSignedUrl(path: string | null | undefined, bucket = "app-assets") {
  return useQuery({
    queryKey: ["signed-url", bucket, path],
    enabled: Boolean(path),
    staleTime: 30 * 60 * 1000,
    queryFn: () => signedAssetUrl(path, bucket),
  }).data;
}

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { ConsoleShell } from "@/components/console/ConsoleShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSession } from "@/hooks/useSession";
import { supabase } from "@/integrations/supabase/client";
import { clientContext } from "@/lib/store";
import { useRequireDeveloper } from "@/hooks/useRequireDeveloper";

export const Route = createFileRoute("/_authenticated/console/security")({
  head: () => ({
    meta: [
      { title: "Account Security, Malawian App Store" },
      {
        name: "description",
        content: "Account recovery information and sign in activity.",
      },
      { property: "og:title", content: "Account Security, Malawian App Store" },
      { property: "og:description", content: "Protect your developer account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SecurityPage,
});

type Settings = {
  recovery_email: string | null;
};

type LoginEvent = {
  id: string;
  device: string | null;
  platform: string | null;
  country: string | null;
  created_at: string;
};

function SecurityPage() {
  useRequireDeveloper();
  const { userId } = useSession();
  const queryClient = useQueryClient();
  const [recovery, setRecovery] = useState<string | null>(null);

  const settings = useQuery({
    queryKey: ["security", userId],
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("security_settings")
        .select("user_id,recovery_email")
        .eq("user_id", userId!)
        .maybeSingle();
      if (error) throw error;
      return (data ?? null) as Settings | null;
    },
  });

  const events = useQuery({
    queryKey: ["login-events", userId],
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("login_events")
        .select("id,device,platform,country,created_at")
        .eq("user_id", userId!)
        .order("created_at", { ascending: false })
        .limit(20);
      if (error) throw error;
      return (data ?? []) as LoginEvent[];
    },
  });

  // Record this sign in once per browser session. This is activity history,
  // not a trusted inventory of active authentication sessions.
  useEffect(() => {
    if (!userId) return;
    const key = `mas-login-logged-${userId}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
    const ctx = clientContext();
    void supabase
      .from("login_events")
      .insert({
        user_id: userId,
        device: ctx.device,
        country: ctx.country,
        platform: navigator.platform || "web",
      })
      .then(() => queryClient.invalidateQueries({ queryKey: ["login-events", userId] }));
  }, [userId, queryClient]);

  const saveRecoveryEmail = useMutation({
    mutationFn: async () => {
      if (!userId) throw new Error("Sign in required.");
      const email = (recovery ?? settings.data?.recovery_email ?? "").trim().toLowerCase();
      if (email.length > 254 || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
        throw new Error("Enter a valid recovery email address.");
      }
      const { error } = await supabase
        .from("security_settings")
        .upsert({ user_id: userId, recovery_email: email || null }, { onConflict: "user_id" });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Recovery email saved.");
      queryClient.invalidateQueries({ queryKey: ["security", userId] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  return (
    <ConsoleShell title="Security">
      <h1 className="font-display text-2xl font-bold">Security</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Manage account recovery information and review recorded sign ins.
      </p>

      <section className="surface-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-semibold">Multi factor authentication</h2>
          <Badge variant="secondary">Not enabled</Badge>
        </div>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          MAS does not currently enforce an additional authentication factor during sign in.
          The previous controls were placeholders, not active protection. Do not rely on them
          as a second factor. Proper authenticator enrollment and verification must be added
          before this status can change.
        </p>
      </section>

      <section className="surface-card mt-4 p-4">
        <h2 className="font-display text-base font-semibold">Account recovery</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Add an email address that can be used for account recovery when the recovery workflow is enabled.
        </p>
        <Label htmlFor="recovery" className="mt-3 block">
          Recovery email
        </Label>
        <Input
          id="recovery"
          type="email"
          autoComplete="email"
          maxLength={254}
          value={recovery ?? settings.data?.recovery_email ?? ""}
          onChange={(event) => setRecovery(event.target.value)}
          placeholder="backup@example.mw"
        />
        <Button
          className="mt-3"
          disabled={saveRecoveryEmail.isPending}
          onClick={() => saveRecoveryEmail.mutate()}
        >
          Save recovery email
        </Button>
      </section>

      <section className="surface-card mt-4 p-4">
        <h2 className="mb-3 font-display text-base font-semibold">Recorded sign in activity</h2>
        <p className="mb-3 text-sm text-muted-foreground">
          These records help you review recent activity. They do not prove that a session is
          currently active and cannot remotely revoke a device session.
        </p>
        {events.data?.length ? (
          <ul className="space-y-3">
            {events.data.map((event) => (
              <li
                key={event.id}
                className="flex flex-wrap items-center gap-2 border-b border-border pb-3 last:border-0 last:pb-0"
              >
                <div className="mr-auto">
                  <p className="text-sm font-medium capitalize">
                    {event.device ?? "Unknown device"} · {event.platform ?? "web"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {event.country ?? "Unknown"} · {new Date(event.created_at).toLocaleString()}
                  </p>
                </div>
                <Badge variant="secondary">Sign in recorded</Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No sign ins recorded yet.</p>
        )}
      </section>
    </ConsoleShell>
  );
}

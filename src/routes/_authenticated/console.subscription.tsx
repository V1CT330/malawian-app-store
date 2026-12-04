import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { ConsoleShell } from "@/components/console/ConsoleShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useProfile } from "@/hooks/useSession";
import { useRequireDeveloper } from "@/hooks/useRequireDeveloper";
import { supabase } from "@/integrations/supabase/client";
import { PRO_BENEFITS, PRO_NAME, PRO_TAGLINE } from "@/lib/pro";
import { hasProAccess } from "@/lib/pro-access";
import { cancelProSubscription } from "@/lib/payments.functions";

export const Route = createFileRoute("/_authenticated/console/subscription")({
  head: () => ({
    meta: [
      { title: "Premium developer tools · Malawian App Store" },
      {
        name: "description",
        content: "Premium developer tools are planned for a future MAS release.",
      },
      { property: "og:title", content: "Premium developer tools · Malawian App Store" },
      {
        property: "og:description",
        content: "Developer Pro is postponed while MAS completes launch readiness.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ProPage,
});

function ProPage() {
  useRequireDeveloper();
  const { userId } = useProfile();
  const queryClient = useQueryClient();

  const subscription = useQuery({
    queryKey: ["subscription", userId],
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("subscriptions")
        .select("plan,status,current_period_end")
        .eq("user_id", userId!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const hasAccess = hasProAccess(subscription.data);
  const cancelSubscription = useServerFn(cancelProSubscription);
  const cancel = useMutation({
    mutationFn: () => cancelSubscription(),
    onSuccess: async () => {
      toast.success("Existing Developer Pro access will remain until its recorded expiry date.");
      await queryClient.invalidateQueries({ queryKey: ["subscription", userId] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const status = subscription.data?.status;
  const periodEnd = subscription.data?.current_period_end
    ? new Date(subscription.data.current_period_end).toLocaleDateString()
    : null;

  return (
    <ConsoleShell title="Premium developer tools">
      <section className="surface-card p-5">
        <h1 className="font-display text-2xl font-bold">{PRO_NAME}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{PRO_TAGLINE}</p>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          Developer Pro is postponed. MAS is prioritising secure publishing, reliable payments, developer support and platform stability before introducing a paid premium tier. There is no new Pro checkout and no new Pro trial.
        </p>
        {hasAccess ? (
          <div className="mt-4 rounded-xl border border-border p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge>Existing access</Badge>
              <span className="text-sm font-medium">
                {status === "trialing" ? "Legacy trial" : status === "cancelled" ? "Cancelled, access retained" : "Active"}
              </span>
            </div>
            {periodEnd ? <p className="mt-2 text-sm text-muted-foreground">Access ends {periodEnd}.</p> : null}
            {status === "active" ? (
              <Button
                className="mt-3"
                size="sm"
                variant="outline"
                disabled={cancel.isPending}
                onClick={() => cancel.mutate()}
              >
                {cancel.isPending ? "Cancelling…" : "Cancel existing subscription"}
              </Button>
            ) : null}
          </div>
        ) : (
          <p className="mt-4 text-sm text-muted-foreground">
            No active legacy Pro entitlement is attached to this account.
          </p>
        )}
      </section>

      <section className="surface-card mt-4 p-5">
        <h2 className="font-display text-lg font-semibold">Planned premium features</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          These features remain reserved for a future release. They are not required for Developer Mode or basic publishing.
        </p>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2">
          {PRO_BENEFITS.map((benefit) => (
            <li key={benefit.title} className="rounded-xl border border-border p-3">
              <p className="text-sm font-semibold">{benefit.title}</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">{benefit.detail}</p>
            </li>
          ))}
        </ul>
      </section>
    </ConsoleShell>
  );
}

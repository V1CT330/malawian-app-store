import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Rocket } from "lucide-react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { AppIcon } from "@/components/ListingCard";
import { ConsoleShell } from "@/components/console/ConsoleShell";
import { EmptyState, RowSkeletons, SectionCard, StatusPill } from "@/components/console/primitives";
import { Button } from "@/components/ui/button";
import { useProfile } from "@/hooks/useSession";
import { useRequireDeveloper } from "@/hooks/useRequireDeveloper";
import { supabase } from "@/integrations/supabase/client";
import { readinessScore } from "@/lib/console";
import { useMyListings } from "@/lib/console.queries";
import { kindLabel } from "@/lib/portal";
import { PUBLISHER_ANNUAL_PRICE_MWK, PUBLISHER_MONTHLY_PRICE_MWK } from "@/lib/monetization";
import { startPublisherCheckout } from "@/lib/payments.functions";

export const Route = createFileRoute("/_authenticated/console/publishing")({
  validateSearch: z.object({ payment: z.enum(["success", "pending", "failed"]).optional() }),
  head: () => ({
    meta: [
      { title: "Publishing, Developer Console" },
      {
        name: "description",
        content: "Manage your product review pipeline and per-listing publishing coverage on the Malawian App Store.",
      },
      { property: "og:title", content: "Publishing, Developer Console" },
      { property: "og:description", content: "Your review and release pipeline." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PublishingPage,
});

const STAGES = [
  { key: "draft", label: "Drafts", hint: "Complete the checklist, then submit." },
  { key: "pending", label: "In review", hint: "With the store review team." },
  { key: "published", label: "Live", hint: "Visible to everyone while publishing coverage is active." },
  { key: "rejected", label: "Needs changes", hint: "Fix the issues and resubmit." },
] as const;

type PublicationEntitlement = {
  listing_id: string;
  status: string;
  current_period_end: string | null;
  is_grace_period: boolean;
  billing_interval: "monthly" | "annual";
};

function PublishingPage() {
  useRequireDeveloper();
  const { payment } = Route.useSearch();
  const { userId } = useProfile();
  const queryClient = useQueryClient();
  const listingsQuery = useMyListings(userId);
  const listings = listingsQuery.data ?? [];

  const publicationQuery = useQuery({
    queryKey: ["listing-publication-subscriptions", userId],
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("listing_publication_subscriptions")
        .select("listing_id,status,current_period_end,is_grace_period,billing_interval")
        .eq("developer_id", userId!);
      if (error) throw error;
      return (data ?? []) as PublicationEntitlement[];
    },
  });

  const startCheckout = useServerFn(startPublisherCheckout);
  const checkout = useMutation({
    mutationFn: (variables: { listingId: string; billingInterval: "monthly" | "annual" }) => startCheckout({ data: variables }),
    onSuccess: async (result) => {
      if ("checkoutUrl" in result && result.checkoutUrl) {
        window.location.href = result.checkoutUrl;
        return;
      }
      if ("pendingPublication" in result && result.pendingPublication) toast.success("Payment received. Your publishing period starts when the listing goes live.");
      else if ("pendingCheckout" in result && result.pendingCheckout) toast.message("A Publisher checkout is already being prepared. Refresh in a moment.");
      else toast.success("This listing already has active publishing coverage.");
      await queryClient.invalidateQueries({ queryKey: ["listing-publication-subscriptions", userId] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const publicationRows = publicationQuery.data ?? [];
  const loadingEntitlements = publicationQuery.isLoading;

  return (
    <ConsoleShell
      title="Publishing"
      description="Every product, grouped by where it sits in the review pipeline."
      breadcrumbs={[{ label: "Console", to: "/console" }, { label: "Publishing" }]}
      actions={<Button asChild className="rounded-full"><Link to="/upload">New product</Link></Button>}
    >
      {payment === "success" ? (
        <section role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          Payment confirmed. Your publishing coverage has been updated below.
        </section>
      ) : payment === "pending" ? (
        <section role="status" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Payment is still being confirmed by PayChangu. Refresh this page shortly. Do not pay again while the transaction is pending.
        </section>
      ) : payment === "failed" ? (
        <section role="status" className="mb-4 rounded-xl border border-border bg-muted p-4 text-sm">
          Payment was not confirmed. Check your PayChangu transaction status before trying again.
        </section>
      ) : null}
      <section className="mb-4 rounded-xl border border-border bg-background p-4">
        <p className="text-sm font-semibold">Publishing fees</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Developer accounts are free. Each published app or website costs MK{PUBLISHER_MONTHLY_PRICE_MWK.toLocaleString("en")} per month or MK{PUBLISHER_ANNUAL_PRICE_MWK.toLocaleString("en")} per year. Drafts and rejected listings are not billed. Payment is available once a listing is submitted for review; its paid period starts when it goes live.
        </p>
        <Link to="/console/subscription" className="mt-2 inline-flex text-sm font-medium text-primary hover:underline">Premium developer tools are planned for later</Link>
      </section>

      {listingsQuery.isLoading ? <RowSkeletons count={4} /> : listings.length === 0 ? (
        <EmptyState
          icon={Rocket}
          title="Nothing in the pipeline yet"
          description="Start a listing and it will appear here as it moves through review."
          action={<Button asChild className="rounded-full"><Link to="/upload">Start a listing</Link></Button>}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {STAGES.map((stage) => {
            const rows = listings.filter((listing) => listing.status === stage.key);
            return (
              <SectionCard key={stage.key} title={`${stage.label} (${rows.length})`}>
                <p className="-mt-1 mb-3 text-sm text-muted-foreground">{stage.hint}</p>
                {rows.length === 0 ? <p className="text-sm text-muted-foreground">No products at this stage.</p> : (
                  <ul className="divide-y divide-border">
                    {rows.map((listing) => {
                      const publication = publicationRows.find((row) => row.listing_id === listing.id);
                      const publicationActive = publication?.status === "active" && !publication.is_grace_period && Date.parse(publication.current_period_end ?? "") > Date.now();
                      const publicationPending = publication?.status === "paid_pending";
                      const covered = publicationActive;
                      const canPay = (listing.status === "pending" || listing.status === "published") && !covered && !publicationPending && !loadingEntitlements;
                      return (
                        <li key={listing.id} className="py-3">
                          <div className="flex items-center gap-3">
                            <Link to="/console/products/$id" params={{ id: listing.id }} className="flex min-w-0 flex-1 items-center gap-3">
                              <AppIcon path={listing.icon_url} name={listing.name} className="h-10 w-10 rounded-xl" />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-medium">{listing.name}</p>
                                <p className="text-xs text-muted-foreground">{kindLabel(listing.kind)} · {readinessScore(listing)}% ready</p>
                              </div>
                              <StatusPill status={listing.status} />
                            </Link>
                          </div>
                          <div className="ml-[52px] mt-2 flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs text-muted-foreground">
                              {publicationPending
                                ? "Payment received · waiting for publication"
                                : publication?.is_grace_period && Date.parse(publication.current_period_end ?? "") > Date.now()
                                  ? `Transition grace until ${new Date(publication.current_period_end!).toLocaleDateString()}`
                                  : publicationActive
                                    ? `Publisher ${publication.billing_interval} · active until ${new Date(publication!.current_period_end!).toLocaleDateString()}`
                                    : listing.status === "rejected" ? "Rejected · resubmit before paying" : listing.status === "draft" ? "Draft · submit for review before paying" : "Publishing coverage required"}
                            </p>
                            {canPay && (
                              <div className="flex flex-wrap gap-2">
                                <Button size="sm" variant="outline" disabled={checkout.isPending} onClick={() => checkout.mutate({ listingId: listing.id, billingInterval: "monthly" })}>
                                  {checkout.isPending ? "Preparing…" : "MK1,000/month"}
                                </Button>
                                <Button size="sm" variant="outline" disabled={checkout.isPending} onClick={() => checkout.mutate({ listingId: listing.id, billingInterval: "annual" })}>
                                  {checkout.isPending ? "Preparing…" : "MK12,000/year"}
                                </Button>
                              </div>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </SectionCard>
            );
          })}
        </div>
      )}
    </ConsoleShell>
  );
}

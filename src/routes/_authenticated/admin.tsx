import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { BarChart3, Bell, ClipboardList, Download, IdCard, Megaphone, Package, Shield, ShieldCheck, Users } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { AdminShell } from "@/components/admin/AdminShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useAdminAccess, useSession } from "@/hooks/useSession";
import { supabase } from "@/integrations/supabase/client";
import { signedAssetUrl, type Listing } from "@/lib/store";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [
      { title: "Admin Panel, Malawian App Store" },
      {
        name: "description",
        content:
          "Review submissions, moderate reports, feature apps, manage developers and send notifications.",
      },
      { property: "og:title", content: "Admin Panel, Malawian App Store" },
      { property: "og:description", content: "Moderation and platform management." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AdminPage,
});

type ProfileRow = {
  id: string;
  display_name: string | null;
  developer_name: string | null;
  avatar_url: string | null;
  cover_image_url: string | null;
  avatarPreviewUrl?: string | null;
  coverPreviewUrl?: string | null;
  kyc_status: string;
  suspended: boolean;
  is_developer: boolean;
};

function AdminPage() {
  const { userId } = useSession();
  const adminAccess = useAdminAccess();
  const isAdmin = adminAccess.data === true;
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState({ title: "", body: "" });
  const [peoplePage, setPeoplePage] = useState(0);

  const listings = useQuery({
    queryKey: ["admin-listings"],
    enabled: isAdmin,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("listings")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      const publisherIds = [...new Set((data ?? []).map((listing) => listing.developer_id))];
      const { data: publisherRows, error: publisherError } = publisherIds.length
        ? await supabase.from("profiles").select("id,display_name,developer_name").in("id", publisherIds)
        : { data: [], error: null };
      if (publisherError) throw publisherError;
      const publishers = new Map((publisherRows ?? []).map((profile) => [
        profile.id,
        profile.developer_name || profile.display_name || "Unnamed publisher",
      ]));
      return await Promise.all((data ?? []).map(async (listing) => ({
        ...listing,
        publisherName: publishers.get(listing.developer_id) ?? "Unknown publisher",
        iconPreviewUrl: await signedAssetUrl(listing.icon_url),
      }))) as (Listing & { publisherName: string; iconPreviewUrl: string | null })[];
    },
  });

  const releases = useQuery({
    queryKey: ["admin-releases"],
    enabled: isAdmin,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("listing_versions")
        .select("id,listing_id,version,release_notes,file_url,size_bytes,status,created_at,listings(name,slug,developer_id)")
        .eq("status", "pending")
        .order("created_at", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });

  const adCampaigns = useQuery({
    queryKey: ["admin-ad-campaigns"],
    enabled: isAdmin,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("ad_campaigns")
        .select("id,advertiser_id,name,headline,body,image_url,destination_url,placements,duration_days,budget_mwk,status,created_at,creative_type,listing_name,listing_status")
        .in("status", ["pending", "approved", "rejected", "paused", "suspended"])
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const decideAdCampaign = useMutation({
    mutationFn: async ({ id, advertiserId, status, note, durationDays }: {
      id: string;
      advertiserId: string;
      status: "approved" | "rejected" | "suspended";
      note?: string;
      durationDays?: number;
    }) => {
      const reviewedAt = new Date();
      const schedule = status === "approved" ? {
        starts_at: reviewedAt.toISOString(),
        ends_at: new Date(reviewedAt.getTime() + (durationDays ?? 7) * 24 * 60 * 60 * 1000).toISOString(),
      } : {};
      const { error } = await supabase.from("ad_campaigns").update({
        status,
        review_notes: note?.trim() || null,
        reviewed_by: userId,
        reviewed_at: reviewedAt.toISOString(),
        ...schedule,
      }).eq("id", id);
      if (error) throw error;
      const { error: notificationError } = await supabase.from("notifications").insert({
        user_id: advertiserId,
        title: `Ad campaign ${status}`,
        body: note?.trim() || `Your advertising campaign was ${status} by MAS.`,
      });
      if (notificationError) console.warn("Campaign decision saved, but notification failed.");
    },
    onSuccess: () => {
      toast.success("Advertising review decision saved.");
      void queryClient.invalidateQueries({ queryKey: ["admin-ad-campaigns"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const reports = useQuery({
    queryKey: ["admin-reports"],
    enabled: isAdmin,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("reports")
        .select("*, listings(name,slug)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const peoplePageSize = 25;
  const people = useQuery({
    queryKey: ["admin-people", peoplePage],
    enabled: isAdmin,
    queryFn: async () => {
      const { data, error, count } = await supabase
        .from("profiles")
        .select("id,display_name,developer_name,avatar_url,cover_image_url,kyc_status,suspended,is_developer", { count: "exact" })
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(peoplePage * peoplePageSize, (peoplePage + 1) * peoplePageSize - 1);
      if (error) throw error;
      const rows = await Promise.all((data ?? []).map(async (profile) => ({
        ...profile,
        avatarPreviewUrl: await signedAssetUrl(profile.avatar_url),
        coverPreviewUrl: await signedAssetUrl(profile.cover_image_url),
      }))) as ProfileRow[];
      return { rows, count: count ?? 0 };
    },
  });

  const kyc = useQuery({
    queryKey: ["admin-kyc"],
    enabled: isAdmin,
    refetchInterval: 15000,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("kyc_submissions")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return await Promise.all((data ?? []).map(async (submission) => ({
        ...submission,
        documentPreviewUrl: await signedAssetUrl(submission.document_url, "kyc-docs"),
      })));
    },
  });

  const decide = useMutation({
    mutationFn: async ({
      listing,
      status,
      reason,
    }: {
      listing: Listing;
      status: "published" | "rejected" | "pending";
      reason?: string;
    }) => {
      const { error } = await supabase
        .from("listings")
        .update({ status, rejection_reason: reason ?? null })
        .eq("id", listing.id);
      if (error) throw error;
      await supabase.from("notifications").insert({
        user_id: listing.developer_id,
        title: `${listing.name} was ${status}`,
        body: reason || `Your listing status is now ${status}.`,
      });
    },
    onSuccess: () => {
      toast.success("Decision saved");
      queryClient.invalidateQueries({ queryKey: ["admin-listings"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const decideRelease = useMutation({
    mutationFn: async ({
      id,
      status,
      version,
      listingName,
      developerId,
      reason,
    }: {
      id: string;
      status: "released" | "rejected";
      version: string;
      listingName: string;
      developerId: string;
      reason?: string;
    }) => {
      const { error } = await supabase
        .from("listing_versions")
        .update({ status })
        .eq("id", id)
        .eq("status", "pending");
      if (error) throw error;
      const { error: notificationError } = await supabase.from("notifications").insert({
        user_id: developerId,
        title: `Release ${version} ${status === "released" ? "approved" : "rejected"}`,
        body:
          status === "released"
            ? `${listingName} version ${version} is approved and available for download.`
            : reason || `${listingName} version ${version} was rejected. Please contact store support for details.`,
      });
      if (notificationError) console.warn("Release decision saved, but developer notification failed.");
    },
    onSuccess: (_result, variables) => {
      toast.success(variables.status === "released" ? "Release approved" : "Release rejected");
      void queryClient.invalidateQueries({ queryKey: ["admin-releases"] });
      void queryClient.invalidateQueries({ queryKey: ["versions"] });
      void queryClient.invalidateQueries({ queryKey: ["listing"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  async function openReleasePackage(path: string | null) {
    if (!path) {
      toast.error("This release has no package file.");
      return;
    }
    const tab = window.open("about:blank", "_blank");
    if (!tab) {
      toast.error("Allow pop-ups to review the release package.");
      return;
    }
    tab.opener = null;
    const url = await signedAssetUrl(path);
    if (!url) {
      tab.close();
      toast.error("Could not create a secure package link.");
      return;
    }
    tab.location.href = url;
  }

  async function openKycDocument(path: string | null, label: string) {
    if (!path) {
      toast.error(`${label} was not uploaded.`);
      return;
    }
    const tab = window.open("about:blank", "_blank");
    if (!tab) {
      toast.error("Allow pop-ups to review the KYC document.");
      return;
    }
    tab.opener = null;
    const url = await signedAssetUrl(path, "kyc-docs");
    if (!url) {
      tab.close();
      toast.error(`Could not create a secure link for the ${label.toLowerCase()}.`);
      return;
    }
    tab.location.href = url;
  }

  const feature = useMutation({
    mutationFn: async ({ id, featured }: { id: string; featured: boolean }) => {
      const { error } = await supabase.from("listings").update({ featured }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-listings"] }),
    onError: (e: Error) => toast.error(e.message),
  });

  const resolveReport = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const { error } = await supabase.from("reports").update({ status }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-reports"] }),
    onError: (e: Error) => toast.error(e.message),
  });

  const suspend = useMutation({
    mutationFn: async ({ id, suspended }: { id: string; suspended: boolean }) => {
      const { error } = await supabase.from("profiles").update({ suspended }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin-people"] }),
    onError: (e: Error) => toast.error(e.message),
  });

  const decideKyc = useMutation({
    mutationFn: async ({
      id,
      user_id,
      status,
    }: {
      id: string;
      user_id: string;
      status: "approved" | "rejected";
    }) => {
      const { error } = await supabase.from("kyc_submissions").update({ status }).eq("id", id);
      if (error) throw error;
      const { error: pErr } = await supabase
        .from("profiles")
        .update({ kyc_status: status })
        .eq("id", user_id);
      if (pErr) throw pErr;
      await supabase.from("notifications").insert({
        user_id,
        title: `KYC ${status}`,
        body:
          status === "approved"
            ? "Your verified developer badge is live."
            : "Please resubmit your documents.",
      });
    },
    onSuccess: () => {
      toast.success("KYC updated");
      queryClient.invalidateQueries({ queryKey: ["admin-kyc"] });
      queryClient.invalidateQueries({ queryKey: ["admin-people"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const broadcast = useMutation({
    mutationFn: async () => {
      const title = notice.title.trim();
      const body = notice.body.trim() || null;
      if (title.length < 3) throw new Error("Add a title for the notification.");
      if (title.length > 80 || (body?.length ?? 0) > 400) {
        throw new Error("The notification title or message is too long.");
      }

      const pageSize = 500;
      const recipientIds: string[] = [];
      let offset = 0;
      while (true) {
        const { data, error } = await supabase
          .from("profiles")
          .select("id")
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(offset, offset + pageSize - 1);
        if (error) throw error;
        const page = data ?? [];
        recipientIds.push(...page.map((profile) => profile.id));
        if (page.length < pageSize) break;
        offset += pageSize;
      }

      if (!recipientIds.length) throw new Error("No recipients found.");
      let sent = 0;
      for (let index = 0; index < recipientIds.length; index += pageSize) {
        const rows = recipientIds.slice(index, index + pageSize).map((id) => ({
          user_id: id,
          title,
          body,
        }));
        const { error } = await supabase.from("notifications").insert(rows);
        if (error) {
          throw new Error(
            sent > 0
              ? `Broadcast partially completed: ${sent} of ${recipientIds.length} notifications were sent. ${error.message}`
              : `Broadcast failed: ${error.message}`,
          );
        }
        sent += rows.length;
      }
      return sent;
    },
    onSuccess: (sent) => {
      toast.success(`Notification sent to ${sent} accounts.`);
      setNotice({ title: "", body: "" });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (adminAccess.isPending) {
    return (
      <AdminShell>
        <section className="mx-auto mt-10 max-w-xl rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <Shield className="mx-auto h-7 w-7 text-slate-500" />
          <h1 className="mt-3 font-display text-xl font-semibold">Verifying administrator access</h1>
          <p className="mt-2 text-sm text-muted-foreground">Checking your assigned MAS permissions…</p>
        </section>
      </AdminShell>
    );
  }

  if (adminAccess.isError) {
    return (
      <AdminShell>
        <section className="mx-auto mt-10 max-w-xl rounded-2xl border border-amber-300/70 bg-white p-6 text-center shadow-sm dark:border-amber-900 dark:bg-slate-900">
          <Shield className="mx-auto h-7 w-7 text-amber-600" />
          <h1 className="mt-3 font-display text-xl font-semibold">Administrator access could not be verified</h1>
          <p className="mt-2 text-sm text-muted-foreground">No admin data was loaded. Retry the permission check.</p>
          <Button className="mt-4" variant="outline" onClick={() => void adminAccess.refetch()}>Retry access check</Button>
        </section>
      </AdminShell>
    );
  }

  if (!isAdmin) {
    return (
      <AdminShell>
        <section className="mx-auto mt-10 max-w-xl rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <Shield className="mx-auto h-7 w-7 text-slate-500" />
          <h1 className="mt-3 font-display text-xl font-semibold">Restricted administration area</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            This account does not hold the MAS administrator role. Developer verification and ordinary sign-in do not grant administrative access.
          </p>
          <Button asChild className="mt-4" variant="outline"><Link to="/">Return to MAS</Link></Button>
        </section>
      </AdminShell>
    );
  }

  const pending = (listings.data ?? []).filter((l) => l.status === "pending");

  return (
    <AdminShell>
      <div className="min-h-[calc(100dvh-4rem)] bg-[#F5F7FA] text-slate-900">
        <header className="rounded-b-[24px] bg-[#0D1B4C] px-4 pb-12 pt-[calc(env(safe-area-inset-top)+1.25rem)] text-white">
          <div className="mx-auto flex max-w-5xl items-center gap-3">
            <ShieldCheck className="h-7 w-7 shrink-0" strokeWidth={1.8} />
            <h1 className="font-display text-xl font-bold tracking-tight">Admin Panel</h1>
          </div>
        </header>
        <div className="mx-auto max-w-5xl px-4">
          <Tabs defaultValue="review" className="-mt-6">
            <TabsList className="grid h-auto w-full grid-cols-4 gap-1.5 rounded-2xl border-0 bg-white p-2 shadow-[0_8px_28px_rgba(13,27,76,0.09)]">
              <TabsTrigger value="review" className="group flex h-auto min-h-[76px] flex-col gap-1.5 rounded-xl bg-transparent px-1 py-2 text-slate-600 shadow-none data-[state=active]:bg-transparent data-[state=active]:text-[#0D1B4C] data-[state=active]:shadow-none">
                <ClipboardList className="h-5 w-5" strokeWidth={1.6} />
                <span className="rounded-full px-2.5 py-1 text-xs font-medium group-data-[state=active]:bg-[#0D1B4C] group-data-[state=active]:text-white">Review</span>
              </TabsTrigger>
              <TabsTrigger value="ads" className="group flex h-auto min-h-[76px] flex-col gap-1.5 rounded-xl bg-transparent px-1 py-2 text-slate-600 shadow-none data-[state=active]:bg-transparent data-[state=active]:text-[#0D1B4C] data-[state=active]:shadow-none">
                <Megaphone className="h-5 w-5" strokeWidth={1.6} />
                <span className="rounded-full px-2.5 py-1 text-xs font-medium group-data-[state=active]:bg-[#0D1B4C] group-data-[state=active]:text-white">Ads</span>
              </TabsTrigger>
              <TabsTrigger value="releases" className="group flex h-auto min-h-[76px] flex-col gap-1.5 rounded-xl bg-transparent px-1 py-2 text-slate-600 shadow-none data-[state=active]:bg-transparent data-[state=active]:text-[#0D1B4C] data-[state=active]:shadow-none">
                <Package className="h-5 w-5" strokeWidth={1.6} />
                <span className="rounded-full px-2.5 py-1 text-xs font-medium group-data-[state=active]:bg-[#0D1B4C] group-data-[state=active]:text-white">Published</span>
              </TabsTrigger>
              <TabsTrigger value="reports" className="group flex h-auto min-h-[76px] flex-col gap-1.5 rounded-xl bg-transparent px-1 py-2 text-slate-600 shadow-none data-[state=active]:bg-transparent data-[state=active]:text-[#0D1B4C] data-[state=active]:shadow-none">
                <BarChart3 className="h-5 w-5" strokeWidth={1.6} />
                <span className="rounded-full px-2.5 py-1 text-xs font-medium group-data-[state=active]:bg-[#0D1B4C] group-data-[state=active]:text-white">Reports</span>
              </TabsTrigger>
            </TabsList>
            <TabsList className="mt-3 grid h-auto w-full grid-cols-3 gap-1.5 rounded-2xl border-0 bg-white p-2 shadow-[0_8px_28px_rgba(13,27,76,0.09)]">
              <TabsTrigger value="kyc" className="group flex h-auto min-h-[76px] flex-col gap-1.5 rounded-xl bg-transparent px-1 py-2 text-slate-600 shadow-none data-[state=active]:bg-transparent data-[state=active]:text-[#0D1B4C] data-[state=active]:shadow-none">
                <IdCard className="h-5 w-5" strokeWidth={1.6} />
                <span className="rounded-full px-2.5 py-1 text-xs font-medium group-data-[state=active]:bg-[#0D1B4C] group-data-[state=active]:text-white">KYC</span>
              </TabsTrigger>
              <TabsTrigger value="people" className="group flex h-auto min-h-[76px] flex-col gap-1.5 rounded-xl bg-transparent px-1 py-2 text-slate-600 shadow-none data-[state=active]:bg-transparent data-[state=active]:text-[#0D1B4C] data-[state=active]:shadow-none">
                <Users className="h-5 w-5" strokeWidth={1.6} />
                <span className="rounded-full px-2.5 py-1 text-xs font-medium group-data-[state=active]:bg-[#0D1B4C] group-data-[state=active]:text-white">People</span>
              </TabsTrigger>
              <TabsTrigger value="notify" className="group flex h-auto min-h-[76px] flex-col gap-1.5 rounded-xl bg-transparent px-1 py-2 text-slate-600 shadow-none data-[state=active]:bg-transparent data-[state=active]:text-[#0D1B4C] data-[state=active]:shadow-none">
                <Bell className="h-5 w-5" strokeWidth={1.6} />
                <span className="rounded-full px-2.5 py-1 text-xs font-medium group-data-[state=active]:bg-[#0D1B4C] group-data-[state=active]:text-white">Notify</span>
              </TabsTrigger>
            </TabsList>

        <TabsContent value="review" className="mt-4 space-y-3">
          {listings.isLoading ? (
            <Skeleton className="h-24 w-full rounded-2xl" />
          ) : listings.isError ? (
            <p role="alert" className="surface-card p-4 text-sm text-destructive">Could not load submissions. Retry the page.</p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">{pending.length} awaiting review</p>
              {pending.length === 0 ? <p className="surface-card p-6 text-center text-sm text-muted-foreground">No listings are awaiting review.</p> : pending.map((l) => (
                <article key={l.id} className="surface-card space-y-2 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      {l.iconPreviewUrl ? <img src={l.iconPreviewUrl} alt={`${l.name} logo`} className="h-12 w-12 shrink-0 rounded-xl border border-border object-cover" /> : <div aria-label="No app logo uploaded" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-dashed border-border text-[10px] text-muted-foreground">No logo</div>}
                      <div className="min-w-0">
                      <Link
                        to="/apps/$slug"
                        params={{ slug: l.slug }}
                        className="font-medium underline"
                      >
                        {l.name}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {l.kind} · {l.category} · {l.downloads} installs
                      </p>
                      </div>
                    </div>
                    <Badge variant="secondary" className="capitalize">
                      {l.status}
                    </Badge>
                  </div>
                  <p className="line-clamp-2 text-sm text-muted-foreground">{l.description}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      disabled={decide.isPending}
                      onClick={() => decide.mutate({ listing: l, status: "published" })}
                    >
                      Approve & publish
                    </Button>
                    <Button
                      size="sm"
                      disabled={decide.isPending}
                      variant="outline"
                      onClick={() => {
                        const reason =
                          window.prompt("Reason for rejection (shown to the developer)") ?? "";
                        if (reason) decide.mutate({ listing: l, status: "rejected", reason });
                      }}
                    >
                      Reject
                    </Button>
                    <Button
                      size="sm"
                      disabled={feature.isPending}
                      variant="ghost"
                      onClick={() => feature.mutate({ id: l.id, featured: !l.featured })}
                    >
                      {l.featured ? "Unfeature" : "Feature"}
                    </Button>
                  </div>
                </article>
              ))}
            </>
          )}
        </TabsContent>

        <TabsContent value="ads" className="mt-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-base font-semibold">Advertising campaigns</h2>
            <Badge variant="secondary">{(adCampaigns.data ?? []).filter((campaign) => campaign.status === "pending").length} pending</Badge>
          </div>
          {adCampaigns.isLoading ? (
            <Skeleton className="h-24 w-full rounded-2xl" />
          ) : adCampaigns.isError ? (
            <p role="alert" className="surface-card p-4 text-sm text-destructive">Could not load advertising campaigns.</p>
          ) : (adCampaigns.data ?? []).length === 0 ? (
            <p className="surface-card p-6 text-center text-sm text-muted-foreground">No advertising campaigns have been submitted.</p>
          ) : (adCampaigns.data ?? []).map((campaign) => (
            <article key={campaign.id} className="surface-card space-y-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-semibold">{campaign.name}</h3>
                  <p className="text-sm text-muted-foreground">{campaign.headline}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{campaign.creative_type?.replace("_", " ") || "custom"}{campaign.listing_name ? ` · ${campaign.listing_name} · ${campaign.listing_status}` : ""} · Advertiser {campaign.advertiser_id} · {campaign.placements.join(", ")} · {campaign.duration_days} days · {Number(campaign.budget_mwk).toLocaleString("en")} MWK proposed</p>
                </div>
                <Badge variant="secondary" className="capitalize">{campaign.status}</Badge>
              </div>
              {campaign.body && <p className="text-sm">{campaign.body}</p>}
              <a href={campaign.destination_url} target="_blank" rel="noreferrer noopener" className="break-all text-sm text-primary underline">Review destination: {campaign.destination_url}</a>
              {campaign.image_url && <img src={campaign.image_url} alt="Advert creative preview" loading="lazy" className="max-h-48 max-w-full object-contain" />}
              {campaign.status === "pending" && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" disabled={decideAdCampaign.isPending} onClick={() => decideAdCampaign.mutate({ id: campaign.id, advertiserId: campaign.advertiser_id, status: "approved", durationDays: campaign.duration_days })}>Approve campaign</Button>
                  <Button size="sm" variant="outline" disabled={decideAdCampaign.isPending} onClick={() => {
                    const note = window.prompt("Reason for rejecting this advert (shown to advertiser)") ?? "";
                    if (note.trim()) decideAdCampaign.mutate({ id: campaign.id, advertiserId: campaign.advertiser_id, status: "rejected", note });
                  }}>Reject</Button>
                </div>
              )}
              {campaign.status === "approved" && (
                <Button size="sm" variant="destructive" disabled={decideAdCampaign.isPending} onClick={() => {
                  const note = window.prompt("Reason for suspending this advert") ?? "";
                  if (note.trim()) decideAdCampaign.mutate({ id: campaign.id, advertiserId: campaign.advertiser_id, status: "suspended", note });
                }}>Suspend campaign</Button>
              )}
            </article>
          ))}
        </TabsContent>

        <TabsContent value="releases" className="mt-4 space-y-5">
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-base font-semibold">Published apps and websites</h2>
              <Badge variant="secondary">{(listings.data ?? []).filter((listing) => listing.status === "published").length} published</Badge>
            </div>
            {listings.isLoading ? (
              <Skeleton className="h-24 w-full rounded-2xl" />
            ) : listings.isError ? (
              <p role="alert" className="surface-card p-4 text-sm text-destructive">Could not load published apps and websites.</p>
            ) : (() => {
              const grouped = new Map<string, typeof listings.data>();
              for (const listing of (listings.data ?? []).filter((item) => item.status === "published")) {
                const key = listing.developer_id;
                grouped.set(key, [...(grouped.get(key) ?? []), listing]);
              }
              return grouped.size === 0 ? (
                <p className="surface-card p-6 text-center text-sm text-muted-foreground">No published apps or websites yet.</p>
              ) : [...grouped.entries()].map(([publisherId, publisherListings]) => (
                <section key={publisherId} className="surface-card space-y-3 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="font-semibold">{publisherListings?.[0]?.publisherName ?? "Unknown publisher"}</h3>
                    <Badge variant="secondary">{publisherListings?.length ?? 0} published</Badge>
                  </div>
                  <div className="space-y-2">
                    {(publisherListings ?? []).map((listing) => (
                      <article key={listing.id} className="flex items-center gap-3 rounded-xl border border-border p-3">
                        {listing.iconPreviewUrl ? (
                          <img src={listing.iconPreviewUrl} alt={`${listing.name} logo`} className="h-11 w-11 shrink-0 rounded-lg border border-border object-cover" />
                        ) : (
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-dashed border-border text-[10px] text-muted-foreground">No logo</div>
                        )}
                        <div className="min-w-0 flex-1">
                          <Link to="/apps/$slug" params={{ slug: listing.slug }} className="font-medium underline">{listing.name}</Link>
                          <p className="text-xs capitalize text-muted-foreground">{listing.kind} · {listing.category}</p>
                          {listing.kind === "website" && listing.website_url ? (
                            <a href={listing.website_url} target="_blank" rel="noreferrer noopener" className="break-all text-xs text-primary underline">{listing.website_url}</a>
                          ) : null}
                        </div>
                        <Badge variant="secondary">Published</Badge>
                      </article>
                    ))}
                  </div>
                </section>
              ));
            })()}
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-base font-semibold">Pending release updates</h2>
          {releases.isLoading ? (
            <Skeleton className="h-24 w-full rounded-2xl" />
          ) : releases.isError ? (
            <p role="alert" className="surface-card p-4 text-sm text-destructive">Could not load release submissions. Retry the page.</p>
          ) : (releases.data ?? []).length === 0 ? (
            <section className="mt-5 flex min-h-[350px] flex-col items-center justify-center rounded-[20px] bg-white px-5 py-9 text-center shadow-[0_8px_28px_rgba(13,27,76,0.06)] sm:px-8">
              <svg viewBox="0 0 240 190" role="img" aria-label="An open box with a checked document" className="mb-5 h-44 w-56 max-w-full">
                <path d="M75 55 120 34l45 21-45 24-45-24Z" fill="#E7ECF5" stroke="#0D1B4C" strokeWidth="3" strokeLinejoin="round"/>
                <path d="m75 55-31 16 47 25 29-16-45-25Z" fill="#AAB6CA" stroke="#0D1B4C" strokeWidth="3" strokeLinejoin="round"/>
                <path d="m165 55 31 16-47 25-29-16 45-25Z" fill="#8796B0" stroke="#0D1B4C" strokeWidth="3" strokeLinejoin="round"/>
                <path d="m91 96 29-16 29 16v49l-29 16-29-16V96Z" fill="#D8DFEA" stroke="#0D1B4C" strokeWidth="3" strokeLinejoin="round"/>
                <path d="m120 80 29 16v49l-29 16V80Z" fill="#AAB6CA" stroke="#0D1B4C" strokeWidth="3" strokeLinejoin="round"/>
                <path d="m75 55-8-31 42 18 11 23-45-10Z" fill="#C5CEDD" stroke="#0D1B4C" strokeWidth="3" strokeLinejoin="round"/>
                <path d="m165 55 8-31-42 18-11 23 45-10Z" fill="#EEF1F6" stroke="#0D1B4C" strokeWidth="3" strokeLinejoin="round"/>
                <path d="M103 15h36a7 7 0 0 1 7 7v51h-50V22a7 7 0 0 1 7-7Z" fill="#FFFFFF" stroke="#0D1B4C" strokeWidth="3"/>
                <path d="M111 34h26M111 44h18" stroke="#AAB6CA" strokeWidth="3" strokeLinecap="round"/>
                <path d="m112 57 7 7 14-15" fill="none" stroke="#0D1B4C" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
              <h2 className="font-display text-xl font-bold text-[#0D1B4C]">No releases awaiting review</h2>
              <p className="mt-2 text-sm text-slate-600">No release packages are awaiting review.</p>
              <p className="mt-2 max-w-sm text-[13px] leading-5 text-slate-400">New releases will appear here when submitted for review.</p>
            </section>
          ) : (
            (releases.data ?? []).map((release) => {
              const product = release.listings as
                | { name: string; slug: string; developer_id: string }
                | null;
              if (!product) return null;
              return (
                <article key={release.id} className="surface-card space-y-3 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link
                        to="/apps/$slug"
                        params={{ slug: product.slug }}
                        className="font-medium underline"
                      >
                        {product.name}
                      </Link>
                      <p className="text-sm text-muted-foreground">
                        Version {release.version} · {release.size_bytes ? `${(release.size_bytes / (1024 * 1024)).toFixed(1)} MB` : "size unknown"}
                      </p>
                      {release.release_notes && (
                        <p className="mt-1 text-sm">{release.release_notes}</p>
                      )}
                    </div>
                    <Badge variant="secondary">pending</Badge>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void openReleasePackage(release.file_url)}
                    >
                      <Download className="mr-1.5 h-4 w-4" /> Review package
                    </Button>
                    <Button
                      size="sm"
                      disabled={decideRelease.isPending || !release.file_url}
                      onClick={() =>
                        decideRelease.mutate({
                          id: release.id,
                          status: "released",
                          version: release.version,
                          listingName: product.name,
                          developerId: product.developer_id,
                        })
                      }
                    >
                      Approve release
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={decideRelease.isPending}
                      onClick={() => {
                        const reason = window.prompt("Reason for rejecting this release package") ?? "";
                        if (reason.trim()) {
                          decideRelease.mutate({
                            id: release.id,
                            status: "rejected",
                            version: release.version,
                            listingName: product.name,
                            developerId: product.developer_id,
                            reason: reason.trim(),
                          });
                        }
                      }}
                    >
                      Reject release
                    </Button>
                  </div>
                </article>
              );
            })
          )}
          </section>
        </TabsContent>

        <TabsContent value="reports" className="mt-4 space-y-3">
          {reports.isLoading ? <Skeleton className="h-24 w-full rounded-2xl" /> : reports.isError ? (
            <p role="alert" className="surface-card p-4 text-sm text-destructive">Could not load reports. Retry the page.</p>
          ) : (reports.data ?? []).length === 0 && (
            <p className="surface-card p-6 text-center text-sm text-muted-foreground">
              No reports.
            </p>
          )}
          {(reports.data ?? []).map((r) => (
            <article key={r.id} className="surface-card space-y-2 p-4">
              <p className="font-medium">
                {r.kind} , {(r.listings as { name?: string } | null)?.name ?? "listing"}
              </p>
              {r.details && <p className="text-sm text-muted-foreground">{r.details}</p>}
              <div className="flex items-center gap-2">
                <Badge variant="secondary">{r.status}</Badge>
                {r.status === "open" && <Button
                  size="sm"
                  disabled={resolveReport.isPending}
                  variant="outline"
                  onClick={() => resolveReport.mutate({ id: r.id, status: "resolved" })}
                >
                  Resolve
                </Button>}
                {r.status === "open" && <Button
                  size="sm"
                  disabled={resolveReport.isPending}
                  variant="ghost"
                  onClick={() => resolveReport.mutate({ id: r.id, status: "dismissed" })}
                >
                  Dismiss
                </Button>}
              </div>
            </article>
          ))}
        </TabsContent>

        <TabsContent value="kyc" className="mt-4 space-y-3">
          {kyc.isLoading ? <Skeleton className="h-24 w-full rounded-2xl" /> : kyc.isError ? (
            <p role="alert" className="surface-card p-4 text-sm text-destructive">Could not load KYC submissions. Retry the page.</p>
          ) : (kyc.data ?? []).length === 0 && (
            <p className="surface-card p-6 text-center text-sm text-muted-foreground">
              No submissions.
            </p>
          )}
          {(kyc.data ?? []).map((k) => (
            <article key={k.id} className="surface-card space-y-2 p-4">
              <p className="font-medium">{k.full_name}</p>
              <p className="text-xs text-muted-foreground">
                {k.id_type} · {k.id_number} · {k.status}
              </p>
              {k.documentPreviewUrl ? (k.document_url?.toLowerCase().endsWith(".pdf") ? <iframe title="Submitted identity document PDF" src={k.documentPreviewUrl} className="h-64 w-full rounded-lg border border-border bg-muted" /> : <img src={k.documentPreviewUrl} alt="Submitted identity document preview" className="max-h-56 w-full rounded-lg border border-border bg-muted object-contain" />) : <p className="text-xs text-muted-foreground">Identity document preview unavailable.</p>}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => void openKycDocument(k.document_url, "Identity document")}>
                  View ID document
                </Button>
                <Button size="sm" variant="outline" onClick={() => void openKycDocument(k.selfie_url, "Selfie")}>
                  View selfie
                </Button>
                {k.status === "pending" && (
                  <>
                    <Button size="sm" disabled={decideKyc.isPending} onClick={() => decideKyc.mutate({ id: k.id, user_id: k.user_id, status: "approved" })}>
                      Approve
                    </Button>
                    <Button size="sm" variant="outline" disabled={decideKyc.isPending} onClick={() => decideKyc.mutate({ id: k.id, user_id: k.user_id, status: "rejected" })}>
                      Reject
                    </Button>
                  </>
                )}
              </div>
            </article>
          ))}
        </TabsContent>

        <TabsContent value="people" className="mt-4 space-y-3">
          {people.isLoading ? <Skeleton className="h-24 w-full rounded-2xl" /> : people.isError ? (
            <p role="alert" className="surface-card p-4 text-sm text-destructive">Could not load accounts. Retry the page.</p>
          ) : (people.data?.rows ?? []).map((p) => (
            <article
              key={p.id}
              className="surface-card flex items-center justify-between gap-3 p-4"
            >
              <div className="min-w-0">
                <Link
                  to="/developers/$id"
                  params={{ id: p.id }}
                  className="truncate font-medium underline"
                >
                  {p.developer_name || p.display_name || "Unnamed account"}
                </Link>
                <p className="text-xs text-muted-foreground">
                  {p.is_developer ? "Developer" : "User"} · KYC {p.kyc_status}
                  {p.suspended && " · suspended"}
                </p>
                <div className="mt-2 flex items-center gap-2">
                  {p.avatarPreviewUrl ? <img src={p.avatarPreviewUrl} alt="Profile photo" className="h-10 w-10 rounded-full border border-border object-cover" /> : <span className="text-xs text-muted-foreground">No profile photo</span>}
                  {p.coverPreviewUrl ? <img src={p.coverPreviewUrl} alt="Profile cover" className="h-10 w-20 rounded-md border border-border object-cover" /> : null}
                </div>
              </div>
              <Button
                size="sm"
                disabled={suspend.isPending}
                variant={p.suspended ? "outline" : "destructive"}
                onClick={() => suspend.mutate({ id: p.id, suspended: !p.suspended })}
              >
                {p.suspended ? "Restore" : "Suspend"}
              </Button>
            </article>
          ))}
          {(people.data?.count ?? 0) === 0 && !people.isLoading && !people.isError && (
            <p className="surface-card p-6 text-center text-sm text-muted-foreground">No accounts found.</p>
          )}
          {(people.data?.count ?? 0) > peoplePageSize && (
            <div className="flex items-center justify-between gap-3 pt-2">
              <p className="text-xs text-muted-foreground">
                Page {peoplePage + 1} of {Math.ceil((people.data?.count ?? 0) / peoplePageSize)} · {people.data?.count ?? 0} accounts
              </p>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" disabled={peoplePage === 0} onClick={() => setPeoplePage((page) => Math.max(0, page - 1))}>Previous</Button>
                <Button size="sm" variant="outline" disabled={(peoplePage + 1) * peoplePageSize >= (people.data?.count ?? 0)} onClick={() => setPeoplePage((page) => page + 1)}>Next</Button>
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent value="notify" className="mt-4 space-y-3">
          <div className="surface-card space-y-3 p-4">
            <Input
              placeholder="Notification title"
              value={notice.title}
              maxLength={80}
              onChange={(e) => setNotice((n) => ({ ...n, title: e.target.value }))}
            />
            <Textarea
              rows={3}
              maxLength={400}
              placeholder="Message"
              value={notice.body}
              onChange={(e) => setNotice((n) => ({ ...n, body: e.target.value }))}
            />
            <Button size="sm" disabled={broadcast.isPending || notice.title.trim().length < 3} onClick={() => broadcast.mutate()}>
              {broadcast.isPending ? "Sending…" : "Send to all accounts"}
            </Button>
          </div>
        </TabsContent>
          </Tabs>
        </div>
      </div>
    </AdminShell>
  );
}

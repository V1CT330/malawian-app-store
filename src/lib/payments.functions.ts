import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { PUBLISHER_ANNUAL_PRICE_MWK, PUBLISHER_MONTHLY_PRICE_MWK } from "@/lib/monetization";
import { z } from "zod";

const PublisherCheckoutInput = z.object({
  listingId: z.string().uuid(),
  billingInterval: z.enum(["monthly", "annual"]),
});

/** Starts a verified monthly or annual publishing payment for one owned listing. */
export const startPublisherCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => PublisherCheckoutInput.parse(data))
  .handler(async ({ data, context }) => {
    const { data: paymentAllowed, error: rateLimitError } = await context.supabase.rpc("consume_payment_checkout_rate_limit");
    if (rateLimitError) throw new Error("Payment request protection is unavailable. Please retry.");
    if (paymentAllowed !== true) throw new Error("Too many payment attempts. Try again in one hour.");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { createPaychanguCheckout } = await import("@/lib/payments.server");
    const admin = supabaseAdmin as any;
    const origin = new URL(getRequest().url).origin;
    const email = (context.claims as { email?: string }).email ?? "";
    const amountMwk = data.billingInterval === "annual"
      ? PUBLISHER_ANNUAL_PRICE_MWK
      : PUBLISHER_MONTHLY_PRICE_MWK;

    const { data: listing, error: listingError } = await admin
      .from("listings")
      .select("id,name,developer_id,status")
      .eq("id", data.listingId)
      .eq("developer_id", context.userId)
      .maybeSingle();

    if (listingError || !listing) throw new Error("This listing was not found in your developer account.");
    if (!["draft", "pending", "published", "rejected"].includes(listing.status)) {
      throw new Error("Only active or reviewable listings can receive Publisher coverage.");
    }

    const { data: publication, error: publicationError } = await admin
      .from("listing_publication_subscriptions")
      .select("status,current_period_end,is_grace_period")
      .eq("listing_id", listing.id)
      .maybeSingle();
    if (publicationError) throw new Error("Could not check this listing's publishing status.");

    const publicationActive =
      publication?.status === "active" &&
      !publication.is_grace_period &&
      Date.parse(publication.current_period_end ?? "") > Date.now();
    if (publicationActive) {
      return { alreadyActive: true, currentPeriodEnd: publication.current_period_end };
    }
    if (publication?.status === "paid_pending") return { pendingPublication: true };

    const { data: pendingSession, error: pendingSessionError } = await admin
      .from("payment_sessions")
      .select("checkout_url,amount_mwk")
      .eq("user_id", context.userId)
      .eq("purpose", "publisher_listing")
      .eq("listing_id", listing.id)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (pendingSessionError) throw new Error("Could not check for an existing Publisher checkout.");
    if (pendingSession?.checkout_url) {
      if (Number(pendingSession.amount_mwk) !== amountMwk) {
        throw new Error("A checkout for a different publishing period is already pending. Complete it or wait for it to expire before choosing another option.");
      }
      return { checkoutUrl: pendingSession.checkout_url };
    }
    if (pendingSession) return { pendingCheckout: true };

    const txRef = `mas_${crypto.randomUUID().replace(/-/g, "")}`;
    const returnUrl = `${origin}/api/public/payments/return?tx_ref=${txRef}`;
    const { error: insertError } = await admin.from("payment_sessions").insert({
      user_id: context.userId,
      tx_ref: txRef,
      purpose: "publisher_listing",
      listing_id: listing.id,
      amount_mwk: amountMwk,
      currency: "MWK",
      status: "pending",
    });
    if (insertError) throw new Error("Could not start the Publisher payment.");

    try {
      const checkoutUrl = await createPaychanguCheckout({
        txRef,
        amount: amountMwk,
        email,
        name: "MAS Publisher",
        productName: "Publisher",
        description: `${data.billingInterval === "annual" ? "365-day annual" : "30-day monthly"} publishing fee for ${listing.name}`,
        callbackUrl: `${origin}/api/public/payments/return`,
        returnUrl,
      });
      const { error: updateError } = await admin
        .from("payment_sessions")
        .update({ checkout_url: checkoutUrl })
        .eq("tx_ref", txRef);
      if (updateError) throw new Error("Could not save the Publisher checkout session.");
      return { checkoutUrl };
    } catch (error) {
      await admin.from("payment_sessions")
        .update({ status: "failed" })
        .eq("tx_ref", txRef)
        .eq("status", "pending");
      if (error instanceof Error) throw error;
      throw new Error("PayChangu could not start this Publisher payment. Please try again.");
    }
  });


/** Cancels renewal server-side; the current paid period remains available. */
export const cancelProSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: subscription, error: readError } = await supabaseAdmin
      .from("subscriptions")
      .select("id,status,current_period_end")
      .eq("user_id", context.userId)
      .maybeSingle();

    if (readError) throw new Error("Could not read subscription status.");
    if (!subscription || subscription.status !== "active") {
      throw new Error("There is no active Developer Pro subscription to cancel.");
    }

    const { error: updateError } = await supabaseAdmin
      .from("subscriptions")
      .update({ status: "cancelled" })
      .eq("id", subscription.id)
      .eq("status", "active");

    if (updateError) throw new Error("Could not cancel the subscription.");
    return { currentPeriodEnd: subscription.current_period_end };
  });

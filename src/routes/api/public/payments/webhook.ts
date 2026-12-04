import { createFileRoute } from "@tanstack/react-router";
import { createHmac, timingSafeEqual } from "crypto";

const MAX_BODY_BYTES = 1024 * 1024;

export const Route = createFileRoute("/api/public/payments/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = process.env["PAYCHANGU_WEBHOOK_SECRET"];
        if (!secret) return new Response("Not configured", { status: 503 });
        const declaredLength = Number(request.headers.get("content-length") ?? "0");
        if (declaredLength > MAX_BODY_BYTES) return new Response("Payload too large", { status: 413 });

        let rawBytes: Uint8Array;
        let body: string;
        try {
          rawBytes = new Uint8Array(await request.arrayBuffer());
          if (rawBytes.byteLength > MAX_BODY_BYTES) return new Response("Payload too large", { status: 413 });
          body = new TextDecoder("utf-8", { fatal: true }).decode(rawBytes);
        } catch {
          return new Response("Invalid payload encoding", { status: 400 });
        }

        const sig = Buffer.from(request.headers.get("signature") ?? "");
        const exp = Buffer.from(createHmac("sha256", secret).update(rawBytes).digest("hex"));
        if (sig.length !== exp.length || !timingSafeEqual(sig, exp)) {
          return new Response("Invalid signature", { status: 401 });
        }
        let txRef: unknown;
        try {
          const p = JSON.parse(body) as { tx_ref?: unknown; data?: { tx_ref?: unknown } };
          txRef = p.tx_ref ?? p.data?.tx_ref;
        } catch {
          return new Response("Bad payload", { status: 400 });
        }
        if (typeof txRef !== "string" || !/^mas_[a-f0-9]{32}$/.test(txRef)) {
          return new Response("ok");
        }
        const { settlePayment } = await import("@/lib/payments.server");
        await settlePayment(txRef);
        return new Response("ok");
      },
    },
  },
});

// POST /functions/v1/razorpay-webhook   (deploy with --no-verify-jwt)
// Safety net: if the customer closes the tab right after paying, Razorpay still
// calls this endpoint, so the booking is confirmed anyway. Idempotent.
import { adminClient } from "../_shared/common.ts";
import { hmacSha256Hex, safeEqual } from "../_shared/crypto.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const raw = await req.text(); // the signature is over the RAW body, so don't re-serialise it
  const signature = req.headers.get("x-razorpay-signature") ?? "";
  const expected = await hmacSha256Hex(Deno.env.get("RAZORPAY_WEBHOOK_SECRET")!, raw);
  if (!safeEqual(expected, signature)) return new Response("Invalid signature", { status: 400 });

  let event: any;
  try { event = JSON.parse(raw); } catch { return new Response("Bad payload", { status: 400 }); }

  if (event.event === "payment.captured" || event.event === "order.paid") {
    const p = event.payload?.payment?.entity;
    if (p?.order_id && p?.id) {
      const { error } = await adminClient().rpc("mark_booking_paid", {
        p_order_id: p.order_id, p_payment_id: p.id, p_amount: p.amount,
      });
      if (error) {
        const permanent = /booking_not_found|amount_mismatch/.test(error.message);
        console.error("webhook mark_booking_paid failed", error.message);
        // permanent problems: acknowledge so Razorpay stops retrying; others: ask for a retry
        if (!permanent) return new Response("Retry", { status: 500 });
      }
    }
  }
  return new Response("ok");
});

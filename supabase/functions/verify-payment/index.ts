// POST /functions/v1/verify-payment
// Browser path: after Razorpay Checkout succeeds, the browser sends the three
// values Razorpay returned. We recompute the signature with the SECRET key and
// only then mark the booking paid.
import { adminClient, corsHeaders, json, requireUser } from "../_shared/common.ts";
import { hmacSha256Hex, safeEqual } from "../_shared/crypto.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const db = adminClient();
  try {
    const user = await requireUser(req, db);
    if (!user) return json({ error: "Please sign in to continue." }, 401);

    const b = await req.json().catch(() => ({}));
    const orderId = b?.razorpay_order_id, paymentId = b?.razorpay_payment_id, signature = b?.razorpay_signature;
    if (![orderId, paymentId, signature].every((v) => typeof v === "string" && v.length > 0)) {
      return json({ error: "Invalid request." }, 400);
    }

    // the order must belong to the caller
    const { data: owned } = await db.from("bookings").select("id")
      .eq("razorpay_order_id", orderId).eq("user_id", user.id).maybeSingle();
    if (!owned) return json({ error: "Booking not found." }, 404);

    const expected = await hmacSha256Hex(Deno.env.get("RAZORPAY_KEY_SECRET")!, `${orderId}|${paymentId}`);
    if (!safeEqual(expected, signature)) return json({ error: "We couldn't verify this payment." }, 400);

    const { data: booking, error } = await db.rpc("mark_booking_paid", {
      p_order_id: orderId, p_payment_id: paymentId,
    });
    if (error) throw error;
    return json({ booking });
  } catch (e) {
    console.error("verify-payment failed", e);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});

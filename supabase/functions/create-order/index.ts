// POST /functions/v1/create-order
// Validates the booking, recomputes the price, holds seats, creates a
// Razorpay order, and returns what the browser needs to open Checkout.
import { adminClient, corsHeaders, json, requireUser } from "../_shared/common.ts";
import { priceBooking, ValidationError } from "../_shared/pricing.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const db = adminClient();
  try {
    const user = await requireUser(req, db);
    if (!user) return json({ error: "Please sign in to continue." }, 401);

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return json({ error: "Invalid request." }, 400);

    const { data: exp, error: expErr } = await db
      .from("experiences").select("*").eq("id", Number(body.experience_id)).maybeSingle();
    if (expErr) throw expErr;
    if (!exp) return json({ error: "This experience is no longer available." }, 404);

    const priced = priceBooking(exp, body); // throws ValidationError on bad input

    const { data: showDate, error: dateErr } = await db.rpc("resolve_show_date", { p: priced.date });
    if (dateErr) throw dateErr;

    // free expired holds + this user's earlier unpaid attempt for the same experience
    const { error: relErr } = await db.rpc("release_holds", { p_user: user.id, p_experience: exp.id });
    if (relErr) throw relErr;

    const holderName = (user.user_metadata?.full_name as string | undefined)?.trim() || user.email!.split("@")[0];

    const { data: booking, error: bookErr } = await db.from("bookings").insert({
      user_id: user.id,
      experience_id: exp.id,
      kind: exp.kind,
      title: exp.title,
      category: exp.category,
      venue: exp.venue,
      booking_date: showDate,
      booking_time: priced.time,
      tier: priced.tier,
      quantity: priced.quantity,
      seats: priced.seats,
      holder_name: holderName,
      holder_email: user.email,
      amount_paise: priced.amountPaise,
    }).select("*").single();
    if (bookErr) throw bookErr;

    const abort = async () => {
      await db.from("booking_seats").delete().eq("booking_id", booking.id);
      await db.from("bookings").update({ status: "cancelled" }).eq("id", booking.id);
    };

    if (priced.seats.length) {
      const { error: seatErr } = await db.from("booking_seats").insert(
        priced.seats.map((seat) => ({
          booking_id: booking.id, experience_id: exp.id, show_date: showDate, show_time: priced.time, seat,
        })),
      );
      if (seatErr) {
        await abort();
        if (seatErr.code === "23505") {
          return json({ error: "Some of those seats were just taken. Please pick different seats." }, 409);
        }
        throw seatErr;
      }
    }

    const keyId = Deno.env.get("RAZORPAY_KEY_ID")!;
    const keySecret = Deno.env.get("RAZORPAY_KEY_SECRET")!;
    const rp = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Basic " + btoa(`${keyId}:${keySecret}`) },
      body: JSON.stringify({
        amount: priced.amountPaise,
        currency: "INR",
        receipt: booking.confirmation_id,
        notes: { booking_id: booking.id, user_id: user.id },
      }),
    });
    if (!rp.ok) {
      console.error("Razorpay order failed", rp.status, await rp.text());
      await abort();
      return json({ error: "We couldn't start the payment. Please try again." }, 502);
    }
    const order = await rp.json();

    const { error: updErr } = await db.from("bookings").update({ razorpay_order_id: order.id }).eq("id", booking.id);
    if (updErr) throw updErr;

    return json({
      booking_id: booking.id,
      confirmation_id: booking.confirmation_id,
      order_id: order.id,
      amount: priced.amountPaise,
      currency: "INR",
      key_id: keyId, // the PUBLIC key id; the secret never leaves the server
      expires_at: booking.expires_at,
    });
  } catch (e) {
    if (e instanceof ValidationError) return json({ error: e.message }, 400);
    console.error("create-order failed", e);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});

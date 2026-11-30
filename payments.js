/* payments.js — checkout (Razorpay) + ticket confirmation + "My bookings".
   Flow: create-order (server prices + holds seats) -> Razorpay Checkout ->
         verify-payment (server checks signature, marks paid) -> ticket view.
   The webhook is the safety net if the tab closes mid-payment. */
(function () {
  const A = window.bookieAuth;
  const esc = A.esc;
  const $ = (s) => document.querySelector(s);
  const INR = (n) => "₹" + Number(n).toLocaleString("en-IN");
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  let cur = null;          // checkout context: { x, payload, detail, total, order, busy }
  let ticketCache = {};    // bookings shown in "My plans", by id

  /* ---------- helpers ---------- */
  async function fnError(error) {
    if (error && error.name === "FunctionsFetchError") return new Error("Network problem. Check your connection and try again.");
    try { const body = await error.context.json(); if (body && body.error) return new Error(body.error); } catch (_) {}
    return new Error("Something went wrong. Please try again.");
  }
  function detailOf(b) {
    if (b.kind === "Movie") return `${b.booking_time} · Seats ${b.seats.join(", ")}`;
    if (b.kind === "Dining") return `${b.booking_time} · ${b.quantity} guest${b.quantity > 1 ? "s" : ""}`;
    return `${b.booking_time} · ${b.tier} × ${b.quantity}`;
  }
  const STATUS = {
    confirmed:  ["Confirmed · Paid", "st-ok"],
    pending:    ["Awaiting payment", "st-wait"],
    expired:    ["Expired", "st-bad"],
    cancelled:  ["Cancelled", "st-bad"],
    refund_due: ["Refund due", "st-bad"]
  };
  const pill = (status) => { const s = STATUS[status] || [status, "st-wait"]; return `<span class="status-pill ${s[1]}">${esc(s[0])}</span>`; };

  function msg(text, type) { const m = $("#payMsg"); if (m) { m.textContent = text || ""; m.className = "form-msg " + (type || ""); } }
  function busy(on, label) {
    if (cur) cur.busy = on;
    const b = $("#payBtn"); if (!b || !cur) return;
    b.disabled = on;
    b.innerHTML = on ? `<span class="spinner"></span>${esc(label || "Please wait…")}` : `Pay ${INR(cur.total)} ↗`;
  }

  /* ---------- 1) checkout review (guarded by login) ---------- */
  function start(ctx) {
    if (!A.configured) return A.openAuth({});
    A.requireAuth(() => { cur = { ...ctx, order: null, busy: false }; renderReview(); }, "Sign in to continue to payment.");
  }

  function renderReview() {
    const { x, payload, detail, total } = cur;
    openDrawer("Checkout", "SECURE PAYMENT", `
      <div class="booking-item"><span class="tag">${esc(x.category.toUpperCase())}</span>
        <h3>${esc(x.title)}</h3><small>⌖ ${esc(x.venue)} · ${esc(payload.date)}</small><small>${esc(detail)}</small></div>
      <div class="booking-item"><small>Booking for</small><b>${esc(A.displayName())}</b><small>${esc(A.user.email)}</small></div>
      <div class="total-line"><span>Total payable</span><b>${INR(total)}</b></div>
      <div class="form-msg" id="payMsg" role="alert" aria-live="polite"></div>
      <button class="primary-btn wide" id="payBtn">Pay ${INR(total)} ↗</button>
      <button class="secondary-btn wide" data-act="back-to-booking">← Change booking</button>
      <p class="muted pay-foot">Secure payment by Razorpay. Your booking is confirmed only after the payment is verified.</p>`);
  }

  /* ---------- 2) create order on the server, open Razorpay ---------- */
  async function pay() {
    if (!cur || cur.busy) return;
    busy(true, "Preparing your order…"); msg("");
    try {
      if (!window.Razorpay) throw new Error("The payment window failed to load. Check your connection and reload.");
      // reuse the order on retry unless the hold is about to expire
      if (!cur.order || new Date(cur.order.expires_at).getTime() - Date.now() < 30000) {
        const { data, error } = await A.sb.functions.invoke("create-order", { body: cur.payload });
        if (error) throw await fnError(error);
        if (data.amount !== cur.total * 100) throw new Error("The price has changed. Please review your booking again.");
        cur.order = data;
      }
      openRazorpay(cur.order);
    } catch (e) { busy(false); msg(e.message); }
  }

  function openRazorpay(order) {
    let settled = false;
    const rzp = new window.Razorpay({
      key: order.key_id, amount: order.amount, currency: order.currency, order_id: order.order_id,
      name: "Be My Bookie", description: `${cur.x.title} · ${order.confirmation_id}`,
      prefill: { name: A.displayName(), email: A.user.email },
      theme: { color: "#e9ad70" },
      modal: { ondismiss() { if (!settled) { busy(false); msg("Payment window closed. Tap Pay to try again.", "warn"); } } },
      handler(resp) { settled = true; verify(resp, order); }
    });
    rzp.on("payment.failed", (r) => { busy(false); msg((r.error && r.error.description) || "Payment failed. Please try again."); });
    rzp.open();
  }

  /* ---------- 3) verify on the server, then show the ticket ---------- */
  async function verify(resp, order) {
    busy(true, "Confirming your payment…");
    try {
      const { data, error } = await A.sb.functions.invoke("verify-payment", { body: {
        razorpay_order_id: resp.razorpay_order_id,
        razorpay_payment_id: resp.razorpay_payment_id,
        razorpay_signature: resp.razorpay_signature
      } });
      if (error) throw await fnError(error);
      showTicket(data.booking);
    } catch (_) {
      await recover(order); // money may have moved; the webhook may still confirm it
    }
  }

  async function recover(order) {
    for (let i = 0; i < 8; i++) {
      await sleep(2000);
      const { data } = await A.sb.from("bookings").select("*").eq("id", order.booking_id).maybeSingle();
      if (data && data.status !== "pending") return showTicket(data);
    }
    openDrawer("Payment received", "CONFIRMATION PENDING", `
      <p>We've received your payment but haven't finished confirming the booking yet. <b>Please don't pay again.</b></p>
      <div class="booking-item"><small>Your reference</small><div class="ticket-id">${esc(order.confirmation_id)}</div></div>
      <p>It will appear under <b>My plans</b> as soon as it's confirmed.</p>
      <button class="primary-btn wide" data-act="recheck" data-id="${esc(order.booking_id)}" data-ref="${esc(order.confirmation_id)}">Check status</button>
      <button class="secondary-btn wide" id="doneBtn">Close</button>`);
  }

  /* ---------- 4) ticket confirmation view ---------- */
  function showTicket(b) {
    const ok = b.status === "confirmed";
    const note = ok ? `<div class="ticket-hero"><div class="ticket-ok">✓</div><h3>It's a plan.</h3><p>Payment received — your booking is confirmed. Keep this pass handy.</p></div>`
      : b.status === "refund_due" ? `<p class="auth-note">Your payment was received but we couldn't hold your booking. A refund is due — please contact support quoting the ID below.</p>`
      : `<p class="auth-note">This booking is not confirmed.</p>`;
    openDrawer(ok ? "You're all set!" : "Booking details", ok ? "BOOKING CONFIRMED" : "BOOKING STATUS", `
      <div id="ticketPrint">
        ${note}
        <div class="booking-item ticket-card">
          <div class="ticket-head"><span class="ticket-brand">b. be my bookie</span>${pill(b.status)}</div>
          <h3>${esc(b.title)}</h3>
          <div class="ticket-id">${esc(b.confirmation_id)}</div>
          <dl class="ticket-grid">
            <div><dt>Date</dt><dd>${esc(b.booking_date)}</dd></div>
            <div><dt>Time</dt><dd>${esc(b.booking_time)}</dd></div>
            <div><dt>Venue</dt><dd>${esc(b.venue)}</dd></div>
            <div><dt>${b.kind === "Movie" ? "Seats" : b.kind === "Dining" ? "Guests" : "Tickets"}</dt>
                 <dd>${esc(b.kind === "Movie" ? b.seats.join(", ") : b.kind === "Dining" ? b.quantity : `${b.tier} × ${b.quantity}`)}</dd></div>
            <div><dt>Booked by</dt><dd>${esc(b.holder_name)}<br><small>${esc(b.holder_email)}</small></dd></div>
            <div><dt>${ok ? "Amount paid" : "Amount"}</dt><dd>${INR(b.amount_paise / 100)}</dd></div>
            ${b.razorpay_payment_id ? `<div class="wide-cell"><dt>Payment ref</dt><dd>${esc(b.razorpay_payment_id)}</dd></div>` : ""}
            ${b.paid_at ? `<div class="wide-cell"><dt>Paid on</dt><dd>${esc(new Date(b.paid_at).toLocaleString("en-IN"))}</dd></div>` : ""}
          </dl>
        </div>
      </div>
      ${ok ? `<button class="primary-btn wide" data-act="print-ticket">Download / print ticket ↓</button>` : ""}
      <button class="secondary-btn wide" id="doneBtn">Done</button>`);
  }

  function printTicket() {
    const old = document.title, id = ($(".ticket-id") || {}).textContent;
    document.title = "Ticket " + (id || "");           // becomes the default PDF file name
    window.addEventListener("afterprint", () => { document.title = old; }, { once: true });
    window.print();                                       // "Save as PDF" in the print dialog
  }

  /* ---------- "My plans" -> bookings from the database ---------- */
  async function loadMyBookings() {
    const box = $("#myBookings"); if (!box) return;
    if (!A.session) { box.innerHTML = `<p>Sign in to see your tickets and reservations.</p>`; return; }
    box.innerHTML = `<p>Loading your bookings…</p>`;
    const { data, error } = await A.sb.from("bookings").select("*")
      .in("status", ["confirmed", "refund_due"]).order("created_at", { ascending: false }).limit(30);
    if (!box.isConnected) return; // drawer changed while loading
    if (error) { box.innerHTML = `<p>Couldn't load your bookings. Please try again.</p>`; return; }
    ticketCache = Object.fromEntries(data.map((b) => [b.id, b]));
    box.innerHTML = data.length ? data.map((b) => `<div class="booking-item"><div class="ticket-head"><b>${esc(b.title)}</b>${pill(b.status)}</div>
        <small>${esc(b.booking_date)} · ${esc(detailOf(b))}</small><small>${esc(b.confirmation_id)} · ${INR(b.amount_paise / 100)}</small>
        <button class="text-btn" style="padding-left:0;margin-top:6px" data-act="ticket" data-id="${esc(b.id)}">View ticket ↗</button></div>`).join("")
      : `<p>Your confirmed tickets and reservations will appear here.</p>`;
  }

  /* ---------- movie seat map: which seats are taken ---------- */
  async function bookedSeats(experienceId, date, time) {
    if (!A.sb) return [];
    const { data, error } = await A.sb.rpc("booked_seats", { p_experience: experienceId, p_date: date, p_time: time });
    if (error) { console.warn("booked_seats failed", error.message); return []; }
    return data || [];
  }

  /* ---------- events ---------- */
  document.addEventListener("click", async (e) => {
    const t = e.target.closest("button"); if (!t) return;
    if (t.id === "payBtn") pay();
    switch (t.dataset.act) {
      case "back-to-booking": if (cur) openExperience(cur.x.id); break;
      case "print-ticket": printTicket(); break;
      case "ticket": if (ticketCache[t.dataset.id]) showTicket(ticketCache[t.dataset.id]); break;
      case "recheck": {
        t.disabled = true; t.textContent = "Checking…";
        const { data } = await A.sb.from("bookings").select("*").eq("id", t.dataset.id).maybeSingle();
        if (data && data.status !== "pending") showTicket(data);
        else { t.disabled = false; t.textContent = "Check status"; toast("Still confirming — please try again in a moment"); }
        break;
      }
    }
  });

  window.bookiePay = { start, loadMyBookings, bookedSeats };
})();

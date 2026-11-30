<<<<<<< HEAD
# Be My Bookie

A lo-fi city discovery and booking app. Front end: plain HTML/CSS/JS (no build step).
Backend: **Supabase** (Auth + Postgres + Edge Functions) with **Razorpay** (INR) for payments.

## Architecture

```
Browser (index.html, app.js, auth.js, payments.js)
   │  supabase-js: sign-up / sign-in / session (JWT, auto-refresh), read own bookings (RLS)
   ▼
Supabase Auth ──► Postgres  experiences · bookings · booking_seats   (Row Level Security)
   ▲                          ▲
   │ Bearer JWT               │ service role (server only)
Edge Functions ───────────────┘
   create-order     validates + recomputes price, holds seats, creates Razorpay order
   verify-payment   checks Razorpay signature, marks booking paid → confirmed
   razorpay-webhook safety net: confirms the booking even if the tab was closed
```

Booking lifecycle: `pending` → `confirmed` (payment verified) · `expired` / `cancelled` (hold released) ·
`refund_due` (money arrived after the hold was released — refund manually from the Razorpay dashboard).

Security rules this design follows:
- Prices are **recomputed on the server**; the browser total is only a preview.
- The browser can **never** write bookings or mark them paid (no RLS write policies).
- Razorpay secret, webhook secret and the Supabase service-role key exist **only** in Supabase.
- Double-booking is prevented by a UNIQUE constraint on seats, not by client checks.

## Setup

1. **Supabase project** — create one at supabase.com. Open *SQL Editor*, paste `supabase/schema.sql`, run it.
2. **Auth** — *Authentication → Providers → Email* is on by default. For local testing you may turn
   off "Confirm email"; otherwise users must click the email link before signing in.
   Set *Authentication → URL Configuration → Site URL* to where you serve the site (e.g. `http://127.0.0.1:5500`).
3. **Razorpay** — create an account, stay in **Test mode**, generate API keys. In the dashboard's
   payment-capture settings choose **Automatic** capture.
4. **Deploy the functions** (from this folder):
   ```bash
   npx supabase init            # only the first time (creates supabase/config.toml)
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   npx supabase secrets set RAZORPAY_KEY_ID=rzp_test_xxx RAZORPAY_KEY_SECRET=xxx RAZORPAY_WEBHOOK_SECRET=<long-random-string>
   npx supabase functions deploy create-order
   npx supabase functions deploy verify-payment
   npx supabase functions deploy razorpay-webhook --no-verify-jwt
   ```
   (If the browser later gets `401 Invalid JWT` from a function on a newer project, redeploy
   `create-order` and `verify-payment` with `--no-verify-jwt` too — they verify the user themselves.)
5. **Webhook** — Razorpay Dashboard → Webhooks → add
   `https://<project-ref>.supabase.co/functions/v1/razorpay-webhook`, the same secret as above,
   events `payment.captured` and `order.paid`.
6. **Front-end config** — put your *Project URL* and *anon/publishable key* (Supabase → Project Settings → API) in `config.js`.
7. **Run** — serve the folder over http (VS Code *Live Server*); don't open `index.html` via `file://`.

## Testing payments (Razorpay test mode)
Use the test card / UPI details listed in Razorpay's test-mode docs (e.g. card `4111 1111 1111 1111`,
any future expiry, any CVV; UPI `success@razorpay`). No real money moves in test mode.

Tests for the server rules: `cd supabase/functions/_shared && node --experimental-strip-types logic.test.mjs`

## Included interactions
- City selector, live search, category/quick filters, spotlight carousel
- Wishlist persisted with localStorage
- Accounts: sign-up, sign-in, sign-out, session restore, login-protected checkout
- Event tickets (tier, date, quantity), movie seats (live seat availability), dining deposit
- Razorpay checkout with loading/error/retry states, server-side verification
- Ticket confirmation with unique ID (`BM-XXXXXXXX`), status, print / save-as-PDF
- "My plans" lists your confirmed bookings from the database

## Known limits (good "future work" for the report)
- Listings are still the mock array in `app.js`; prices are mirrored in the `experiences` table. Fetch listings from Supabase to keep one source.
- Dates are demo labels ("Sat, 29 Nov"); use real timestamps for production.
- Refunds for `refund_due` bookings, password reset and booking cancellation are not implemented.
=======
# be-mybookie
>>>>>>> 14c2cb8bb91c723e4436d39521d6b95833f9771d

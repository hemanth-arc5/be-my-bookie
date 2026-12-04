# Be My Bookie — Supabase-powered District-inspired booking app

A responsive discovery and booking app built with React + Vite + TypeScript, Express, and **Supabase PostgreSQL**. The Express API connects to Supabase using the service-role key; that key stays on the server and must never be exposed to the browser.

## Features
- Browse Movies, Events and Dining across Chennai, Bengaluru and Mumbai.
- Search/filter catalogue and view remaining capacity.
- Multi-step booking flow and booking confirmation.
- My Bookings lookup by email and cancellation.
- PostgreSQL RPC functions perform booking/cancellation atomically to prevent overbooking and restore capacity.
- Seed SQL for sample listings.

## 1. Create your Supabase project
1. Open [Supabase](https://supabase.com/) and create a project.
2. In **Project Settings → API**, copy the Project URL and `service_role` key. Keep the service-role key private; do not put it in any `VITE_` variable or commit it to GitHub.
3. Open **SQL Editor → New query**.
4. Paste and run the complete contents of `supabase/migrations/001_initial_schema.sql`.
5. Paste and run the complete contents of `supabase/seed.sql` to add sample movies, concerts and restaurants.

You can run the seed script again to add another set of sample events; it does not clear existing bookings.

## 2. Configure the backend
From the project root:

**Windows PowerShell**
```powershell
Copy-Item server/.env.example server/.env
```

**macOS/Linux**
```bash
cp server/.env.example server/.env
```

Edit `server/.env` and fill in the values:
```env
PORT=8080
CLIENT_ORIGIN=http://localhost:5173
SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_SECRET
```

Find these in Supabase **Project Settings → API**. Never share your `.env` file or service-role key.

## 3. Install and run
You need Node.js 20+ and npm.

```bash
npm install
npm run dev
```

Open **http://localhost:5173**. Express API: **http://localhost:8080**. API health check: **http://localhost:8080/api/health**.

## API routes
| Method | Route | Purpose |
|---|---|---|
| GET | `/api/health` | API and Supabase connectivity |
| GET | `/api/events` | List events; optional `city`, `category`, `search` |
| GET | `/api/events/:id/availability` | Current remaining capacity |
| POST | `/api/bookings` | Create booking: `{ eventId, name, email, quantity }` |
| GET | `/api/bookings?email=...` | List bookings for email |
| POST | `/api/bookings/:id/cancel` | Cancel booking: `{ email }` |

## Database tables
- `profiles`: basic name/email profile.
- `events`: movies, events and dining inventory, date/time, location, price and capacity.
- `bookings`: user/event relation, quantity, amount, payment status, booking status and timestamps.

The `create_booking` and `cancel_booking` PostgreSQL functions lock the relevant rows and update capacity within a single database transaction. Payment is represented as `PAY_AT_VENUE`; no payment gateway is connected.

## Deployment notes
- Deploy the Express `server` as a Node service and configure `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `CLIENT_ORIGIN`, and `PORT` in the hosting provider's environment settings.
- Deploy the `client` as a static Vite site. Set `VITE_API_URL` to the public origin of your Express API (for example `https://your-api.example.com`) before building. For local development, leave it blank; Vite proxies `/api` to `localhost:8080`.
- Apply the SQL migration and seed SQL to the Supabase project before starting the app.
- Email lookup is a demo convenience, **not authentication**. Before public production use, implement Supabase Auth and verify ownership of bookings. Keep RLS enabled and never expose the service-role key to the client.
- Inventory currently tracks capacity per event/session, not individual seat numbers or table-specific slots.

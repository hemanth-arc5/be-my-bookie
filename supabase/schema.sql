-- =====================================================================
-- Be My Bookie — Supabase schema
-- Run this whole file once in: Supabase Dashboard -> SQL Editor -> New query
-- =====================================================================

-- 1) Experiences: the server-side source of truth for prices ----------
create table if not exists public.experiences (
  id         int primary key,
  title      text not null,
  category   text not null,
  kind       text not null check (kind in ('Event','Movie','Dining')),
  city       text not null,
  venue      text not null,
  show_date  text not null,          -- demo data uses labels like 'Sat, 29 Nov' / 'Today'
  show_time  text not null,
  price_inr  int  not null check (price_inr >= 0)
);

insert into public.experiences (id,title,category,kind,city,venue,show_date,show_time,price_inr) values
 (1,'Afterglow Sessions','Live Music','Event','Chennai','The Moon Room','Sat, 29 Nov','8:00 PM',799),
 (2,'The Last Monsoon','Movies','Movie','Chennai','PVR Luxe, Velachery','Today','7:30 PM',240),
 (3,'Little Kyoto','Dining','Dining','Chennai','Alwarpet, Chennai','Today','7:00 PM',599),
 (4,'Neon Garden','Nightlife','Event','Chennai','Skyline Social, ECR','Sat, 29 Nov','9:00 PM',999),
 (5,'Indie by the Bay','Live Music','Event','Chennai','Bay Stage, Besant Nagar','Sun, 30 Nov','6:30 PM',499),
 (6,'Midnight in Paris','Movies','Movie','Chennai','INOX, Royapettah','Today','9:45 PM',320),
 (7,'The Sunday Table','Dining','Dining','Chennai','The Courtyard, Adyar','Sun, 30 Nov','12:30 PM',899),
 (8,'Vinyl & Velvet','Nightlife','Event','Chennai','Needle Drop, Teynampet','Sat, 29 Nov','8:30 PM',699),
 (9,'Paper Planets','Events','Event','Chennai','The Workshop, T. Nagar','Sun, 30 Nov','11:00 AM',350)
on conflict (id) do nothing;

-- 2) Bookings: one row per checkout attempt / ticket -------------------
create table if not exists public.bookings (
  id                   uuid primary key default gen_random_uuid(),
  confirmation_id      text not null unique
                         default ('BM-' || upper(substr(md5(gen_random_uuid()::text), 1, 8))),
  user_id              uuid not null references auth.users(id) on delete cascade,
  experience_id        int  not null references public.experiences(id),
  -- snapshot of the listing at booking time, so the ticket never changes later
  kind                 text not null,
  title                text not null,
  category             text not null,
  venue                text not null,
  booking_date         text not null,
  booking_time         text not null,
  tier                 text,
  quantity             int  not null check (quantity between 1 and 8),
  seats                text[] not null default '{}',
  holder_name          text not null,
  holder_email         text not null,
  -- money (paise = 1/100 rupee, what Razorpay uses)
  amount_paise         int  not null check (amount_paise > 0),
  currency             text not null default 'INR',
  -- lifecycle
  status               text not null default 'pending'
                         check (status in ('pending','confirmed','expired','cancelled','refund_due')),
  payment_status       text not null default 'unpaid' check (payment_status in ('unpaid','paid')),
  razorpay_order_id    text unique,
  razorpay_payment_id  text unique,
  expires_at           timestamptz not null default (now() + interval '10 minutes'),
  paid_at              timestamptz,
  created_at           timestamptz not null default now()
);
create index if not exists bookings_user_created_idx on public.bookings (user_id, created_at desc);

-- 3) Seat holds: the UNIQUE constraint is what prevents double-booking --
create table if not exists public.booking_seats (
  booking_id    uuid not null references public.bookings(id) on delete cascade,
  experience_id int  not null,
  show_date     text not null,
  show_time     text not null,
  seat          text not null,
  primary key (booking_id, seat),
  unique (experience_id, show_date, show_time, seat)
);

-- 4) Row Level Security -------------------------------------------------
alter table public.experiences   enable row level security;
alter table public.bookings      enable row level security;
alter table public.booking_seats enable row level security;

drop policy if exists "experiences are public" on public.experiences;
create policy "experiences are public" on public.experiences for select using (true);

drop policy if exists "users read own bookings" on public.bookings;
create policy "users read own bookings" on public.bookings
  for select to authenticated using (user_id = (select auth.uid()));

-- No insert/update/delete policies on purpose: the browser can never write
-- bookings or mark them paid. Only the Edge Functions (service role) can.
revoke insert, update, delete on public.bookings      from anon, authenticated;
revoke insert, update, delete on public.booking_seats from anon, authenticated;
revoke all on public.booking_seats from anon, authenticated;

-- 5) Helper functions ---------------------------------------------------

-- 'Today' -> real date in IST so tickets and seat locks use actual dates
create or replace function public.resolve_show_date(p text) returns text
language sql stable as $$
  select case when p = 'Today'
              then to_char(now() at time zone 'Asia/Kolkata', 'Dy, FMDD Mon')
              else p end
$$;

-- Public seat map: which seats are taken for a show (no personal data).
-- Your own unpaid hold is NOT reported as taken, so you can retry your seats.
create or replace function public.booked_seats(p_experience int, p_date text, p_time text)
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(s.seat), '{}')
  from booking_seats s
  join bookings b on b.id = s.booking_id
  where s.experience_id = p_experience
    and s.show_date = resolve_show_date(p_date)
    and s.show_time = p_time
    and ( b.status = 'confirmed'
          or (b.status = 'pending' and b.expires_at > now()
              and b.user_id is distinct from auth.uid()) )
$$;
grant execute on function public.booked_seats(int, text, text) to anon, authenticated;

-- Frees seats of expired / cancelled bookings and the caller's own unpaid holds
create or replace function public.release_holds(p_user uuid, p_experience int)
returns void language plpgsql security definer set search_path = public as $$
begin
  update bookings set status = 'expired'
   where status = 'pending' and expires_at < now();
  update bookings set status = 'cancelled'
   where status = 'pending' and user_id = p_user and experience_id = p_experience;
  delete from booking_seats
   where booking_id in (select id from bookings
                         where status in ('expired','cancelled','refund_due'));
end $$;
revoke all on function public.release_holds(uuid, int) from public, anon, authenticated;
grant execute on function public.release_holds(uuid, int) to service_role;

-- Atomic + idempotent "payment succeeded" transition. Called by BOTH
-- verify-payment (browser path) and the webhook (safety net); whichever
-- arrives second is a harmless no-op.
create or replace function public.mark_booking_paid(
  p_order_id text, p_payment_id text, p_amount int default null)
returns public.bookings language plpgsql security definer set search_path = public as $$
declare b public.bookings;
begin
  select * into b from bookings where razorpay_order_id = p_order_id for update;
  if not found then raise exception 'booking_not_found'; end if;
  if p_amount is not null and p_amount <> b.amount_paise then
    raise exception 'amount_mismatch';
  end if;
  if b.payment_status = 'paid' then return b; end if;

  if b.status = 'pending' then
    update bookings
       set status = 'confirmed', payment_status = 'paid',
           razorpay_payment_id = p_payment_id, paid_at = now()
     where id = b.id returning * into b;
  else
    -- money arrived but the hold was already released: flag for a manual refund
    update bookings
       set status = 'refund_due', payment_status = 'paid',
           razorpay_payment_id = p_payment_id, paid_at = now()
     where id = b.id returning * into b;
    delete from booking_seats where booking_id = b.id;
  end if;
  return b;
end $$;
revoke all on function public.mark_booking_paid(text, text, int) from public, anon, authenticated;
grant execute on function public.mark_booking_paid(text, text, int) to service_role;

revoke all on function public.resolve_show_date(text) from public;
grant execute on function public.resolve_show_date(text) to anon, authenticated, service_role;

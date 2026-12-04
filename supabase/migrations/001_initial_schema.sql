-- Be My Bookie: Supabase PostgreSQL schema
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text not null check (category in ('Movies','Events','Dining')),
  date date not null,
  time text not null,
  location text not null,
  city text not null,
  price integer not null check (price >= 0),
  capacity integer not null check (capacity >= 0),
  booked_count integer not null default 0 check (booked_count >= 0 and booked_count <= capacity),
  description text not null default '',
  image text not null default '',
  tag text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists events_city_category_date_idx on public.events(city, category, date);

create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  event_id uuid not null references public.events(id),
  quantity integer not null check (quantity > 0),
  total_amount integer not null check (total_amount >= 0),
  payment_status text not null default 'PAY_AT_VENUE',
  status text not null default 'CONFIRMED' check (status in ('CONFIRMED','CANCELLED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists bookings_user_created_idx on public.bookings(user_id, created_at desc);

-- RLS is enabled. The Express API uses the service-role key, which bypasses RLS.
-- Never put the service-role key in the browser.
alter table public.profiles enable row level security;
alter table public.events enable row level security;
alter table public.bookings enable row level security;

-- Atomic booking: row lock + capacity validation prevents overbooking.
create or replace function public.create_booking(p_event_id uuid, p_name text, p_email text, p_quantity integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_event public.events%rowtype; v_user public.profiles%rowtype; v_booking public.bookings%rowtype;
begin
  if p_quantity < 1 or p_quantity > 12 then raise exception 'INVALID_QUANTITY'; end if;
  select * into v_event from public.events where id = p_event_id for update;
  if not found then raise exception 'EVENT_NOT_FOUND'; end if;
  if v_event.capacity - v_event.booked_count < p_quantity then raise exception 'NOT_ENOUGH_CAPACITY'; end if;
  insert into public.profiles(name,email) values (trim(p_name),lower(trim(p_email)))
    on conflict (email) do update set name = excluded.name returning * into v_user;
  update public.events set booked_count = booked_count + p_quantity where id = p_event_id;
  insert into public.bookings(user_id,event_id,quantity,total_amount)
    values(v_user.id,p_event_id,p_quantity,v_event.price*p_quantity) returning * into v_booking;
  return jsonb_build_object('id',v_booking.id,'userId',v_user.id,'eventId',v_event.id,'quantity',v_booking.quantity,
    'totalAmount',v_booking.total_amount,'paymentStatus',v_booking.payment_status,'status',v_booking.status,
    'createdAt',v_booking.created_at,'user',jsonb_build_object('name',v_user.name,'email',v_user.email),
    'event',to_jsonb(v_event));
end; $$;

create or replace function public.cancel_booking(p_booking_id uuid, p_email text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_booking public.bookings%rowtype; v_user public.profiles%rowtype;
begin
  select * into v_booking from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'BOOKING_NOT_FOUND'; end if;
  select * into v_user from public.profiles where id = v_booking.user_id;
  if lower(v_user.email) <> lower(trim(p_email)) then raise exception 'BOOKING_NOT_FOUND'; end if;
  if v_booking.status = 'CANCELLED' then raise exception 'ALREADY_CANCELLED'; end if;
  update public.bookings set status = 'CANCELLED', updated_at = now() where id = p_booking_id;
  update public.events set booked_count = greatest(0, booked_count - v_booking.quantity) where id = v_booking.event_id;
  return jsonb_build_object('id',p_booking_id,'status','CANCELLED');
end; $$;

-- Public read access to catalogue only. Writes happen through trusted API RPCs.
drop policy if exists "Public can read events" on public.events;
create policy "Public can read events" on public.events for select to anon, authenticated using (true);

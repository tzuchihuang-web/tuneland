-- Tuneland: run this once in Supabase > SQL Editor.
-- Players sign in anonymously (no email or password). Each player can only change their own rows;
-- anyone can read a shared coaster.

create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  data jsonb not null default '{}'::jsonb check (octet_length(data::text) < 200000),
  updated_at timestamptz not null default now()
);

create table if not exists public.coasters (
  id text primary key default substr(md5(random()::text || clock_timestamp()::text), 1, 10),
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  song jsonb not null check (octet_length(song::text) < 30000),
  author text not null default '' check (char_length(author) <= 24),
  title text not null default '' check (char_length(title) <= 40),
  rides integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists coasters_owner_idx on public.coasters (owner);

alter table public.profiles enable row level security;
alter table public.coasters enable row level security;

drop policy if exists "read own profile" on public.profiles;
drop policy if exists "add own profile" on public.profiles;
drop policy if exists "change own profile" on public.profiles;
create policy "read own profile" on public.profiles for select to authenticated using ((select auth.uid()) = id);
create policy "add own profile" on public.profiles for insert to authenticated with check ((select auth.uid()) = id);
create policy "change own profile" on public.profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

drop policy if exists "anyone reads shared coasters" on public.coasters;
drop policy if exists "share own coaster" on public.coasters;
drop policy if exists "remove own coaster" on public.coasters;
create policy "anyone reads shared coasters" on public.coasters for select to anon, authenticated using (true);
create policy "share own coaster" on public.coasters for insert to authenticated with check ((select auth.uid()) = owner and rides = 0);
create policy "remove own coaster" on public.coasters for delete to authenticated using ((select auth.uid()) = owner);

-- At most 100 shared coasters per player.
create or replace function public.limit_shares() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.coasters where owner = new.owner) >= 100 then
    raise exception 'Share limit reached';
  end if;
  return new;
end $$;
drop trigger if exists limit_shares on public.coasters;
create trigger limit_shares before insert on public.coasters for each row execute function public.limit_shares();

-- Count a ride on a shared coaster (rides by its owner are not counted).
create or replace function public.count_ride(coaster_id text) returns integer
language sql security definer set search_path = public as $$
  update public.coasters set rides = rides + 1
  where id = coaster_id and owner is distinct from auth.uid()
  returning rides;
$$;
revoke all on function public.count_ride(text) from public;
grant execute on function public.count_ride(text) to anon, authenticated;

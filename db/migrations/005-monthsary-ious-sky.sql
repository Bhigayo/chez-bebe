-- Monthsary, IOUs and Same Sky.
-- Run once in Supabase → SQL Editor, after 004-passport.sql. Safe to run again.

begin;

/* ---------- Monthsary: three questions on the 1st of every month, answered in secret ---------- */
-- Your answers stay sealed until you've both answered that month. Even the database won't show them early.
create table if not exists public.monthsary_answers (
  by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  month int not null check (month between 1 and 1200),
  answers jsonb not null check (jsonb_typeof(answers) = 'array' and jsonb_array_length(answers) = 3 and length(answers::text) < 6000),
  created_at timestamptz not null default now(),
  primary key (by, month)
);
-- Only says "something changed", so the other phone updates without the answers being sent
create table if not exists public.monthsary_pulse (
  id int primary key default 1 check (id = 1),
  at timestamptz not null default now()
);
insert into public.monthsary_pulse (id) values (1) on conflict do nothing;

alter table public.monthsary_answers enable row level security;
alter table public.monthsary_pulse enable row level security;

create or replace function public.monthsary_both(p_month int) returns boolean
language sql stable security definer set search_path = public as $$
  select (select count(*) from monthsary_answers a join members m on m.user_id = a."by" where a.month = p_month) >= 2
$$;

drop policy if exists "own or both" on public.monthsary_answers;
drop policy if exists "answer" on public.monthsary_answers;
create policy "own or both" on public.monthsary_answers for select to authenticated using (public.is_member() and (by = auth.uid() or public.monthsary_both(month)));
-- Sent is sent: no editing, no deleting
create policy "answer" on public.monthsary_answers for insert to authenticated with check (by = auth.uid() and public.is_member());
revoke all on public.monthsary_answers from anon, authenticated;
grant select on public.monthsary_answers to authenticated;
grant insert (month, answers) on public.monthsary_answers to authenticated;

drop policy if exists "read" on public.monthsary_pulse;
create policy "read" on public.monthsary_pulse for select to authenticated using (public.is_member());
revoke all on public.monthsary_pulse from anon, authenticated;
grant select on public.monthsary_pulse to authenticated;

create or replace function public.monthsary_pulse_bump() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update monthsary_pulse set at = now() where id = 1;
  return null;
end $$;
drop trigger if exists pulse on public.monthsary_answers;
create trigger pulse after insert on public.monthsary_answers for each statement execute function public.monthsary_pulse_bump();

-- Who has answered which month: never what they said
create or replace function public.monthsary_status() returns table (who text, month int, at timestamptz)
language sql stable security definer set search_path = public as $$
  select m.who, a.month, a.created_at from monthsary_answers a join members m on m.user_id = a."by" where public.is_member()
$$;

revoke all on function public.monthsary_both(int), public.monthsary_status() from public, anon;
grant execute on function public.monthsary_both(int), public.monthsary_status() to authenticated;

/* ---------- IOUs: lost bets, dares and "you owe me", paid off when you finally meet ---------- */
create table if not exists public.ious (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  owed_by text not null check (owed_by in ('her', 'him')),
  what text not null check (length(what) between 1 and 200),
  why text check (length(why) <= 200),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'paid')),
  answered_at timestamptz,
  paid_at timestamptz
);
alter table public.ious enable row level security;

drop policy if exists "read" on public.ious;
drop policy if exists "add" on public.ious;
drop policy if exists "change" on public.ious;
drop policy if exists "remove" on public.ious;
create policy "read" on public.ious for select to authenticated using (public.is_member());
create policy "add" on public.ious for insert to authenticated with check (public.is_member() and by = auth.uid() and status = 'pending');
create policy "change" on public.ious for update to authenticated using (public.is_member()) with check (public.is_member());
-- Take one back while it's still waiting, or once it's been declined
create policy "remove" on public.ious for delete to authenticated using (public.is_member() and by = auth.uid() and status in ('pending', 'declined'));
revoke all on public.ious from anon;

-- The rules of an IOU, enforced here so neither phone can cheat:
-- the other one accepts or declines it; only the one who's owed can mark it paid; a paid IOU stays paid.
create or replace function public.ious_fair() returns trigger
language plpgsql set search_path = public as $$
declare
  me text := (select who from members where user_id = auth.uid());
begin
  new."by" := old."by";
  new.created_at := old.created_at;
  if auth.uid() is null then
    return new; -- the server itself
  end if;
  if (new.what, new.why, new.owed_by) is distinct from (old.what, old.why, old.owed_by) and (auth.uid() <> old."by" or old.status <> 'pending') then
    raise exception 'NOT_YOURS';
  end if;
  if new.status is distinct from old.status then
    if old.status = 'pending' and new.status in ('accepted', 'declined') then
      if auth.uid() = old."by" then
        raise exception 'NOT_YOURS';
      end if;
      new.answered_at := now();
    elsif old.status = 'accepted' and new.status = 'paid' then
      if me is null or me = old.owed_by then
        raise exception 'NOT_YOURS'; -- the one who's owed says when it's paid
      end if;
      new.paid_at := now();
    else
      raise exception 'IOU_CLOSED';
    end if;
  else
    new.answered_at := old.answered_at;
    new.paid_at := old.paid_at;
  end if;
  return new;
end $$;
drop trigger if exists fair_play on public.ious;
create trigger fair_play before update on public.ious for each row execute function public.ious_fair();

/* ---------- Same Sky: "thinking of you", one tap ---------- */
create table if not exists public.thoughts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  by uuid not null default auth.uid() references auth.users (id) on delete cascade
);
alter table public.thoughts enable row level security;
drop policy if exists "read" on public.thoughts;
drop policy if exists "add" on public.thoughts;
create policy "read" on public.thoughts for select to authenticated using (public.is_member());
create policy "add" on public.thoughts for insert to authenticated with check (public.is_member() and by = auth.uid());
revoke all on public.thoughts from anon;
revoke update, delete on public.thoughts from authenticated;
-- (Your city for Same Sky is kept in settings, as sky:him and sky:her. Nothing to set up for it.)

do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    -- Never the monthsary answers themselves
    foreach t in array array['monthsary_pulse', 'ious', 'thoughts'] loop
      begin
        execute format('alter publication supabase_realtime add table public.%I', t);
      exception when duplicate_object then
        null;
      end;
    end loop;
  end if;
end $$;

commit;

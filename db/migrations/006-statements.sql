-- Statements: a formal filing in the Court. Appeals, exhibits admitted, a statement, and one request the other rules on.
-- Run once in Supabase → SQL Editor, after 005-monthsary-ious-sky.sql. Safe to run again.

begin;

create table if not exists public.statements (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (length(title) between 1 and 120),
  re text check (length(re) <= 160),
  appeals jsonb not null default '[]' check (jsonb_typeof(appeals) = 'array' and length(appeals::text) < 8000),
  admissions jsonb not null default '[]' check (jsonb_typeof(admissions) = 'array' and length(admissions::text) < 4000),
  body text check (length(body) <= 12000),
  request text check (length(request) <= 300),
  filed_at timestamptz,
  ruling text check (ruling in ('granted', 'denied')),
  remark text check (length(remark) <= 300),
  ruled_at timestamptz
);
-- Only says "something changed", so the other phone updates without drafts being sent
create table if not exists public.statements_pulse (
  id int primary key default 1 check (id = 1),
  at timestamptz not null default now()
);
insert into public.statements_pulse (id) values (1) on conflict do nothing;

alter table public.statements enable row level security;
alter table public.statements_pulse enable row level security;

drop policy if exists "filed or yours" on public.statements;
drop policy if exists "write" on public.statements;
drop policy if exists "change" on public.statements;
drop policy if exists "remove draft" on public.statements;
-- A draft is yours alone until you file it
create policy "filed or yours" on public.statements for select to authenticated using (public.is_member() and (filed_at is not null or by = auth.uid()));
create policy "write" on public.statements for insert to authenticated with check (public.is_member() and by = auth.uid() and ruling is null);
create policy "change" on public.statements for update to authenticated using (public.is_member() and (filed_at is not null or by = auth.uid())) with check (public.is_member());
create policy "remove draft" on public.statements for delete to authenticated using (by = auth.uid() and filed_at is null);
revoke all on public.statements from anon;

drop policy if exists "read" on public.statements_pulse;
create policy "read" on public.statements_pulse for select to authenticated using (public.is_member());
revoke all on public.statements_pulse from anon, authenticated;
grant select on public.statements_pulse to authenticated;

-- The rules, enforced here: you write and file your own (and can't change it once filed); the other one rules, once.
create or replace function public.statements_fair() returns trigger
language plpgsql set search_path = public as $$
begin
  new."by" := old."by";
  new.created_at := old.created_at;
  if auth.uid() is null then
    return new; -- the server itself
  end if;
  if (new.title, new.re, new.appeals, new.admissions, new.body, new.request) is distinct from (old.title, old.re, old.appeals, old.admissions, old.body, old.request)
     and (auth.uid() <> old."by" or old.filed_at is not null) then
    raise exception 'NOT_YOURS';
  end if;
  if new.filed_at is distinct from old.filed_at then
    if auth.uid() <> old."by" or old.filed_at is not null then
      raise exception 'NOT_YOURS';
    end if;
    new.filed_at := now();
  end if;
  if (new.ruling, new.remark) is distinct from (old.ruling, old.remark) then
    if old.ruling is not null then
      raise exception 'ALREADY_RULED';
    end if;
    if auth.uid() = old."by" or old.filed_at is null or new.ruling is null then
      raise exception 'NOT_YOURS';
    end if;
    new.ruled_at := now();
  else
    new.ruled_at := old.ruled_at;
  end if;
  return new;
end $$;
drop trigger if exists fair_play on public.statements;
create trigger fair_play before update on public.statements for each row execute function public.statements_fair();

create or replace function public.statements_pulse_bump() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update statements_pulse set at = now() where id = 1;
  return null;
end $$;
drop trigger if exists pulse on public.statements;
create trigger pulse after insert or update or delete on public.statements for each statement execute function public.statements_pulse_bump();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.statements_pulse;
    exception when duplicate_object then
      null;
    end;
  end if;
end $$;

commit;

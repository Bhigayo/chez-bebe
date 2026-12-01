-- Chez Bébé: the database. Run once in Supabase → SQL Editor. Safe to run again.
-- Only the two of you can read or write anything. Everyone else, including signed-in strangers, gets nothing.

begin;

/* ---------- The two of you ---------- */
create table if not exists public.members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  who text not null unique check (who in ('her', 'him')),
  name text not null,
  title text not null,
  accepted_at timestamptz
);
alter table public.members enable row level security;

create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where user_id = auth.uid())
$$;

drop policy if exists "members see each other" on public.members;
create policy "members see each other" on public.members for select to authenticated using (public.is_member());

-- Her keys: marks the moment she first walked in
create or replace function public.accept_keys() returns void
language sql security definer set search_path = public as $$
  update members set accepted_at = coalesce(accepted_at, now()) where user_id = auth.uid()
$$;

/* ---------- Everything you make together ---------- */
create table if not exists public.checkins (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  mood text not null check (mood in ('sun', 'cloud', 'rain')),
  line text,
  note text,
  audio text
);

create table if not exists public.greetings (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  text text not null,
  reply text,
  replied_at timestamptz
);

create table if not exists public.cases (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null,
  charge text not null,
  defence text,
  defended_at timestamptz,
  verdict text check (verdict in ('guilty', 'pardoned', 'dismissed')),
  sentence text,
  ruled_at timestamptz
);

create table if not exists public.decrees (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  text text not null,
  done_at timestamptz
);

create table if not exists public.pins (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null,
  place text,
  kind text not null default 'castle' check (kind in ('castle', 'house', 'place', 'dream')),
  image text,
  link text,
  note text
);

create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null,
  for_who text not null check (for_who in ('her', 'him')),
  target int not null check (target > 0),
  pin_id uuid references public.pins (id) on delete set null
);

create table if not exists public.duels (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day date not null,
  seconds int not null check (seconds > 0),
  mistakes int not null default 0 check (mistakes >= 0),
  unique (day, by) -- one go each, per day
);

create table if not exists public.lore (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('quote', 'moment', 'photo', 'voice')),
  text text,
  said_by text check (said_by in ('her', 'him')),
  image text,
  audio text,
  trim_start real,
  trim_end real,
  peaks jsonb,
  happened_on date
);

create table if not exists public.dates (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  title text not null,
  note text,
  kind text not null default 'yearly' check (kind in ('yearly', 'anniversary', 'once'))
);

create table if not exists public.here (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  by uuid not null default auth.uid() references auth.users (id) on delete cascade
);

create table if not exists public.saved_notes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  text text not null
);

create table if not exists public.settings (
  key text primary key,
  value text
);

-- Phones that get notifications. Only the server reads other people's.
create table if not exists public.push_subs (
  endpoint text primary key,
  created_at timestamptz not null default now(),
  by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  keys jsonb not null
);

/* ---------- Who can do what ---------- */
do $$
declare t text;
begin
  foreach t in array array['checkins', 'greetings', 'cases', 'decrees', 'pins', 'goals', 'duels', 'lore', 'dates', 'here', 'saved_notes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "read" on public.%I', t);
    execute format('drop policy if exists "add" on public.%I', t);
    execute format('drop policy if exists "change" on public.%I', t);
    execute format('drop policy if exists "remove" on public.%I', t);
    execute format('create policy "read" on public.%I for select to authenticated using (public.is_member())', t);
    execute format('create policy "add" on public.%I for insert to authenticated with check (public.is_member() and by = auth.uid())', t);
    execute format('create policy "change" on public.%I for update to authenticated using (public.is_member()) with check (public.is_member())', t);
    -- You can only delete what you made
    execute format('create policy "remove" on public.%I for delete to authenticated using (public.is_member() and by = auth.uid())', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

alter table public.settings enable row level security;
drop policy if exists "read" on public.settings;
drop policy if exists "write" on public.settings;
create policy "read" on public.settings for select to authenticated using (public.is_member());
create policy "write" on public.settings for all to authenticated using (public.is_member()) with check (public.is_member());
revoke all on public.settings, public.members from anon;

alter table public.push_subs enable row level security;
drop policy if exists "own" on public.push_subs;
create policy "own" on public.push_subs for all to authenticated using (by = auth.uid()) with check (by = auth.uid() and public.is_member());
revoke all on public.push_subs from anon;

-- Fair play, enforced here so neither phone can cheat:
-- nobody rewrites who made something or when; you reply to their good morning, not your own;
-- the accused writes the defence, the accuser gives the verdict; decrees are carried out by the other one.
create or replace function public.fair_play() returns trigger
language plpgsql set search_path = public as $$
begin
  new."by" := old."by";
  new.created_at := old.created_at;
  if auth.uid() is null then
    return new; -- the server itself
  end if;
  -- (each table's checks sit in their own block: the others don't have those columns)
  if tg_table_name = 'greetings' then
    if new.reply is distinct from old.reply and auth.uid() = old."by" then
      raise exception 'NOT_YOURS';
    end if;
  elsif tg_table_name = 'cases' then
    if new.defence is distinct from old.defence and auth.uid() = old."by" then
      raise exception 'NOT_YOURS';
    end if;
    if (new.verdict is distinct from old.verdict or new.sentence is distinct from old.sentence) and auth.uid() <> old."by" then
      raise exception 'NOT_YOURS';
    end if;
    if old.verdict is not null and new.verdict is distinct from old.verdict then
      raise exception 'ALREADY_RULED';
    end if;
  elsif tg_table_name = 'decrees' then
    if new.done_at is distinct from old.done_at and auth.uid() = old."by" then
      raise exception 'NOT_YOURS';
    end if;
  elsif auth.uid() <> old."by" then
    raise exception 'NOT_YOURS'; -- everything else, only the one who made it can edit
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['checkins', 'greetings', 'cases', 'decrees', 'pins', 'goals', 'duels', 'lore', 'dates', 'here', 'saved_notes'] loop
    execute format('drop trigger if exists fair_play on public.%I', t);
    execute format('create trigger fair_play before update on public.%I for each row execute function public.fair_play()', t);
  end loop;
end $$;

revoke all on function public.is_member(), public.accept_keys() from public, anon;
grant execute on function public.is_member(), public.accept_keys() to authenticated;

/* ---------- Supabase extras (skipped when testing) ---------- */
do $$
begin
  -- Private storage for photos and voice notes
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public) values ('chez', 'chez', false) on conflict (id) do nothing;
    drop policy if exists "chez read" on storage.objects;
    drop policy if exists "chez add" on storage.objects;
    drop policy if exists "chez remove" on storage.objects;
    create policy "chez read" on storage.objects for select to authenticated using (bucket_id = 'chez' and public.is_member());
    create policy "chez add" on storage.objects for insert to authenticated with check (bucket_id = 'chez' and public.is_member());
    create policy "chez remove" on storage.objects for delete to authenticated using (bucket_id = 'chez' and public.is_member() and owner = auth.uid());
  end if;
  -- Live updates, so things appear on the other phone straight away
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.checkins, public.greetings, public.cases, public.decrees, public.pins, public.goals, public.duels, public.lore, public.dates, public.here, public.saved_notes, public.settings, public.members;
    exception when duplicate_object then
      null; -- already added
    end;
  end if;
end $$;

/* ---------- The Vault: letters that stay sealed until their moment ---------- */
-- The words, photos and voice notes in a letter can't be read by the other one before it opens,
-- not even by asking the database directly. Only the envelope (who, what for, when) is visible.

create table if not exists public.vault_letters (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null,                 -- what's written on the envelope
  seal text not null check (seal in ('date', 'when', 'meeting', 'wedding')),
  open_on date,                        -- for 'date' seals
  body text,
  image text,
  audio text,
  peaks jsonb,
  opened_at timestamptz,               -- when the other one opened it
  check (seal <> 'date' or open_on is not null)
);

-- "Turn your key": the first meeting and the wedding letters open only when you both turn yours, the same day
create table if not exists public.vault_keys (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  occasion text not null check (occasion in ('meeting', 'wedding')),
  turned_at timestamptz not null default now(),
  primary key (user_id, occasion)
);
create table if not exists public.vault_unlocks (
  occasion text primary key check (occasion in ('meeting', 'wedding')),
  unlocked_at timestamptz not null default now()
);
-- A tiny table that only says "something in the Vault changed", so the other phone updates
-- without the letters themselves ever being sent over the live connection
create table if not exists public.vault_pulse (
  id int primary key default 1 check (id = 1),
  at timestamptz not null default now()
);
insert into public.vault_pulse (id) values (1) on conflict do nothing;

alter table public.vault_letters enable row level security;
alter table public.vault_keys enable row level security;
alter table public.vault_unlocks enable row level security;
alter table public.vault_pulse enable row level security;

drop policy if exists "envelopes" on public.vault_letters;
drop policy if exists "write" on public.vault_letters;
drop policy if exists "edit before opened" on public.vault_letters;
drop policy if exists "remove before opened" on public.vault_letters;
create policy "envelopes" on public.vault_letters for select to authenticated using (public.is_member());
create policy "write" on public.vault_letters for insert to authenticated with check (public.is_member() and by = auth.uid());
create policy "edit before opened" on public.vault_letters for update to authenticated using (by = auth.uid() and opened_at is null) with check (by = auth.uid() and opened_at is null);
create policy "remove before opened" on public.vault_letters for delete to authenticated using (by = auth.uid() and opened_at is null);

-- Only the envelope can be read directly; the contents come through open_letter()
revoke all on public.vault_letters from anon, authenticated;
grant select (id, created_at, by, title, seal, open_on, opened_at) on public.vault_letters to authenticated;
grant insert (title, seal, open_on, body, image, audio, peaks) on public.vault_letters to authenticated;
grant update (title, seal, open_on, body, image, audio, peaks) on public.vault_letters to authenticated;
grant delete on public.vault_letters to authenticated;

drop policy if exists "read" on public.vault_keys;
drop policy if exists "read" on public.vault_unlocks;
drop policy if exists "read" on public.vault_pulse;
create policy "read" on public.vault_keys for select to authenticated using (public.is_member());
create policy "read" on public.vault_unlocks for select to authenticated using (public.is_member());
create policy "read" on public.vault_pulse for select to authenticated using (public.is_member());
revoke all on public.vault_keys, public.vault_unlocks, public.vault_pulse from anon, authenticated;
grant select on public.vault_keys, public.vault_unlocks, public.vault_pulse to authenticated;

create or replace function public.vault_pulse_bump() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update vault_pulse set at = now() where id = 1;
  return null;
end $$;
drop trigger if exists pulse on public.vault_letters;
create trigger pulse after insert or update or delete on public.vault_letters for each statement execute function public.vault_pulse_bump();

/** Is this letter's moment here? */
create or replace function public.letter_ready(p_seal text, p_open_on date) returns boolean
language sql stable security definer set search_path = public as $$
  select case p_seal
    when 'when' then true
    when 'date' then p_open_on <= (now() at time zone 'Europe/London')::date
    else exists (select 1 from vault_unlocks where occasion = p_seal)
  end
$$;

-- Opens a letter: the writer can always read their own; the other one only when its moment has come.
-- Opening marks it as opened, which lets the writer know.
create or replace function public.open_letter(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v vault_letters;
begin
  if not is_member() then
    raise exception 'NOT_MEMBER';
  end if;
  select * into v from vault_letters where id = p_id;
  if not found then
    raise exception 'NOT_FOUND';
  end if;
  if v."by" <> auth.uid() then
    if not letter_ready(v.seal, v.open_on) then
      raise exception 'STILL_SEALED';
    end if;
    if v.opened_at is null then
      update vault_letters set opened_at = now() where id = p_id returning * into v;
    end if;
  end if;
  return jsonb_build_object('id', v.id, 'body', v.body, 'image', v.image, 'audio', v.audio, 'peaks', v.peaks, 'opened_at', v.opened_at);
end $$;

-- Turn your key. When you've both turned yours within the same 24 hours, those letters open, for good.
create or replace function public.turn_key(p_occasion text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not is_member() then
    raise exception 'NOT_MEMBER';
  end if;
  if p_occasion not in ('meeting', 'wedding') then
    raise exception 'BAD_OCCASION';
  end if;
  insert into vault_keys (user_id, occasion, turned_at) values (auth.uid(), p_occasion, now())
  on conflict (user_id, occasion) do update set turned_at = now();
  if (select count(*) from vault_keys k join members m on m.user_id = k.user_id
      where k.occasion = p_occasion and k.turned_at > now() - interval '24 hours') >= 2 then
    insert into vault_unlocks (occasion) values (p_occasion) on conflict do nothing;
  end if;
  update vault_pulse set at = now() where id = 1;
  return exists (select 1 from vault_unlocks where occasion = p_occasion);
end $$;

revoke all on function public.letter_ready(text, date), public.open_letter(uuid), public.turn_key(text) from public, anon;
grant execute on function public.letter_ready(text, date), public.open_letter(uuid), public.turn_key(text) to authenticated;

do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    -- Never the letters themselves: only the pulse, the keys and the unlocks
    foreach t in array array['vault_pulse', 'vault_keys', 'vault_unlocks'] loop
      begin
        execute format('alter publication supabase_realtime add table public.%I', t);
      exception when duplicate_object then
        null;
      end;
    end loop;
  end if;
end $$;

/* ---------- The Vault, made by hand: envelope fronts, paper, tear-off tabs, little cards ---------- */
alter table public.vault_letters add column if not exists envelope jsonb;       -- the style picked for the front (visible)
alter table public.vault_letters add column if not exists envelope_photo text;  -- or a photo of a hand-drawn front (visible)
alter table public.vault_letters add column if not exists paper text;           -- lined, cream or kraft (sealed)
alter table public.vault_letters add column if not exists tabs jsonb;           -- "take what you need": [{label, note}] (sealed)
alter table public.vault_letters add column if not exists cards jsonb;          -- little cards tucked in: ["…"] (sealed)
alter table public.vault_letters add column if not exists torn jsonb not null default '[]'; -- which tabs she's torn off

-- "Open now!": ready straight away, no "is this the moment?"
alter table public.vault_letters drop constraint if exists vault_letters_seal_check;
alter table public.vault_letters add constraint vault_letters_seal_check check (seal in ('date', 'when', 'meeting', 'wedding', 'now'));
alter table public.vault_letters drop constraint if exists vault_letters_paper_check;
alter table public.vault_letters add constraint vault_letters_paper_check check (paper is null or paper in ('lined', 'cream', 'kraft'));

grant select (envelope, envelope_photo) on public.vault_letters to authenticated;
grant insert (envelope, envelope_photo, paper, tabs, cards) on public.vault_letters to authenticated;
grant update (envelope, envelope_photo, paper, tabs, cards) on public.vault_letters to authenticated;

create or replace function public.letter_ready(p_seal text, p_open_on date) returns boolean
language sql stable security definer set search_path = public as $$
  select case p_seal
    when 'when' then true
    when 'now' then true
    when 'date' then p_open_on <= (now() at time zone 'Europe/London')::date
    else exists (select 1 from vault_unlocks where occasion = p_seal)
  end
$$;

create or replace function public.open_letter(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v vault_letters;
begin
  if not is_member() then
    raise exception 'NOT_MEMBER';
  end if;
  select * into v from vault_letters where id = p_id;
  if not found then
    raise exception 'NOT_FOUND';
  end if;
  if v."by" <> auth.uid() then
    if not letter_ready(v.seal, v.open_on) then
      raise exception 'STILL_SEALED';
    end if;
    if v.opened_at is null then
      update vault_letters set opened_at = now() where id = p_id returning * into v;
    end if;
  end if;
  return jsonb_build_object('id', v.id, 'body', v.body, 'image', v.image, 'audio', v.audio, 'peaks', v.peaks, 'opened_at', v.opened_at,
    'paper', v.paper, 'tabs', v.tabs, 'cards', v.cards, 'torn', v.torn);
end $$;

-- Tear off one "take what you need" tab. Only the one it was written for, only once it's open, each tab once.
create or replace function public.tear_tab(p_id uuid, p_index int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v vault_letters;
begin
  select * into v from vault_letters where id = p_id for update;
  if not found or not is_member() then
    raise exception 'NOT_FOUND';
  end if;
  if v."by" = auth.uid() then
    raise exception 'NOT_YOURS';
  end if;
  if v.opened_at is null then
    raise exception 'STILL_SEALED';
  end if;
  if v.tabs is null or p_index < 0 or p_index >= jsonb_array_length(v.tabs) then
    raise exception 'NOT_FOUND';
  end if;
  if not v.torn @> to_jsonb(p_index) then
    update vault_letters set torn = torn || to_jsonb(p_index) where id = p_id returning * into v;
  end if;
  return v.torn;
end $$;

revoke all on function public.tear_tab(uuid, int) from public, anon;
grant execute on function public.tear_tab(uuid, int) to authenticated;

/* ---------- Passport: swipe on countries. Only the ones you both say yes to get stamped. ---------- */
-- Your swipes are yours alone: the other one can never read them, not even by asking the database.
-- All either of you ever sees is the matches, how far along the other is, and the first trip once it's drawn.

create table if not exists public.passport_swipes (
  by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  country text not null check (country ~ '^[A-Z]{2}$'),
  choice text not null check (choice in ('yes', 'no', 'super')),
  created_at timestamptz not null default now(),
  primary key (by, country)
);
-- One Super Like each, ever
create unique index if not exists passport_one_super on public.passport_swipes (by) where choice = 'super';

-- "Seal my passport": once you've both sealed yours, one match is drawn as the first trip
create table if not exists public.passport_ready (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  at timestamptz not null default now()
);
create table if not exists public.passport_trip (
  id int primary key default 1 check (id = 1),
  country text not null,
  drawn_at timestamptz not null default now()
);
-- Only says "something changed", so the other phone updates without the swipes being sent
create table if not exists public.passport_pulse (
  id int primary key default 1 check (id = 1),
  at timestamptz not null default now()
);
insert into public.passport_pulse (id) values (1) on conflict do nothing;

alter table public.passport_swipes enable row level security;
alter table public.passport_ready enable row level security;
alter table public.passport_trip enable row level security;
alter table public.passport_pulse enable row level security;

create or replace function public.passport_sealed() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from passport_ready where user_id = auth.uid())
$$;

/** Do you both want to go? Yes from both, or a Super Like from either. Only once both have swiped. */
create or replace function public.passport_is_match(p_country text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from passport_swipes a join passport_swipes b on b.country = a.country and b."by" <> a."by"
    join members ma on ma.user_id = a."by" join members mb on mb.user_id = b."by"
    where a.country = p_country and (a.choice = 'super' or b.choice = 'super' or (a.choice = 'yes' and b.choice = 'yes'))
  )
$$;

drop policy if exists "own" on public.passport_swipes;
drop policy if exists "swipe" on public.passport_swipes;
drop policy if exists "undo" on public.passport_swipes;
create policy "own" on public.passport_swipes for select to authenticated using (by = auth.uid() and public.is_member());
create policy "swipe" on public.passport_swipes for insert to authenticated with check (by = auth.uid() and public.is_member() and not public.passport_sealed());
-- Take a swipe back, until your passport is sealed. Not once it's made a match: a stamp is a stamp.
create policy "undo" on public.passport_swipes for delete to authenticated using (by = auth.uid() and not public.passport_sealed() and not public.passport_is_match(country));
revoke all on public.passport_swipes from anon, authenticated;
grant select, delete on public.passport_swipes to authenticated;
grant insert (country, choice) on public.passport_swipes to authenticated;

drop policy if exists "read" on public.passport_ready;
drop policy if exists "read" on public.passport_trip;
drop policy if exists "read" on public.passport_pulse;
create policy "read" on public.passport_ready for select to authenticated using (public.is_member());
create policy "read" on public.passport_trip for select to authenticated using (public.is_member());
create policy "read" on public.passport_pulse for select to authenticated using (public.is_member());
revoke all on public.passport_ready, public.passport_trip, public.passport_pulse from anon, authenticated;
grant select on public.passport_ready, public.passport_trip, public.passport_pulse to authenticated;

create or replace function public.passport_pulse_bump() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update passport_pulse set at = now() where id = 1;
  return null;
end $$;
drop trigger if exists pulse on public.passport_swipes;
create trigger pulse after insert or delete on public.passport_swipes for each statement execute function public.passport_pulse_bump();

-- The stamps: every country you both want. super_by says whose Super Like got it in.
create or replace function public.passport_matches() returns table (country text, matched_at timestamptz, super_by text)
language sql stable security definer set search_path = public as $$
  select a.country, greatest(a.created_at, b.created_at),
    case when a.choice = 'super' and b.choice = 'super' then 'both' when a.choice = 'super' then 'him' when b.choice = 'super' then 'her' end
  from passport_swipes a
  join members ma on ma.user_id = a."by" and ma.who = 'him'
  join passport_swipes b on b.country = a.country
  join members mb on mb.user_id = b."by" and mb.who = 'her'
  where public.is_member() and (a.choice = 'super' or b.choice = 'super' or (a.choice = 'yes' and b.choice = 'yes'))
  order by 2
$$;

-- How far along each of you is: a count, never which way you swiped
create or replace function public.passport_progress() returns table (who text, swiped int, sealed boolean, super_used boolean)
language sql stable security definer set search_path = public as $$
  select m.who,
    (select count(*)::int from passport_swipes s where s."by" = m.user_id),
    exists (select 1 from passport_ready r where r.user_id = m.user_id),
    exists (select 1 from passport_swipes s where s."by" = m.user_id and s.choice = 'super')
  from members m where public.is_member()
$$;

-- Seal your passport. When you've both sealed yours, one of your matches is drawn at random: the first trip.
create or replace function public.passport_seal() returns text
language plpgsql security definer set search_path = public as $$
declare
  v text;
begin
  if not is_member() then
    raise exception 'NOT_MEMBER';
  end if;
  insert into passport_ready (user_id) values (auth.uid()) on conflict do nothing;
  if (select count(*) from passport_ready r join members m on m.user_id = r.user_id) >= 2 then
    select country into v from passport_matches() order by random() limit 1;
    if v is not null then
      insert into passport_trip (id, country) values (1, v) on conflict do nothing;
    end if;
  end if;
  update passport_pulse set at = now() where id = 1;
  return (select country from passport_trip where id = 1);
end $$;

revoke all on function public.passport_sealed(), public.passport_is_match(text), public.passport_matches(), public.passport_progress(), public.passport_seal() from public, anon;
grant execute on function public.passport_sealed(), public.passport_is_match(text), public.passport_matches(), public.passport_progress(), public.passport_seal() to authenticated;

do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    -- Never the swipes themselves
    foreach t in array array['passport_pulse', 'passport_ready', 'passport_trip'] loop
      begin
        execute format('alter publication supabase_realtime add table public.%I', t);
      exception when duplicate_object then
        null;
      end;
    end loop;
  end if;
end $$;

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

/* ---------- Statements: formal filings in the Court ---------- */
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

/* ---------- Daily Doodle ---------- */
create table if not exists public.doodles (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day date not null,
  strokes jsonb not null check (jsonb_typeof(strokes) = 'array' and length(strokes::text) < 400000),
  duration_ms int not null check (duration_ms between 500 and 65000),
  mask text not null, -- the word as blanks, e.g. "_____ ____"
  unique (day, by)
);
create table if not exists public.doodle_words (
  doodle_id uuid primary key references public.doodles (id) on delete cascade,
  word text not null check (length(word) between 1 and 40)
);
create table if not exists public.doodle_guesses (
  doodle_id uuid primary key references public.doodles (id) on delete cascade,
  by uuid not null references auth.users (id) on delete cascade,
  started_at timestamptz not null default now(),
  guesses jsonb not null default '[]',
  solved boolean,
  at_ms int,
  points int not null default 0,
  finished_at timestamptz
);

alter table public.doodles enable row level security;
alter table public.doodle_words enable row level security;
alter table public.doodle_guesses enable row level security;

drop policy if exists "read" on public.doodles;
drop policy if exists "read" on public.doodle_guesses;
drop policy if exists "yours or guessed" on public.doodle_words;
create policy "read" on public.doodles for select to authenticated using (public.is_member());
create policy "read" on public.doodle_guesses for select to authenticated using (public.is_member());
-- You see your own word; the other sees it once they've guessed it or given up
create policy "yours or guessed" on public.doodle_words for select to authenticated using (
  public.is_member()
  and (
    exists (select 1 from public.doodles d where d.id = doodle_id and d."by" = auth.uid())
    or exists (select 1 from public.doodle_guesses g where g.doodle_id = doodle_words.doodle_id and g."by" = auth.uid() and g.finished_at is not null)
  )
);
-- All writing goes through the functions below
revoke all on public.doodles, public.doodle_words, public.doodle_guesses from anon, authenticated;
grant select on public.doodles, public.doodle_words, public.doodle_guesses to authenticated;

create or replace function public.doodle_norm(t text) returns text
language sql immutable as $$ select lower(regexp_replace(coalesce(t, ''), '[^[:alnum:]]', '', 'g')) $$;

-- Save today's drawing (UK day) with its word
create or replace function public.doodle_save(p_day date, p_word text, p_strokes jsonb, p_duration int) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  today date := (now() at time zone 'Europe/London')::date;
  w text := btrim(regexp_replace(coalesce(p_word, ''), '\s+', ' ', 'g'));
  new_id uuid;
begin
  if not public.is_member() then raise exception 'NOT_YOURS'; end if;
  if p_day not between today - 1 and today then raise exception 'WRONG_DAY'; end if;
  if public.doodle_norm(w) = '' or length(w) > 40 then raise exception 'BAD_WORD'; end if;
  insert into doodles ("by", day, strokes, duration_ms, mask)
    values (auth.uid(), p_day, p_strokes, p_duration, regexp_replace(w, '\S', '_', 'g'))
    returning id into new_id;
  insert into doodle_words values (new_id, w);
  return new_id;
end $$;

-- Start guessing: starts your clock (once), and returns when it started
create or replace function public.doodle_start(p_id uuid) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  d doodles;
  v_at timestamptz;
begin
  select * into d from doodles where id = p_id;
  if d.id is null or not public.is_member() or d."by" = auth.uid() then raise exception 'NOT_YOURS'; end if;
  insert into doodle_guesses (doodle_id, "by") values (p_id, auth.uid()) on conflict (doodle_id) do nothing;
  select started_at into v_at from doodle_guesses where doodle_id = p_id;
  return v_at;
end $$;

-- How many letters you've earned as hints: one halfway through the replay, another at 80%
create or replace function public.doodle_hint(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  d doodles;
  g doodle_guesses;
  w text;
  elapsed int;
  n int;
  out text := '';
  idx int := 0;
  picks int[];
  ch text;
begin
  select * into d from doodles where id = p_id;
  select * into g from doodle_guesses where doodle_id = p_id;
  if d.id is null or g.doodle_id is null or g."by" <> auth.uid() then raise exception 'NOT_YOURS'; end if;
  select word into w from doodle_words where doodle_id = p_id;
  elapsed := extract(epoch from now() - g.started_at) * 1000;
  n := (case when elapsed >= d.duration_ms * 0.5 then 1 else 0 end) + (case when elapsed >= d.duration_ms * 0.8 then 1 else 0 end);
  if g.finished_at is not null then return w; end if;
  -- Never give away more than all but one letter
  n := least(n, greatest(length(regexp_replace(w, '\s', '', 'g')) - 1, 0));
  -- The first letter, then one from the middle
  picks := array[1, ceil(length(w) / 2.0)::int + 1];
  for i in 1 .. length(w) loop
    ch := substr(w, i, 1);
    if ch ~ '\s' then
      out := out || ' ';
    else
      idx := idx + 1;
      out := out || case when (n >= 1 and i = picks[1]) or (n >= 2 and i = picks[2]) then ch else '_' end;
    end if;
  end loop;
  return out;
end $$;

-- A guess. Right: you score by how quickly (the server's clock). Wrong: it's kept, for the reveal.
create or replace function public.doodle_guess(p_id uuid, p_guess text) returns json
language plpgsql security definer set search_path = public as $$
declare
  d doodles;
  g doodle_guesses;
  w text;
  ms int;
  pts int;
begin
  select * into d from doodles where id = p_id;
  select * into g from doodle_guesses where doodle_id = p_id;
  if d.id is null or g.doodle_id is null or g."by" <> auth.uid() then raise exception 'NOT_YOURS'; end if;
  if g.finished_at is not null then raise exception 'ALREADY_GUESSED'; end if;
  if jsonb_array_length(g.guesses) >= 60 or length(coalesce(p_guess, '')) > 60 then raise exception 'TOO_MANY'; end if;
  select word into w from doodle_words where doodle_id = p_id;
  ms := extract(epoch from now() - g.started_at) * 1000;
  if public.doodle_norm(p_guess) = public.doodle_norm(w) then
    pts := greatest(10, round(100 * (1 - ms::numeric / (d.duration_ms + 30000))))::int;
    update doodle_guesses set guesses = guesses || jsonb_build_object('g', btrim(p_guess), 'at', ms), solved = true, at_ms = ms, points = pts, finished_at = now() where doodle_id = p_id;
    return json_build_object('correct', true, 'word', w, 'points', pts, 'at_ms', ms);
  end if;
  update doodle_guesses set guesses = guesses || jsonb_build_object('g', btrim(p_guess), 'at', ms) where doodle_id = p_id;
  return json_build_object('correct', false);
end $$;

-- Give up (or run out of time): no points, and the word is revealed
create or replace function public.doodle_give_up(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  w text;
begin
  update doodle_guesses set solved = false, points = 0, finished_at = now() where doodle_id = p_id and "by" = auth.uid() and finished_at is null;
  if not exists (select 1 from doodle_guesses where doodle_id = p_id and "by" = auth.uid()) then raise exception 'NOT_YOURS'; end if;
  select word into w from doodle_words where doodle_id = p_id;
  return w;
end $$;

revoke all on function public.doodle_save(date, text, jsonb, int), public.doodle_start(uuid), public.doodle_hint(uuid), public.doodle_guess(uuid, text), public.doodle_give_up(uuid) from public, anon;
grant execute on function public.doodle_save(date, text, jsonb, int), public.doodle_start(uuid), public.doodle_hint(uuid), public.doodle_guess(uuid, text), public.doodle_give_up(uuid) to authenticated;

do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    -- Never the words
    foreach t in array array['doodles', 'doodle_guesses'] loop
      begin
        execute format('alter publication supabase_realtime add table public.%I', t);
      exception when duplicate_object then
        null;
      end;
    end loop;
  end if;
end $$;

commit;

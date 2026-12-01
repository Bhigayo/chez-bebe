-- Daily Doodle: the Duel's new game, in place of Sudoku.
-- Each day you each draw a word in 60 seconds; the other watches it replay and guesses. Faster guesses score more.
-- The word stays in the database where the guesser can't read it until they've guessed it or given up,
-- and the guessing clock is kept here too, so reopening the app doesn't reset it.
-- Run once in Supabase → SQL Editor, after 006-statements.sql. Safe to run again.
-- (Old Sudoku results stay in "duels" and still count for crowns.)

begin;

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

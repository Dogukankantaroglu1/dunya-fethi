-- 1) Rebellion threshold: 40% of the day's voters.
-- 2) Robust daily close: the day is tied to a clock (game.closes_at), not to how often the job runs.
--    A job runs every minute; close_day() does nothing until closes_at has passed, so running it
--    twice is harmless and a missed run is caught up on the next one.
-- 3) Load: players read one cached row (public.pulse) instead of counting votes on every poll.
-- 4) Votes only from Google accounts, at most one change every 2 seconds, and none while counting.

update public.settings set rebel_share = 0.40 where id = 1;
alter table public.settings alter column rebel_share set default 0.40;
alter table public.settings add column if not exists close_hour_utc int not null default 18 check (close_hour_utc between 0 and 23);

-- Next close strictly after a moment, at the configured hour (UTC).
create or replace function public.next_close(p_after timestamptz) returns timestamptz
language sql stable set search_path = public as $$
  select x + case when x <= p_after then interval '1 day' else interval '0' end
  from (select date_trunc('day', p_after at time zone 'utc') at time zone 'utc'
               + make_interval(hours => (select close_hour_utc from settings where id = 1)) as x) s
$$;

alter table public.game add column if not exists closes_at timestamptz;
update public.game set closes_at = public.next_close(greatest(now(), starts_at)) where id = 1 and closes_at is null;
alter table public.game alter column closes_at set not null;

-- One small row that every visitor polls. Refreshed every minute and right after each close.
create table if not exists public.pulse(
  id int primary key default 1 check (id = 1),
  day int not null, winner text, starts_at timestamptz not null, closes_at timestamptz not null,
  voters int not null default 0, need int not null default 1, updated_at timestamptz not null default now()
);
alter table public.pulse enable row level security;
drop policy if exists "read pulse" on public.pulse;
create policy "read pulse" on public.pulse for select using (true);
grant select on public.pulse to anon, authenticated;

create or replace function public.refresh_pulse() returns void
language plpgsql security definer set search_path = public as $$
declare g game; v int;
begin
  select * into g from game where id = 1;
  select count(distinct uid) into v from (select uid from votes where day = g.day union all select uid from rebels where day = g.day) x;
  insert into pulse(id, day, winner, starts_at, closes_at, voters, need, updated_at)
  values (1, g.day, g.winner, g.starts_at, g.closes_at, v, greatest(1, ceil(v * (select rebel_share from settings where id = 1)))::int, now())
  on conflict (id) do update set day = excluded.day, winner = excluded.winner, starts_at = excluded.starts_at,
    closes_at = excluded.closes_at, voters = excluded.voters, need = excluded.need, updated_at = excluded.updated_at;
end $$;
revoke execute on function public.refresh_pulse() from public, anon, authenticated;

-- Kept for older clients: now reads the cached row, no counting.
create or replace function public.day_stats() returns table(voters bigint, need int)
language sql stable security definer set search_path = public as $$ select voters::bigint, need from pulse where id = 1 $$;
grant execute on function public.day_stats() to anon, authenticated;

-- Who may vote: signed in with Google, not an anonymous session.
create or replace function public.voter_ok() returns boolean
language sql stable set search_path = public as $$
  select auth.uid() is not null
    and coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) = false
    and coalesce(auth.jwt() -> 'app_metadata' ->> 'provider', '') = 'google'
$$;

-- Common checks for every daily action. Locks the game row in share mode, so a vote waits
-- while the day is being closed instead of landing in a day that was already counted.
create or replace function public.open_day() returns int
language plpgsql security definer set search_path = public as $$
declare g game;
begin
  if auth.uid() is null then raise exception 'Sign in to vote'; end if;
  if not voter_ok() then raise exception 'Only Google accounts can vote'; end if;
  select * into g from game where id = 1 for share;
  if now() < g.starts_at then raise exception 'The war begins on 1 January 2027'; end if;
  if g.winner is not null then raise exception 'The game is over'; end if;
  if now() >= g.closes_at then raise exception 'Voting is closed. Counting the votes, back in a minute.'; end if;
  return g.day;
end $$;
revoke execute on function public.open_day() from public, anon;

create or replace function public.cast_vote(p_a text, p_t text) returns void
language plpgsql security definer set search_path = public as $$
declare d int := open_day();
begin
  if exists (select 1 from votes where day = d and uid = auth.uid() and at > now() - interval '2 seconds') then
    raise exception 'Slow down a little'; end if;
  if not can_attack(p_a, p_t) then raise exception 'These two empires are not neighbors'; end if;
  insert into votes(day, uid, a, t) values (d, auth.uid(), p_a, p_t)
  on conflict (day, uid) do update set a = excluded.a, t = excluded.t, at = now();
end $$;

create or replace function public.cast_rebel(p_t text) returns void
language plpgsql security definer set search_path = public as $$
declare d int := open_day();
begin
  if exists (select 1 from rebels where day = d and uid = auth.uid() and at > now() - interval '2 seconds') then
    raise exception 'Slow down a little'; end if;
  if not exists (select 1 from owners where t = p_t and emp <> t) then raise exception 'This country is already independent'; end if;
  insert into rebels(day, uid, t) values (d, auth.uid(), p_t)
  on conflict (day, uid) do update set t = excluded.t, at = now();
end $$;

create or replace function public.cancel_rebel() returns void
language plpgsql security definer set search_path = public as $$
declare d int := open_day();
begin
  delete from rebels where day = d and uid = auth.uid();
end $$;

create or replace function public.predict(p_emp text) returns void
language plpgsql security definer set search_path = public as $$
declare d int := open_day();
begin
  if not exists (select 1 from owners where emp = p_emp) then raise exception 'That empire no longer exists'; end if;
  insert into predictions(day, uid, emp) values (d, auth.uid(), p_emp)
  on conflict (day, uid) do update set emp = excluded.emp, at = now();
end $$;

-- Closes the day only once its closing time has passed; safe to call any number of times.
-- Ties are broken by an md5 lot that anyone can recompute from the day and the pair.
create or replace function public.close_day() returns text
language plpgsql security definer set search_path = public as $$
declare g game; d int; wa text; wt text; wc int; tot int; n int := 0; ties int := 0; remaining int;
  rt text; rc int; rfrom text; voters int; need int;
begin
  select * into g from game where id = 1 for update;
  if now() < g.starts_at then return 'not started'; end if;
  if g.winner is not null then return 'game over'; end if;
  if now() < g.closes_at then return 'not yet'; end if;
  d := g.day;
  select count(*) into tot from votes where day = d;
  select v.a, v.t, count(*) into wa, wt, wc
    from votes v where v.day = d and can_attack(v.a, v.t)
    group by 1, 2 order by count(*) desc, md5(d || ':' || v.a || '>' || v.t) limit 1;
  if wa is not null then
    select count(*) into ties from (select 1 from votes v where v.day = d and can_attack(v.a, v.t)
      group by v.a, v.t having count(*) = wc) x;
    update owners set emp = wa where emp = wt;
    get diagnostics n = row_count;
  end if;
  select count(distinct emp) into remaining from owners;
  if remaining > 1 then
    select count(distinct uid) into voters from (select uid from votes where day = d union select uid from rebels where day = d) x;
    need := greatest(1, ceil(voters * (select rebel_share from settings where id = 1)));
    select r.t, count(*) into rt, rc from rebels r join owners o on o.t = r.t and o.emp <> o.t
      where r.day = d group by r.t order by count(*) desc, md5(d || ':' || r.t) limit 1;
    if rt is not null and rc >= need then
      select emp into rfrom from owners where t = rt;
      update owners set emp = t where t = rt;
      remaining := remaining + 1;
    else rt := null; rc := null;
    end if;
  end if;
  insert into log(day, a, t, v, tot, n, tie, r, rfrom, rv) values (d, wa, wt, wc, tot, nullif(n, 0), ties > 1, rt, rfrom, rc);
  -- A missed day is not replayed: the next close is the first one still in the future.
  update game set day = d + 1, winner = case when remaining = 1 then wa end, closes_at = next_close(now()) where id = 1;
  perform refresh_pulse();
  return coalesce(wa || ' -> ' || wt, 'day of peace') || coalesce(' | rebellion: ' || rt, '');
end $$;

-- The job that runs every minute.
create or replace function public.tick() returns text
language plpgsql security definer set search_path = public as $$
declare r text := close_day();
begin
  perform refresh_pulse();
  return r;
end $$;

revoke execute on function public.close_day() from public, anon, authenticated;
revoke execute on function public.tick() from public, anon, authenticated;
revoke execute on function public.cast_vote(text, text), public.cast_rebel(text), public.cancel_rebel(), public.predict(text) from public, anon;
grant execute on function public.cast_vote(text, text), public.cast_rebel(text), public.cancel_rebel(), public.predict(text), public.open_day() to authenticated;

-- Schedule: replace the old once-a-day job with the every-minute tick.
create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname in ('dunya-fethi-gun-sonu', 'world-conquest-tick');
select cron.schedule('world-conquest-tick', '* * * * *', 'select public.tick()');

select public.refresh_pulse();

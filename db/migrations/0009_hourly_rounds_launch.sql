-- Launch now, with a conquest every hour instead of once a day.
-- game.day keeps its name but now counts rounds. A tick runs every minute, so a round closes
-- within a minute of its time; missed rounds are not replayed.

alter table public.settings add column if not exists round_minutes int not null default 60
  check (round_minutes between 5 and 1440);

-- Next close strictly after a moment: the next round boundary (on the hour for 60-minute rounds).
create or replace function public.next_close(p_after timestamptz) returns timestamptz
language sql stable set search_path = public as $$
  select to_timestamp((floor(extract(epoch from p_after) / (m * 60)) + 1) * m * 60)
  from (select round_minutes as m from settings where id = 1) s
$$;

create or replace function public.open_day() returns int
language plpgsql security definer set search_path = public as $$
declare g game;
begin
  if auth.uid() is null then raise exception 'Sign in to vote'; end if;
  if not voter_ok() then raise exception 'Only Google accounts can vote'; end if;
  select * into g from game where id = 1 for share;
  if now() < g.starts_at then raise exception 'The war has not begun yet'; end if;
  if g.winner is not null then raise exception 'The game is over'; end if;
  if now() >= g.closes_at then raise exception 'Voting is closed. Counting the votes, back in a minute.'; end if;
  return g.day;
end $$;
revoke execute on function public.open_day() from public, anon;

-- Streak counts calendar days (UTC) with at least one vote; rounds_today counts rounds voted today.
drop function if exists public.my_stats();
create function public.my_stats() returns table(homeland text, streak int, voted_today boolean, predictions int, correct int, rounds_today int)
language plpgsql stable security definer set search_path = public as $$
declare g int; today date := (now() at time zone 'utc')::date; d date; s int := 0; vt boolean;
begin
  select day into g from game where id = 1;
  vt := exists (select 1 from votes v where v.uid = auth.uid() and (v.at at time zone 'utc')::date = today);
  d := case when vt then today else today - 1 end;
  while exists (select 1 from votes v where v.uid = auth.uid() and (v.at at time zone 'utc')::date = d) loop s := s + 1; d := d - 1; end loop;
  return query select
    (select p.homeland from profiles p where p.uid = auth.uid()), s, vt,
    (select count(*)::int from predictions p where p.uid = auth.uid() and p.day < g),
    (select count(*)::int from predictions p join log l on l.day = p.day and l.a = p.emp where p.uid = auth.uid()),
    (select count(*)::int from votes v where v.uid = auth.uid() and (v.at at time zone 'utc')::date = today);
end $$;
revoke execute on function public.my_stats() from public, anon;
grant execute on function public.my_stats() to authenticated;

-- Start the war now. The first round runs to the first full hour at least 30 minutes away.
delete from public.votes; delete from public.rebels; delete from public.predictions; delete from public.log;
update public.game set day = 1, winner = null, started_at = now(), starts_at = now(),
  closes_at = public.next_close(now() + interval '30 minutes') where id = 1;
select public.refresh_pulse();

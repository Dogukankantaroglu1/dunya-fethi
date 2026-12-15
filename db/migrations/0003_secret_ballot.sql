-- Secret ballot: players never see vote counts while voting is open.
revoke execute on function public.tally() from public, anon, authenticated;
revoke execute on function public.rebel_tally() from public, anon, authenticated;
create or replace function public.day_stats() returns table(voters bigint, need int)
language sql stable security definer set search_path = public as $$
  with g as (select day from game where id = 1)
  select count(distinct uid), greatest(1, ceil(count(distinct uid) * (select rebel_share from settings where id = 1)))::int
  from (select uid from votes, g where votes.day = g.day union select uid from rebels, g where rebels.day = g.day) x
$$;
grant execute on function public.day_stats() to anon, authenticated;

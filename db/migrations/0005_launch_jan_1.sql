-- Launch: the first day opens on 1 January 2027 at midnight Turkey time.
alter table public.game add column if not exists starts_at timestamptz not null default '2027-01-01 00:00:00+03';

-- Fresh start for launch: clear test votes but keep players' homelands.
delete from public.votes; delete from public.rebels; delete from public.predictions; delete from public.log;
update public.owners set emp = t;
update public.game set day = 1, winner = null, started_at = now(), starts_at = '2027-01-01 00:00:00+03' where id = 1;

create or replace function public.game_open() returns boolean
language sql stable set search_path = public as $$ select now() >= (select starts_at from game where id = 1) $$;

create or replace function public.cast_vote(p_a text, p_t text) returns void
language plpgsql security definer set search_path = public as $$
declare d int;
begin
  if auth.uid() is null then raise exception 'Sign in to vote'; end if;
  if not game_open() then raise exception 'The war begins on 1 January 2027'; end if;
  select day into d from game where id = 1 and winner is null;
  if d is null then raise exception 'The game is over'; end if;
  if not can_attack(p_a, p_t) then raise exception 'These two empires are not neighbors'; end if;
  insert into votes(day, uid, a, t) values (d, auth.uid(), p_a, p_t)
  on conflict (day, uid) do update set a = excluded.a, t = excluded.t, at = now();
end $$;

create or replace function public.cast_rebel(p_t text) returns void
language plpgsql security definer set search_path = public as $$
declare d int;
begin
  if auth.uid() is null then raise exception 'Sign in to vote'; end if;
  if not game_open() then raise exception 'The war begins on 1 January 2027'; end if;
  select day into d from game where id = 1 and winner is null;
  if d is null then raise exception 'The game is over'; end if;
  if not exists (select 1 from owners where t = p_t and emp <> t) then raise exception 'This country is already independent'; end if;
  insert into rebels(day, uid, t) values (d, auth.uid(), p_t)
  on conflict (day, uid) do update set t = excluded.t, at = now();
end $$;

create or replace function public.predict(p_emp text) returns void
language plpgsql security definer set search_path = public as $$
declare d int;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not game_open() then raise exception 'The war begins on 1 January 2027'; end if;
  select day into d from game where id = 1 and winner is null;
  if d is null then raise exception 'The game is over'; end if;
  if not exists (select 1 from owners where emp = p_emp) then raise exception 'That empire no longer exists'; end if;
  insert into predictions(day, uid, emp) values (d, auth.uid(), p_emp)
  on conflict (day, uid) do update set emp = excluded.emp, at = now();
end $$;

-- Same as before, but the daily job does nothing until launch.
create or replace function public.close_day() returns text
language plpgsql security definer set search_path = public as $$
declare d int; wa text; wt text; wc int; tot int; n int := 0; ties int; remaining int;
  rt text; rc int; rfrom text; voters int; need int;
begin
  if not game_open() then return 'not started'; end if;
  select day into d from game where id = 1 and winner is null for update;
  if d is null then return 'game over'; end if;
  select count(*) into tot from votes where day = d;
  select v.a, v.t, count(*) into wa, wt, wc
    from votes v where v.day = d and can_attack(v.a, v.t)
    group by 1, 2 order by count(*) desc, random() limit 1;
  if wa is not null then
    select count(*) into ties from (select 1 from votes v where v.day = d group by v.a, v.t having count(*) = wc) x;
    update owners set emp = wa where emp = wt;
    get diagnostics n = row_count;
  end if;
  select count(distinct emp) into remaining from owners;
  if remaining > 1 then
    select count(distinct uid) into voters from (select uid from votes where day = d union select uid from rebels where day = d) x;
    need := greatest(1, ceil(voters * (select rebel_share from settings where id = 1)));
    select r.t, count(*) into rt, rc from rebels r join owners o on o.t = r.t and o.emp <> o.t
      where r.day = d group by r.t order by count(*) desc, random() limit 1;
    if rt is not null and rc >= need then
      select emp into rfrom from owners where t = rt;
      update owners set emp = t where t = rt;
      remaining := remaining + 1;
    else rt := null; rc := null;
    end if;
  end if;
  insert into log(day, a, t, v, tot, n, tie, r, rfrom, rv) values (d, wa, wt, wc, tot, nullif(n, 0), ties > 1, rt, rfrom, rc);
  update game set day = d + 1, winner = case when remaining = 1 then wa end where id = 1;
  return coalesce(wa || ' -> ' || wt, 'day of peace') || coalesce(' | rebellion: ' || rt, '');
end $$;
revoke execute on function public.close_day() from public, anon, authenticated;
revoke execute on function public.cast_vote(text, text) from public, anon;
revoke execute on function public.cast_rebel(text) from public, anon;
revoke execute on function public.predict(text) from public, anon;
grant execute on function public.cast_vote(text, text), public.cast_rebel(text), public.predict(text) to authenticated;

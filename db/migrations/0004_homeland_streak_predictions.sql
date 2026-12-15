-- Homeland: every player picks one country once and stays loyal to it.
create table if not exists public.profiles(
  uid uuid primary key default auth.uid() references auth.users on delete cascade,
  homeland text not null references public.owners(t),
  created_at timestamptz not null default now()
);
-- Prediction: "who will conquer today?" Hidden like votes until the day closes.
create table if not exists public.predictions(
  day int not null,
  uid uuid not null default auth.uid() references auth.users on delete cascade,
  emp text not null,
  at timestamptz not null default now(),
  primary key (day, uid)
);
alter table public.profiles enable row level security;
alter table public.predictions enable row level security;
drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles for select to authenticated using (uid = auth.uid());
drop policy if exists "own predictions" on public.predictions;
create policy "own predictions" on public.predictions for select to authenticated using (uid = auth.uid());
grant select on public.profiles, public.predictions to authenticated;

create or replace function public.set_homeland(p_t text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from owners where t = p_t) then raise exception 'Unknown country'; end if;
  if exists (select 1 from profiles where uid = auth.uid()) then raise exception 'Your homeland is already chosen'; end if;
  insert into profiles(uid, homeland) values (auth.uid(), p_t);
end $$;

create or replace function public.predict(p_emp text) returns void
language plpgsql security definer set search_path = public as $$
declare d int;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select day into d from game where id = 1 and winner is null;
  if d is null then raise exception 'The game is over'; end if;
  if not exists (select 1 from owners where emp = p_emp) then raise exception 'That empire no longer exists'; end if;
  insert into predictions(day, uid, emp) values (d, auth.uid(), p_emp)
  on conflict (day, uid) do update set emp = excluded.emp, at = now();
end $$;

-- The signed-in player's homeland, voting streak and prediction record.
create or replace function public.my_stats() returns table(homeland text, streak int, voted_today boolean, predictions int, correct int)
language plpgsql stable security definer set search_path = public as $$
declare g int; d int; s int := 0; vt boolean;
begin
  select day into g from game where id = 1;
  vt := exists (select 1 from votes v where v.uid = auth.uid() and v.day = g);
  d := case when vt then g else g - 1 end;
  while exists (select 1 from votes v where v.uid = auth.uid() and v.day = d) loop s := s + 1; d := d - 1; end loop;
  return query select
    (select p.homeland from profiles p where p.uid = auth.uid()), s, vt,
    (select count(*)::int from predictions p where p.uid = auth.uid() and p.day < g),
    (select count(*)::int from predictions p join log l on l.day = p.day and l.a = p.emp where p.uid = auth.uid());
end $$;

-- How many players call each empire home (counted through their homeland country).
create or replace function public.citizens() returns table(emp text, n bigint)
language sql stable security definer set search_path = public as $$
  select o.emp, count(*) from profiles p join owners o on o.t = p.homeland group by o.emp
$$;

revoke execute on function public.set_homeland(text) from public, anon;
revoke execute on function public.predict(text) from public, anon;
revoke execute on function public.my_stats() from public, anon;
grant execute on function public.set_homeland(text), public.predict(text), public.my_stats() to authenticated;
grant execute on function public.citizens() to anon, authenticated;

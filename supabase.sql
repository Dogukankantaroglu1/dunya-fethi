-- World Conquest: Supabase database setup
-- Paste into the SQL Editor of your Supabase project and run it once.

create table public.game(
  id int primary key default 1 check (id = 1),
  day int not null default 1,
  started_at timestamptz not null default now(),
  winner text
);
create table public.owners(t text primary key, emp text not null);   -- country -> empire that owns it
create table public.adj(a text not null, b text not null, primary key (a, b)); -- neighbors (land + sea links)
create table public.votes(
  day int not null,
  uid uuid not null default auth.uid() references auth.users on delete cascade,
  a text not null,
  t text not null,
  at timestamptz not null default now(),
  primary key (day, uid)
);
create table public.rebels(          -- rebellion votes: a swallowed country should break free
  day int not null,
  uid uuid not null default auth.uid() references auth.users on delete cascade,
  t text not null,
  at timestamptz not null default now(),
  primary key (day, uid)
);
create table public.log(
  day int primary key, a text, t text, v int, tot int not null default 0, n int, tie boolean,
  r text, rfrom text, rv int,          -- that day's successful rebellion, if any
  at timestamptz not null default now()
);
-- A rebellion succeeds when at least this share of the day's voters back it.
create table public.settings(id int primary key default 1 check (id = 1), rebel_share numeric not null default 0.25);

alter table public.game enable row level security;
alter table public.owners enable row level security;
alter table public.adj enable row level security;
alter table public.votes enable row level security;
alter table public.log enable row level security;
alter table public.rebels enable row level security;
alter table public.settings enable row level security;
create policy "herkes okur" on public.game for select using (true);
create policy "herkes okur" on public.owners for select using (true);
create policy "herkes okur" on public.adj for select using (true);
create policy "herkes okur" on public.log for select using (true);
create policy "herkes okur" on public.settings for select using (true);
create policy "kendi oyunu okur" on public.votes for select to authenticated using (uid = auth.uid());
create policy "kendi oyunu okur" on public.rebels for select to authenticated using (uid = auth.uid());
-- Votes can only be written through cast_vote() and cast_rebel().

create function public.can_attack(p_a text, p_t text) returns boolean
language sql stable set search_path = public as $$
  select p_a <> p_t and exists (
    select 1 from adj j
    join owners oa on oa.t = j.a
    join owners ot on ot.t = j.b
    where oa.emp = p_a and ot.emp = p_t)
$$;

create function public.cast_vote(p_a text, p_t text) returns void
language plpgsql security definer set search_path = public as $$
declare d int;
begin
  if auth.uid() is null then raise exception 'Sign in to vote'; end if;
  select day into d from game where id = 1 and winner is null;
  if d is null then raise exception 'The game is over'; end if;
  if not can_attack(p_a, p_t) then raise exception 'These two empires are not neighbors'; end if;
  insert into votes(day, uid, a, t) values (d, auth.uid(), p_a, p_t)
  on conflict (day, uid) do update set a = excluded.a, t = excluded.t, at = now();
end $$;

create function public.cast_rebel(p_t text) returns void
language plpgsql security definer set search_path = public as $$
declare d int;
begin
  if auth.uid() is null then raise exception 'Sign in to vote'; end if;
  select day into d from game where id = 1 and winner is null;
  if d is null then raise exception 'The game is over'; end if;
  if not exists (select 1 from owners where t = p_t and emp <> t) then raise exception 'This country is already independent'; end if;
  insert into rebels(day, uid, t) values (d, auth.uid(), p_t)
  on conflict (day, uid) do update set t = excluded.t, at = now();
end $$;

create function public.cancel_rebel() returns void
language sql security definer set search_path = public as $$
  delete from rebels where uid = auth.uid() and day = (select day from game where id = 1)
$$;

-- Today's rebellion votes and the threshold
create function public.rebel_tally() returns table(t text, v bigint, voters bigint, need int)
language sql stable security definer set search_path = public as $$
  with g as (select day from game where id = 1),
  n as (select count(distinct uid) c from (select uid from votes, g where votes.day = g.day union select uid from rebels, g where rebels.day = g.day) x)
  select r.t, count(*), n.c, greatest(1, ceil(n.c * (select rebel_share from settings where id = 1)))::int
  from rebels r, g, n where r.day = g.day group by r.t, n.c order by 2 desc, 1
$$;

-- How many people voted today, and how many backers a rebellion needs. No counts per option.
create function public.day_stats() returns table(voters bigint, need int)
language sql stable security definer set search_path = public as $$
  with g as (select day from game where id = 1)
  select count(distinct uid), greatest(1, ceil(count(distinct uid) * (select rebel_share from settings where id = 1)))::int
  from (select uid from votes, g where votes.day = g.day union select uid from rebels, g where rebels.day = g.day) x
$$;

-- Today's invasion votes (admin only while voting is open)
create function public.tally() returns table(a text, t text, v bigint)
language sql stable security definer set search_path = public as $$
  select v.a, v.t, count(*) from votes v join game g on g.id = 1 and v.day = g.day
  group by 1, 2 order by 3 desc, 1, 2
$$;

-- Closes the day: first the most-voted invasion happens (ties by lot, no votes means peace).
-- Then the most-backed rebellion succeeds if it passes the threshold, and that country breaks free.
create function public.close_day() returns text
language plpgsql security definer set search_path = public as $$
declare d int; wa text; wt text; wc int; tot int; n int := 0; ties int; remaining int;
  rt text; rc int; rfrom text; voters int; need int;
begin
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
revoke execute on function public.cancel_rebel() from public, anon;
grant execute on function public.cast_vote(text, text) to authenticated;
grant execute on function public.cast_rebel(text) to authenticated;
grant execute on function public.cancel_rebel() to authenticated;
-- Blind voting: vote counts stay hidden until the day closes. Only the admin can read tallies.
revoke execute on function public.tally() from public, anon, authenticated;
revoke execute on function public.rebel_tally() from public, anon, authenticated;
grant execute on function public.day_stats() to anon, authenticated;

-- Newer Supabase projects do not grant table access to the API roles automatically.
grant usage on schema public to anon, authenticated;
grant select on public.game, public.owners, public.adj, public.log, public.settings to anon, authenticated;
grant select on public.votes, public.rebels to authenticated;

insert into public.game default values;
insert into public.settings default values;
-- Generated by tools/build-adj.mjs: countries and neighbors
insert into public.owners(t,emp) values
('Zimbabwe','Zimbabwe'),
('Zambia','Zambia'),
('Yemen','Yemen'),
('Vietnam','Vietnam'),
('Venezuela','Venezuela'),
('Vatican','Vatican'),
('Vanuatu','Vanuatu'),
('Uzbekistan','Uzbekistan'),
('Uruguay','Uruguay'),
('Micronesia','Micronesia'),
('Marshall Islands','Marshall Islands'),
('United States','United States'),
('United Kingdom','United Kingdom'),
('United Arab Emirates','United Arab Emirates'),
('Ukraine','Ukraine'),
('Uganda','Uganda'),
('Turkmenistan','Turkmenistan'),
('Turkey','Turkey'),
('Tunisia','Tunisia'),
('Trinidad and Tobago','Trinidad and Tobago'),
('Tonga','Tonga'),
('Togo','Togo'),
('Thailand','Thailand'),
('Tanzania','Tanzania'),
('Tajikistan','Tajikistan'),
('Syria','Syria'),
('Switzerland','Switzerland'),
('Sweden','Sweden'),
('Swaziland','Swaziland'),
('Suriname','Suriname'),
('Sudan','Sudan'),
('Sri Lanka','Sri Lanka'),
('Spain','Spain'),
('South Korea','South Korea'),
('South Africa','South Africa'),
('Somalia','Somalia'),
('Solomon Islands','Solomon Islands'),
('Slovakia','Slovakia'),
('Slovenia','Slovenia'),
('Singapore','Singapore'),
('Sierra Leone','Sierra Leone'),
('Seychelles','Seychelles'),
('Yugoslavia','Yugoslavia'),
('Senegal','Senegal'),
('Saudi Arabia','Saudi Arabia'),
('São Tomé and Príncipe','São Tomé and Príncipe'),
('San Marino','San Marino'),
('Samoa','Samoa'),
('Saint Vincent and the Grenadines','Saint Vincent and the Grenadines'),
('Saint Lucia','Saint Lucia'),
('Saint Kitts and Nevis','Saint Kitts and Nevis'),
('Rwanda','Rwanda'),
('Russia','Russia'),
('Romania','Romania'),
('Qatar','Qatar'),
('Portugal','Portugal'),
('Poland','Poland'),
('Philippines','Philippines'),
('Peru','Peru'),
('Paraguay','Paraguay'),
('Papua New Guinea','Papua New Guinea'),
('Panama','Panama'),
('Palau','Palau'),
('Pakistan','Pakistan'),
('Oman','Oman'),
('Norway','Norway'),
('North Korea','North Korea'),
('Nigeria','Nigeria'),
('Niger','Niger'),
('Nicaragua','Nicaragua'),
('New Zealand','New Zealand'),
('Netherlands','Netherlands'),
('Nepal','Nepal'),
('Nauru','Nauru'),
('Namibia','Namibia'),
('Mozambique','Mozambique'),
('Morocco','Morocco'),
('Mongolia','Mongolia'),
('Moldova','Moldova'),
('Monaco','Monaco'),
('Mexico','Mexico'),
('Mauritius','Mauritius'),
('Mauritania','Mauritania'),
('Malta','Malta'),
('Mali','Mali'),
('Maldives','Maldives'),
('Malaysia','Malaysia'),
('Malawi','Malawi'),
('Madagascar','Madagascar'),
('Macedonia','Macedonia'),
('Luxembourg','Luxembourg'),
('Lithuania','Lithuania'),
('Liechtenstein','Liechtenstein'),
('Libya','Libya'),
('Liberia','Liberia'),
('Lesotho','Lesotho'),
('Lebanon','Lebanon'),
('Latvia','Latvia'),
('Laos','Laos'),
('Kyrgyzstan','Kyrgyzstan'),
('Kuwait','Kuwait'),
('Kiribati','Kiribati'),
('Kenya','Kenya'),
('Kazakhstan','Kazakhstan'),
('Jordan','Jordan'),
('Japan','Japan'),
('Jamaica','Jamaica'),
('Italy','Italy'),
('Israel','Israel'),
('Ireland','Ireland'),
('Iraq','Iraq'),
('Iran','Iran'),
('Indonesia','Indonesia'),
('India','India'),
('Iceland','Iceland'),
('Hungary','Hungary'),
('Honduras','Honduras'),
('Haiti','Haiti'),
('Guyana','Guyana'),
('Guinea-Bissau','Guinea-Bissau'),
('Guinea','Guinea'),
('Guatemala','Guatemala'),
('Grenada','Grenada'),
('Greece','Greece'),
('Ghana','Ghana'),
('Germany','Germany'),
('Georgia','Georgia'),
('Gambia','Gambia'),
('Gabon','Gabon'),
('France','France'),
('Finland','Finland'),
('Fiji','Fiji'),
('Ethiopia','Ethiopia'),
('Estonia','Estonia'),
('Eritrea','Eritrea'),
('Equatorial Guinea','Equatorial Guinea'),
('El Salvador','El Salvador'),
('Egypt','Egypt'),
('Ecuador','Ecuador'),
('Dominican Republic','Dominican Republic'),
('Dominica','Dominica'),
('Djibouti','Djibouti'),
('Denmark','Denmark'),
('Czech Republic','Czech Republic'),
('Cyprus','Cyprus'),
('Cuba','Cuba'),
('Croatia','Croatia'),
('Ivory Coast','Ivory Coast'),
('Costa Rica','Costa Rica'),
('DR Congo','DR Congo'),
('Republic of the Congo','Republic of the Congo'),
('Comoros','Comoros'),
('Colombia','Colombia'),
('China','China'),
('Chile','Chile'),
('Chad','Chad'),
('Central African Republic','Central African Republic'),
('Cape Verde','Cape Verde'),
('Canada','Canada'),
('Cameroon','Cameroon'),
('Cambodia','Cambodia'),
('Myanmar','Myanmar'),
('Burundi','Burundi'),
('Burkina Faso','Burkina Faso'),
('Bulgaria','Bulgaria'),
('Brunei','Brunei'),
('Brazil','Brazil'),
('Botswana','Botswana'),
('Bosnia and Herzegovina','Bosnia and Herzegovina'),
('Bolivia','Bolivia'),
('Bhutan','Bhutan'),
('Benin','Benin'),
('Belize','Belize'),
('Belgium','Belgium'),
('Belarus','Belarus'),
('Barbados','Barbados'),
('Bangladesh','Bangladesh'),
('Bahrain','Bahrain'),
('Bahamas','Bahamas'),
('Azerbaijan','Azerbaijan'),
('Austria','Austria'),
('Australia','Australia'),
('Armenia','Armenia'),
('Argentina','Argentina'),
('Antigua and Barbuda','Antigua and Barbuda'),
('Angola','Angola'),
('Andorra','Andorra'),
('Algeria','Algeria'),
('Albania','Albania'),
('Afghanistan','Afghanistan');
insert into public.adj(a,b) values
('Zimbabwe','Botswana'),
('Zimbabwe','Mozambique'),
('Zimbabwe','South Africa'),
('Zimbabwe','Zambia'),
('Zambia','Angola'),
('Zambia','DR Congo'),
('Zambia','Malawi'),
('Zambia','Mozambique'),
('Zambia','Namibia'),
('Zambia','Tanzania'),
('Zambia','Zimbabwe'),
('Yemen','Oman'),
('Yemen','Saudi Arabia'),
('Vietnam','Cambodia'),
('Vietnam','China'),
('Vietnam','Laos'),
('Venezuela','Brazil'),
('Venezuela','Colombia'),
('Venezuela','Guyana'),
('Venezuela','Trinidad and Tobago'),
('Vatican','Italy'),
('Vatican','Malta'),
('Vatican','San Marino'),
('Vanuatu','Fiji'),
('Vanuatu','Nauru'),
('Vanuatu','New Zealand'),
('Vanuatu','Solomon Islands'),
('Vanuatu','Tonga'),
('Uzbekistan','Afghanistan'),
('Uzbekistan','Kazakhstan'),
('Uzbekistan','Kyrgyzstan'),
('Uzbekistan','Tajikistan'),
('Uzbekistan','Turkmenistan'),
('Uruguay','Argentina'),
('Uruguay','Brazil'),
('Micronesia','Marshall Islands'),
('Micronesia','Nauru'),
('Micronesia','Solomon Islands'),
('Marshall Islands','Micronesia'),
('Marshall Islands','Nauru'),
('United States','Canada'),
('United States','Mexico'),
('United Kingdom','Iceland'),
('United Kingdom','Ireland'),
('United Kingdom','Netherlands'),
('United Arab Emirates','Bahrain'),
('United Arab Emirates','Oman'),
('United Arab Emirates','Saudi Arabia'),
('Ukraine','Belarus'),
('Ukraine','Hungary'),
('Ukraine','Moldova'),
('Ukraine','Poland'),
('Ukraine','Romania'),
('Ukraine','Russia'),
('Ukraine','Slovakia'),
('Uganda','DR Congo'),
('Uganda','Kenya'),
('Uganda','Rwanda'),
('Uganda','Sudan'),
('Uganda','Tanzania'),
('Turkmenistan','Afghanistan'),
('Turkmenistan','Iran'),
('Turkmenistan','Kazakhstan'),
('Turkmenistan','Uzbekistan'),
('Turkey','Armenia'),
('Turkey','Azerbaijan'),
('Turkey','Bulgaria'),
('Turkey','Georgia'),
('Turkey','Greece'),
('Turkey','Iran'),
('Turkey','Iraq'),
('Turkey','Syria'),
('Tunisia','Algeria'),
('Tunisia','Libya'),
('Tunisia','Malta'),
('Trinidad and Tobago','Barbados'),
('Trinidad and Tobago','Grenada'),
('Trinidad and Tobago','Saint Vincent and the Grenadines'),
('Trinidad and Tobago','Venezuela'),
('Tonga','Fiji'),
('Tonga','Kiribati'),
('Tonga','New Zealand'),
('Tonga','Samoa'),
('Tonga','Vanuatu'),
('Togo','Benin'),
('Togo','Burkina Faso'),
('Togo','Ghana'),
('Thailand','Cambodia'),
('Thailand','Laos'),
('Thailand','Malaysia'),
('Thailand','Myanmar'),
('Tanzania','Burundi'),
('Tanzania','DR Congo'),
('Tanzania','Kenya'),
('Tanzania','Malawi'),
('Tanzania','Mozambique'),
('Tanzania','Rwanda'),
('Tanzania','Uganda'),
('Tanzania','Zambia'),
('Tajikistan','Afghanistan'),
('Tajikistan','China'),
('Tajikistan','Kyrgyzstan'),
('Tajikistan','Uzbekistan'),
('Syria','Cyprus'),
('Syria','Iraq'),
('Syria','Israel'),
('Syria','Jordan'),
('Syria','Lebanon'),
('Syria','Turkey'),
('Switzerland','Austria'),
('Switzerland','France'),
('Switzerland','Germany'),
('Switzerland','Italy'),
('Switzerland','Liechtenstein'),
('Switzerland','Monaco'),
('Sweden','Finland'),
('Sweden','Norway'),
('Swaziland','Lesotho'),
('Swaziland','Mozambique'),
('Swaziland','South Africa'),
('Suriname','Brazil'),
('Suriname','France'),
('Suriname','Guyana'),
('Sudan','Central African Republic'),
('Sudan','Chad'),
('Sudan','DR Congo'),
('Sudan','Egypt'),
('Sudan','Eritrea'),
('Sudan','Ethiopia'),
('Sudan','Kenya'),
('Sudan','Libya'),
('Sudan','Uganda'),
('Sri Lanka','Bangladesh'),
('Sri Lanka','India'),
('Sri Lanka','Maldives'),
('Spain','Andorra'),
('Spain','France'),
('Spain','Portugal'),
('South Korea','Japan'),
('South Korea','North Korea'),
('South Africa','Botswana'),
('South Africa','Lesotho'),
('South Africa','Mozambique'),
('South Africa','Namibia'),
('South Africa','Swaziland'),
('South Africa','Zimbabwe'),
('Somalia','Djibouti'),
('Somalia','Ethiopia'),
('Somalia','Kenya'),
('Somalia','Seychelles'),
('Solomon Islands','Australia'),
('Solomon Islands','Micronesia'),
('Solomon Islands','Papua New Guinea'),
('Solomon Islands','Vanuatu'),
('Slovakia','Austria'),
('Slovakia','Czech Republic'),
('Slovakia','Hungary'),
('Slovakia','Poland'),
('Slovakia','Ukraine'),
('Slovenia','Austria'),
('Slovenia','Croatia'),
('Slovenia','Hungary'),
('Slovenia','Italy'),
('Singapore','Brunei'),
('Singapore','Cambodia'),
('Singapore','Malaysia'),
('Sierra Leone','Guinea'),
('Sierra Leone','Liberia'),
('Seychelles','Comoros'),
('Seychelles','Maldives'),
('Seychelles','Mauritius'),
('Seychelles','Somalia'),
('Yugoslavia','Albania'),
('Yugoslavia','Bosnia and Herzegovina'),
('Yugoslavia','Bulgaria'),
('Yugoslavia','Croatia'),
('Yugoslavia','Hungary'),
('Yugoslavia','Macedonia'),
('Yugoslavia','Romania'),
('Senegal','Cape Verde'),
('Senegal','Gambia'),
('Senegal','Guinea'),
('Senegal','Guinea-Bissau'),
('Senegal','Mali'),
('Senegal','Mauritania'),
('Saudi Arabia','Iraq'),
('Saudi Arabia','Jordan'),
('Saudi Arabia','Kuwait'),
('Saudi Arabia','Oman'),
('Saudi Arabia','Qatar'),
('Saudi Arabia','United Arab Emirates'),
('Saudi Arabia','Yemen'),
('São Tomé and Príncipe','Cameroon'),
('São Tomé and Príncipe','Equatorial Guinea'),
('São Tomé and Príncipe','Gabon'),
('San Marino','Italy'),
('San Marino','Vatican'),
('Samoa','Fiji'),
('Samoa','Kiribati'),
('Samoa','Tonga'),
('Saint Vincent and the Grenadines','Grenada'),
('Saint Vincent and the Grenadines','Saint Lucia'),
('Saint Vincent and the Grenadines','Trinidad and Tobago'),
('Saint Lucia','Barbados'),
('Saint Lucia','Dominica'),
('Saint Lucia','Saint Kitts and Nevis'),
('Saint Lucia','Saint Vincent and the Grenadines'),
('Saint Kitts and Nevis','Antigua and Barbuda'),
('Saint Kitts and Nevis','Dominica'),
('Saint Kitts and Nevis','Dominican Republic'),
('Saint Kitts and Nevis','Saint Lucia'),
('Rwanda','Burundi'),
('Rwanda','DR Congo'),
('Rwanda','Tanzania'),
('Rwanda','Uganda'),
('Russia','Azerbaijan'),
('Russia','Belarus'),
('Russia','China'),
('Russia','Estonia'),
('Russia','Finland'),
('Russia','Georgia'),
('Russia','Kazakhstan'),
('Russia','Latvia'),
('Russia','Lithuania'),
('Russia','Mongolia'),
('Russia','North Korea'),
('Russia','Norway'),
('Russia','Poland'),
('Russia','Ukraine'),
('Romania','Bulgaria'),
('Romania','Hungary'),
('Romania','Moldova'),
('Romania','Ukraine'),
('Romania','Yugoslavia'),
('Qatar','Bahrain'),
('Qatar','Saudi Arabia'),
('Portugal','France'),
('Portugal','Spain'),
('Poland','Belarus'),
('Poland','Czech Republic'),
('Poland','Germany'),
('Poland','Lithuania'),
('Poland','Russia'),
('Poland','Slovakia'),
('Poland','Ukraine'),
('Philippines','Brunei'),
('Philippines','Indonesia'),
('Philippines','Palau'),
('Peru','Bolivia'),
('Peru','Brazil'),
('Peru','Chile'),
('Peru','Colombia'),
('Peru','Ecuador'),
('Paraguay','Argentina'),
('Paraguay','Bolivia'),
('Paraguay','Brazil'),
('Papua New Guinea','Australia'),
('Papua New Guinea','Indonesia'),
('Papua New Guinea','Palau'),
('Papua New Guinea','Solomon Islands'),
('Panama','Colombia'),
('Panama','Costa Rica'),
('Palau','Papua New Guinea'),
('Palau','Philippines'),
('Pakistan','Afghanistan'),
('Pakistan','China'),
('Pakistan','India'),
('Pakistan','Iran'),
('Oman','Saudi Arabia'),
('Oman','United Arab Emirates'),
('Oman','Yemen'),
('Norway','Finland'),
('Norway','Iceland'),
('Norway','Russia'),
('Norway','Sweden'),
('North Korea','China'),
('North Korea','Japan'),
('North Korea','Russia'),
('North Korea','South Korea'),
('Nigeria','Benin'),
('Nigeria','Cameroon'),
('Nigeria','Chad'),
('Nigeria','Niger'),
('Niger','Algeria'),
('Niger','Benin'),
('Niger','Burkina Faso'),
('Niger','Chad'),
('Niger','Libya'),
('Niger','Mali'),
('Niger','Nigeria'),
('Nicaragua','Costa Rica'),
('Nicaragua','Honduras'),
('New Zealand','Fiji'),
('New Zealand','Tonga'),
('New Zealand','Vanuatu'),
('Netherlands','Belgium'),
('Netherlands','Denmark'),
('Netherlands','Germany'),
('Netherlands','Ireland'),
('Netherlands','United Kingdom'),
('Nepal','China'),
('Nepal','India'),
('Nauru','Marshall Islands'),
('Nauru','Micronesia'),
('Nauru','Vanuatu'),
('Namibia','Angola'),
('Namibia','Botswana'),
('Namibia','South Africa'),
('Namibia','Zambia'),
('Mozambique','Malawi'),
('Mozambique','South Africa'),
('Mozambique','Swaziland'),
('Mozambique','Tanzania'),
('Mozambique','Zambia'),
('Mozambique','Zimbabwe'),
('Morocco','Algeria'),
('Morocco','Mauritania'),
('Mongolia','China'),
('Mongolia','Russia'),
('Moldova','Romania'),
('Moldova','Ukraine'),
('Monaco','France'),
('Monaco','Switzerland'),
('Mexico','Belize'),
('Mexico','Guatemala'),
('Mexico','United States'),
('Mauritius','Madagascar'),
('Mauritius','Seychelles'),
('Mauritania','Algeria'),
('Mauritania','Mali'),
('Mauritania','Morocco'),
('Mauritania','Senegal'),
('Malta','Albania'),
('Malta','Tunisia'),
('Malta','Vatican'),
('Mali','Algeria'),
('Mali','Burkina Faso'),
('Mali','Guinea'),
('Mali','Ivory Coast'),
('Mali','Mauritania'),
('Mali','Niger'),
('Mali','Senegal'),
('Maldives','Seychelles'),
('Maldives','Sri Lanka'),
('Malaysia','Brunei'),
('Malaysia','Indonesia'),
('Malaysia','Singapore'),
('Malaysia','Thailand'),
('Malawi','Mozambique'),
('Malawi','Tanzania'),
('Malawi','Zambia'),
('Madagascar','Comoros'),
('Madagascar','Mauritius'),
('Macedonia','Albania'),
('Macedonia','Bulgaria'),
('Macedonia','Greece'),
('Macedonia','Yugoslavia'),
('Luxembourg','Belgium'),
('Luxembourg','France'),
('Luxembourg','Germany'),
('Lithuania','Belarus'),
('Lithuania','Latvia'),
('Lithuania','Poland'),
('Lithuania','Russia'),
('Liechtenstein','Austria'),
('Liechtenstein','Switzerland'),
('Libya','Algeria'),
('Libya','Chad'),
('Libya','Egypt'),
('Libya','Niger'),
('Libya','Sudan'),
('Libya','Tunisia'),
('Liberia','Guinea'),
('Liberia','Ivory Coast'),
('Liberia','Sierra Leone'),
('Lesotho','South Africa'),
('Lesotho','Swaziland'),
('Lebanon','Cyprus'),
('Lebanon','Israel'),
('Lebanon','Syria'),
('Latvia','Belarus'),
('Latvia','Estonia'),
('Latvia','Lithuania'),
('Latvia','Russia'),
('Laos','Cambodia'),
('Laos','China'),
('Laos','Myanmar'),
('Laos','Thailand'),
('Laos','Vietnam'),
('Kyrgyzstan','China'),
('Kyrgyzstan','Kazakhstan'),
('Kyrgyzstan','Tajikistan'),
('Kyrgyzstan','Uzbekistan'),
('Kuwait','Iraq'),
('Kuwait','Saudi Arabia'),
('Kiribati','Fiji'),
('Kiribati','Samoa'),
('Kiribati','Tonga'),
('Kenya','Ethiopia'),
('Kenya','Somalia'),
('Kenya','Sudan'),
('Kenya','Tanzania'),
('Kenya','Uganda'),
('Kazakhstan','China'),
('Kazakhstan','Kyrgyzstan'),
('Kazakhstan','Russia'),
('Kazakhstan','Turkmenistan'),
('Kazakhstan','Uzbekistan'),
('Jordan','Iraq'),
('Jordan','Israel'),
('Jordan','Saudi Arabia'),
('Jordan','Syria'),
('Japan','North Korea'),
('Japan','South Korea'),
('Jamaica','Bahamas'),
('Jamaica','Cuba'),
('Jamaica','Dominican Republic'),
('Jamaica','Haiti'),
('Italy','Austria'),
('Italy','France'),
('Italy','San Marino'),
('Italy','Slovenia'),
('Italy','Switzerland'),
('Italy','Vatican'),
('Israel','Cyprus'),
('Israel','Egypt'),
('Israel','Jordan'),
('Israel','Lebanon'),
('Israel','Syria'),
('Ireland','Iceland'),
('Ireland','Netherlands'),
('Ireland','United Kingdom'),
('Iraq','Iran'),
('Iraq','Jordan'),
('Iraq','Kuwait'),
('Iraq','Saudi Arabia'),
('Iraq','Syria'),
('Iraq','Turkey'),
('Iran','Afghanistan'),
('Iran','Armenia'),
('Iran','Azerbaijan'),
('Iran','Iraq'),
('Iran','Pakistan'),
('Iran','Turkey'),
('Iran','Turkmenistan'),
('Indonesia','Australia'),
('Indonesia','Malaysia'),
('Indonesia','Papua New Guinea'),
('Indonesia','Philippines'),
('India','Bangladesh'),
('India','Bhutan'),
('India','China'),
('India','Myanmar'),
('India','Nepal'),
('India','Pakistan'),
('India','Sri Lanka'),
('Iceland','Canada'),
('Iceland','Ireland'),
('Iceland','Norway'),
('Iceland','United Kingdom'),
('Hungary','Austria'),
('Hungary','Croatia'),
('Hungary','Romania'),
('Hungary','Slovakia'),
('Hungary','Slovenia'),
('Hungary','Ukraine'),
('Hungary','Yugoslavia'),
('Honduras','El Salvador'),
('Honduras','Guatemala'),
('Honduras','Nicaragua'),
('Haiti','Dominican Republic'),
('Haiti','Jamaica'),
('Guyana','Brazil'),
('Guyana','Suriname'),
('Guyana','Venezuela'),
('Guinea-Bissau','Cape Verde'),
('Guinea-Bissau','Gambia'),
('Guinea-Bissau','Guinea'),
('Guinea-Bissau','Senegal'),
('Guinea','Guinea-Bissau'),
('Guinea','Ivory Coast'),
('Guinea','Liberia'),
('Guinea','Mali'),
('Guinea','Senegal'),
('Guinea','Sierra Leone'),
('Guatemala','Belize'),
('Guatemala','El Salvador'),
('Guatemala','Honduras'),
('Guatemala','Mexico'),
('Grenada','Saint Vincent and the Grenadines'),
('Grenada','Trinidad and Tobago'),
('Greece','Albania'),
('Greece','Bulgaria'),
('Greece','Macedonia'),
('Greece','Turkey'),
('Ghana','Burkina Faso'),
('Ghana','Ivory Coast'),
('Ghana','Togo'),
('Germany','Austria'),
('Germany','Belgium'),
('Germany','Czech Republic'),
('Germany','Denmark'),
('Germany','France'),
('Germany','Luxembourg'),
('Germany','Netherlands'),
('Germany','Poland'),
('Germany','Switzerland'),
('Georgia','Armenia'),
('Georgia','Azerbaijan'),
('Georgia','Russia'),
('Georgia','Turkey'),
('Gambia','Cape Verde'),
('Gambia','Guinea-Bissau'),
('Gambia','Senegal'),
('Gabon','Cameroon'),
('Gabon','Equatorial Guinea'),
('Gabon','Republic of the Congo'),
('Gabon','São Tomé and Príncipe'),
('France','Andorra'),
('France','Belgium'),
('France','Brazil'),
('France','Germany'),
('France','Italy'),
('France','Luxembourg'),
('France','Monaco'),
('France','Portugal'),
('France','Spain'),
('France','Suriname'),
('France','Switzerland'),
('Finland','Norway'),
('Finland','Russia'),
('Finland','Sweden'),
('Fiji','Kiribati'),
('Fiji','New Zealand'),
('Fiji','Samoa'),
('Fiji','Tonga'),
('Fiji','Vanuatu'),
('Ethiopia','Djibouti'),
('Ethiopia','Eritrea'),
('Ethiopia','Kenya'),
('Ethiopia','Somalia'),
('Ethiopia','Sudan'),
('Estonia','Latvia'),
('Estonia','Russia'),
('Eritrea','Djibouti'),
('Eritrea','Ethiopia'),
('Eritrea','Sudan'),
('Equatorial Guinea','Cameroon'),
('Equatorial Guinea','Gabon'),
('Equatorial Guinea','São Tomé and Príncipe'),
('El Salvador','Guatemala'),
('El Salvador','Honduras'),
('Egypt','Israel'),
('Egypt','Libya'),
('Egypt','Sudan'),
('Ecuador','Colombia'),
('Ecuador','Peru'),
('Dominican Republic','Haiti'),
('Dominican Republic','Jamaica'),
('Dominican Republic','Saint Kitts and Nevis'),
('Dominica','Antigua and Barbuda'),
('Dominica','Saint Kitts and Nevis'),
('Dominica','Saint Lucia'),
('Djibouti','Eritrea'),
('Djibouti','Ethiopia'),
('Djibouti','Somalia'),
('Denmark','Germany'),
('Denmark','Netherlands'),
('Czech Republic','Austria'),
('Czech Republic','Germany'),
('Czech Republic','Poland'),
('Czech Republic','Slovakia'),
('Cyprus','Israel'),
('Cyprus','Lebanon'),
('Cyprus','Syria'),
('Cuba','Bahamas'),
('Cuba','Jamaica'),
('Croatia','Bosnia and Herzegovina'),
('Croatia','Hungary'),
('Croatia','Slovenia'),
('Croatia','Yugoslavia'),
('Ivory Coast','Burkina Faso'),
('Ivory Coast','Ghana'),
('Ivory Coast','Guinea'),
('Ivory Coast','Liberia'),
('Ivory Coast','Mali'),
('Costa Rica','Nicaragua'),
('Costa Rica','Panama'),
('DR Congo','Angola'),
('DR Congo','Burundi'),
('DR Congo','Central African Republic'),
('DR Congo','Republic of the Congo'),
('DR Congo','Rwanda'),
('DR Congo','Sudan'),
('DR Congo','Tanzania'),
('DR Congo','Uganda'),
('DR Congo','Zambia'),
('Republic of the Congo','Angola'),
('Republic of the Congo','Cameroon'),
('Republic of the Congo','Central African Republic'),
('Republic of the Congo','DR Congo'),
('Republic of the Congo','Gabon'),
('Comoros','Madagascar'),
('Comoros','Seychelles'),
('Colombia','Brazil'),
('Colombia','Ecuador'),
('Colombia','Panama'),
('Colombia','Peru'),
('Colombia','Venezuela'),
('China','Afghanistan'),
('China','Bhutan'),
('China','India'),
('China','Kazakhstan'),
('China','Kyrgyzstan'),
('China','Laos'),
('China','Mongolia'),
('China','Myanmar'),
('China','Nepal'),
('China','North Korea'),
('China','Pakistan'),
('China','Russia'),
('China','Tajikistan'),
('China','Vietnam'),
('Chile','Argentina'),
('Chile','Bolivia'),
('Chile','Peru'),
('Chad','Cameroon'),
('Chad','Central African Republic'),
('Chad','Libya'),
('Chad','Niger'),
('Chad','Nigeria'),
('Chad','Sudan'),
('Central African Republic','Cameroon'),
('Central African Republic','Chad'),
('Central African Republic','DR Congo'),
('Central African Republic','Republic of the Congo'),
('Central African Republic','Sudan'),
('Cape Verde','Gambia'),
('Cape Verde','Guinea-Bissau'),
('Cape Verde','Senegal'),
('Canada','Iceland'),
('Canada','United States'),
('Cameroon','Central African Republic'),
('Cameroon','Chad'),
('Cameroon','Equatorial Guinea'),
('Cameroon','Gabon'),
('Cameroon','Nigeria'),
('Cameroon','Republic of the Congo'),
('Cameroon','São Tomé and Príncipe'),
('Cambodia','Laos'),
('Cambodia','Singapore'),
('Cambodia','Thailand'),
('Cambodia','Vietnam'),
('Myanmar','Bangladesh'),
('Myanmar','China'),
('Myanmar','India'),
('Myanmar','Laos'),
('Myanmar','Thailand'),
('Burundi','DR Congo'),
('Burundi','Rwanda'),
('Burundi','Tanzania'),
('Burkina Faso','Benin'),
('Burkina Faso','Ghana'),
('Burkina Faso','Ivory Coast'),
('Burkina Faso','Mali'),
('Burkina Faso','Niger'),
('Burkina Faso','Togo'),
('Bulgaria','Greece'),
('Bulgaria','Macedonia'),
('Bulgaria','Romania'),
('Bulgaria','Turkey'),
('Bulgaria','Yugoslavia'),
('Brunei','Malaysia'),
('Brunei','Philippines'),
('Brunei','Singapore'),
('Brazil','Argentina'),
('Brazil','Bolivia'),
('Brazil','Colombia'),
('Brazil','France'),
('Brazil','Guyana'),
('Brazil','Paraguay'),
('Brazil','Peru'),
('Brazil','Suriname'),
('Brazil','Uruguay'),
('Brazil','Venezuela'),
('Botswana','Namibia'),
('Botswana','South Africa'),
('Botswana','Zimbabwe'),
('Bosnia and Herzegovina','Croatia'),
('Bosnia and Herzegovina','Yugoslavia'),
('Bolivia','Argentina'),
('Bolivia','Brazil'),
('Bolivia','Chile'),
('Bolivia','Paraguay'),
('Bolivia','Peru'),
('Bhutan','China'),
('Bhutan','India'),
('Benin','Burkina Faso'),
('Benin','Niger'),
('Benin','Nigeria'),
('Benin','Togo'),
('Belize','Guatemala'),
('Belize','Mexico'),
('Belgium','France'),
('Belgium','Germany'),
('Belgium','Luxembourg'),
('Belgium','Netherlands'),
('Belarus','Latvia'),
('Belarus','Lithuania'),
('Belarus','Poland'),
('Belarus','Russia'),
('Belarus','Ukraine'),
('Barbados','Saint Lucia'),
('Barbados','Trinidad and Tobago'),
('Bangladesh','India'),
('Bangladesh','Myanmar'),
('Bangladesh','Sri Lanka'),
('Bahrain','Qatar'),
('Bahrain','United Arab Emirates'),
('Bahamas','Cuba'),
('Bahamas','Jamaica'),
('Azerbaijan','Armenia'),
('Azerbaijan','Georgia'),
('Azerbaijan','Iran'),
('Azerbaijan','Russia'),
('Azerbaijan','Turkey'),
('Austria','Czech Republic'),
('Austria','Germany'),
('Austria','Hungary'),
('Austria','Italy'),
('Austria','Liechtenstein'),
('Austria','Slovakia'),
('Austria','Slovenia'),
('Austria','Switzerland'),
('Australia','Indonesia'),
('Australia','Papua New Guinea'),
('Australia','Solomon Islands'),
('Armenia','Azerbaijan'),
('Armenia','Georgia'),
('Armenia','Iran'),
('Armenia','Turkey'),
('Argentina','Bolivia'),
('Argentina','Brazil'),
('Argentina','Chile'),
('Argentina','Paraguay'),
('Argentina','Uruguay'),
('Antigua and Barbuda','Dominica'),
('Antigua and Barbuda','Saint Kitts and Nevis'),
('Angola','DR Congo'),
('Angola','Namibia'),
('Angola','Republic of the Congo'),
('Angola','Zambia'),
('Andorra','France'),
('Andorra','Spain'),
('Algeria','Libya'),
('Algeria','Mali'),
('Algeria','Mauritania'),
('Algeria','Morocco'),
('Algeria','Niger'),
('Algeria','Tunisia'),
('Albania','Greece'),
('Albania','Macedonia'),
('Albania','Malta'),
('Albania','Yugoslavia'),
('Afghanistan','China'),
('Afghanistan','Iran'),
('Afghanistan','Pakistan'),
('Afghanistan','Tajikistan'),
('Afghanistan','Turkmenistan'),
('Afghanistan','Uzbekistan');

-- Voting closes every day at 18:00 UTC (21:00 in Turkey).
create extension if not exists pg_cron;
select cron.schedule('dunya-fethi-gun-sonu', '0 18 * * *', 'select public.close_day()');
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

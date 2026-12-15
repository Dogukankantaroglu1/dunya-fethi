-- Newer Supabase projects do not grant table access to the API roles automatically.
grant usage on schema public to anon, authenticated;
grant select on public.game, public.owners, public.adj, public.log, public.settings to anon, authenticated;
grant select on public.votes, public.rebels to authenticated;

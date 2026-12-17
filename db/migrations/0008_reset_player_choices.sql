-- Clear every player choice made before launch: homelands, votes, rebellions and predictions.
-- The map (owners, adj) and the game clock are left as they are.
delete from public.votes;
delete from public.rebels;
delete from public.predictions;
delete from public.profiles;
select public.refresh_pulse();

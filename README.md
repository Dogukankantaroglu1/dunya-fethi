# World Conquest

Every day, everyone votes: **who should invade whom today?** The winner swallows its neighbor and the map changes color. Swallowed countries can rebel and win back their independence. In the end, one empire remains. **Launch: 1 January 2027, midnight Turkey time.** The board is the world of 1453, the year Constantinople fell: 155 kingdoms, empires, city-states and peoples on a parchment globe.

Players pick a permanent homeland, build daily voting streaks, predict the day's conqueror to earn badges (Seer, Strategist, Oracle, Prophet), and can rewind the map to any past day. Voting is secret until the daily close. The map is the world of 1453 (155 realms), with a ticker of events from the 1450s.

- `index.html`, `app.js`, `config.js`: the multiplayer site (Google sign-in, Supabase)
- `supabase.sql`: database, vote rules and the daily close at 18:00 UTC
- `world1453.json`, `adj.json`, `events1453.json`: 1453 map, neighbor links, 1450s events
- `demo/`: a serverless demo with simulated players, saved in one browser
- `tools/`: scripts that build the map and the neighbor links

## How a day works
1. Each Google account gets one invasion vote (attacker → neighbor) and one rebellion vote (a swallowed country should break free). Votes can be changed until closing.
2. At 18:00 UTC (21:00 Turkey) the day closes. A job runs `tick()` every minute; `close_day()` acts only once `game.closes_at` has passed, so a repeated run does nothing and a missed run is caught up on the next minute. Ties are broken by an md5 lot anyone can recompute. Then the most-voted invasion happens (ties by lot, no votes means peace) and the target empire's whole territory goes to the winner.
3. Then the most-backed rebellion succeeds if at least 40% of that day's voters backed it (`settings.rebel_share`).
4. The site generates a shareable "map of the day" image (1200×675) after every close.

## Setup (about 20–30 minutes, all free tiers)

### 1. Supabase
1. Create a project at https://supabase.com (region: Central EU or wherever your players are).
2. Open **SQL Editor**, paste all of `supabase.sql` and run it.
   - If `create extension pg_cron` fails, enable `pg_cron` under **Database > Extensions** and run the last two lines again.
3. Copy the **Project URL** and the **anon public** key from **Project Settings > API** into `config.js`. Never put the `service_role` key there.

### 2. Google sign-in
1. In https://console.cloud.google.com create a project.
2. **APIs & Services > OAuth consent screen**: type "External", app name "World Conquest". Publish the app (**In production**), otherwise only test users can sign in.
3. **Credentials > Create credentials > OAuth client ID**, type "Web application". Authorized redirect URI: `https://YOUR-PROJECT.supabase.co/auth/v1/callback` (Supabase shows the exact URL on its Google provider page).
4. Paste the Client ID and secret into Supabase under **Authentication > Sign In / Providers > Google** and enable it.

### 3. Hosting
Any static host works. Options:
- **GitHub Pages:** repository **Settings > Pages**, deploy from `main`, folder `/ (root)`. The demo is then at `/demo/`.
- **Netlify Drop:** drag this folder onto https://app.netlify.com/drop.

Then in Supabase **Authentication > URL Configuration**, set **Site URL** to your site's address and add it to **Redirect URLs**.

### 4. Try it
Sign in, vote, then close the day by hand in the SQL Editor: `update public.game set closes_at = now(); select public.tick();`

## Automatic database updates
Database changes live in `db/migrations/` as numbered SQL files. On every push to `main` that touches them, the **Database migrations** GitHub Action applies the new files to Supabase (`scripts/migrate.sh`, tracked in `ops.migrations`). It needs one repository secret:

- `SUPABASE_DB_URL`: in Supabase click **Connect**, copy the **Session pooler** URI and put your database password in place of `[YOUR-PASSWORD]`.

To change the database, add a new file such as `db/migrations/0004_something.sql`. Never edit a file that has already been applied. `supabase.sql` stays as the full schema for fresh installs.

## Admin (SQL Editor)
- Today's votes (admin only; hidden from players until closing): `select * from public.tally(); select * from public.rebel_tally();`
- Rebellion threshold (e.g. 30%): `update public.settings set rebel_share = 0.3;`
- Closing hour (e.g. 20:00 UTC), from the next day on: `update public.settings set close_hour_utc = 20;`
- Check the minute job: `select status, start_time from cron.job_run_details order by start_time desc limit 5;`
- Change the launch time: `update public.game set starts_at = '2027-01-01 00:00:00+03';`
- Restart the game:
  ```sql
  delete from public.votes; delete from public.rebels; delete from public.predictions; delete from public.log;
  update public.owners set emp = t;
  update public.game set day = 1, winner = null, started_at = now(), closes_at = public.next_close(greatest(now(), starts_at));
  select public.tick();
  ```

## Notes
- Secret ballot: players never see vote counts while voting is open; after closing the chronicle shows the result and totals. Who voted for what is never shown.
- Rules (neighbors, game over, rebellion eligibility) are also enforced in the database.
- Load: visitors poll one cached row (`public.pulse`, refreshed every minute) every ~2 minutes with jitter. The map and chronicle come from `data/state.json`, written by the **Publish map state** Action after each close and served by GitHub Pages; the database is used only until that file is current. Libraries are served from `vendor/`, not a CDN.
- Only Google accounts can vote (checked in the database), and a vote can be changed at most once every 2 seconds.
- Supabase's free plan covers 50,000 monthly active users.
- With rebellions the game can take noticeably longer than 189 days; raise `rebel_share` to speed it up.

## Map data
The 1453 borders are derived from [historical-basemaps](https://github.com/aourednik/historical-basemaps) (GPL-3.0) and Natural Earth (public domain). See `tools/1453/README.md`.

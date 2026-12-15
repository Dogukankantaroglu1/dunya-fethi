#!/usr/bin/env bash
# Writes data/state.json (map owners, chronicle, citizens per empire) from the database.
# The site reads this static file from GitHub Pages, so a traffic spike does not hit Supabase.
# No user ids or individual votes are exported.
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL to the Supabase connection string}"
DATABASE_URL="$(printf '%s\n' "$DATABASE_URL" | sed '/^[[:space:]]*$/d' | head -n1 | tr -d '[:space:]')"
if ! [[ "$DATABASE_URL" =~ ^postgres(ql)?://[^:/@]+:[^@]+@[^@/]+/[^@]*$ ]]; then
  echo "SUPABASE_DB_URL is not in the form postgresql://USER:PASSWORD@HOST:PORT/postgres" >&2
  exit 1
fi
cd "$(dirname "$0")/.."
mkdir -p data
psql "$DATABASE_URL" -X -q -tA -v ON_ERROR_STOP=1 -c "select json_build_object(
  'day', (select day from public.game where id = 1),
  'owners', (select json_object_agg(t, emp order by t) from public.owners),
  'log', (select coalesce(json_agg(json_build_object('day', day, 'a', a, 't', t, 'v', v, 'tot', tot, 'n', n,
            'tie', tie, 'r', r, 'rfrom', rfrom, 'rv', rv, 'at', at) order by day), '[]') from public.log),
  'citizens', (select coalesce(json_object_agg(emp, n), '{}') from public.citizens()))" \
  2> >(sed -E "s#(user|tenant/user) [^ ]+#\\1 (hidden)#g" >&2) > data/state.json.tmp
mv data/state.json.tmp data/state.json
echo "Exported day $(grep -o '"day" : [0-9]*' data/state.json | head -1)"

#!/usr/bin/env bash
# Applies every file in db/migrations that has not been applied yet, in name order.
# Each file runs in one transaction together with its bookkeeping row in ops.migrations.
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL to the Supabase connection string}"
# Use only the first non-empty line, without spaces (pasted secrets often carry extra lines).
DATABASE_URL="$(printf '%s\n' "$DATABASE_URL" | sed '/^[[:space:]]*$/d' | head -n1 | tr -d '[:space:]')"
# Refuse a malformed URL before connecting, so an error message can never print the password.
if ! [[ "$DATABASE_URL" =~ ^postgres(ql)?://[^:/@]+:[^@]+@[^@/]+/[^@]*$ ]]; then
  echo "SUPABASE_DB_URL is not in the form postgresql://USER:PASSWORD@HOST:PORT/postgres" >&2
  exit 1
fi
cd "$(dirname "$0")/.."
psql_() { psql "$DATABASE_URL" -X -q -v ON_ERROR_STOP=1 "$@" 2> >(sed -E "s#(user|tenant/user) [^ ]+#\\1 (hidden)#g" >&2); }

psql_ -c "create schema if not exists ops;
create table if not exists ops.migrations(name text primary key, applied_at timestamptz not null default now());
revoke all on schema ops from public;"

# A database that was set up by hand from supabase.sql already has the initial schema.
psql_ -c "insert into ops.migrations(name) select '0001_initial.sql' where to_regclass('public.game') is not null on conflict do nothing;"

for f in $(ls db/migrations/*.sql | sort); do
  n=$(basename "$f")
  if [ -n "$(psql_ -tA -c "select 1 from ops.migrations where name = '$n'")" ]; then
    echo "Already applied: $n"
  else
    echo "Applying: $n"
    psql_ --single-transaction -f "$f" -c "insert into ops.migrations(name) values ('$n')"
  fi
done
echo "Database is up to date."

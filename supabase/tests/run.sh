#!/usr/bin/env bash
# Teste schema.sql + connexions.sql + organisations.sql + collect.sql sur un Postgres jetable.
# Usage : bash supabase/tests/run.sh   (PostgreSQL ≥ 15 installé localement)
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/.." && pwd)"
bin="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)"
bin="${PG_BIN:-$bin}"
dir="$(mktemp -d)"
port="${PG_TEST_PORT:-54329}"
run() { if [ "$(id -u)" = 0 ]; then su postgres -s /bin/bash -c "$*"; else bash -c "$*"; fi; }
[ "$(id -u)" = 0 ] && chown postgres "$dir"
cleanup() { run "'$bin/pg_ctl' -D '$dir/data' stop -m fast" >/dev/null 2>&1 || true; rm -rf "$dir"; }
trap cleanup EXIT
run "'$bin/initdb' -D '$dir/data' -U postgres -A trust >/dev/null"
run "'$bin/pg_ctl' -D '$dir/data' -o '-p $port -k $dir -c listen_addresses=' -l '$dir/log' start >/dev/null"
psql_() { run "psql -h '$dir' -p $port -U postgres -d postgres -v ON_ERROR_STOP=1 -q -o /dev/null $*"; }
for file in "$here/stub-supabase.sql" "$root/schema.sql" "$root/connexions.sql" "$root/organisations.sql" "$here/organisations.test.sql" "$root/collect.sql" "$here/collect.test.sql"; do
  echo "→ $(basename "$file")"
  psql_ "-f '$file'"
done

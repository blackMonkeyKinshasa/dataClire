#!/usr/bin/env bash
# Arrête la pile Supabase locale sans Docker (voir start.sh).
here="$(cd "$(dirname "$0")" && pwd)"
work="$(cd "$here/../.." && pwd)/.supabase-native"
pgbin="${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
for name in gateway postgrest gotrue mailpit; do
  [ -f "$work/$name.pid" ] && kill "$(cat "$work/$name.pid")" 2>/dev/null; rm -f "$work/$name.pid"
done
if [ -d "$work/pg/data" ]; then
  if [ "$(id -u)" = 0 ]; then su postgres -s /bin/bash -c "'$pgbin/pg_ctl' -D '$work/pg/data' stop -m fast"; else "$pgbin/pg_ctl" -D "$work/pg/data" stop -m fast; fi
fi

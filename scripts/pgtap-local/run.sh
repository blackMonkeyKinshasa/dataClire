#!/usr/bin/env bash
# Rejoue supabase/migrations/*.sql puis supabase/tests/database/*.test.sql sur un
# PostgreSQL local jetable (≥ 15, extension pgTAP installée), sans Docker.
# Usage : bash scripts/pgtap-local/run.sh [motif-de-test]
# La référence reste la CI : supabase start && supabase test db.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../../supabase" && pwd)"
bin="${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
port="${PG_TEST_PORT:-54339}"
dir="$(mktemp -d)"
run() { if [ "$(id -u)" = 0 ]; then su postgres -s /bin/bash -c "$*"; else bash -c "$*"; fi; }
[ "$(id -u)" = 0 ] && chown postgres "$dir" && chmod 755 "$dir"
cleanup() { run "'$bin/pg_ctl' -D '$dir/data' stop -m fast" >/dev/null 2>&1 || true; rm -rf "$dir"; }
trap cleanup EXIT
run "'$bin/initdb' -D '$dir/data' -U postgres -A trust >/dev/null"
run "'$bin/pg_ctl' -D '$dir/data' -o '-p $port -k $dir -c listen_addresses=' -l '$dir/log' start >/dev/null"
psql_() { run "PGOPTIONS='-c client_min_messages=warning' psql -h '$dir' -p $port -U postgres -d postgres -X -v ON_ERROR_STOP=1 -q $*"; }

psql_ "-o /dev/null -f '$here/stub.sql'"
for file in "$root"/migrations/*.sql; do
  echo "→ migration $(basename "$file")"
  psql_ "-o /dev/null -f '$file'"
done
failed=0
for file in "$root"/tests/database/*${1:-}*.test.sql; do
  out="$(psql_ "-t -A -f '$file'" 2>&1)" || { echo "$out"; failed=1; continue; }
  total="$(grep -cE '^(not )?ok ' <<<"$out" || true)"
  bad="$(grep -E '^not ok ' <<<"$out" || true)"
  if [ -n "$bad" ]; then
    echo "✗ $(basename "$file")"; echo "$out" | grep -E -A6 '^not ok '; failed=1
  else
    echo "✓ $(basename "$file") ($total tests)"
  fi
done
exit $failed

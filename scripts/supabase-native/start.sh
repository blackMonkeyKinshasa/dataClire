#!/usr/bin/env bash
# Pile Supabase locale SANS Docker, pour les environnements où `supabase start` ne peut
# pas télécharger ses images (session cloud au réseau filtré, par exemple).
#
#   PostgreSQL local (≥ 15) · GoTrue (connexion) · PostgREST (API) · Mailpit (e-mails)
#   · passerelle Node sur :54321 qui imite Kong et un stockage minimal.
#
# Usage : bash scripts/supabase-native/start.sh        (arrêt : stop.sh)
# Sur un poste avec Docker, préférer : supabase start
#
# Données dans .supabase-native/ (jamais versionné). Remis à zéro à chaque démarrage,
# puis toutes les migrations de supabase/migrations/ sont rejouées.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
work="$root/.supabase-native"
bin="$work/bin"
pgbin="${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
DB_PORT=54322 AUTH_PORT=9999 REST_PORT=3001 SMTP_PORT=54325 MAIL_PORT=54324 API_PORT=54321
JWT_SECRET="super-secret-jwt-token-with-at-least-32-characters-long"   # clé de test publique de Supabase CLI
GOTRUE_VERSION=v2.170.0 POSTGREST_VERSION=v12.2.3

mkdir -p "$bin" "$work/logs"
run_pg() { if [ "$(id -u)" = 0 ]; then su postgres -s /bin/bash -c "$*"; else bash -c "$*"; fi; }

# 1. Binaires (GitHub releases)
[ -x "$bin/gotrue" ] || { curl -sSfL "https://github.com/supabase/auth/releases/download/$GOTRUE_VERSION/auth-$GOTRUE_VERSION-x86.tar.gz" | tar xz -C "$bin"; }
[ -x "$bin/postgrest" ] || { curl -sSfL "https://github.com/PostgREST/postgrest/releases/download/$POSTGREST_VERSION/postgrest-$POSTGREST_VERSION-linux-static-x64.tar.xz" | tar xJ -C "$bin"; }
[ -x "$bin/mailpit" ] || { curl -sSfL https://github.com/axllent/mailpit/releases/latest/download/mailpit-linux-amd64.tar.gz | tar xz -C "$bin" mailpit; }

# 2. Clés (JWT HS256 signés avec la clé de test)
keys="$(node -e '
const c = require("node:crypto"); const s = process.argv[1];
const b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const sign = (role) => { const h = b({alg:"HS256",typ:"JWT"}), p = b({iss:"supabase-demo",role,exp:1983812996});
  return h + "." + p + "." + c.createHmac("sha256", s).update(h + "." + p).digest("base64url"); };
console.log(sign("anon") + " " + sign("service_role"));' "$JWT_SECRET")"
ANON_KEY="${keys% *}" SERVICE_KEY="${keys#* }"

# 3. Arrêt d'une pile précédente, base neuve
bash "$here/stop.sh" >/dev/null 2>&1 || true
rm -rf "$work/pg" "$work/storage"
mkdir -p "$work/pg" "$work/storage"
[ "$(id -u)" = 0 ] && chown postgres "$work/pg"
run_pg "'$pgbin/initdb' -D '$work/pg/data' -U postgres -A trust >/dev/null"
run_pg "'$pgbin/pg_ctl' -D '$work/pg/data' -o '-p $DB_PORT -c listen_addresses=127.0.0.1 -k /tmp' -l '$work/pg/postgres.log' start >/dev/null"
psql_() { psql "postgresql://postgres@127.0.0.1:$DB_PORT/postgres" -X -q -v ON_ERROR_STOP=1 "$@"; }
export PGOPTIONS='-c client_min_messages=warning'
psql_ -f "$here/bootstrap.sql"

# 4. Schéma auth (migrations de GoTrue), puis migrations du projet
export GOTRUE_DB_DRIVER=postgres
export DATABASE_URL="postgres://supabase_auth_admin:postgres@127.0.0.1:$DB_PORT/postgres?sslmode=disable"
export GOTRUE_DB_MIGRATIONS_PATH="$bin/migrations"
export API_EXTERNAL_URL="http://127.0.0.1:$API_PORT/auth/v1"
export GOTRUE_API_HOST=127.0.0.1 PORT=$AUTH_PORT
export GOTRUE_SITE_URL="${SITE_URL:-http://localhost:3000}"
export GOTRUE_URI_ALLOW_LIST="http://localhost:3000/**,http://127.0.0.1:3000/**,http://localhost:3100/**,http://127.0.0.1:3100/**"
export GOTRUE_JWT_SECRET="$JWT_SECRET" GOTRUE_JWT_EXP=3600 GOTRUE_JWT_AUD=authenticated
export GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated GOTRUE_JWT_ADMIN_ROLES=service_role
export GOTRUE_DISABLE_SIGNUP=false GOTRUE_EXTERNAL_EMAIL_ENABLED=true GOTRUE_MAILER_AUTOCONFIRM=true
export GOTRUE_EXTERNAL_ANONYMOUS_USERS_ENABLED=true GOTRUE_EXTERNAL_PHONE_ENABLED=false
export GOTRUE_MFA_TOTP_ENROLL_ENABLED=true GOTRUE_MFA_TOTP_VERIFY_ENABLED=true
export GOTRUE_SMTP_HOST=127.0.0.1 GOTRUE_SMTP_PORT=$SMTP_PORT GOTRUE_SMTP_ADMIN_EMAIL=noreply@dataclira.local GOTRUE_SMTP_SENDER_NAME=DataClira
export GOTRUE_MAILER_OTP_EXP=600 GOTRUE_MAILER_OTP_LENGTH=6
export GOTRUE_MAILER_SUBJECTS_MAGIC_LINK="Votre code de connexion DataClira" GOTRUE_MAILER_SUBJECTS_CONFIRMATION="Votre code DataClira"
export GOTRUE_MAILER_TEMPLATES_MAGIC_LINK="http://127.0.0.1:$API_PORT/templates/magic_link.html"
export GOTRUE_MAILER_TEMPLATES_CONFIRMATION="http://127.0.0.1:$API_PORT/templates/confirmation.html"
export GOTRUE_MAILER_SUBJECTS_INVITE="Invitation à rejoindre une organisation sur DataClira"
export GOTRUE_MAILER_TEMPLATES_INVITE="http://127.0.0.1:$API_PORT/templates/invite.html"
export GOTRUE_RATE_LIMIT_EMAIL_SENT=1000 GOTRUE_RATE_LIMIT_OTP=1000 GOTRUE_RATE_LIMIT_ANONYMOUS_USERS=1000 GOTRUE_SMTP_MAX_FREQUENCY=1s
export GOTRUE_LOG_LEVEL=warn
if [ -n "${GOOGLE_CLIENT_ID:-}" ]; then
  export GOTRUE_EXTERNAL_GOOGLE_ENABLED=true GOTRUE_EXTERNAL_GOOGLE_CLIENT_ID="$GOOGLE_CLIENT_ID"
  export GOTRUE_EXTERNAL_GOOGLE_SECRET="$GOOGLE_SECRET" GOTRUE_EXTERNAL_GOOGLE_REDIRECT_URI="$API_EXTERNAL_URL/callback"
fi
"$bin/gotrue" migrate >"$work/logs/gotrue-migrate.log" 2>&1
psql_ -f "$here/post-auth.sql"
for file in "$root"/supabase/migrations/*.sql; do
  echo "→ migration $(basename "$file")"
  psql_ -f "$file"
done

# 5. Services
cd "$work"
nohup "$bin/mailpit" --smtp "127.0.0.1:$SMTP_PORT" --listen "127.0.0.1:$MAIL_PORT" >"$work/logs/mailpit.log" 2>&1 &
echo $! >"$work/mailpit.pid"
nohup "$bin/gotrue" serve >"$work/logs/gotrue.log" 2>&1 &
echo $! >"$work/gotrue.pid"
cat >"$work/postgrest.conf" <<EOF
db-uri = "postgres://authenticator:postgres@127.0.0.1:$DB_PORT/postgres"
db-schemas = "public,storage,graphql_public"
db-anon-role = "anon"
db-extra-search-path = "public,extensions"
jwt-secret = "$JWT_SECRET"
server-host = "127.0.0.1"
server-port = $REST_PORT
db-max-rows = 1000
EOF
nohup "$bin/postgrest" "$work/postgrest.conf" >"$work/logs/postgrest.log" 2>&1 &
echo $! >"$work/postgrest.pid"
GATEWAY_PORT=$API_PORT REST_URL="http://127.0.0.1:$REST_PORT" AUTH_URL="http://127.0.0.1:$AUTH_PORT" \
  STORAGE_DIR="$work/storage" TEMPLATES_DIR="$root/supabase/templates" ANON_KEY="$ANON_KEY" \
  nohup node "$here/gateway.mjs" >"$work/logs/gateway.log" 2>&1 &
echo $! >"$work/gateway.pid"

for _ in $(seq 1 40); do
  curl -sf "http://127.0.0.1:$API_PORT/auth/v1/health" >/dev/null && curl -sf "http://127.0.0.1:$REST_PORT/" >/dev/null && break
  sleep 0.5
done
curl -sf "http://127.0.0.1:$API_PORT/auth/v1/health" >/dev/null || { echo "GoTrue ne répond pas : voir $work/logs"; exit 1; }

cat >"$work/env.local" <<EOF
NEXT_PUBLIC_AUTH_ENABLED=true
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:$API_PORT
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$ANON_KEY
SUPABASE_SECRET_KEY=$SERVICE_KEY
EOF
cat <<EOF

Supabase local prêt (sans Docker)
  API          http://127.0.0.1:$API_PORT
  Base         postgresql://postgres@127.0.0.1:$DB_PORT/postgres
  E-mails      http://127.0.0.1:$MAIL_PORT   (codes de connexion)
  Variables    $work/env.local   (à copier dans .env.local)
EOF

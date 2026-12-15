#!/usr/bin/env bash
# Run on the server (once; safe to re-run). Gives the Hub READ-ONLY access to the usage tables of
# CORE AI Studio and Core Pixel, so the Analytics page can show designs, AI runs and tokens.
#  - creates a login role "hub_reader" in each app's database with SELECT on a few tables only
#  - saves the connection URLs in the Hub's .env.production and joins the Hub API to those networks
set -euo pipefail
APP_DIR="${APP_DIR:-/opt/core-design-hub}"
ENV_FILE="$APP_DIR/.env.production"
STUDIO_DB_CONTAINER="${STUDIO_DB_CONTAINER:-core-ai-studio-postgres-1}"
PIXEL_DB_CONTAINER="${PIXEL_DB_CONTAINER:-deploy-db-1}"
info() { echo "==> $*"; }
set_env() { # set_env KEY VALUE (replaces or appends; value never printed)
  if grep -qE "^$1=" "$ENV_FILE"; then
    python3 - "$ENV_FILE" "$1" "$2" <<'PY'
import sys
path, key, value = sys.argv[1:]
lines = open(path).read().splitlines()
open(path, 'w').write('\n'.join(f'{key}={value}' if l.startswith(f'{key}=') else l for l in lines) + '\n')
PY
  else
    printf '%s=%s\n' "$1" "$2" >> "$ENV_FILE"
  fi
}
network_of() { docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$1" | awk '{print $1}'; }

# reader_role CONTAINER DB_USER_EXPR DB_NAME_EXPR "table,table" EXTRA_ROLE_OPTIONS
reader_role() {
  local container="$1" tables="$2" opts="$3" password
  password="$(openssl rand -hex 24)"
  # The SQL comes in on stdin (no shell quoting inside it); psql output goes to stderr so only
  # the password is printed on stdout for the caller.
  docker exec -i -e PW="$password" -e TABLES="$tables" -e OPTS="$opts" "$container" sh -c \
    'psql -v ON_ERROR_STOP=1 -q -U "$POSTGRES_USER" -d "${POSTGRES_DB:-$POSTGRES_USER}" -v pw="$PW" -v opts="$OPTS" -v tables="$TABLES" 1>&2' <<'SQL' || return 1
SELECT format('CREATE ROLE hub_reader LOGIN PASSWORD %L %s', :'pw', :'opts')
  WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'hub_reader') \gexec
SELECT format('ALTER ROLE hub_reader LOGIN PASSWORD %L %s', :'pw', :'opts') \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO hub_reader', current_database()) \gexec
GRANT USAGE ON SCHEMA public TO hub_reader;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM hub_reader;
SELECT format('GRANT SELECT ON %I TO hub_reader', t) FROM unnest(string_to_array(:'tables', ',')) t \gexec
ALTER ROLE hub_reader SET default_transaction_read_only = on;
SQL
  echo "$password"
}

info "CORE AI Studio: read-only role (users, project_pages, generation_runs, workflow_runs)"
# Its tables use row-level security per team; the reader sees every team (read-only, 4 tables).
studio_pw="$(reader_role "$STUDIO_DB_CONTAINER" users,project_pages,generation_runs,workflow_runs BYPASSRLS)" || { echo "ERROR: AI Studio role failed" >&2; exit 1; }
studio_db="$(docker exec "$STUDIO_DB_CONTAINER" sh -c 'echo "${POSTGRES_DB:-$POSTGRES_USER}"')"
set_env ANALYTICS_AI_STUDIO_DATABASE_URL "postgres://hub_reader:${studio_pw}@${STUDIO_DB_CONTAINER}:5432/${studio_db}"

info "Core Pixel: read-only role (users, usage_events)"
pixel_pw="$(reader_role "$PIXEL_DB_CONTAINER" users,usage_events '')" || { echo "ERROR: Core Pixel role failed" >&2; exit 1; }
pixel_db="$(docker exec "$PIXEL_DB_CONTAINER" sh -c 'echo "${POSTGRES_DB:-$POSTGRES_USER}"')"
set_env ANALYTICS_PIXEL_DATABASE_URL "postgres://hub_reader:${pixel_pw}@${PIXEL_DB_CONTAINER}:5432/${pixel_db}"

set_env ANALYTICS_NETWORKS "$(network_of "$STUDIO_DB_CONTAINER") $(network_of "$PIXEL_DB_CONTAINER")"
chmod 600 "$ENV_FILE"
info "Restarting the Hub API with the new settings"
docker compose --env-file "$ENV_FILE" -f "$APP_DIR/docker-compose.prod.yml" up -d --wait api
bash "$APP_DIR/scripts/deploy/connect-analytics.sh"
info "Done. The first sync runs within a minute; Settings → App analytics shows the result."

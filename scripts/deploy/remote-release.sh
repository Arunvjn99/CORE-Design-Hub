#!/usr/bin/env bash
# Runs ON THE SERVER (called by deploy.sh).  remote-release.sh <tag>
# First run creates .env.production: sign-in settings copied from CORE AI Studio, fresh random secrets.
set -euo pipefail
TAG="${1:?tag}"
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENV_FILE="$APP_DIR/.env.production"
die() { echo "ERROR: $*" >&2; exit 1; }
info() { echo "==> $*"; }
env_get() { grep -E "^$1=" "$2" 2>/dev/null | tail -n1 | cut -d= -f2- || true; }

if [ ! -f "$ENV_FILE" ]; then
  : "${APP_ORIGIN:?APP_ORIGIN is required on the first deploy}"
  src="${AI_STUDIO_ENV:-/opt/core-ai-studio/.env.production}"
  [ -f "$src" ] || die "Cannot read $src to copy the Supabase sign-in settings"
  info "Creating $ENV_FILE (Supabase settings from $src, new random secrets)"
  umask 077
  admins="$(env_get BOOTSTRAP_ADMIN_EMAILS "$src")"; [ -n "$admins" ] || admins="$(env_get BOOTSTRAP_PLATFORM_ADMIN_EMAILS "$src")"
  cat > "$ENV_FILE" <<ENV
APP_ORIGIN=$APP_ORIGIN
SUPABASE_URL=$(env_get SUPABASE_URL "$src")
SUPABASE_PUBLISHABLE_KEY=$(env_get SUPABASE_PUBLISHABLE_KEY "$src")
AUTH_ALLOWED_EMAILS=$(env_get AUTH_ALLOWED_EMAILS "$src")
AUTH_ALLOWED_EMAIL_DOMAINS=$(env_get AUTH_ALLOWED_EMAIL_DOMAINS "$src")
BOOTSTRAP_ADMIN_EMAILS=$admins
POSTGRES_PASSWORD=$(openssl rand -hex 24)
HUB_APP_DB_PASSWORD=$(openssl rand -hex 24)
HUB_ENCRYPTION_KEY=$(openssl rand -base64 32)
EDGE_NETWORK=edge
ENV
  chmod 600 "$ENV_FILE"
  grep -q '^SUPABASE_URL=https' "$ENV_FILE" || die "SUPABASE_URL was not found in $src"
fi

# HUB_TAG is the only value that changes per release.
if grep -q '^HUB_TAG=' "$ENV_FILE"; then sed -i "s/^HUB_TAG=.*/HUB_TAG=$TAG/" "$ENV_FILE"; else echo "HUB_TAG=$TAG" >> "$ENV_FILE"; fi
dc() { docker compose --env-file "$ENV_FILE" -f "$APP_DIR/docker-compose.prod.yml" "$@"; }

docker network inspect "$(env_get EDGE_NETWORK "$ENV_FILE")" >/dev/null 2>&1 || die "The shared 'edge' network is missing (CORE AI Studio's edge install creates it)"
info "Starting database, running migrations, starting the Hub ($TAG)"
dc up -d --wait --remove-orphans
dc ps --format 'table {{.Name}}\t{{.Status}}'
exit_code="$(docker inspect --format '{{.State.ExitCode}}' "$(dc ps -a -q migrate)")"
[ "$exit_code" = 0 ] || { dc logs migrate | tail -20; die "migration failed"; }
docker exec core-design-hub-api wget -qO- http://127.0.0.1:3100/api/health; echo
bash "$APP_DIR/scripts/deploy/connect-analytics.sh"

# Proxy: add our HTTPS site to the shared Caddy once (dry-run first; safe and idempotent).
if ! bash "$APP_DIR/scripts/deploy/install-edge.sh" --check >/dev/null 2>&1; then
  bash "$APP_DIR/scripts/deploy/install-edge.sh" --apply
fi
info "Release $TAG is live"

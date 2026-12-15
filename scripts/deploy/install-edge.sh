#!/usr/bin/env bash
# Runs ON THE SERVER. Adds the Hub's HTTPS site (APP_ORIGIN port, e.g. 9445) to the SHARED Caddy of the other app.
#
#   install-edge.sh              dry run: shows exactly what would change, changes nothing
#   install-edge.sh --apply      back up, patch, validate, recreate ONLY the caddy container, verify; restore on failure
#   install-edge.sh --check      exit 0 when the patch is in place, 1 when not
#   install-edge.sh --restore    put the latest backup back and recreate caddy
#
# Changes in the other app's folder (default /opt/core-studio/studio/deploy):
#   Caddyfile           + one line:  import /etc/caddy/design-hub.caddy
#   docker-compose.yml  caddy: + port, + read-only mount of our site file (network `edge` is already there)
# NOTE: that app's own deploy re-copies its files and would undo this; re-run `install-edge.sh --apply` afterwards.
set -euo pipefail
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENV_FILE="$APP_DIR/.env.production"
die() { echo "ERROR: $*" >&2; exit 1; }
info() { echo "==> $*"; }
env_get() { local v; v="$(grep -E "^$1=" "$ENV_FILE" 2>/dev/null | tail -n1 | cut -d= -f2- || true)"; echo "${v:-${2:-}}"; }

MODE=dry
case "${1:-}" in
  ''|--dry-run) MODE=dry ;; --apply) MODE=apply ;; --check) MODE=check ;; --restore) MODE=restore ;;
  *) die "Unknown option $1" ;;
esac

OTHER_DIR="${EDGE_OTHER_DIR:-/opt/core-studio/studio/deploy}"
OTHER_COMPOSE="$OTHER_DIR/docker-compose.yml"
OTHER_CADDYFILE="$OTHER_DIR/Caddyfile"
EDGE_DIR="$APP_DIR/edge"
SITE_FILE="$EDGE_DIR/design-hub.caddy"
IMPORT=/etc/caddy/design-hub.caddy
EDGE_NET="$(env_get EDGE_NETWORK edge)"
PATCHER="$APP_DIR/scripts/deploy/edge_patch.py"
[ -f "$OTHER_COMPOSE" ] && [ -f "$OTHER_CADDYFILE" ] || die "The other app's files were not found in $OTHER_DIR"

origin="$(env_get APP_ORIGIN)"; o="${origin#https://}"; o="${o%%/*}"
HOST="${o%%:*}"; PORT="${o##*:}"
[ -n "$HOST" ] && [ "$PORT" != "$o" ] || die "APP_ORIGIN must look like https://host:port"
case "$PORT" in 80|443|8443|9443|9444|22) die "port $PORT is used by another app";; esac
VOLUME="$SITE_FILE:$IMPORT"
OTHER_DOMAIN="$(grep -E '^DOMAIN=' "$OTHER_DIR/.env" 2>/dev/null | cut -d= -f2- || true)"

site_content() {
  cat <<SITE
# Managed by core-design-hub/scripts/deploy/install-edge.sh. Do not edit by hand.
$HOST:$PORT {
	encode zstd gzip
	request_body {
		max_size 25MB
	}
	header {
		Strict-Transport-Security "max-age=31536000"
		-Server
	}
	reverse_proxy core-design-hub-web:8080
}
SITE
}

patched_now() {
  python3 "$PATCHER" compose "$OTHER_COMPOSE" --ports "$PORT" --volume "$VOLUME" --network "$EDGE_NET" --check \
    && python3 "$PATCHER" caddyfile "$OTHER_CADDYFILE" --import "$IMPORT" --check
}
probe_other() {
  [ -n "$OTHER_DOMAIN" ] || { echo skip; return; }
  curl -sk -o /dev/null -m 10 -w '%{http_code}' --resolve "$OTHER_DOMAIN:443:127.0.0.1" "https://$OTHER_DOMAIN/" 2>/dev/null || echo 000
}
recreate_caddy() { (cd "$OTHER_DIR" && docker compose up -d --no-deps caddy) >/dev/null; }
ufw_has() { ufw status 2>/dev/null | grep -qE "^$1/tcp[[:space:]]+ALLOW"; }

case "$MODE" in
  check) patched_now && [ -f "$SITE_FILE" ] && { info "Edge patch is in place"; exit 0; }; echo "Edge patch is NOT in place"; exit 1 ;;
  restore)
    b="$(ls -1dt "$EDGE_DIR"/backups/*/ 2>/dev/null | head -n1)"; [ -n "$b" ] || die "no backup found"
    cat "$b/docker-compose.yml" > "$OTHER_COMPOSE"; cat "$b/Caddyfile" > "$OTHER_CADDYFILE"; recreate_caddy
    info "Restored from $b"; exit 0 ;;
esac

tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
mkdir -p "$EDGE_DIR"
site_content > "$tmp/design-hub.caddy"
python3 "$PATCHER" compose "$OTHER_COMPOSE" --ports "$PORT" --volume "$VOLUME" --network "$EDGE_NET" > "$tmp/docker-compose.yml" || die "could not patch the compose file; nothing changed"
python3 "$PATCHER" caddyfile "$OTHER_CADDYFILE" --import "$IMPORT" > "$tmp/Caddyfile" || die "could not patch the Caddyfile; nothing changed"
info "Planned changes:"; diff -u "$OTHER_COMPOSE" "$tmp/docker-compose.yml" || true; diff -u "$OTHER_CADDYFILE" "$tmp/Caddyfile" || true

( cd "$OTHER_DIR" && docker compose -f "$tmp/docker-compose.yml" --project-directory "$OTHER_DIR" config -q ) || die "patched compose file is invalid; nothing changed"
# Validate with every file the real Caddyfile imports mounted.
mounts=(-v "$tmp/Caddyfile:/etc/caddy/Caddyfile:ro" -v "$tmp/design-hub.caddy:$IMPORT:ro")
[ -f /opt/core-ai-studio/edge/ai-studio.caddy ] && mounts+=(-v /opt/core-ai-studio/edge/ai-studio.caddy:/etc/caddy/ai-studio.caddy:ro)
docker run --rm -e DOMAIN="${OTHER_DOMAIN:-example.test}" "${mounts[@]}" caddy:2 caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>"$tmp/err" \
  || { cat "$tmp/err" >&2; die "patched Caddyfile is invalid; nothing changed"; }
info "Validation passed"
[ "$MODE" = dry ] && { info "DRY RUN: nothing changed. Run with --apply to install."; exit 0; }

before="$(probe_other)"; info "Other app answers $before before the change"
ts="$(date +%Y%m%d-%H%M%S)"; b="$EDGE_DIR/backups/$ts"; mkdir -p "$b"
cp -p "$OTHER_COMPOSE" "$b/docker-compose.yml"; cp -p "$OTHER_CADDYFILE" "$b/Caddyfile"
cp "$tmp/design-hub.caddy" "$SITE_FILE"; chmod 644 "$SITE_FILE"
added=0; ufw_has "$PORT" || { ufw allow "$PORT/tcp" >/dev/null; added=1; }
rollback() {
  echo "ERROR: $1 Restoring from $b" >&2
  cat "$b/docker-compose.yml" > "$OTHER_COMPOSE"; cat "$b/Caddyfile" > "$OTHER_CADDYFILE"; recreate_caddy || true
  [ "$added" = 1 ] && ufw delete allow "$PORT/tcp" >/dev/null 2>&1 || true
  exit 1
}
cat "$tmp/docker-compose.yml" > "$OTHER_COMPOSE"; cat "$tmp/Caddyfile" > "$OTHER_CADDYFILE"
recreate_caddy || rollback "could not recreate caddy."
for _ in $(seq 1 30); do
  after="$(probe_other)"
  if [ "$after" = "$before" ] || { [ "$before" = skip ] && [ "$after" != 000 ]; }; then break; fi
  sleep 3
done
[ "$after" = "$before" ] || [ "$before" = skip ] || rollback "the other app answers $after instead of $before."
info "Other app still answers $after. Hub site added on port $PORT. Backup: $b"

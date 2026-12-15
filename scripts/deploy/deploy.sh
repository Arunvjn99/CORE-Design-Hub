#!/usr/bin/env bash
# One command from the Mac: build → ship images over SSH → install files → (first time) create the server env →
# migrate and start → smoke test.   scripts/deploy/deploy.sh [--skip-build]
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
load_deploy_env
[ "${1:-}" = "--skip-build" ] || "$DEPLOY_SCRIPTS_DIR/build-images.sh"
TAG="$(cat "$DEPLOY_SCRIPTS_DIR/.build-tag")"
ssh_opts

for name in "${IMAGES[@]}"; do
  ref="core-design-hub/$name:$TAG"
  local_id="$(docker image inspect --format '{{.Id}}' "$ref")"
  remote_id="$(rssh "docker image inspect --format '{{.Id}}' '$ref' 2>/dev/null || true")"
  if [ "$local_id" = "$remote_id" ]; then info "$ref already on the server"; continue; fi
  info "Sending $ref ($(( $(docker image inspect --format '{{.Size}}' "$ref") / 1024 / 1024 )) MB uncompressed)"
  docker save "$ref" | gzip -1 | ssh "${SSH_OPTS[@]}" "$DEPLOY_USER@$DEPLOY_HOST" 'gunzip | docker load' >/dev/null
done

info "Installing files in $DEPLOY_DIR"
rssh "mkdir -p '$DEPLOY_DIR/scripts/deploy' && chmod 700 '$DEPLOY_DIR'"
tar -C "$REPO_ROOT" -cf - docker-compose.prod.yml scripts/deploy/remote-release.sh scripts/deploy/install-edge.sh scripts/deploy/setup-analytics.sh scripts/deploy/connect-analytics.sh scripts/deploy/edge_patch.py \
  | rssh "tar -C '$DEPLOY_DIR' -xf -"

info "Releasing $TAG on the server"
rssh "APP_ORIGIN='$APP_ORIGIN' AI_STUDIO_ENV='${AI_STUDIO_ENV:-/opt/core-ai-studio/.env.production}' bash '$DEPLOY_DIR/scripts/deploy/remote-release.sh' '$TAG'"

info "Public check: $APP_ORIGIN"
for i in $(seq 1 20); do
  code="$(curl -s -o /dev/null -m 15 -w '%{http_code}' "$APP_ORIGIN/api/health" || echo 000)"
  [ "$code" = 200 ] && break; sleep 3
done
[ "$code" = 200 ] || die "$APP_ORIGIN/api/health answers $code"
curl -s "$APP_ORIGIN/api/v1/auth/config" | grep -q '"mode":"supabase"' || die "auth config is not Supabase"
curl -s -o /dev/null -w '%{http_code}' "$APP_ORIGIN/api/v1/auth/session" | grep -q 401 || die "session should be 401 when signed out"
info "Deployed $TAG → $APP_ORIGIN"

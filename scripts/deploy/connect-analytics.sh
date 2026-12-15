#!/usr/bin/env bash
# Joins the Hub API container to the networks of the apps it reads analytics from (idempotent).
set -euo pipefail
ENV_FILE="${APP_DIR:-/opt/core-design-hub}/.env.production"
nets="$(grep -E '^ANALYTICS_NETWORKS=' "$ENV_FILE" | tail -n1 | cut -d= -f2- || true)"
for net in $nets; do
  if docker network inspect "$net" >/dev/null 2>&1; then
    docker network connect "$net" core-design-hub-api 2>/dev/null && echo "==> API joined $net" || true
  else
    echo "WARN: network $net not found; analytics from that app will fail" >&2
  fi
done

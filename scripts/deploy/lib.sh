#!/usr/bin/env bash
# Shared helpers for the Mac-side deploy scripts. Source it; do not run it.
# shellcheck shell=bash
DEPLOY_SCRIPTS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$DEPLOY_SCRIPTS_DIR/../.." && pwd)"
die() { echo "ERROR: $*" >&2; exit 1; }
info() { echo "==> $*"; }

load_deploy_env() {
  local file="${DEPLOY_ENV_FILE:-$DEPLOY_SCRIPTS_DIR/deploy.env}"
  [ -f "$file" ] || die "Missing $file. Copy scripts/deploy/deploy.env.example to scripts/deploy/deploy.env and fill it in."
  set -a; . "$file"; set +a
  : "${DEPLOY_HOST:?DEPLOY_HOST is empty in deploy.env}"
  : "${DEPLOY_USER:=root}"
  : "${DEPLOY_KEY:?DEPLOY_KEY is empty in deploy.env}"
  : "${DEPLOY_DIR:=/opt/core-design-hub}"
  : "${DEPLOY_SSH_PORT:=22}"
  DEPLOY_KEY="${DEPLOY_KEY/#\~/$HOME}"
  [ -f "$DEPLOY_KEY" ] || die "SSH key not found: $DEPLOY_KEY"
}

SSH_OPTS=()
ssh_opts() {
  SSH_OPTS=(-i "$DEPLOY_KEY" -p "$DEPLOY_SSH_PORT" -o IdentitiesOnly=yes -o BatchMode=yes
    -o "StrictHostKeyChecking=${DEPLOY_STRICT_HOST_KEY:-accept-new}" -o ServerAliveInterval=30 -o ConnectTimeout=15)
}
rssh() { ssh_opts; ssh "${SSH_OPTS[@]}" "$DEPLOY_USER@$DEPLOY_HOST" "$@"; }

IMAGES=(api web)

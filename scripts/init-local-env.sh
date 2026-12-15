#!/usr/bin/env bash
# Creates .env with random local secrets (once). Safe to re-run: an existing .env is kept.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -f .env ]; then echo ".env already exists; leaving it as is."; exit 0; fi
rand() { openssl rand -hex 24; }
umask 077
cat > .env <<ENV
POSTGRES_PASSWORD=$(rand)
HUB_APP_DB_PASSWORD=$(rand)
HUB_ENCRYPTION_KEY=$(openssl rand -base64 32)
AUTH_MODE=dev
BOOTSTRAP_ADMIN_EMAILS=admin@example.com
ENV
echo "Created .env (local only, git-ignored)."

#!/usr/bin/env bash
# Builds the api and web images for the server (linux/amd64), tagged with the git commit.
#   scripts/deploy/build-images.sh
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
cd "$REPO_ROOT"
TAG="$(git rev-parse --short=12 HEAD)$(git diff --quiet HEAD -- apps packages infrastructure || echo -dirty)"
for name in "${IMAGES[@]}"; do
  info "Building core-design-hub/$name:$TAG (linux/amd64)"
  docker build --platform linux/amd64 -f "infrastructure/docker/$name.Dockerfile" -t "core-design-hub/$name:$TAG" .
done
echo "$TAG" > "$DEPLOY_SCRIPTS_DIR/.build-tag"
info "Built tag $TAG"

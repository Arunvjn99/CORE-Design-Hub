# syntax=docker/dockerfile:1.7
# Static SPA on unprivileged nginx; /api is proxied same-origin, so no API URL is baked into the bundle.
ARG NODE_IMAGE=node:24.22.2-alpine3.24

FROM ${NODE_IMAGE} AS build
WORKDIR /repo
RUN corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/web/package.json apps/web/
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile --filter @hub/web...
COPY tsconfig.base.json ./
COPY packages/contracts packages/contracts
COPY apps/web apps/web
RUN pnpm --filter @hub/web exec vite build

FROM nginxinc/nginx-unprivileged:1.31.7-alpine3.24 AS runtime
USER root
RUN apk upgrade --no-cache && apk del --no-cache curl
USER 101
COPY infrastructure/docker/nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html
ENV NGINX_ENVSUBST_FILTER=^(API_UPSTREAM|SUPABASE_ORIGIN)$
ENV API_UPSTREAM=http://api:3100 SUPABASE_ORIGIN=
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/ >/dev/null || exit 1

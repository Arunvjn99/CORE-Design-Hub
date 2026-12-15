# CORE Design Hub — architecture

## The ecosystem

```
                 ┌──────────────── Supabase Auth (shared sign-in) ────────────────┐
                 │                                                                 │
   Browser ──► CORE Design Hub  (:9445)      CORE AI Studio (:9443)      Core Pixel
                 │  own API + own Postgres     own API + own Postgres     own repo/app
                 │
                 ├── Azure DevOps REST (WIQL + work items, service hook)
                 └── Figma REST (teams → projects → files → pages/frames)
```

- Each app has its **own address and database**. The Hub links to the others; it never reads their data.
- One sign-in: every app verifies the Supabase access token with Supabase Auth, checks the same email
  allow-list, then issues **its own** session cookie. A password is never sent to our servers.

## Hub components

| Part                 | Tech                                                      | Notes                                                           |
| -------------------- | --------------------------------------------------------- | --------------------------------------------------------------- |
| `apps/web`           | Vite, React 19, Tailwind v4, TanStack Query, React Router | Glass + aurora UI, dark/light, a11y fallbacks; served by nginx  |
| `apps/api`           | Hono on Node 24, Drizzle ORM, pg, pino, zod               | Bundled by esbuild; no node_modules in the runtime image        |
| `packages/contracts` | zod schemas + helpers shared by web and API               | One source of truth for request/response shapes                 |
| PostgreSQL 17        | Row-level security, app role `hub_app`                    | Migrations as owner, app as non-owner                           |
| Storage              | Docker volume `/data/uploads`                             | Key `orgId/uuid`; 20 MB; type allow-list; served as attachments |

## Data model

`orgs`, `users` (role admin/head/member, title, skills, active), `sessions` (sha-256 of the cookie, CSRF
token, expiry), `integration_settings` (Azure + Figma settings, encrypted tokens, app links, sync status),
`tickets` (Azure or manual; Hub status, assignee, due date, Figma link, started/done times), `ticket_notes`
(note / follow-up / status change), `attachments`, `leaves`, `figma_items` (search index), `audit_log`.

## Security

- **Row-level security** with `FORCE` on every table; each request runs in a transaction that sets
  `app.org_id`. Session lookup alone uses `app.session_hash`. The audit log is SELECT/INSERT only.
- **Tokens** for Azure and Figma are AES-256-GCM encrypted with `HUB_ENCRYPTION_KEY`; the API never
  returns them. The webhook password is shown only to admins, on request, and that view is audited.
- **Sessions**: httpOnly, Secure (in production), SameSite=Lax cookie; `x-csrf-token` required on writes.
- **Headers**: strict CSP (no inline scripts), frame-ancestors none, nosniff, HSTS at the proxy.
- **Uploads**: allow-listed types only, stored outside the web root, downloaded with
  `Content-Disposition: attachment` and `nosniff`.
- **Untrusted content**: Azure descriptions are shown as plain text, never rendered as HTML.

## Azure DevOps sync

1. WIQL: work items in the project `UNDER` the configured area paths, changed in the last 180 days.
2. `workitemsbatch` in pages of 200 for title, state, type, assignee, area, due/target date, priority.
3. Upsert by `(org, ado_id)`. Azure owns its fields; the **Hub status is kept** unless Azure closes the
   item. The assignee is matched by email and only filled when the Hub has none.
4. Service hook (`POST /api/v1/hooks/azure/:orgId`, basic auth `hub:<secret>`) refreshes one item.

## Figma index

Team → projects → files (`/v1/teams/:id/projects`, `/v1/projects/:id/files`), then
`/v1/files/:key?depth=2` for pages and top-level frames (up to 300 files, 150 nodes each). Search
results open `https://www.figma.com/design/<key>?node-id=<id>`.

## Deployment

Same Hostinger server as CORE AI Studio, folder `/opt/core-design-hub`, HTTPS on port **9445** through
the shared Caddy (`install-edge.sh` adds one import line, one port and one read-only mount, with backup,
validation and automatic restore). Images are built for linux/amd64 on the Mac and shipped with
`docker save | ssh docker load`.

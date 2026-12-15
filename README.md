# CORE Design Hub

The design team's home base: Azure DevOps tickets, people, leave and Figma in one place, with
**CORE AI Studio** and **Core Pixel** one click away. Each app keeps its own address and database; they
share one sign-in (the same Supabase project as CORE AI Studio).

| Who         | What they see                                                                             |
| ----------- | ----------------------------------------------------------------------------------------- |
| Design head | Team view: who is on leave, who works on what, delays and blockers, capacity, approvals   |
| Team member | My work: my tickets, follow-ups due, my leave, launch tiles for AI Studio and Core Pixel  |
| Admin       | Everything above, plus Settings (Azure DevOps, Figma, app links), roles and the audit log |

## Features (first draft)

- **Azure DevOps sync**: paste the organization URL, project, the design team's area paths and a personal
  access token in **Settings**, press **Test** then **Sync now**. Optional service hook for live updates.
- **Tickets**: board (drag a card to change status) and list, filters, a drawer with status, assignee, due
  date, priority, Figma link, notes, follow-ups with reminder dates and file attachments.
- **Figma search**: add a Figma token and team ids; files, pages and top-level frames are indexed, and
  search opens Figma at the exact frame.
- **Team and leave**: roles, titles, skills, load; leave calendar, requests, approvals and availability.
- **Security**: row-level security on every table, encrypted integration tokens, CSRF-protected session
  cookie, strict CSP, private file storage, append-only audit log.

## Run it locally

```bash
./scripts/init-local-env.sh
```

```bash
docker compose up -d --build --wait
```

Open http://localhost:8095 and use the local test sign-in (`admin@example.com` becomes the admin).

```bash
node scripts/integration.mjs
```

runs the end-to-end API checks against the local stack.

## Develop

```bash
pnpm install
```

```bash
pnpm check
```

(format, lint, typecheck, unit tests and build). See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Deploy

`scripts/deploy/deploy.sh` builds the images, ships them to the server over SSH, creates the server's
`.env.production` on the first run (sign-in settings copied from CORE AI Studio, fresh random secrets),
runs migrations, starts the stack and adds the HTTPS site to the shared proxy. Copy
`scripts/deploy/deploy.env.example` to `scripts/deploy/deploy.env` first (never committed).

## Tracker

`tracker/tasks.json` → `python3 tracker/build_tracker.py` → `tracker/CORE-Design-Hub-Tracker.xlsx`.

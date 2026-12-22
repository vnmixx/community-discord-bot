# community-discord-bot

![TypeScript](https://img.shields.io/badge/TypeScript-7.x-3178C6?logo=typescript&logoColor=white)
![Hono](https://img.shields.io/badge/Hono-4.x-E36002?logo=hono&logoColor=white)
![Drizzle ORM](https://img.shields.io/badge/Drizzle%20ORM-Turso%20libSQL-C5F74F?logo=drizzle&logoColor=black)
![Vercel](https://img.shields.io/badge/Deploy-Vercel%20Serverless-000000?logo=vercel&logoColor=white)
![Oxlint](https://img.shields.io/badge/Linter-Oxlint%20%2B%20Oxfmt-38BDF8)

Serverless Discord bot built on **HTTP Interactions** (zero-gateway) using **Hono**, **TypeScript**, and **Drizzle ORM (Turso libSQL)** on **Vercel** to manage **custom roles** (Server Booster & permanent members) and a moderated **Confession** system.

---

## Table of Contents

- [Features](#features)
- [Requirements](#requirements)
- [Installation](#installation)
- [Configuration](#configuration)
- [Usage](#usage)
- [Vercel Deployment](#vercel-deployment)
- [Project Structure](#project-structure)
- [Development & Checks](#development--checks)
- [Contributing](#contributing)

---

## Features

- **Custom Role Management (`/role`, `/role-admin`):**
  - Allows **Server Boosters** and members granted a **permanent role** to customize their personal role via an interactive panel (Discord Components v2 & Modals): role name, single or two-color gradient, role icon upload (when server perks allow), and partial or full attribute clearing.
  - Automatically positions newly created custom roles strictly above the Server Booster role.
  - Admin panel (`/role-admin`) supports filtering tracked roles, granting or revoking permanent roles, switching between `booster` and `permanent`, and running manual syncs.
  - **Scheduled Role Sync (`api/schedules/sync-roles.ts`):** Detaches roles when a member stops boosting, restores them if they re-boost within `ROLE_GRACE_DAYS` (default `7` days), and permanently deletes expired or manually removed roles (never touches `permanent` roles).
- **Confession System (`/cfs`, `/cfs-admin`, Message Context Menu):**
  - Pinned interactive confession submission panel supporting **Anonymous** and **Public** modes, image/video attachments (up to `10 MB`), and automatic message splitting for long posts (`> 1900` chars, max `3800` chars).
  - Admin moderation workflow via review channel cards or `/cfs-admin` (approve, reject with reason, configure Forum/Review channels, and set the next confession number).
  - Members can browse their submission history (`/cfs list`), post anonymous thread replies (`/cfs comment`), or use the message context menu (`Trả lời ẩn danh`) to reply anonymously to a specific message.
- **Serverless & Resilient Architecture:**
  - Verifies Ed25519 signatures on `POST /api/interactions`, replies immediately with deferred acknowledgements, and runs background work via `@vercel/functions` `waitUntil`.
  - Optional critical runtime error alerting to Discord via `ERROR_WEBHOOK_URL`.

---

## Requirements

- **Node.js** (with `--env-file` support and `tsx` for TypeScript scripts)
- [**pnpm**](https://pnpm.io/)
- **Discord Application & Bot** (Application ID, Public Key, Bot Token, and `Manage Roles` permission positioned above member roles)
- **Turso (libSQL)** database (or `file:local.db` for local development)
- _(Optional)_ **Vercel** account with Vercel Schedules for serverless deployment

---

## Installation

```bash
git clone https://github.com/vnmixx/community-discord-bot.git
cd community-discord-bot
pnpm install
cp .env.example .env.local
```

Populate `.env.local`, then push the database schema and register guild commands:

```bash
pnpm db:push
pnpm commands:register
```

---

## Configuration

See [`.env.example`](.env.example) for the configuration template.

| Variable             | Required | Default         | Description                                                               |
| :------------------- | :------: | :-------------- | :------------------------------------------------------------------------ |
| `DISCORD_APP_ID`     |   Yes    | —               | Application ID from the Discord Developer Portal                          |
| `DISCORD_PUBLIC_KEY` |   Yes    | —               | Public Key used to verify Ed25519 interaction signatures                  |
| `DISCORD_BOT_TOKEN`  |   Yes    | —               | Bot Token for Discord REST API calls                                      |
| `DISCORD_GUILD_ID`   |   Yes    | —               | Target Discord guild ID (falls back to `DISCORD_DEV_GUILD_ID`)            |
| `TURSO_DATABASE_URL` |    No    | `file:local.db` | Turso connection URL (`libsql://...` for production or local SQLite file) |
| `TURSO_AUTH_TOKEN`   | Env-dep. | —               | Auth token for Turso Cloud SQLite                                         |
| `ROLE_GRACE_DAYS`    |    No    | `7`             | Days to preserve a detached booster role before permanent deletion        |
| `ERROR_WEBHOOK_URL`  |    No    | —               | Discord Webhook URL for critical runtime error notifications              |

---

## Usage

### Member Commands

- `/role` — Open the personal custom role panel (edit name, colors, icon, or clear attributes).
- `/cfs list` — View your submitted confessions and moderation statuses.
- `/cfs comment` — Post an anonymous comment inside the active confession thread.
- **Message → Apps → `Trả lời ẩn danh`** — Reply anonymously to a specific message inside a confession thread.

### Admin Commands

- `/role-admin` — Open the custom role admin panel (list roles, grant/revoke permanent access, switch role type, or trigger manual sync).
- `/cfs-admin` — Open the confession admin panel (configure Forum/Review channels, publish/update pinned submission panel, moderate pending posts, or edit next number).

### Local Development

```bash
# Start local HTTP server (defaults to http://localhost:3000)
pnpm dev

# Register or update guild commands on Discord
pnpm commands:register

# Clear all registered guild commands
pnpm commands:clear
```

_(To test Discord Interactions locally, expose port `3000` via a tunnel such as ngrok or cloudflared and point **Interactions Endpoint URL** in the Discord Developer Portal to `<tunnel-url>/api/interactions`.)_

---

## Vercel Deployment

1. Configure production environment variables in Vercel Project Settings (including `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`).
2. Push the database schema and register commands for production (reads from `.env.production`):
   ```bash
   pnpm db:push:prod
   pnpm commands:register:prod
   ```
3. Deploy to Vercel. [`vercel.json`](vercel.json) is preconfigured to:
   - Rewrite `/api/*` (excluding `/api/schedules/*`) to the Hono entrypoint [`src/index.ts`](src/index.ts).
   - Run the `sync-roles` schedule ([`api/schedules/sync-roles.ts`](api/schedules/sync-roles.ts)) on `0 0,8-23 * * *` (`Asia/Ho_Chi_Minh`).
4. Set **Interactions Endpoint URL** in the Discord Developer Portal to:
   ```text
   https://<your-vercel-domain>/api/interactions
   ```

---

## Project Structure

```text
community-discord-bot/
├── api/
│   └── schedules/
│       └── sync-roles.ts       # Vercel Schedule for syncing and cleaning up booster roles
├── scripts/
│   ├── dev.ts                  # Local HTTP server using @hono/node-server
│   └── register-commands.ts    # Guild command registration / cleanup script
├── src/
│   ├── core/
│   │   ├── config/             # Environment configuration loader (`env.ts`)
│   │   ├── discord/            # REST client, command registry, permissions, Components v2 helpers
│   │   ├── errors/             # AppError, user error mapping, webhook error notifier
│   │   ├── logger/             # Structured logger
│   │   └── utils/              # Input validators (hex color, role name, attachments) and helpers
│   ├── db/
│   │   ├── schema/             # Drizzle table schemas
│   │   ├── client.ts           # Turso libSQL + Drizzle client
│   │   └── relations.ts        # Table relations
│   ├── modules/
│   │   ├── booster-roles/      # Custom role module (/role, /role-admin, sync job)
│   │   └── confessions/        # Confession module (/cfs, /cfs-admin, review & replies)
│   └── index.ts                # Main Hono app handling /api/interactions and health checks
├── drizzle.config.ts           # Drizzle Kit configuration (dialect: turso)
├── vercel.json                 # Rewrites and Vercel Schedules configuration
└── package.json                # Scripts and dependencies
```

---

## Development & Checks

```bash
# Type-check with TypeScript
pnpm typecheck

# Lint with Oxlint
pnpm lint

# Auto-fix lint issues and format with Oxfmt
pnpm lint:fix
pnpm fmt

# Check formatting without modifying files
pnpm fmt:check

# Drizzle schema migrations / Drizzle Studio
pnpm db:generate
pnpm db:studio
```

---

## Contributing

Contributions (bug reports, feature requests, and Pull Requests) are welcome. This repository uses Husky + `lint-staged` to run `oxlint --fix` and `oxfmt` on commit; please ensure `pnpm typecheck`, `pnpm lint`, and `pnpm fmt:check` pass before opening a PR.

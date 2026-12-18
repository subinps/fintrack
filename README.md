# fynd.money

A double-entry personal finance app: a React web dashboard, an Expo mobile app, and an Express + Postgres API that also speaks MCP so an AI assistant can read your money and propose entries.

<p>
  <img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License: MIT" />
  <img src="https://img.shields.io/badge/Node.js-20-green.svg" alt="Node.js" />
  <img src="https://img.shields.io/badge/PostgreSQL-15-blue.svg" alt="PostgreSQL" />
  <img src="https://img.shields.io/badge/TypeScript-5-blue.svg" alt="TypeScript" />
  <img src="https://img.shields.io/badge/React-18-61DAFB.svg" alt="React 18" />
  <img src="https://img.shields.io/badge/Expo-React%20Native-000.svg" alt="Expo" />
</p>

## What it is

fynd.money is not a spreadsheet with a UI. Every transaction is a set of **signed ledger splits** that must sum to zero, so a balance can always be derived from the entries that produced it. That single rule is what makes reconciliation, trial balances, loan schedules and the AI tools trustworthy: none of them read a stored balance they cannot rebuild.

You get:

- **Accounts and transactions** across cash, bank, credit cards, loans, investments and equity, with tags, splits, transfer detection, and a trash you can restore from.
- **Budgets** with per-category items, templates, safe-to-spend, and alerts that fire once per threshold.
- **Savings goals** with manual and automatic contributions.
- **Recurring transactions** with a forecast, suggested matches, pause/skip/run-now, and per-occurrence edits.
- **Automations**: scripted rules that react to ledger events, with versioning and a run history.
- **Reconciliation** against your statement balance, ending in a single adjustment entry.
- **Reports**: profit and loss, balance sheet, cash flow, trial balance, exported to XLSX or CSV.
- **India-focused tax**: FY detection, regime comparison, deductions, advance-tax view.
- **Investments and loans**: holdings valued at market price, XIRR-style performance, amortisation schedules, extra-payment what-ifs.
- **Shared expenses**: groups, members, expenses and settlements that post back to the ledger.
- **Statement import** from XLSX, with preview, commit, auto-categorisation rules and saved filter views.
- **Attachments** (receipts) on transactions and a full export/import of your data.
- **MCP server** exposing 68 tools to Claude, Cursor or any MCP client - every feature, not just the ledger - with draft writes you approve in the app.
- **Mobile app** with two modes: a fully on-device local ledger (SQLite, works with no server at all) and a server mode that queues writes while offline and sends them when the connection returns; biometric unlock, notification capture and an AI parser that turns an SMS into a draft.
- **Admin panel** for whoever runs the instance: signups, error rate, queue and storage health, server health, an audit trail of every privileged action, and runtime controls for signup mode and maintenance mode — without giving that console access to anyone's financial data.

## Who it is for

People who want their own double-entry books to stay mathematically balanced and want an AI assistant to help read or propose entries without granting silent write access.

- Every account and ledger entry is isolated per user (`userId`), with Split Groups available when multiple users share expenses.
- Registration is configurable via `ALLOW_SIGNUP`: `backend/.env.example` sets `ALLOW_SIGNUP="first-user"` for personal self-hosting (allows onboarding the owner account, then closes new signups), or you can set `closed` or `open` for multi-user hosting.

## Architecture

```mermaid
flowchart LR
  subgraph clients[Clients]
    W["Web app<br/>React 18 + Vite"]
    M["Mobile app<br/>Expo / React Native"]
    A["MCP client<br/>Claude, Cursor, ..."]
  end

  subgraph api[Backend]
    E["Express<br/>/api/*"]
    S["MCP endpoint<br/>POST /mcp"]
    WK["pg-boss worker<br/>budgets, recurring, automations"]
  end

  DB[("PostgreSQL<br/>Prisma")]
  SMTP["SMTP<br/>verification, resets"]

  W -->|"/api via Vite proxy"| E
  M -->|"/api"| E
  A -->|"Bearer ft_pat_..."| S
  E --> DB
  S --> DB
  WK --> DB
  E -.->|"queues"| WK
  E --> SMTP
```

Money is stored as **integer paise** everywhere (`amountPaise`, `balancePaise`). No floats, no rounding drift. A transaction is a header plus splits; the money-out split is negative, the money-in split is positive, and the splits must sum to zero, which a database trigger enforces in addition to the API check.

## Prerequisites

- Node.js 20 or newer, npm 10
- PostgreSQL 15 or newer, reachable by URL
- An SMTP server (required when `NODE_ENV=production`; optional in local development, where verification emails log a warning instead of failing startup). For local development any catcher works (MailHog, Mailpit) on port 1025 with no auth (`SMTP_HOST=127.0.0.1`, `SMTP_PORT=1025`).
- Optional: Docker, for the single-container deployment

## Quick start

Five minutes from clone to a working dashboard.

**1. Database**

```bash
createdb fynd_money
# or, with Docker:
docker run -d --name fynd-pg -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:15
```

**2. Backend**

```bash
cd backend
npm install
cp .env.example .env
```

Edit `backend/.env`: set `DATABASE_URL`, a real `JWT_SECRET`, and your SMTP values (`SMTP_PORT=1025` for a local catcher). Then:

```bash
npx prisma generate         # Prisma Client, no postinstall script does this for you
npx prisma migrate deploy   # or: npm run db:migrate
npm run dev                 # ts-node + nodemon on PORT (3005 in .env.example)
```

You should see `server listening` in the log. `curl http://localhost:3005/api/health` returns a status payload.

**3. Web app**

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`, register, and the verification email lands in your SMTP catcher. Click the link, sign in.

`frontend/vite.config.ts` proxies `/api` and `/mcp` to `http://localhost:3005`. If you change `PORT` in `backend/.env`, change the proxy target too.

**4. Optional demo data**

```bash
cd backend
node prisma/seed-demo.mjs
```

This seeds `demo@fynd.money` / `demo1234` with accounts, transactions, budgets, goals and loans. It **deletes existing rows first**, so only run it on a database you are willing to wipe.

**5. Optional mobile app**

The app uses native modules (notification capture, installed-app listing, SQLCipher, widgets) and custom config plugins, so it needs a **development build** — Expo Go cannot load those modules and would silently run a degraded app without notification capture.

```bash
cd mobile
npm install
cp .env.example .env      # point EXPO_PUBLIC_API_URL at your machine's LAN IP
npx expo run:android      # builds and installs the dev client, then starts Metro
```

`npx expo run:android` needs a local Android SDK and a connected device or emulator; `npx expo run:ios` does the same on macOS with Xcode. Without a local toolchain, build the dev client with EAS instead (`eas build --profile development --platform android`, see `mobile/eas.json`), install it once, and then use `npm start` for day-to-day JS work — the dev client connects to Metro like Expo Go does. Press `w` for the web build. On a phone, `localhost` means the phone itself, so the env var must be your computer's LAN address, for example `http://192.168.1.20:3005/api`.

## Configuration

### Backend (`backend/.env`)

`DATABASE_URL`, `JWT_SECRET`, and `ENCRYPTION_KEY` (in `NODE_ENV=production`) are required at startup; `SMTP_HOST`, `SMTP_USER`, and `SMTP_PASS` are additionally required in `NODE_ENV=production`. The process exits with a `CRITICAL:` error if required variables are missing or if `JWT_SECRET` / `ENCRYPTION_KEY` use weak/placeholder values in production.

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | yes | Postgres connection string |
| `JWT_SECRET` | yes | Signs access and refresh tokens (32+ random bytes required in production) |
| `ENCRYPTION_KEY` | prod (yes) | Dedicated 32+ random-byte key for AES-256-GCM encryption of synced AI provider keys and automation secrets |
| `ALLOW_SIGNUP` | no | Registration policy: `first-user` (default when unset), `closed`, or `open` |
| `SMTP_HOST` | prod | Mail server host |
| `SMTP_USER` | prod | Mail server user |
| `SMTP_PASS` | prod | Mail server password |
| `PORT` | no | API port, default `3000`; the examples use `3005` |
| `APP_URL` | no | Origin for email links: `<APP_URL>/api/auth/verify`, `<APP_URL>/reset-password`. Use the origin that serves both, which in dev is the Vite server |
| `FRONTEND_URL` | no | Allowed CORS origin. Without it only `http://localhost:5173` is accepted |
| `SMTP_PORT` | no | Defaults to `465` (implicit TLS); use `587` or `1025` with a local catcher |
| `SMTP_FROM` | no | From header, for example `fynd.money <noreply@example.com>` |
| `TRUST_PROXY` | no | Proxy hops to trust for `X-Forwarded-For`; `1` behind nginx, `0` when exposed directly |
| `RUN_MIGRATIONS_ON_BOOT` | no | `true` applies pending migrations at start; production runs them as a release step instead |
| `RUN_WORKER_INLINE` | no | `true` runs the pg-boss worker inside the API process; set `false` when scaling out |
| `PUBLIC_URL` | no | Public origin advertised to MCP clients; defaults to the request host |
| `LOG_LEVEL` | no | pino level |
| `BUDGET_ALERT_DEBOUNCE_MS` | no | Suppresses duplicate budget alerts |
| `REQUEST_TIMEOUT_MS`, `HEADERS_TIMEOUT_MS` | no | Socket budgets, defaults `30000` / `35000` |

This table is the short list. The full, commented list — Google sign-in and Drive, R2 storage, MCP dynamic-client-registration limits, admin network fence, retention sweeps, pg-boss tuning — is [`backend/.env.example`](backend/.env.example); copy it to `backend/.env` and work from there. A test (`backend/tests/docs-parity.test.ts`) fails if the code reads a variable the example does not document.

### Frontend (`frontend/.env`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | `/api` | Leave it relative in development so the Vite proxy handles `/api` and `/mcp` and CORS never enters the picture. Set an absolute origin only when the app is served somewhere the proxy does not run |

### Mobile (`mobile/.env`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `EXPO_PUBLIC_API_URL` | `http://localhost:3005/api` on native, `/api` on web | Backend base URL. Use the LAN IP on a device |

AI provider API keys (Gemini, OpenAI, Anthropic Claude, OpenRouter, NVIDIA NIM, or custom OpenAI-compatible endpoints) are **not** server env vars: configure them inside the web or mobile app. Keys are stored locally on the device (and can be synced per user encrypted at rest with AES-256-GCM via `/api/ai/settings`).

## Admin panel

Self-hosting means someone has to run the instance: answer "did my signup work", notice that a queue has stalled, close registration for a week, put the API into maintenance mode, and be able to say afterwards who changed what.

The panel lives at `/admin` in the web app and under `/api/admin/*` on the backend. On first boot with no admin account the oldest account is promoted once (`ADMIN_BOOTSTRAP`); after that admins are managed in the panel or with `cd backend && npx tsx scripts/set-admin-role.ts owner@example.com ADMIN`.

- **Overview** — signups by day, DAU/WAU/MAU, platform split, storage in use, recent audit entries, and the live install state.
- **Users** — paged search with filters, per-account metadata and sessions, suspend/reactivate with a logged reason, promote/demote, revoke sessions, delete through the normal cascade.
- **Audit log** — every privileged write, with the actor's email denormalised so the trail outlives a deleted account.
- **Traffic** — request rate, error rate, p50/p95/p99 and a per-route table from minute rollups that hold no IPs, user ids or path parameters.
- **Storage** and **Server** — attachment bytes per account, disk headroom, uptime, version, memory, load, database latency.
- **Settings** — signup mode, maintenance mode, app version floors for the update prompt, and retention windows.

Two rules shape it. Access is `role = 'ADMIN'` **and** `status = 'ACTIVE'`, re-read from the database on every request, so revoking the role ends the session's admin power immediately. And privileged writes need a step-up token — a password or an emailed 6-digit code traded for a 5-minute `X-Admin-Step-Up` JWT — so an unattended browser cannot demote an admin or delete an account.

The console deliberately cannot see money: user payloads carry account metadata, counts and session rows, never transactions, amounts, categories or AI conversation content.

Full behaviour, route table, setting keys and troubleshooting: [`docs/admin.md`](docs/admin.md). Configuration: `ADMIN_BOOTSTRAP` and `ADMIN_ALLOWED_IPS` in `backend/.env.example`.

## Feature tour

The web dashboard has 18 sections, in the order the sidebar shows them.

**Overview** - net worth, allocation, momentum, recent activity. A help panel ("How this page works") sits at the top of every section.

**Income & Expenses** - month-over-month flow, category breakdown, trend against budget.

**Budgets & Goals** - budgets with per-category items and templates, a summary of remaining amounts, safe-to-spend for the rest of the period, and threshold alerts. Goals track contributions, with an auto-contribute option.

**Investments** - holdings per investment account, market value, gain/loss, portfolio performance, price refresh.

**Bank & Cash** - balances per account, account detail with ledger and export.

**Insights** - global search across transactions and notes, generated observations, and a digest.

**Transactions** - filtered list with tags, date range, bulk actions; create and edit with multi-split support; history per transaction; soft delete and restore from Trash.

**Reconcile** - pick an account, tick the ledger lines that appear on your statement, enter the statement balance, and complete the reconciliation. Completing writes one adjustment entry for the difference so the ledger matches the statement; undo reverses it.

**Recurring** - rules with a forecast of upcoming occurrences, suggestions derived from existing transactions, pause/resume, skip the next occurrence, run now, and edits to a single occurrence without touching the rule.

**Automations** - trigger/condition/action scripts evaluated on ledger events, with template starters, a settings panel, version history with restore, a manual run, a per-automation run log, and a sweep endpoint for catching up.

**Chart of Accounts** - the categories and accounts that structure every report; reorder accounts to control presentation.

**Trash** - soft-deleted transactions, restorable in one click.

**Debts** - loan and credit-card accounts in one view, amortisation schedules with an extra-payment scenario, rate and tenure edits, and per-account terms (EMI, due day, statement day, credit limit).

**Shared** - expense groups: members, shared expenses, settlements, and posting a group expense into your own ledger.

**Reports** - profit and loss, balance sheet, cash flow, trial balance, each exportable to XLSX or CSV.

**Tax** - Indian financial-year profile, regime comparison, deduction tracking, summary for filing. Slab and rebate tables are versioned by financial year and carry a "last reviewed" date in the tax view; how they are reviewed and updated each year is documented in [`docs/tax-governance.md`](docs/tax-governance.md).

**Connect AI** - create MCP tokens, copy a ready-made client config, and review pending draft writes under Drafts.

**Profile** - password change, email verification state, data export, and account deletion.

### Platform capabilities worth knowing

- **Attachments** - receipts uploaded per transaction, stored and served through the API.
- **Statement import** - XLSX template, account import, preview then commit, rules that auto-categorise on import, and saved views.
- **Data export/import** - a full JSON export and a matching import, for migration and backups.
- **Notifications** - in-app inbox with unread counts and per-item read state; budget alerts and recurring reminders land here.
- **Price cache** - market prices are cached for 15 minutes before an external lookup.
- **Health** - `/health` and `/api/health` for uptime probes.
- **Customisation** - theme, palette, accent, reduced motion and start screen, plus a draggable, resizable, hideable overview saved per browser.

## API

All routes are under `/api` and take `Authorization: Bearer <accessToken>` unless marked public.

| Group | Routes | Notes |
| --- | --- | --- |
| `auth` | register, login, verify, resend-verification, forgot, reset, me, change-password, export, delete | Public except `me` and the mutations on the current user |
| `accounts` | CRUD, reorder, price patch, per-account ledger, export | Deleting an account with entries is refused |
| `transactions` | list, detail, history, create, update, delete, restore, bulk, approve, tags, dates, import, template | `delete` is soft; `approve` clears a draft |
| `categories` | CRUD | |
| `budgets` | CRUD, items, templates, summary, safe-to-spend, alerts, check-alerts | |
| `goals` | CRUD, contribute, auto-contribute | |
| `recurring` | CRUD, forecast, suggestions, preview, from-transaction, pause, resume, skip-next, run-now, occurrences | |
| `automations` | CRUD, run, runs, versions + restore, sweep, templates, settings, webhook hook | |
| `reconciliation` | lines, summary, complete, undo, adjustment | |
| `import` | template, accounts, preview, commit, rules, rules/test, views | |
| `splits` | groups, members, expenses, settlements, post to ledger | Shared expenses |
| `reports` | pnl, balance-sheet, cash-flow, trial-balance, export-xlsx, export-csv | |
| `tax` | profile, summary | India FY |
| `investments` | analytics, price update per account | |
| `loans` | list, cards, schedule, update | |
| `analytics` | net-worth-history, balance-history per account | |
| `networth` | read, recompute | |
| `price` | single symbol, batch | Cached 15 minutes |
| `attachments` | list, upload, file, delete | |
| `notifications` | list, unread-count, read, read-one | |
| `user` | export, import | Backup |
| `health` | health check | Public, at both `/health` and `/api/health` for uptime probes |

Three conventions matter when calling the API directly:

- **Ledger amounts are paise.** `split.amount` is an integer of paise and `25000` is ₹250. A transaction body is built from splits: `{ "splits": [{ "accountId": 1, "amount": "-25000" }, { "accountId": 2, "amount": "25000" }] }`.
- **Reports speak rupees.** Report, analytics and tax payloads carry rupee decimal strings such as `"1234.56"` for readability. This split is deliberate and is the most common integration bug: convert once, at the boundary, and never guess which side you are on.
- **Splits are signed.** The money-out split is negative, the money-in split is positive, and every transaction's splits sum to zero. A ₹250 expense from a bank account into an expense account is `-25000` and `+25000`.

Errors come back as `{ "error": "..." }` with a matching status code, plus a machine-readable `code` on most failures (for example `{ "error": "Transaction splits must sum to zero", "code": "UNBALANCED_TRANSACTION" }`) and a `details` array on validation failures. Branch on `code`, not on the message text; the full code list is in the API docs' error table, generated from `backend/src/lib/error-codes.ts`. Access tokens are short-lived JWTs: the browser keeps them in an HttpOnly cookie and refreshes automatically, while the mobile app holds the refresh token in the device secure store.

## AI access over MCP

The API is also an MCP server at `POST /mcp`, using stateless streamable HTTP. Create a token in **Settings › Connect AI**, then point any MCP client at it.

```json
{
  "mcpServers": {
    "fynd": {
      "type": "http",
      "url": "https://fynd.money/mcp",
      "headers": {
        "Authorization": "Bearer ft_pat_your_token_here"
      }
    }
  }
}
```

Tokens carry a prefix (`ft_pat_`) and a **write mode**. The default is `DRAFT`: write tools record a pending suggestion under **Connect AI › Drafts**, and nothing touches the ledger until you approve it there. Tokens set to `DIRECT` write immediately. Individual write tools also accept `dry_run` to preview their effect.

**68 tools.** Read (38): `list_accounts`, `get_account`, `get_account_balance`, `account_history`, `get_net_worth`, `net_worth_breakdown`, `net_worth_timeline`, `search_transactions`, `get_transaction`, `spending_by_category`, `cash_flow`, `profit_loss`, `balance_sheet`, `trial_balance`, `budget_status`, `budget_alerts`, `list_budgets`, `get_budget`, `safe_to_spend`, `monthly_summary`, `financial_insights`, `financial_digest`, `search`, `tax_summary`, `list_goals`, `get_goal`, `list_categories`, `investment_portfolio`, `list_debts`, `loan_schedule`, `list_shared_groups`, `get_shared_group`, `list_split_people`, `list_recurring`, `list_recurring_occurrences`, `recurring_forecast`, `recurring_suggestions`, `list_drafts`.

Write (30): `quick_add_expense`, `create_transaction`, `update_transaction`, `delete_transaction`, `create_recurring`, `update_recurring`, `pause_recurring`, `resume_recurring`, `delete_recurring`, `run_recurring_now`, `create_budget`, `update_budget`, `set_budget_lines`, `set_budget_limit`, `delete_budget`, `create_goal`, `update_goal`, `delete_goal`, `contribute_to_goal`, `schedule_goal_contribution`, `cancel_goal_contribution`, `create_account`, `update_account`, `transfer_between_accounts`, `create_category`, `record_investment_trade`, `set_investment_price`, `create_shared_group`, `add_shared_expense`, `record_split_settlement`.

Every call is written to an MCP audit log with the token, tool, arguments, outcome and IP. A missing or invalid token returns `{"code":-32001,"message":"Missing or invalid fynd.money token. Create one in Settings › Connect AI."}`. Tokens are revoked from the same screen.

The panel shows the read and write tool counts and generates a copy-ready client config. For the exact schemas, call `tools/list` from your client; the server is the source of truth.

## Mobile app

The Expo app under `mobile/` is a real client, not a shim:

- Sign in against the same API, with a server URL override for self-hosted instances.
- **Two modes, chosen at first launch**: *local mode* keeps the whole ledger in an encrypted on-device SQLite database (expo-sqlite + SQLCipher) and never talks to a server; *server mode* is a client of the API with an offline outbox — writes made without a connection are queued on the phone with idempotency keys and sent when the connection returns, and reads fall back to a persisted cache. Signing into a server account from local mode offers to import the on-device ledger; it is never uploaded silently.
- **Biometric unlock** on top of the stored session, with an optional relock grace period and a biometrics-only (no passcode fallback) setting. Native tokens live in the device secure store (Keychain/Keystore); the Expo **web** target falls back to `sessionStorage`, which any page script can read — treat web as a convenience surface, not the secure one.
- **Notification capture**: bank and UPI notifications are captured, parsed, and turned into draft transactions.
- **AI parsing & assistant**: bring-your-own-key integration (Gemini, OpenAI, Claude, OpenRouter, NVIDIA NIM, or custom OpenAI-compatible endpoints) parses bank/UPI notifications or screenshots and drafts structured entries.
- Tabs for Overview, Accounts, Transactions, Investments, Debts, Plan and Settings.

The local SQLite database lives only on the device, while user-configured AI provider settings are synced per user encrypted at rest when signed in. Dropping and reinstalling the app loses local-mode data that was never exported — export a backup from Settings → Backups to move it.

## Testing

| Suite | Command | Needs |
| --- | --- | --- |
| Backend integration | `cd backend && npm test` | A reachable Postgres; the suite uses `TEST_DATABASE_URL` (default `postgresql://postgres:postgres@localhost:5432/fynd_test?schema=public`) and applies migrations to it |
| Frontend | `cd frontend && npm test` | nothing beyond `node_modules` |
| Mobile | `cd mobile && npm test` | nothing beyond `node_modules` |

Backend tests run with `node --test` and tsx, serially (`--test-concurrency=1`) because they share a database. They also start an API server, so they need permission to spawn child processes. Type checks are separate and fast:

```bash
cd backend && npm run build          # tsc
cd frontend && npx tsc --noEmit && npm run lint
cd mobile && npm run typecheck
```

## Deployment

The root `Dockerfile` builds the Vite frontend and TypeScript backend and runs the Express API as non-root user `node` (`uid 1000`). If you mount a persistent host volume at `/app/uploads`, ensure it is writable by `uid 1000` (`chown -R 1000:1000 ./uploads`). By default `RUN_MIGRATIONS_ON_BOOT=true` runs `npx prisma migrate deploy` on boot; set `RUN_MIGRATIONS_ON_BOOT=false` when running multiple containers.

For a compose or PaaS deployment:

- Set `NODE_ENV=production`, a strong random `JWT_SECRET`, a distinct `ENCRYPTION_KEY`, `ALLOW_SIGNUP=first-user` (for personal single-owner installs), `FRONTEND_URL` and `APP_URL` to the public origin, and real SMTP credentials.
- Keep `RUN_MIGRATIONS_ON_BOOT=false` when you run more than one instance; run `npx prisma migrate deploy` as a release step instead.
- Keep `RUN_WORKER_INLINE=true` for a single container. Scaling out means `RUN_WORKER_INLINE=false` plus a separate worker (`node dist/worker.js` after a build), or every instance runs the same jobs.
- `TRUST_PROXY=1` behind a reverse proxy, and set the proxy's forwarded headers, or rate limiting keys every client to the proxy's IP.

### Mobile releases and OTA channels

Native builds come from EAS profiles in `mobile/eas.json`, each bound to an update channel of the same name: `development` (dev client, internal), `preview` (internal APK), and `production` (store bundle; `production-apk` is the same channel as a direct APK). A build only ever receives over-the-air updates published to its own channel, so a preview build never sees production JS and vice versa.

JS-only changes ship over the air with EAS Update on the matching channel — `.github/workflows/mobile-ota.yml` does this on pushes to `main` that touch `mobile/**`, after classifying the diff as JS-only versus native (native changes still need a store build), and can also be run manually with a channel, message, API URL and platform. Anything that changes native code, config plugins, or `app.json` requires a new EAS build and a store release; bumping the runtime version in `mobile/app.json` is what stops older binaries from receiving JS they cannot run. The server's `GET /api/app/versions` (set in the admin panel) tells installed apps the latest and minimum supported version per platform, and the app prompts on launch when it is behind.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `CRITICAL: Missing required environment variable: ...` | In production the API and worker require `DATABASE_URL`, `JWT_SECRET`, and SMTP credentials (`SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`). Fill in the missing variables; a local catcher on port 1025 works in dev |
| Browser requests hit `/api` and 404 or connection-refused | `VITE_API_URL` is absolute, or `PORT` no longer matches the proxy target in `frontend/vite.config.ts` (3005) |
| Mobile app cannot reach the API | `EXPO_PUBLIC_API_URL` uses `localhost`, which on a phone is the phone. Use the LAN IP and make sure the phone is on the same network |
| `P1001: Can't reach database server` | Postgres is not running, or `DATABASE_URL` points at the wrong host or port |
| Migration errors on start | Run `npx prisma migrate deploy` manually to see the real error; a partially applied migration needs `prisma migrate resolve` |
| `/mcp` returns `-32001` | Missing, revoked or malformed token. Create a new one in Settings › Connect AI |
| Writes from an AI client do not appear | The token is in `DRAFT` mode; approve the entry under Connect AI › Drafts, or switch the token to `DIRECT` |
| Verification or reset email links 404 | `APP_URL` points at the wrong origin; verification links need `/api/auth/verify` and reset links need `/reset-password` to resolve on that origin |
| `spawn EPERM` from a test suite | The environment forbids child processes (restricted container, some sandboxes). Run on a normal machine or in CI; nothing in the app can fix that |
| Budget alert emails repeat | Check `BUDGET_ALERT_DEBOUNCE_MS` and that one worker owns the jobs |

## Project layout

```
backend/          Express API, Prisma schema and migrations, pg-boss worker
  prisma/         schema.prisma, migrations/, seed-demo.mjs
  scripts/        dedupe-accounts, backfill-networth
  src/routes/     one router per API group
  src/mcp/        MCP server and tool definitions
  tests/          integration tests (node --test)
frontend/         React 18 + Vite dashboard
  src/pages/      routing, interactive API & finScript docs, and Dashboard shell
  src/components/ feature components and UI primitives
  src/index.css   design tokens and themes
mobile/           Expo app (expo-router, SQLite, sync, notifications)
.github/workflows mobile checks and Android build
Dockerfile        single-image deployment
```

## License

MIT. See [LICENSE](LICENSE).

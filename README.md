# FinTrack

A double-entry personal finance app: a React web dashboard, an Expo mobile app, and an Express + Postgres API that also speaks MCP so an AI assistant can read your money and propose entries.

<p>
  <img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License: MIT" />
  <img src="https://img.shields.io/badge/Node.js-20-green.svg" alt="Node.js" />
  <img src="https://img.shields.io/badge/PostgreSQL-15-blue.svg" alt="PostgreSQL" />
  <img src="https://img.shields.io/badge/TypeScript-5-blue.svg" alt="TypeScript" />
  <img src="https://img.shields.io/badge/React-18-61DAFB.svg" alt="React 18" />
  <img src="https://img.shields.io/badge/Expo-React%20Native-000.svg" alt="Expo" />
</p>

![Dashboard, dark theme](docs/screenshots/dashboard-dark.png)

## What it is

FinTrack is not a spreadsheet with a UI. Every transaction is a set of **signed ledger splits** that must sum to zero, so a balance can always be derived from the entries that produced it. That single rule is what makes reconciliation, trial balances, loan schedules and the AI tools trustworthy: none of them read a stored balance they cannot rebuild.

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
- **MCP server** exposing 68 tools to Claude, Cursor or any MCP client — every feature, not just the ledger — with draft writes you approve in the app.
- **Mobile app** with offline-first SQLite, biometric unlock, notification capture and an AI parser that turns an SMS into a draft.

## Who it is for

Someone who wants their own books to be correct and wants an AI to help them operate those books without giving it the keys to write silently. It is single-user by design: one account per deployment, no multi-tenant admin, no team roles.

If you want a hosted SaaS, this is not it. If you want a ledger you can read end to end, run locally, and point an MCP client at, it is.

## Screenshots

| Landing | Dashboard |
| --- | --- |
| ![Landing, dark](docs/screenshots/landing-dark.png) | ![Dashboard, light](docs/screenshots/dashboard-light.png) |

| Login | Mobile landing |
| --- | --- |
| ![Login](docs/screenshots/login-light.png) | ![Landing on a phone](docs/screenshots/landing-phone.png) |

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
- An SMTP account. The API **refuses to boot** without one because registration and password reset depend on email. For local development any local catcher works (MailHog, Mailpit) on port 1025 with no auth, set as `SMTP_HOST=127.0.0.1` and `SMTP_PORT=1025`.
- Optional: Docker, for the single-container deployment

## Quick start

Five minutes from clone to a working dashboard.

**1. Database**

```bash
createdb fintrack
# or, with Docker:
docker run -d --name fintrack-pg -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:15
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

This seeds `demo@fintrack.app` / `demo1234` with accounts, transactions, budgets, goals and loans. It **deletes existing rows first**, so only run it on a database you are willing to wipe.

**5. Optional mobile app**

```bash
cd mobile
npm install
cp .env.example .env      # point EXPO_PUBLIC_API_URL at your machine's LAN IP
npm start                 # Expo on port 8082
```

Scan the QR code with Expo Go, or press `w` for the web build. On a phone, `localhost` means the phone itself, so the env var must be your computer's LAN address, for example `http://192.168.1.20:3005/api`.

## Configuration

### Backend (`backend/.env`)

Five variables are required. The process exits with `CRITICAL: Missing required environment variables: ...` if any is empty.

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | yes | Postgres connection string |
| `JWT_SECRET` | yes | Signs access tokens; changing it signs everyone out |
| `SMTP_HOST` | yes | Mail server host |
| `SMTP_USER` | yes | Mail server user |
| `SMTP_PASS` | yes | Mail server password |
| `PORT` | no | API port, default `3000`; the examples use `3005` |
| `APP_URL` | no | Origin for email links: `<APP_URL>/api/auth/verify`, `<APP_URL>/reset-password`. Use the origin that serves both, which in dev is the Vite server |
| `FRONTEND_URL` | no | Allowed CORS origin. Without it only `http://localhost:5173` is accepted |
| `SMTP_PORT` | no | Defaults to `465` (implicit TLS); use `587` or `1025` with a local catcher |
| `SMTP_FROM` | no | From header, for example `FinTrack <noreply@example.com>` |
| `TRUST_PROXY` | no | Proxy hops to trust for `X-Forwarded-For`; `1` behind nginx, `0` when exposed directly |
| `RUN_MIGRATIONS_ON_BOOT` | no | `true` applies pending migrations at start; production runs them as a release step instead |
| `RUN_WORKER_INLINE` | no | `true` runs the pg-boss worker inside the API process; set `false` when scaling out |
| `PUBLIC_URL` | no | Public origin advertised to MCP clients; defaults to the request host |
| `LOG_LEVEL` | no | pino level |
| `BUDGET_ALERT_DEBOUNCE_MS` | no | Suppresses duplicate budget alerts |
| `REQUEST_TIMEOUT_MS`, `HEADERS_TIMEOUT_MS` | no | Socket budgets, defaults `30000` / `35000` |

### Frontend (`frontend/.env`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | `/api` | Leave it relative in development so the Vite proxy handles `/api` and `/mcp` and CORS never enters the picture. Set an absolute origin only when the app is served somewhere the proxy does not run |

### Mobile (`mobile/.env`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `EXPO_PUBLIC_API_URL` | `http://localhost:3005/api` on native, `/api` on web | Backend base URL. Use the LAN IP on a device |

The Gemini key used by notification parsing is **not** an env var: set it in the app under Automation settings and it is stored in the device's secure store.

## Feature tour

The web dashboard has 18 sections, in the order the sidebar shows them.

**Overview** — net worth, allocation, momentum, recent activity. A help panel ("How this page works") sits at the top of every section.

**Income & Expenses** — month-over-month flow, category breakdown, trend against budget.

**Budgets & Goals** — budgets with per-category items and templates, a summary of remaining amounts, safe-to-spend for the rest of the period, and threshold alerts. Goals track contributions, with an auto-contribute option.

**Investments** — holdings per investment account, market value, gain/loss, portfolio performance, price refresh.

**Bank & Cash** — balances per account, account detail with ledger and export.

**Insights** — global search across transactions and notes, generated observations, and a digest.

**Transactions** — filtered list with tags, date range, bulk actions; create and edit with multi-split support; history per transaction; soft delete and restore from Trash.

**Reconcile** — pick an account, tick the ledger lines that appear on your statement, enter the statement balance, and complete the reconciliation. Completing writes one adjustment entry for the difference so the ledger matches the statement; undo reverses it.

**Recurring** — rules with a forecast of upcoming occurrences, suggestions derived from existing transactions, pause/resume, skip the next occurrence, run now, and edits to a single occurrence without touching the rule.

**Automations** — trigger/condition/action scripts evaluated on ledger events, with template starters, a settings panel, version history with restore, a manual run, a per-automation run log, and a sweep endpoint for catching up.

**Chart of Accounts** — the categories and accounts that structure every report; reorder accounts to control presentation.

**Trash** — soft-deleted transactions, restorable in one click.

**Debts** — loan and credit-card accounts in one view, amortisation schedules with an extra-payment scenario, rate and tenure edits, and per-account terms (EMI, due day, statement day, credit limit).

**Shared** — expense groups: members, shared expenses, settlements, and posting a group expense into your own ledger.

**Reports** — profit and loss, balance sheet, cash flow, trial balance, each exportable to XLSX or CSV.

**Tax** — Indian financial-year profile, regime comparison, deduction tracking, summary for filing.

**Connect AI** — create MCP tokens, copy a ready-made client config, and review pending draft writes under Drafts.

**Profile** — password change, email verification state, data export, and account deletion.

### Platform capabilities worth knowing

- **Attachments** — receipts uploaded per transaction, stored and served through the API.
- **Statement import** — XLSX template, account import, preview then commit, rules that auto-categorise on import, and saved views.
- **Data export/import** — a full JSON export and a matching import, for migration and backups.
- **Notifications** — in-app inbox with unread counts and per-item read state; budget alerts and recurring reminders land here.
- **Price cache** — market prices are cached for 15 minutes before an external lookup.
- **Health** — `/health` and `/api/health` for uptime probes.
- **Customisation** — theme, palette, accent, reduced motion and start screen, plus a draggable, resizable, hideable overview saved per browser ([docs/CUSTOMISATION.md](docs/CUSTOMISATION.md)).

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

Errors come back as `{ "error": "..." }` with a matching status code. Access tokens are short-lived JWTs: the browser keeps them in an HttpOnly cookie and refreshes automatically, while the mobile app holds the refresh token in the device secure store.

## AI access over MCP

The API is also an MCP server at `POST /mcp`, using stateless streamable HTTP. Create a token in **Settings › Connect AI**, then point any MCP client at it.

```json
{
  "mcpServers": {
    "fintrack": {
      "type": "http",
      "url": "https://your-fintrack-host/mcp",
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

Every call is written to an MCP audit log with the token, tool, arguments, outcome and IP. A missing or invalid token returns `{"code":-32001,"message":"Missing or invalid FinTrack token. Create one in Settings › Connect AI."}`. Tokens are revoked from the same screen.

The panel shows the read and write tool counts and generates a copy-ready client config. For the exact schemas, call `tools/list` from your client; the server is the source of truth.

## Mobile app

The Expo app under `mobile/` is a real client, not a shim:

- Sign in against the same API, with a server URL override for self-hosted instances.
- **Offline-first**: a local SQLite database (expo-sqlite) holds accounts and transactions; changes sync when the connection returns.
- **Biometric unlock** on top of the stored session.
- **Notification capture**: bank and UPI notifications are captured, parsed, and turned into draft transactions.
- **AI parsing**: an optional Gemini key turns notification text into a structured draft, matched to your account names.
- Tabs for Overview, Accounts, Transactions, Investments, Debts, Plan and Settings.

The key and the local database live on the device. Dropping and reinstalling the app loses local-only data that has not synced.

## Testing

| Suite | Command | Needs |
| --- | --- | --- |
| Backend integration | `cd backend && npm test` | A reachable Postgres; the suite uses `TEST_DATABASE_URL` (default `postgresql://postgres:postgres@localhost:5432/fintrack_test?schema=public`) and applies migrations to it |
| Frontend | `cd frontend && npm test` | nothing beyond `node_modules` |
| Mobile | `cd mobile && npm test` | nothing beyond `node_modules` |

Backend tests run with `node --test` and tsx, serially (`--test-concurrency=1`) because they share a database. They also start an API server, so they need permission to spawn child processes. Type checks are separate and fast:

```bash
cd backend && npm run build          # tsc
cd frontend && npx tsc --noEmit && npm run lint
cd mobile && npm run typecheck
```

## Deployment

The root `Dockerfile` is a two-stage build: the frontend is built with Vite, the backend with tsc, and the final image serves the SPA from Express with the API mounted beside it. The container runs `prisma migrate deploy` before starting.

For a compose or PaaS deployment:

- Set `NODE_ENV=production`, a long random `JWT_SECRET`, `FRONTEND_URL` and `APP_URL` to the public origin, and real SMTP credentials.
- Keep `RUN_MIGRATIONS_ON_BOOT=false` when you run more than one instance; run `npx prisma migrate deploy` as a release step instead.
- Keep `RUN_WORKER_INLINE=true` for a single container. Scaling out means `RUN_WORKER_INLINE=false` plus a separate worker (`node dist/worker.js` after a build), or every instance runs the same jobs.
- `TRUST_PROXY=1` behind a reverse proxy, and set the proxy's forwarded headers, or rate limiting keys every client to the proxy's IP.

Runbooks for backups, restores, incident checks and the scheduled jobs live in [docs/OPERATIONS.md](docs/OPERATIONS.md).

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `CRITICAL: Missing required environment variables: SMTP_HOST...` | The API will not boot without SMTP. Fill in all five required variables; a local catcher on port 1025 works |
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
  src/pages/      routing and the Dashboard shell
  src/components/ feature components, system/ primitives
  src/index.css   every design token (OLED Void theme)
mobile/           Expo app (expo-router, SQLite, sync, notifications)
docs/             FINSCRIPT.md, CUSTOMISATION.md, OPERATIONS.md, screenshots/
.github/workflows mobile checks and Android build
Dockerfile        single-image deployment
AGENT.md          how the app works, for coding agents
```

## Documentation

- [AGENT.md](AGENT.md) — the map a coding agent needs: invariants, where features live, how to add one, how to verify.
- [CHANGELOG.md](CHANGELOG.md) — user-facing changes.
- [docs/FINSCRIPT.md](docs/FINSCRIPT.md) — the finScript language: syntax, data modules, actions, every function, errors and limits.
- [docs/CUSTOMISATION.md](docs/CUSTOMISATION.md) — appearance, motion, start screen and the draggable overview, plus how the automation tab guides a first run.
- [docs/OPERATIONS.md](docs/OPERATIONS.md) — runbooks and scheduled jobs.
- `.mlai/CONVENTIONS.md` — design system and UI conventions.

## License

MIT. See [LICENSE](LICENSE).
